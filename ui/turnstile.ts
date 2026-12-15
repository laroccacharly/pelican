import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import { turnstileAction } from "#shared/constants";
import { turnstileScript } from "./constants";
import { Message } from "./messages";

// The part of Turnstile's explicit-render API the widget uses.
interface RenderOptions {
  readonly sitekey: string;
  readonly action: string;
  readonly theme: "light";
  readonly callback: (token: string) => void;
  readonly "expired-callback": () => void;
  readonly "timeout-callback": () => void;
  readonly "error-callback": () => void;
}

interface TurnstileApi {
  readonly render: (element: HTMLElement, options: RenderOptions) => string;
  readonly remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

type WidgetMessage = typeof Message.Type;

// Shared by every widget, so the script loads once. A failed load is forgotten, so a retry loads it again.
let loading: Promise<TurnstileApi> | undefined;

const insertScript = () =>
  new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      script.remove();
      loading = undefined;
      reject(new Error("Turnstile did not load"));
    };
    script.src = turnstileScript;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.append(script);
  });

const loadTurnstile = Effect.tryPromise(() => (loading ??= insertScript()));

// Rendered only after the script loads, and removed with the mount, so an unmounted widget never runs.
const renderWidget = (turnstile: TurnstileApi, element: HTMLElement, sitekey: string) =>
  Stream.callback<WidgetMessage>((queue) => {
    const send = (message: WidgetMessage) => Queue.offerUnsafe(queue, message);
    const lost = () => send(Message.TokenExpired());
    return Effect.acquireRelease(
      Effect.sync(() =>
        turnstile.render(element, {
          sitekey,
          action: turnstileAction,
          theme: "light",
          callback: (token) => send(Message.Verified({ token })),
          "expired-callback": lost,
          "timeout-callback": lost,
          "error-callback": () => send(Message.VerificationFailed()),
        }),
      ),
      (widgetId) => Effect.sync(() => turnstile.remove(widgetId)),
    );
  });

export const TurnstileWidget = Mount.makeStream(
  "TurnstileWidget",
  { args: { sitekey: Schema.String } },
  (element: HTMLElement, { sitekey }) =>
    Stream.fromEffect(loadTurnstile).pipe(
      Stream.flatMap((turnstile) => renderWidget(turnstile, element, sitekey)),
      Stream.catch(() => Stream.succeed(Message.VerificationFailed())),
    ),
);
