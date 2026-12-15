import { Schema } from "effect";
import { maxTokens } from "./constants";
import type { Model } from "#shared/schema";

const Entry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  created: Schema.Number,
  context_length: Schema.optional(Schema.NullOr(Schema.Number)),
  top_provider: Schema.Struct({ max_completion_tokens: Schema.optional(Schema.NullOr(Schema.Number)) }),
  architecture: Schema.Struct({ output_modalities: Schema.Array(Schema.String) }),
  supported_parameters: Schema.Array(Schema.String),
  pricing: Schema.Struct({ prompt: Schema.String, completion: Schema.String }),
});
export const Models = Schema.Struct({ data: Schema.Array(Entry) });

const price = (rate: string) =>
  (Number(rate) * 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 4 });
const pricing = ({ prompt, completion }: (typeof Entry.Type)["pricing"]) =>
  Number(prompt) < 0 || Number(completion) < 0
    ? "Variable price"
    : Number(prompt) === 0 && Number(completion) === 0
      ? "Free"
      : `$${price(prompt)} in / $${price(completion)} out per 1M`;

export const catalog = ({ data }: typeof Models.Type): Model[] =>
  data
    .filter(
      (entry) =>
        entry.architecture.output_modalities.includes("text") && !entry.id.endsWith(":batch"),
    )
    .sort((a, b) => b.created - a.created)
    .map((entry) => ({
      label: entry.name,
      value: entry.id,
      pricing: pricing(entry.pricing),
      reasoning: entry.supported_parameters.includes("reasoning"),
      maxTokens: Math.min(
        maxTokens,
        entry.top_provider.max_completion_tokens || maxTokens,
        Math.max(1, (entry.context_length || Infinity) - 64),
      ),
    }));
