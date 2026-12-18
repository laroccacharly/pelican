import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Catalog, Drawings, Gallery, Evaluation, Order, Progress, Snapshot, SortKey, Sorting } from "#shared/schema";

// Left or right in the compare dialog.
export const Side = Schema.Literals([0, 1]);
export type Side = typeof Side.Type;
// One half of the compare dialog: its search box and the drawing picked there.
export const Half = Schema.Struct({
  open: Schema.Boolean,
  text: Schema.String,
  selected: Schema.NullOr(Schema.Number),
  row: Schema.NullOr(Evaluation),
  failed: Schema.Boolean,
});
export type Half = typeof Half.Type;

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
  comparing: Schema.Boolean,
  drawings: Drawings,
  drawingsFailed: Schema.Boolean,
  halves: Schema.Tuple([Half, Half]),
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
  Compared: {},
  CompareClosed: {},
  LoadedDrawings: { drawings: Drawings },
  DrawingsFailed: {},
  HalfOpened: { side: Side },
  HalfClosed: { side: Side },
  HalfTyped: { side: Side, text: Schema.String },
  HalfPicked: { side: Side, id: Schema.NullOr(Schema.Number) },
  LoadedDrawing: { side: Side, row: Evaluation },
  DrawingFailed: { side: Side, id: Schema.Number },
});
