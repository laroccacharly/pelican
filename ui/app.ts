import { Clock, Layer, Stream } from "effect";
import { Component, Mount, Subscription } from "effect/ui";
import { Html } from "effect/ui/html";
import { Picker, Card, Preview, time, seconds } from "./views";
import { TurnstileWidget, WidgetEvent } from "turnstile/ui";
import { dailyLimit, prompt, turnstileAction } from "#shared/constants";
import { LoadGallery, LoadModels, updates } from "./api";
import { Message as M, State } from "./messages";

const widgetMessage = WidgetEvent.$match({
  Solved: ({ token }) => M.Verified({ token }),
  Expired: () => M.TokenExpired(),
  Failed: () => M.VerificationFailed(),
});

type Gallery = NonNullable<typeof State.Type.gallery>;
const mergeGallery = (previous: Gallery | null, gallery: Gallery, append: boolean) => {
  if (!previous) return gallery;
  if (append) return { ...gallery, rows: [...previous.rows, ...gallery.rows] };
  const oldest = gallery.rows.at(-1)?.id ?? 0;
  const older = previous.rows.filter((row) => row.id < oldest);
  return older.length ? { ...gallery, rows: [...gallery.rows, ...older], more: previous.more } : gallery;
};

// Cross a reconciliation boundary once, even when the previous GET failed.
const due = (m: typeof State.Type, now: number) => {
  const interval = m.connected ? 30_000 : 5_000;
  const period = (time: number) => Math.floor((time - m.checked) / interval);
  return period(now) > period(m.now);
};

const ticks = Stream.tick("1 second").pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => M.Tick({ now })),
);
export const App = Html.component({ name: "Pelican", model: State, message: M })
  .make({
    init: ($) =>
      $.set({
        active: [],
        connected: false,
        loading: true,
        dirty: false,
        checked: 0,
        models: [],
        modelsFailed: false,
        gallery: null,
        open: false,
        text: "",
        selected: null,
        token: null,
        verificationFailed: false,
        preview: null,
        error: "",
        started: null,
        now: 0,
      })
        .run(LoadGallery.make({}))
        .run(LoadModels.make({})),
    subscriptions: () => [Subscription.make("clock", ticks), Subscription.make("updates", updates)],
    update: {
      Snapshot: ($, { snapshot }) => {
        const refresh = snapshot.refresh || !$.model.connected;
        const live = { active: snapshot.active, connected: true };
        if (!refresh) return $.evolve(live);
        // Never race a submission or pagination with a background refresh.
        if ($.model.loading) return $.evolve({ ...live, dirty: true });
        return $.evolve({ ...live, loading: true, dirty: false }).run(LoadGallery.make({}));
      },
      Disconnected: ($) => $.evolve({ connected: false }),
      Tick: ($, { now }) => {
        const gallery = $.model.gallery;
        if ($.model.started !== null) return $.evolve({ now, started: $.model.started || now });
        const pending = gallery?.rows.some((row) => row.elapsed === null && !row.error);
        const reconcile = (pending || !$.model.connected) && due($.model, now);
        const quotaReset = gallery?.remaining === 0 && gallery.next !== null &&
          now >= gallery.next && $.model.now < gallery.next;
        if (!$.model.loading && ($.model.dirty || reconcile || quotaReset))
          return $.evolve({ now, loading: true, dirty: false }).run(LoadGallery.make({}));
        return pending || $.model.now === 0 ? $.evolve({ now }) : $.model;
      },
      LoadedModels: ($, { models }) => $.evolve({ models, modelsFailed: false }),
      ModelsFailed: ($) => $.evolve({ modelsFailed: true }),
      LoadedGallery: ($, { gallery, append, received }) =>
        $.evolve({
          loading: false,
          now: received,
          checked: received,
          gallery: mergeGallery($.model.gallery, gallery, append),
          // The widget is gone once the window is full, and its token with it.
          token: gallery.remaining === 0 ? null : $.model.token,
          started: null,
          error: "",
        }),
      Failed: ($, { message }) => $.evolve({ error: message, started: null, loading: false }),
      Reload: ($) => $.evolve({ error: "", loading: true }).run(LoadGallery.make({})).run(LoadModels.make({})),
      More: ($) => $.evolve({ loading: true }).run(LoadGallery.make({ before: $.model.gallery?.rows.at(-1)?.id })),
      Opened: ($) => $.evolve({ open: true }),
      Closed: ($) => $.evolve({ open: false }),
      Typed: ($, { text }) =>
        $.evolve({
          text,
          selected:
            $.model.models.find((item) => item.value === $.model.selected)?.label === text
              ? $.model.selected
              : null,
        }),
      Picked: ($, { value }) =>
        $.evolve({
          selected: value,
          text: $.model.models.find((item) => item.value === value)?.label ?? "",
        }),
      Verified: ($, { token }) => $.evolve({ token, verificationFailed: false }),
      TokenExpired: ($) => $.evolve({ token: null }),
      VerificationFailed: ($) => $.evolve({ token: null, verificationFailed: true }),
      RetriedVerification: ($) => $.evolve({ verificationFailed: false }),
      Generated: ($) =>
        !$.model.selected || $.model.token === null
          ? $.model
          : $.evolve({ started: 0, loading: true, error: "", token: null }).run(
              LoadGallery.make({ submission: { model: $.model.selected, token: $.model.token } }),
            ),
      Preview: ($, { row }) => $.evolve({ preview: row }),
    },
    view: (h, m) => {
      const gallery = m.gallery;
      const busy = m.loading;
      const pending = m.started !== null;
      const full = gallery?.remaining === 0;
      return h.div.class("page").children(
        h.header(
          h.h1("Pelican"),
          h.p(prompt),
          h.div.class("controls").children(
            Picker(h, m),
            h.button
              .class("generate")
              .disabled(!m.selected || m.token === null || busy || full)
              .on("click", M.Generated())
              .children(pending ? "Drawing…" : "Generate"),
          ),
          gallery && !pending && !full && !m.verificationFailed
            ? h.div
                .class("widget")
                .onMount(
                  TurnstileWidget({
                    sitekey: gallery.siteKey,
                    action: turnstileAction,
                    theme: "light",
                  }).pipe(Mount.map(widgetMessage)),
                )
            : undefined,
          m.verificationFailed
            ? h.p
                .attr("role", "alert")
                .children(
                  "Verification failed. ",
                  h.button.on("click", M.RetriedVerification()).children("Retry verification"),
                )
            : undefined,
          gallery &&
            h.small
              .class("quota")
              .children(
                full
                  ? `Daily limit reached. Next generation: ${time(gallery.next ?? 0)}`
                  : `${gallery.remaining} of ${dailyLimit} generations left for everyone in the rolling 24-hour window`,
              ),
          m.modelsFailed || m.error
            ? h.p
                .attr("role", "alert")
                .children(
                  m.error || "Could not load OpenRouter models. ",
                  h.button.disabled(busy).on("click", M.Reload()).children("Refresh"),
                )
            : undefined,
        ),
        h.section(
          h.div
            .class("heading")
            .children(
              h.h2("Gallery"),
              h.span(
                gallery
                  ? `${gallery.total} ${gallery.total === 1 ? "generation" : "generations"}`
                  : "Loading…",
              ),
            ),
          h.div.class("grid").children(
            pending
              ? h.article(
                  h.div
                    .class("art missing")
                    .children("Drawing… ", seconds(m.started ? m.now - m.started : 0)),
                  h.h3(m.text),
                )
              : undefined,
            gallery?.rows.map((row) => Card(h, row, m)),
          ),
          gallery?.total === 0 && !pending
            ? h.p.class("empty").children("Choose a model to draw the first pelican.")
            : undefined,
          gallery?.more
            ? h.button
                .class("more")
                .disabled(busy)
                .on("click", M.More())
                .children("Load older generations")
            : undefined,
        ),
        Preview(h, m),
      );
    },
  })
  .pipe(Component.provide(Layer.merge(LoadGallery.layer, LoadModels.layer)));
