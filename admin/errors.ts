import { Schema } from "effect";

/** The Worker answered an admin request with an error, or not at all. */
export class AdminRequestFailed extends Schema.TaggedError<AdminRequestFailed, { readonly brand: unique symbol }>()(
  "AdminRequestFailed",
  { message: Schema.String },
) {}
