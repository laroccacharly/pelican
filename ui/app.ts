import { Clock, Layer, Stream } from "effect";
import { Component, Mount, Subscription } from "effect/ui";
import { Html } from "effect/ui/html";
import { TurnstileWidget, WidgetEvent } from "turnstile/ui";
import { dailyLimit, defaultSorting, prompt, turnstileAction } from "#shared/constants";
import { LoadDrawing, LoadDrawings, LoadGallery, LoadModels, Submit, updates } from "./api";
import { Compare, emptyHalf, loaded, picked, typed, withHalf } from "./compare";
import type { Sorting } from "#shared/schema";
import { Message as M, State } from "./messages";
import { Card, Current, Pager, Picker, Preview, Sorter, time } from "./views";

const widgetMessage = WidgetEvent.$match({
  Solved: ({ token }) => M.Verified({ token }),
  Expired: () => M.TokenExpired(),
  Failed: () => M.VerificationFailed(),
});

// The rolling window just freed a slot, which no event announces.
const quotaFreed = (m: typeof State.Type, now: number) => {
  const next = m.gallery?.remaining === 0 ? m.gallery.next : null;
  return next !== null && now >= next && m.now < next;
};

const load = (m: typeof State.Type, page = m.page) => LoadGallery.make({ page, ...m.sorting });

// A new order starts back on the first page.
const resorted = (m: typeof State.Type, sorting: Partial<Sorting>) =>
  ({ ...m, sorting: { ...m.sorting, ...sorting }, sortOpen: false, page: 1 });

const ticks = Stream.tick("1 second").pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => M.Tick({ now })),
);

export const App = Html.component({ name: "Pelican", model: State, message: M })
  .make({
    init: ($) =>
      $.set({
        active: [],
        page: 1,
        sorting: defaultSorting,
        sortOpen: false,
        gallery: null,
        models: [],
        modelsFailed: false,
        open: false,
        text: "",
        selected: null,
        token: null,
        verificationFailed: false,
        submitting: false,
        preview: null,
        comparing: false,
        drawings: [],
        drawingsFailed: false,
        halves: [emptyHalf, emptyHalf],
        error: "",
        now: 0,
        skew: 0,
      })
        .run(LoadGallery.make({ page: 1, ...defaultSorting }))
        .run(LoadModels.make({})),
    subscriptions: () => [Subscription.make("clock", ticks), Subscription.make("updates", updates)],
    update: {
      Snapshot: ($, { snapshot }) => {
        const next = $.evolve({ active: snapshot.active });
        return snapshot.refresh ? next.run(load($.model)) : next;
      },
      Disconnected: ($) => $.evolve({ active: [] }),
      Tick: ($, { now }) => {
        const next = $.evolve({ now });
        return quotaFreed($.model, now) ? next.run(load($.model)) : next;
      },
      LoadedModels: ($, { models }) => $.evolve({ models, modelsFailed: false }),
      ModelsFailed: ($) => $.evolve({ modelsFailed: true }),
      LoadedGallery: ($, { gallery, received }) =>
        $.evolve({
          gallery,
          page: gallery.page,
          now: received,
          skew: gallery.asOf - received,
          // The widget is gone once the window is full, and its token with it.
          token: gallery.remaining === 0 ? null : $.model.token,
          error: "",
        }),
      Failed: ($, { message }) => $.evolve({ error: message, submitting: false }),
      Submitted: ($) => $.evolve({ submitting: false }).run(load($.model)),
      Paged: ($, { page }) => $.evolve({ page }).run(load($.model, page)),
      SortOpened: ($) => $.evolve({ sortOpen: true }),
      SortClosed: ($) => $.evolve({ sortOpen: false }),
      Sorted: ($, { sort }) => {
        const next = resorted($.model, { sort });
        return $.set(next).run(load(next));
      },
      Reordered: ($, { order }) => {
        const next = resorted($.model, { order });
        return $.set(next).run(load(next));
      },
      Reload: ($) => $.evolve({ error: "" }).run(load($.model)).run(LoadModels.make({})),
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
          : $.evolve({ submitting: true, error: "", token: null }).run(
              Submit.make({ model: $.model.selected, token: $.model.token }),
            ),
      Preview: ($, { row }) => $.evolve({ preview: row }),
      Compared: ($) => $.evolve({ comparing: true, drawingsFailed: false }).run(LoadDrawings.make({})),
      CompareClosed: ($) => $.evolve({ comparing: false }),
      LoadedDrawings: ($, { drawings }) => $.evolve({ drawings }),
      DrawingsFailed: ($) => $.evolve({ drawingsFailed: true }),
      HalfOpened: ($, { side }) => $.set(withHalf($.model, side, { open: true })),
      HalfClosed: ($, { side }) => $.set(withHalf($.model, side, { open: false })),
      HalfTyped: ($, { side, text }) => $.set(typed($.model, side, text)),
      HalfPicked: ($, { side, id }) => {
        const next = $.set(picked($.model, side, id));
        return id === null || $.model.halves[side].row?.id === id ? next : next.run(LoadDrawing.make({ side, id }));
      },
      LoadedDrawing: ($, { side, row }) => $.set(loaded($.model, side, { row }, row.id)),
      DrawingFailed: ($, { side, id }) => $.set(loaded($.model, side, { failed: true }, id)),
    },
    view: (h, m) => {
      const gallery = m.gallery;
      const full = gallery?.remaining === 0;
      return h.div.class("page").children(
        h.header(
          h.h1("Pelican"),
          h.p(prompt),
          h.div.class("controls").children(
            Picker(h, m),
            h.button
              .class("generate")
              .disabled(!m.selected || m.token === null || m.submitting || full)
              .on("click", M.Generated())
              .children(m.submitting ? "Drawing…" : "Generate"),
          ),
          gallery && !m.submitting && !full && !m.verificationFailed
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
                  h.button.on("click", M.Reload()).children("Refresh"),
                )
            : undefined,
        ),
        Current(h, m),
        h.section(
          h.div.class("heading").children(
            h.div.class("title").children(
              h.h2("Gallery"),
              h.span(
                gallery
                  ? `${gallery.total} ${gallery.total === 1 ? "generation" : "generations"}`
                  : "Loading…",
              ),
            ),
            h.div.class("tools").children(
              h.button.class("compare-open").on("click", M.Compared()).children("Compare"),
              Sorter(h, m),
              Pager(h, m),
            ),
          ),
          h.div.class("grid").children(gallery?.rows.map((row) => Card(h, row))),
          gallery?.total === 0 && m.active.length === 0
            ? h.p.class("empty").children("Choose a model to draw the first pelican.")
            : undefined,
        ),
        Preview(h, m),
        Compare(h, m),
      );
    },
  })
  .pipe(Component.provide(Layer.mergeAll(LoadGallery.layer, LoadModels.layer, LoadDrawings.layer, LoadDrawing.layer, Submit.layer)));
