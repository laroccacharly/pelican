import type { Html } from "effect/ui/html";
import { Combobox, Dialog } from "effect/ui/kit";
import type { Evaluation } from "#shared/schema";
import { Message as M, type State } from "./messages";
type H = Html.H<typeof M.Type>;
const image = (row: Evaluation) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(row.svg ?? "");
export const time = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(ms);
const count = (value: number | null) => value?.toLocaleString() ?? "—";
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const money = (cost: number | null) =>
  cost === null
    ? "—"
    : "$" + cost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });

export const Picker = (h: H, m: typeof State.Type) => {
  const choices = new Map(m.models.map((model) => [model.value, model]));

  return Combobox(h, {
    props: {
      open: m.open,
      value: m.selected,
      inputValue: m.text,
      items: m.models,
      openOnInputClick: true,
      disabled: m.started !== null,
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
const picture = (h: H, row: Evaluation) =>
  h.img.attr("src", image(row)).attr("alt", `Pelican by ${row.name}`);
export const Card = (h: H, row: Evaluation, m: typeof State.Type) => {
  const pending = row.elapsed === null && !row.error;
  const progress = m.active.find((item) => item.id === row.id);
  const started = row.started ?? progress?.started;
  // Anchor elapsed time to the server clock, not the visitor's wall clock.
  const now = (m.gallery?.asOf ?? 0) + (m.now - m.checked);
  const elapsed = pending && started ? Math.max(0, now - started) : row.elapsed;
  const metric = (label: string, value: string) => h.div(h.dt(label), h.dd(value));
  return h.article
    .key(String(row.id))
    .children(
      row.svg
        ? h.button.class("art").on("click", M.Preview({ row })).children(picture(h, row))
        : h.div.class("art missing").children(row.error ?? "Drawing…"),
      h.h3(row.name),
      h.code(row.model),
      h.dl(
        metric("Cost", money(row.cost)),
        metric("Time", elapsed === null ? "—" : seconds(elapsed)),
        pending
          ? metric("Est. tokens", progress?.estimate ? count(progress.estimate) : "—")
          : metric("Thinking tokens", count(row.thinking)),
        pending ? undefined : metric("Output tokens", count(row.output)),
      ),
      h.time(time(row.created)),
    );
};
export const Preview = (h: H, m: typeof State.Type) =>
  Dialog(h, {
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
