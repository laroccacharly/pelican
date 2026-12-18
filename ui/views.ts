import type { Html } from "effect/ui/html";
import { Schema } from "effect";
import { Combobox, Dialog, Select, Toggle } from "effect/ui/kit";
import { SortKey, type Evaluation, type Progress } from "#shared/schema";
import { Message as M, type State } from "./messages";
type H = Html.H<typeof M.Type>;
const image = (row: Evaluation) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(row.svg ?? "");
export const time = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(ms);
export const day = (ms: number) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(ms);
const count = (value: number | null) => value?.toLocaleString() ?? "—";
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const money = (cost: number | null) =>
  cost === null
    ? "—"
    : "$" + cost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });

export const Picker = (h: H, m: typeof State.Type) => {
  const choices = new Map(m.models.map((model) => [model.value, model]));

  return Combobox(h, {
    key: "model",
    props: {
      open: m.open,
      value: m.selected,
      inputValue: m.text,
      items: m.models,
      openOnInputClick: true,
      disabled: m.submitting,
    },
    onEmit: {
      RequestedOpen: () => M.Opened(),
      RequestedClose: () => M.Closed(),
      Picked: ({ value }) => M.Picked({ value: typeof value === "string" ? value : null }),
      RequestedInputValue: ({ inputValue }) => M.Typed({ text: inputValue }),
      Highlighted: () => undefined,
      Settled: () => undefined,
    },
    view: (box) =>
      h.div.class("picker").children(
        box
          .inputGroup(h.div.class("input"))
          .children(
            box.input(
              h.input.attr("aria-label", "Model").attr("placeholder", "Search or select a model"),
            ),
            box.clear({ element: h.button.attr("aria-label", "Clear model") })?.children("×"),
            box.trigger(h.button.attr("aria-label", "Show models")).children("⌄"),
          ),
        box.positioner(h.div.class("positioner")).children(
          box.popup(h.div.class("popup")).children(
            box.empty(h.div).children(m.models.length ? "No matching models" : "Loading models…"),
            box.list(h.div).children(
              box.items.map(({ label, value }) => {
                const model = choices.get(value);
                return box
                  .item({ element: h.div, value })
                  .children(
                    label,
                    h.small(model?.pricing, model?.reasoning ? " · High reasoning" : ""),
                  );
              }),
            ),
          ),
        ),
      ),
  });
};
export const picture = (h: H, row: Evaluation) =>
  h.img.attr("src", image(row)).attr("alt", `Pelican by ${row.name}`);
const metric = (h: H, label: string, value: string) => h.div(h.dt(label), h.dd(value));

// What a card shows under its drawing, also under each drawing in the compare dialog.
export const Details = (h: H, row: Evaluation) => [
  h.h3(row.name),
  h.code(row.model),
  h.dl(
    metric(h, "Cost", money(row.cost)),
    metric(h, "Time", row.elapsed === null ? "—" : seconds(row.elapsed)),
    metric(h, "Thinking tokens", count(row.thinking)),
    metric(h, "Output tokens", count(row.output)),
    metric(h, "Released", row.released === null ? "—" : day(row.released)),
  ),
  h.time(time(row.created)),
];

export const Card = (h: H, row: Evaluation) =>
  h.article
    .key(String(row.id))
    .children(
      row.svg
        ? h.button.class("art").on("click", M.Preview({ row })).children(picture(h, row))
        : h.div.class("art missing").children(row.error),
      Details(h, row),
    );

const Drawing = (h: H, progress: Progress, m: typeof State.Type) =>
  h.article
    .key(String(progress.id))
    .children(
      h.div.class("art missing").children("Drawing…"),
      h.h3(progress.name),
      h.code(progress.model),
      h.dl(
        metric(h, "Time", seconds(Math.max(0, m.now + m.skew - progress.started))),
        metric(h, "Est. tokens", progress.estimate ? count(progress.estimate) : "—"),
      ),
    );

// The generations still drawing, live from the WebSocket.
export const Current = (h: H, m: typeof State.Type) =>
  m.active.length
    ? h.section.class("current").attr("aria-label", "Drawing now").children(
        m.active.map((progress) => Drawing(h, progress, m)),
      )
    : undefined;

export const Pager = (h: H, m: typeof State.Type) => {
  const pages = m.gallery?.pages ?? 1;
  if (pages <= 1) return undefined;
  return h.div.class("pager").children(
    h.button.attr("aria-label", "Previous page").disabled(m.page <= 1).on("click", M.Paged({ page: m.page - 1 })).children("‹"),
    h.span(`Page ${m.page} of ${pages}`),
    h.button.attr("aria-label", "Next page").disabled(m.page >= pages).on("click", M.Paged({ page: m.page + 1 })).children("›"),
  );
};

// Labelled like the card metrics they sort by.
const sortChoices: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: "created", label: "Created" },
  { value: "released", label: "Released" },
  { value: "cost", label: "Cost" },
  { value: "elapsed", label: "Time" },
  { value: "thinking", label: "Thinking tokens" },
  { value: "output", label: "Output tokens" },
];
const isSortKey = Schema.is(SortKey);

const SortSelect = (h: H, m: typeof State.Type) =>
  Select(h, {
    props: { open: m.sortOpen, value: m.sorting.sort, items: sortChoices, alignItemWithTrigger: false },
    onEmit: {
      RequestedOpen: () => M.SortOpened(),
      RequestedClose: () => M.SortClosed(),
      Picked: ({ value }) => (isSortKey(value) ? M.Sorted({ sort: value }) : undefined),
      Settled: () => undefined,
    },
    view: (select) =>
      h.div.class("sort").children(
        select.label(h.div).children("Sort by"),
        select.trigger(h.button).children(select.value(h.span), select.icon(h.span).children("⌄")),
        select.positioner(h.div.class("positioner")).children(
          select.popup(h.div.class("popup")).children(
            sortChoices.map(({ label, value }) =>
              select.item({ element: h.div, value }).children(select.itemText(h.div).children(label)),
            ),
          ),
        ),
      ),
  });

const OrderToggle = (h: H, m: typeof State.Type) =>
  Toggle(h, {
    props: { pressed: m.sorting.order === "asc" },
    onToggle: ({ pressed }) => M.Reordered({ order: pressed ? "asc" : "desc" }),
  })
    .class("order")
    .attr("aria-label", "Ascending")
    .attr("title", m.sorting.order === "asc" ? "Smallest first" : "Largest first")
    .children(m.sorting.order === "asc" ? "↑" : "↓");

export const Sorter = (h: H, m: typeof State.Type) =>
  h.div.class("sorter").children(SortSelect(h, m), OrderToggle(h, m));

export const Preview = (h: H, m: typeof State.Type) =>
  Dialog(h, {
    key: "preview",
    props: { open: !!m.preview },
    onEmit: {
      RequestedClose: () => M.Preview({ row: null }),
      RequestedOpen: () => undefined,
      Settled: () => undefined,
    },
    view: (d) =>
      h.div(
        d
          .portal(h.div)
          ?.children(
            d
              .viewport(h.div.class("viewport"))
              .children(
                d
                  .popup(h.div.class("preview").attr("aria-label", "Enlarged pelican"))
                  .children(
                    m.preview && picture(h, m.preview),
                    d.close(h.button.attr("aria-label", "Close")).children("×"),
                  ),
              ),
          ),
      ),
  });
