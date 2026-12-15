import { Schema } from "effect";

export const Model = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  pricing: Schema.String,
  reasoning: Schema.Boolean,
  maxTokens: Schema.Number,
});
export type Model = typeof Model.Type;
export const Catalog = Schema.Array(Model);
const metric = Schema.NullOr(Schema.Number);
export const Evaluation = Schema.Struct({
  id: Schema.Number,
  created: Schema.Number,
  model: Schema.String,
  name: Schema.String,
  svg: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  thinking: metric,
  output: metric,
  cost: metric,
  elapsed: metric,
});
export type Evaluation = typeof Evaluation.Type;
export const Gallery = Schema.Struct({
  rows: Schema.Array(Evaluation),
  more: Schema.Boolean,
  total: Schema.Number,
  remaining: Schema.Number,
  next: metric,
  siteKey: Schema.String,
});
export const Submission = Schema.Struct({
  model: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  token: Schema.NonEmptyString.check(Schema.isMaxLength(2048)),
});
