import { expect, test } from "bun:test";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { live } from "../worker/openrouter";
import { OpenRouter, type Parameters } from "../worker/provider";

const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const stream = `data: ${JSON.stringify({ choices: [{ delta: { content: svg }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;

// OpenRouter answering `statuses` in turn, then a drawing; counts the requests it got.
const fakeOpenRouter = (statuses: ReadonlyArray<number>) => {
  let requests = 0;
  const client = HttpClient.make((request) => {
    const status = statuses[requests++];
    const answer =
      status === undefined
        ? new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } })
        : Response.json({ error: { message: `refused with ${status}` } }, { status });
    return Effect.succeed(HttpClientResponse.fromWeb(request, answer));
  });
  return { layer: Layer.succeed(HttpClient.HttpClient, client), requests: () => requests };
};

const input = { model: "test/bird" } as Parameters;

const generate = (statuses: ReadonlyArray<number>) => {
  const fake = fakeOpenRouter(statuses);
  return OpenRouter.use((router) => router.generate(input)).pipe(
    Effect.provide(live.pipe(Layer.provide(fake.layer))),
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ OPENROUTER_API_KEY: "test-key" }))),
    Effect.runPromise,
    (result) => result.then((completion) => ({ completion, requests: fake.requests() })),
  );
};

test("a rate-limited request is tried again, and draws", async () => {
  const { completion, requests } = await generate([429]);
  expect(completion).toMatchObject({ text: svg, error: null });
  expect(requests).toBe(2);
});

test("a refused request is not tried again, and says why", async () => {
  const { completion, requests } = await generate([400]);
  expect(completion.error).toBe("OpenRouter returned HTTP 400. refused with 400");
  expect(requests).toBe(1);
});
