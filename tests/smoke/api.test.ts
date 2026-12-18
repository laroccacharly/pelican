// Checks the deployed Worker's API, with real Turnstile and OpenRouter. No test draws a pelican: that takes a solved
// check, a daily slot and OpenRouter credit. Cloudflare's DNS finds the Worker, so a smoke run right after a deploy is
// not stopped by a stale resolver.

import { describe, expect, test } from "bun:test";
import { Effect, Record, Schema } from "effect";
import * as CloudflareDns from "effect-lib/cloudflare-dns";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { testKeys } from "turnstile/testing";
import { Catalog, Drawings, Evaluation, Gallery } from "#shared/schema";
import { smokeModel } from "./constants";
import { SmokeSettings } from "./settings";

const Health = Schema.Struct({ status: Schema.String, version: Schema.String });
const Problem = Schema.Struct({ error: Schema.String });

const send = (request: HttpClientRequest.HttpClientRequest) =>
  Effect.gen(function* () {
    const { url } = yield* SmokeSettings;
    const client = yield* HttpClient.HttpClient;
    return yield* client.execute(HttpClientRequest.prependUrl(request, url.origin));
  });

const run = <A, E>(effect: Effect.Effect<A, E, SmokeSettings | HttpClient.HttpClient>) =>
  effect.pipe(Effect.provide([SmokeSettings.layer, CloudflareDns.layer()]), Effect.runPromise);

const getJson = <A>(path: string, schema: Schema.Decoder<A>) =>
  run(send(HttpClientRequest.get(path)).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk), Effect.flatMap(HttpClientResponse.schemaBodyJson(schema))));

const submit = (token: string) =>
  run(
    send(HttpClientRequest.post("/api/evals").pipe(HttpClientRequest.bodyJsonUnsafe({ model: smokeModel, token }))).pipe(
      Effect.flatMap((response) =>
        HttpClientResponse.schemaBodyJson(Problem)(response).pipe(Effect.map((body) => ({ status: response.status, ...body }))),
      ),
    ),
  );

const testSiteKeys: ReadonlyArray<string> = Record.values(testKeys.siteKey);

describe("the deployed Worker", () => {
  test("is healthy", async () => {
    expect(await getJson("/health", Health)).toMatchObject({ status: "ok" });
  });

  test("gives the UI a real site key, not a test one", async () => {
    const { siteKey } = await getJson("/api/evals", Gallery);
    expect(testSiteKeys).not.toContain(siteKey);
  });

  test("lists OpenRouter's models, so its key works", async () => {
    expect((await getJson("/api/models", Catalog)).length).toBeGreaterThan(0);
  });

  test("lists every drawing without its SVG, and serves one with it", async () => {
    const drawings = await getJson("/api/evals/index", Drawings);
    expect(drawings.length).toBeGreaterThan(0);
    const [first] = drawings;
    expect(await getJson(`/api/evals/${first.id}`, Evaluation)).toMatchObject({ id: first.id, svg: expect.stringContaining("<svg") });
  });

  // Only a real secret refuses both: a test secret passes the dummy token.
  test.each(["made-up-token", testKeys.dummyToken])("refuses a token no widget issued: %s", async (token) => {
    expect(await submit(token)).toEqual({ status: 403, error: expect.stringContaining("Verification failed") });
  });
});
