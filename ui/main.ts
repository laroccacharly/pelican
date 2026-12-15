import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { BrowserHost } from "effect/ui/html";
import { App } from "./app";

BrowserHost.mount(App, {}, document.querySelector("main")!).pipe(
  Layer.provide(FetchHttpClient.layer),
  Layer.launch,
  Effect.runFork,
);
