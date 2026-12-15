import { Config, Context, Duration, Effect, Layer, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { turnstileAction } from "#shared/constants";
import { requestTimeout, siteverify } from "./constants";

export class Turnstile extends Context.Service<
  Turnstile,
  {
    verify: (token: string, ip: string | undefined) => Effect.Effect<boolean>;
  }
>()("pelican/Turnstile") {}

const Answer = Schema.Struct({
  success: Schema.Boolean,
  hostname: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
});

export const verification = Layer.effect(
  Turnstile,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const hostname = yield* Config.String("HOSTNAME_EXPECTED").pipe(Effect.orDie);
    const secret = yield* Config.Redacted("TURNSTILE_SECRET_KEY").pipe(Effect.orDie);
    return Turnstile.of({
      verify: (response, remoteip) =>
        HttpClientRequest.post(siteverify).pipe(
          HttpClientRequest.bodyJsonUnsafe({ secret: Redacted.value(secret), response, remoteip }),
          client.execute,
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Answer)),
          Effect.map(
            (answer) =>
              answer.success &&
              (hostname === "localhost" ||
                (answer.hostname === hostname && answer.action === turnstileAction)),
          ),
          Effect.timeout(Duration.millis(requestTimeout)),
          Effect.orElseSucceed(() => false),
        ),
    });
  }),
);
