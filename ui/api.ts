import { Clock, Duration, Effect, Schedule, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Socket } from "effect/socket";
import { Command } from "effect/ui";
import { Catalog, Gallery, Snapshot, Submission } from "#shared/schema";
import { Message } from "./messages";

export class LoadModels extends Command.Service<LoadModels>()("LoadModels", { success: Message }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return () =>
        client
          .get("/api/models")
          .pipe(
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

const Problem = Schema.Struct({ error: Schema.String });
export class LoadGallery extends Command.Service<LoadGallery>()("LoadGallery", {
  args: { before: Schema.optional(Schema.Number), submission: Schema.optional(Submission) },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ before, submission }) => {
        const request = submission
          ? HttpClientRequest.post("/api/evals").pipe(HttpClientRequest.bodyJsonUnsafe(submission))
          : HttpClientRequest.get(before ? `/api/evals?before=${before}` : "/api/evals");
        return client.execute(request).pipe(
          Effect.flatMap(
            Effect.fnUntraced(function* (response) {
              if (response.status !== 200 && response.status !== 202)
                return Message.Failed({
                  message: (yield* HttpClientResponse.schemaBodyJson(Problem)(response)).error,
                });
              return Message.LoadedGallery({
                gallery: yield* HttpClientResponse.schemaBodyJson(Gallery)(response),
                append: before !== undefined,
                received: yield* Clock.currentTimeMillis,
              });
            }),
          ),
          Effect.timeout(Duration.seconds(submission ? 45 : 20)),
          Effect.orElseSucceed(() =>
            Message.Failed({
              message: "Could not reach Pelican. Refresh the gallery to check the result.",
            }),
          ),
        );
      };
    }),
  );
}
