import * as Cloudflare from "@alchemy.run/cloudflare";
import { Clock, Effect } from "effect";
import type { Progress, Snapshot } from "#shared/schema";
import { generationTimeout, stallGrace } from "./constants";

// workerd provides the constructor globally, outside the browser DOM types.
declare const WebSocketRequestResponsePair: new (request: string, response: string) =>
  NonNullable<Parameters<Cloudflare.DurableObjectState["Service"]["setWebSocketAutoResponse"]>[0]>;

const send = (socket: Cloudflare.WebSocket, data: string) =>
  socket.send(data).pipe(Effect.ignoreCause);

export class Updates extends Cloudflare.DurableObject<Updates>()("Updates", Effect.gen(function* () {
  const state = yield* Cloudflare.DurableObjectState;
  return Effect.gen(function* () {
    yield* state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    const active = yield* state.storage.list<Progress>();
    const snapshot = (refresh: boolean) => JSON.stringify({
      refresh, active: [...active.values()],
    } satisfies typeof Snapshot.Type);

    const broadcast = Effect.fnUntraced(function* (refresh: boolean) {
      const data = snapshot(refresh);
      for (const socket of yield* state.getWebSockets()) yield* send(socket, data);
    });

    const publish = Effect.fnUntraced(function* (id: number, progress: Progress | null) {
      const key = String(id);
      const refresh = !progress || !active.has(key);
      if (progress) {
        active.set(key, progress);
        yield* state.storage.put(key, progress);
      } else {
        active.delete(key);
        yield* state.storage.delete(key);
      }
      yield* broadcast(refresh);
    });

    const fetch = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      for (const [key, row] of active) {
        if (now - row.started > generationTimeout + stallGrace) {
          active.delete(key);
          yield* state.storage.delete(key);
        }
      }
      const [response, socket] = yield* Cloudflare.upgrade();
      yield* send(socket, snapshot(true));
      return response;
    });
    return {
      publish, fetch, refresh: () => broadcast(true),
      webSocketMessage: (socket: Cloudflare.WebSocket) => socket.close(1008, "Read only"),
      webSocketClose: (socket: Cloudflare.WebSocket, code: number) =>
        code === 1006 ? Effect.void : socket.close(1000, ""),
    };
  });
})) {}
