import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import { Message } from "./messages";

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
  }
}

export const TurnstileWidget = Mount.makeStream(
  "TurnstileWidget",
  { args: { sitekey: Schema.String } },
  (element: HTMLElement, { sitekey }) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.gen(function* () {
        const send = (message: typeof Message.Type) => Queue.offerUnsafe(queue, message);
        const failed = () => send(Message.VerificationFailed());
        let id: string | undefined;
        const render = () => {
          if (!window.turnstile) return failed();
          id = window.turnstile.render(element, {
            sitekey,
            action: "generate",
            appearance: "interaction-only",
            theme: "light",
            callback: (token: string) => send(Message.Verified({ token })),
            "expired-callback": () => send(Message.Verified({ token: "" })),
            "error-callback": failed,
          });
        };
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.onload = render;
        script.onerror = failed;
        if (window.turnstile) render();
        else document.head.append(script);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            script.remove();
            if (id) window.turnstile?.remove(id);
          }),
        );
      }),
    ),
);
