import { Schema } from "effect";
import { Token } from "turnstile/shared";

export const Model = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  pricing: Schema.String,
  reasoning: Schema.Boolean,
  maxTokens: Schema.Number,
  // When OpenRouter first listed the model, in ms.
  released: Schema.Number,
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
  released: metric,
});
export type Evaluation = typeof Evaluation.Type;
// A finished drawing as the compare dialog lists it, without its SVG.
export const Drawing = Schema.Struct({
  id: Schema.Number,
  created: Schema.Number,
  model: Schema.String,
  name: Schema.String,
});
export type Drawing = typeof Drawing.Type;
export const Drawings = Schema.Array(Drawing);
// A generation still drawing, sent over the WebSocket.
export const Progress = Schema.Struct({
  id: Schema.Int,
  model: Schema.String,
  name: Schema.String,
  started: Schema.Number,
  estimate: Schema.Int,
});
export type Progress = typeof Progress.Type;
export const Snapshot = Schema.Struct({
  active: Schema.Array(Progress),
  refresh: Schema.Boolean,
});
export const Gallery = Schema.Struct({
  rows: Schema.Array(Evaluation),
  page: Schema.Int,
  pages: Schema.Int,
  total: Schema.Number,
  asOf: Schema.Number,
  remaining: Schema.Number,
  next: metric,
  siteKey: Schema.String,
});
// The gallery columns a visitor can sort by.
export const SortKey = Schema.Literals(["created", "released", "cost", "elapsed", "thinking", "output"]);
export type SortKey = typeof SortKey.Type;
export const Order = Schema.Literals(["asc", "desc"]);
export type Order = typeof Order.Type;
export const Sorting = Schema.Struct({ sort: SortKey, order: Order });
export type Sorting = typeof Sorting.Type;
export const Submission = Schema.Struct({
  model: Schema.NonEmptyString.check(Schema.isMaxLength(256)),
  token: Token,
});
