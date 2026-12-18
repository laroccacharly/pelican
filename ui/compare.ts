import type { Html } from "effect/ui/html";
import { Combobox, Dialog } from "effect/ui/kit";
import { Message as M, type Half, type Side, type State } from "./messages";
import { day, Details, picture } from "./views";
type H = Html.H<typeof M.Type>;
type Model = typeof State.Type;

export const emptyHalf: Half = { open: false, text: "", selected: null, row: null, failed: false };

export const withHalf = (m: Model, side: Side, change: Partial<Half>): Model => {
  const halves: [Half, Half] = [m.halves[0], m.halves[1]];
  halves[side] = { ...halves[side], ...change };
  return { ...m, halves };
};

const nameOf = (m: Model, id: number | null) => m.drawings.find((drawing) => drawing.id === id)?.name;

// Typing keeps the drawing shown, and the pick only while the text still names it.
export const typed = (m: Model, side: Side, text: string) => {
  const { selected } = m.halves[side];
  return withHalf(m, side, { text, selected: nameOf(m, selected) === text ? selected : null });
};

export const picked = (m: Model, side: Side, id: number | null) =>
  withHalf(m, side, {
    selected: id,
    text: nameOf(m, id) ?? "",
    row: m.halves[side].row?.id === id ? m.halves[side].row : null,
    failed: false,
  });

// A load that finishes after another pick is dropped.
export const loaded = (m: Model, side: Side, change: Partial<Half>, id: number) =>
  m.halves[side].selected === id ? withHalf(m, side, change) : m;

const sideNames = ["Left", "Right"] as const;

const Search = (h: H, m: Model, side: Side) => {
  const half = m.halves[side];
  const items = m.drawings.map((drawing) => ({ value: String(drawing.id), label: drawing.name }));
  const drawings = new Map(m.drawings.map((drawing) => [String(drawing.id), drawing]));
  const empty = m.drawingsFailed ? "Could not load drawings" : m.drawings.length ? "No matching drawings" : "Loading drawings…";
  return Combobox(h, {
    key: `half-${side}`,
    props: {
      open: half.open,
      value: half.selected === null ? null : String(half.selected),
      inputValue: half.text,
      items,
      openOnInputClick: true,
    },
    onEmit: {
      RequestedOpen: () => M.HalfOpened({ side }),
      RequestedClose: () => M.HalfClosed({ side }),
      Picked: ({ value }) => M.HalfPicked({ side, id: typeof value === "string" ? Number(value) : null }),
      RequestedInputValue: ({ inputValue }) => M.HalfTyped({ side, text: inputValue }),
      Highlighted: () => undefined,
      Settled: () => undefined,
    },
    view: (box) =>
      h.div.class("picker").children(
        box
          .inputGroup(h.div.class("input"))
          .children(
            box.input(
              h.input.attr("aria-label", `${sideNames[side]} drawing`).attr("placeholder", "Search a drawing"),
            ),
            box.clear({ element: h.button.attr("aria-label", `Clear ${sideNames[side].toLowerCase()} drawing`) })?.children("×"),
            box.trigger(h.button.attr("aria-label", `Show ${sideNames[side].toLowerCase()} drawings`)).children("⌄"),
          ),
        box.positioner(h.div.class("positioner")).children(
          box.popup(h.div.class("popup")).children(
            box.empty(h.div).children(empty),
            box.list(h.div).children(
              box.items.map(({ label, value }) => {
                const drawing = drawings.get(value);
                return box
                  .item({ element: h.div, value })
                  .children(label, h.small(drawing?.model, drawing ? ` · ${day(drawing.created)}` : ""));
              }),
            ),
          ),
        ),
      ),
  });
};

const Panel = (h: H, half: Half) => {
  if (half.row) return h.div.class("art").children(picture(h, half.row));
  if (half.failed) return h.div.class("art missing").children("Could not load this drawing.");
  return h.div.class("art missing").children(half.selected === null ? "Pick a drawing below." : "Loading…");
};

const Column = (h: H, m: Model, side: Side) => {
  const { row } = m.halves[side];
  return h.div.class("column").children(
    h.article(Panel(h, m.halves[side]), row && Details(h, row)),
    Search(h, m, side),
  );
};

export const Compare = (h: H, m: Model) =>
  Dialog(h, {
    key: "compare",
    props: { open: m.comparing },
    onEmit: {
      RequestedClose: () => M.CompareClosed(),
      RequestedOpen: () => undefined,
      Settled: () => undefined,
    },
    view: (d) =>
      h.div(
        d.portal(h.div)?.children(
          d.viewport(h.div.class("viewport")).children(
            d.popup(h.div.class("compare")).children(
              d.title(h.h2).children("Compare side by side"),
              h.div.class("columns").children(Column(h, m, 0), Column(h, m, 1)),
              d.close(h.button.class("close").attr("aria-label", "Close")).children("×"),
            ),
          ),
        ),
      ),
  });
