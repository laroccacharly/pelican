import { Config, Duration, Effect, Layer, Schedule, Schema, Stream } from "effect";
import { Sse } from "effect/encoding";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { catalog, Models } from "./catalog";
import { maxRetryAfter, openRouter, requestTimeout, retries, retryDelay } from "./constants";
import { failed, interrupted, ProviderError, refused } from "./errors";
import { OpenRouter, type Completion, type Parameters } from "./provider";

const nullableNumber = Schema.optional(Schema.NullOr(Schema.Number));
const nullableText = Schema.optional(Schema.NullOr(Schema.String));
const Chunk = Schema.Struct({
  error: Schema.optional(Schema.Unknown),
  choices: Schema.optional(
    Schema.Array(
      Schema.Struct({
        delta: Schema.optional(Schema.Struct({ content: nullableText })),
        finish_reason: nullableText,
        error: Schema.optional(Schema.Unknown),
      }),
    ),
  ),
  usage: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        cost: nullableNumber,
        completion_tokens: nullableNumber,
        completion_tokens_details: Schema.optional(
          Schema.NullOr(Schema.Struct({ reasoning_tokens: nullableNumber })),
        ),
      }),
    ),
  ),
});
const parse = Schema.decodeUnknownEffect(Schema.fromJsonString(Chunk));
const empty: Completion = { text: "", thinking: null, output: null, cost: null, error: null };

const collect = (result: Completion, chunk: typeof Chunk.Type): Completion => {
  const choice = chunk.choices?.[0];
  const usage = chunk.usage;
  const thinking = usage?.completion_tokens_details?.reasoning_tokens ?? result.thinking;
  const total = usage?.completion_tokens;
  return {
    text: result.text + (choice?.delta?.content ?? ""),
    thinking,
    output: total == null ? result.output : Math.max(0, total - (thinking ?? 0)),
    cost: usage?.cost ?? result.cost,
    error:
      chunk.error || choice?.error || choice?.finish_reason === "error" ? failed : result.error,
  };
};

// OpenRouter's reason, e.g. a model that only makes tool calls, so the gallery card says why nothing was drawn.
const Refusal = Schema.Struct({ error: Schema.Struct({ message: Schema.String }) });
const refusal = (response: HttpClientResponse.HttpClientResponse) =>
  HttpClientResponse.schemaBodyJson(Refusal)(response).pipe(
    Effect.map(({ error }) => error.message),
    Effect.orElseSucceed(() => ""),
    Effect.map((reason): Completion => ({ ...empty, error: refused(response.status, reason) })),
  );

export const completion = (body: Stream.Stream<Uint8Array, unknown>) =>
  Effect.gen(function* () {
    let done = false;
    const result = yield* body.pipe(
      Stream.decodeText,
      Stream.pipeThroughChannel(Sse.decode()),
      Stream.takeWhile((event) => {
        done = event.data === "[DONE]";
        return !done;
      }),
      Stream.mapEffect((event) => parse(event.data)),
      Stream.runFold(() => empty, collect),
    );
    return done || result.error ? result : { ...result, error: interrupted };
  });

export const live = Layer.effect(
  OpenRouter,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    // Don't repeat a paid POST after losing the connection: it may already be running.
    const retrying = (retryOn: "response-only" | "errors-and-responses") => client.pipe(
      HttpClient.retryTransient({
        retryOn,
        times: retries,
        schedule: Schedule.exponential(retryDelay).pipe(Schedule.while(HttpClient.retryAfterAtMost(maxRetryAfter))),
      }),
    );
    const key = yield* Config.Redacted("OPENROUTER_API_KEY").pipe(Effect.orDie);
    // The models this account may use: its privacy settings, such as zero data retention, rule out some endpoints.
    const models = HttpClientRequest.get(openRouter + "/models/user").pipe(
      HttpClientRequest.bearerToken(key),
      retrying("errors-and-responses").execute,
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(Models)),
      Effect.map(catalog),
      Effect.timeout(Duration.millis(requestTimeout)),
      Effect.mapError(() => new ProviderError({ message: "Model catalog unavailable." })),
    );
    const generate = (input: Parameters) =>
      HttpClientRequest.post(openRouter + "/chat/completions").pipe(
        HttpClientRequest.bearerToken(key),
        HttpClientRequest.bodyJsonUnsafe(input),
        retrying("response-only").execute,
        Effect.flatMap((response) =>
          response.status === 200
            ? completion(response.stream)
            : refusal(response),
        ),
        Effect.mapError(() => new ProviderError({ message: failed })),
      );
    return { catalog: models, generate };
  }),
);
