import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { AdminRequestFailed } from "./errors";
import { AdminSettings } from "./settings";

const Problem = Schema.Struct({ error: Schema.String });
const problem = (response: HttpClientResponse.HttpClientResponse) =>
  HttpClientResponse.schemaBodyJson(Problem)(response).pipe(
    Effect.map(({ error }) => error),
    Effect.orElseSucceed(() => `HTTP ${response.status}`),
  );

/** Sends one admin request to the deployed Worker and returns its JSON answer. */
export const adminRequest = Effect.fn("adminRequest")(function* (method: "GET" | "POST" | "DELETE", path: string) {
  const { url, key } = yield* AdminSettings;
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.make(method)(new URL(`/api/admin/${path}`, url)).pipe(
    HttpClientRequest.bearerToken(key),
  );
  const response = yield* client.execute(request).pipe(
    Effect.mapError((error) => new AdminRequestFailed({ message: error.message })),
  );
  if (response.status !== 200) return yield* new AdminRequestFailed({ message: yield* problem(response) });
  return yield* response.json.pipe(Effect.mapError((error) => new AdminRequestFailed({ message: error.message })));
});
