import { completion } from "../worker/openrouter";
import { Effect, Layer, Stream } from "effect";
import { OpenRouter } from "../worker/provider";
import { ProviderError } from "../worker/errors";

const model = {
  value: "test/bird",
  label: "Test: Bird",
  reasoning: true,
  pricing: "Free",
  maxTokens: 4096,
  released: Date.UTC(2024, 0, 15, 12),
};
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="35" fill="orange"/><script>alert(1)</script></svg>';
const slow = Stream.make(
  { choices: [{ delta: { reasoning: "private reasoning ".repeat(8) } }] },
  { choices: [{ delta: { content: svg.slice(0, 80) } }] },
  { choices: [{ delta: { content: svg.slice(80) } }] },
  { choices: [], usage: { completion_tokens: 465, completion_tokens_details: { reasoning_tokens: 120 }, cost: 0.0123 } },
).pipe(
  Stream.mapEffect((chunk) => Effect.succeed(JSON.stringify(chunk)).pipe(Effect.delay("1100 millis"))),
  Stream.concat(Stream.make("[DONE]")),
  Stream.map((data) => new TextEncoder().encode(`data: ${data}\n\n`)),
);

export const fake = Layer.succeed(
  OpenRouter,
  OpenRouter.of({
    catalog: Effect.succeed([
      model,
      { ...model, value: "test/slow", label: "Test: Slow" },
      { ...model, value: "test/broken", label: "Test: Broken" },
      { ...model, value: "test/error", label: "Test: Error" },
      { ...model, value: "test/pricey", label: "Test: Pricey", released: Date.UTC(2026, 5, 1, 12) },
    ]),
    generate: (input, report) => {
      if (input.model === "test/slow") return completion(slow, report).pipe(Effect.orDie);
      if (input.model === "test/error") return Effect.fail(new ProviderError({ message: "Provider offline." }));
      // Pricey stands apart on every metric, so the gallery's sorting shows.
      const usage = input.model === "test/pricey"
        ? { thinking: 900, output: 50, cost: 0.5 }
        : { thinking: 120, output: 345, cost: 0.0123 };
      return Effect.succeed({ text: input.model === "test/broken" ? "oops" : svg, ...usage, error: null }).pipe(Effect.delay("100 millis"));
    },
  }),
);
