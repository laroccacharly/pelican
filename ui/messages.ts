import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Catalog, Gallery, Evaluation, Order, Progress, Snapshot, SortKey, Sorting } from "#shared/schema";

export const State = Schema.Struct({
  // Generations still drawing, from the WebSocket.
  active: Schema.Array(Progress),
  page: Schema.Int,
  sorting: Sorting,
  sortOpen: Schema.Boolean,
  gallery: Schema.NullOr(Gallery),
  models: Catalog,
  modelsFailed: Schema.Boolean,
  open: Schema.Boolean,
  text: Schema.String,
  selected: Schema.NullOr(Schema.String),
  token: Schema.NullOr(Schema.String),
  verificationFailed: Schema.Boolean,
  submitting: Schema.Boolean,
  preview: Schema.NullOr(Evaluation),
  error: Schema.String,
  now: Schema.Number,
  // The server's clock minus this browser's, so elapsed times match the server.
  skew: Schema.Number,
});

export const Message = UiSchema.TaggedEnum({
  Snapshot: { snapshot: Snapshot },
  Disconnected: {},
  LoadedModels: { models: Catalog },
  ModelsFailed: {},
  LoadedGallery: { gallery: Gallery, received: Schema.Number },
  Failed: { message: Schema.String },
  Submitted: {},
  Paged: { page: Schema.Int },
  SortOpened: {},
  SortClosed: {},
  Sorted: { sort: SortKey },
  Reordered: { order: Order },
  Opened: {},
  Closed: {},
  Typed: { text: Schema.String },
  Picked: { value: Schema.NullOr(Schema.String) },
  Verified: { token: Schema.String },
  TokenExpired: {},
  VerificationFailed: {},
  RetriedVerification: {},
  Generated: {},
  Reload: {},
  Preview: { row: Schema.NullOr(Evaluation) },
  Tick: { now: Schema.Number },
});
