import { Clock, Duration, Effect, Schedule, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Socket } from "effect/socket";
import { Command } from "effect/ui";
import { Catalog, Drawings, Evaluation, Gallery, Snapshot, Sorting, Submission } from "#shared/schema";
import { Message, Side } from "./messages";

const unreachable = Message.Failed({ message: "Could not reach Pelican. Refresh the gallery to check the result." });
const Problem = Schema.Struct({ error: Schema.String });
const problemMessage = (response: HttpClientResponse.HttpClientResponse) =>
  HttpClientResponse.schemaBodyJson(Problem)(response).pipe(Effect.map(({ error }) => Message.Failed({ message: error })));

export class LoadModels extends Command.Service<LoadModels>()("LoadModels", { success: Message }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return () =>
        client.get("/api/models").pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Catalog)),
          Effect.timeout(Duration.seconds(20)),
          Effect.match({
            onSuccess: (models) => Message.LoadedModels({ models }),
            onFailure: () => Message.ModelsFailed(),
          }),
        );
    }),
  );
}

// `switch`: a newer load replaces one still running, so the page shown is always the last one asked for.
export class LoadGallery extends Command.Service<LoadGallery>()("LoadGallery", {
  args: { page: Schema.Int, ...Sorting.fields },
  mode: "switch",
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ page, sort, order }) =>
        client.get("/api/evals", { urlParams: { page, sort, order } }).pipe(
          Effect.flatMap(
            Effect.fnUntraced(function* (response) {
              if (response.status !== 200) return yield* problemMessage(response);
              return Message.LoadedGallery({
                gallery: yield* HttpClientResponse.schemaBodyJson(Gallery)(response),
                received: yield* Clock.currentTimeMillis,
              });
            }),
          ),
          Effect.timeout(Duration.seconds(20)),
          Effect.orElseSucceed(() => unreachable),
        );
    }),
  );
}

export class LoadDrawings extends Command.Service<LoadDrawings>()("LoadDrawings", { mode: "switch", success: Message }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return () =>
        client.get("/api/evals/index").pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Drawings)),
          Effect.timeout(Duration.seconds(20)),
          Effect.match({
            onSuccess: (drawings) => Message.LoadedDrawings({ drawings }),
            onFailure: () => Message.DrawingsFailed(),
          }),
        );
    }),
  );
}

// Each side may load at once. A row that is no longer picked when it arrives is dropped.
export class LoadDrawing extends Command.Service<LoadDrawing>()("LoadDrawing", {
  args: { side: Side, id: Schema.Number },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ side, id }) =>
        client.get(`/api/evals/${id}`).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(Evaluation)),
          Effect.timeout(Duration.seconds(20)),
          Effect.match({
            onSuccess: (row) => Message.LoadedDrawing({ side, row }),
            onFailure: () => Message.DrawingFailed({ side, id }),
          }),
        );
    }),
  );
}

export class Submit extends Command.Service<Submit>()("Submit", { args: Submission, success: Message }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return (submission) =>
        client.execute(HttpClientRequest.post("/api/evals").pipe(HttpClientRequest.bodyJsonUnsafe(submission))).pipe(
          Effect.flatMap((response): Effect.Effect<typeof Message.Type, unknown> =>
            response.status === 202 ? Effect.succeed(Message.Submitted()) : problemMessage(response),
          ),
          Effect.timeout(Duration.seconds(45)),
          Effect.orElseSucceed(() => unreachable),
        );
    }),
  );
}

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Snapshot));
export const updates = Stream.suspend(() =>
  Stream.fromEffect(Socket.makeWebSocket("/api/live", { openTimeout: "10 seconds" })).pipe(
    Stream.flatMap((socket) => Stream.tick("30 seconds").pipe(
      Stream.map(() => "ping"),
      Stream.pipeThroughChannel(Socket.toChannelString<never>(socket)),
    )),
    Stream.timeout("75 seconds"),
    Stream.filter((data) => data !== "pong"),
    Stream.mapEffect((data) => decode(data)),
    Stream.map((snapshot) => Message.Snapshot({ snapshot })),
    Stream.catch(() => Stream.empty),
    Stream.concat(Stream.make(Message.Disconnected())),
  ),
).pipe(Stream.repeat(Schedule.spaced("2 seconds")));
