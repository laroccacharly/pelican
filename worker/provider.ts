import { Context, type Effect } from "effect";
import type { Model } from "#shared/schema";
import { prompt } from "#shared/constants";
import type { ProviderError } from "./errors";

export const parameters = (model: Model) => ({
  model: model.value,
  messages: [{ role: "user", content: prompt }],
  max_tokens: model.maxTokens,
  ...(model.reasoning ? { reasoning: { effort: "high" } } : {}),
  stream: true,
  stream_options: { include_usage: true },
});
export type Parameters = ReturnType<typeof parameters>;
export interface Completion {
  text: string;
  thinking: number | null;
  output: number | null;
  cost: number | null;
  error: string | null;
}
export class OpenRouter extends Context.Service<
  OpenRouter,
  {
    readonly catalog: Effect.Effect<ReadonlyArray<Model>, ProviderError>;
    readonly generate: (input: Parameters) => Effect.Effect<Completion, ProviderError>;
  }
>()("pelican/OpenRouter") {}
