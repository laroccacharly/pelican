import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Catalog, Gallery, Evaluation, Progress, Snapshot } from "#shared/schema";

export const State = Schema.Struct({
  active: Schema.Array(Progress),
  connected: Schema.Boolean,
  loading: Schema.Boolean,
  dirty: Schema.Boolean,
  checked: Schema.Number,
  models: Catalog,
  modelsFailed: Schema.Boolean,
  gallery: Schema.NullOr(Gallery),
  open: Schema.Boolean,
  text: Schema.String,
  selected: Schema.NullOr(Schema.String),
  token: Schema.NullOr(Schema.String),
  verificationFailed: Schema.Boolean,
  preview: Schema.NullOr(Evaluation),
  error: Schema.String,
  started: Schema.NullOr(Schema.Number),
  now: Schema.Number,
});

export const Message = UiSchema.TaggedEnum({
  Snapshot: { snapshot: Snapshot },
  Disconnected: {},
  LoadedModels: { models: Catalog },
  LoadedGallery: { gallery: Gallery, append: Schema.Boolean, received: Schema.Number },
  Failed: { message: Schema.String },
  ModelsFailed: {},
  Opened: {},
  Closed: {},
  Typed: { text: Schema.String },
  Picked: { value: Schema.NullOr(Schema.String) },
  Verified: { token: Schema.String },
  TokenExpired: {},
  VerificationFailed: {},
  RetriedVerification: {},
  Generated: {},
  More: {},
  Reload: {},
  Preview: { row: Schema.NullOr(Evaluation) },
  Tick: { now: Schema.Number },
});
