import { Context, type Effect, Schema } from "effect";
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
export const Parameters = Schema.Struct({
  model: Schema.String,
  messages: Schema.Array(Schema.Struct({ role: Schema.String, content: Schema.String })),
  max_tokens: Schema.Number,
  reasoning: Schema.optional(Schema.Struct({ effort: Schema.String })),
  stream: Schema.Boolean,
  stream_options: Schema.Struct({ include_usage: Schema.Boolean }),
});
export type Parameters = typeof Parameters.Type;
export interface Completion {
  text: string;
  thinking: number | null;
  output: number | null;
  cost: number | null;
  error: string | null;
}
export type Report = (estimate: number) => Effect.Effect<void>;
export class OpenRouter extends Context.Service<
  OpenRouter,
  {
    readonly catalog: Effect.Effect<ReadonlyArray<Model>, ProviderError>;
    readonly generate: (input: Parameters, report?: Report) => Effect.Effect<Completion, ProviderError>;
  }
>()("pelican/OpenRouter") {}
