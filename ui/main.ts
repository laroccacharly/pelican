import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Socket } from "effect/socket";
import { BrowserHost } from "effect/ui/html";
import { App } from "./app";

BrowserHost.mount(App, {}, document.querySelector("main")!).pipe(
  Layer.provide(Layer.merge(FetchHttpClient.layer, Socket.layerWebSocketConstructorGlobal)),
  Layer.launch,
  Effect.runFork,
);
