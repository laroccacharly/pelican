import { Schema } from "effect";
import { maxTokens } from "./constants";
import type { Model } from "#shared/schema";

const Entry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  created: Schema.Number,
  context_length: Schema.optional(Schema.NullOr(Schema.Number)),
  top_provider: Schema.Struct({ max_completion_tokens: Schema.optional(Schema.NullOr(Schema.Number)) }),
  architecture: Schema.Struct({
    input_modalities: Schema.Array(Schema.String),
    output_modalities: Schema.Array(Schema.String),
  }),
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

// Only models that take the text prompt and answer in text alone: image, audio and video models refuse a plain chat
// request.
const answersInText = ({ architecture }: typeof Entry.Type) =>
  architecture.input_modalities.includes("text") &&
  architecture.output_modalities.length === 1 &&
  architecture.output_modalities[0] === "text";

// Models that can only answer with a tool call, which a plain prompt never gets.
const toolParameters = ["tools", "tool_choice"];
const onlyCallsTools = ({ supported_parameters }: typeof Entry.Type) =>
  supported_parameters.length > 0 && supported_parameters.every((parameter) => toolParameters.includes(parameter));

export const catalog = ({ data }: typeof Models.Type): Model[] =>
  data
    .filter((entry) => answersInText(entry) && !onlyCallsTools(entry) && !entry.id.endsWith(":batch"))
    .sort((a, b) => b.created - a.created)
    .map((entry) => ({
      label: entry.name,
      value: entry.id,
      pricing: pricing(entry.pricing),
      reasoning: entry.supported_parameters.includes("reasoning"),
      released: entry.created * 1000,
      maxTokens: Math.min(
        maxTokens,
        entry.top_provider.max_completion_tokens || maxTokens,
        Math.max(1, (entry.context_length || Infinity) - 64),
      ),
    }));
