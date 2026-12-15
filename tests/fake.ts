import { Effect, Layer } from "effect";
import { OpenRouter } from "../worker/provider";
import { Turnstile } from "../worker/turnstile";
import { ProviderError } from "../worker/errors";

const model = {
  value: "test/bird",
  label: "Test: Bird",
  reasoning: true,
  pricing: "Free",
  maxTokens: 4096,
};
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="35" fill="orange"/><script>alert(1)</script></svg>';
export const fake = Layer.succeed(
  OpenRouter,
  OpenRouter.of({
    catalog: Effect.succeed([
      model,
      { ...model, value: "test/broken", label: "Test: Broken" },
      { ...model, value: "test/error", label: "Test: Error" },
    ]),
    generate: (input) =>
      input.model === "test/error"
        ? Effect.fail(new ProviderError({ message: "Provider offline." }))
        : Effect.succeed({
            text: input.model === "test/broken" ? "oops" : svg,
            thinking: 120,
            output: 345,
            cost: 0.0123,
            error: null,
          }).pipe(Effect.delay("100 millis")),
  }),
);
export const challenge = Layer.succeed(
  Turnstile,
  Turnstile.of({ verify: (token) => Effect.succeed(token === "test-token") }),
);
