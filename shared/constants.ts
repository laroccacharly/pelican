import { Action } from "turnstile/shared";

export const prompt = "Draw a pelican on a bicycle in SVG.";
export const dailyLimit = 5;
export const pageSize = 24;
// Newest first, as the gallery opens.
export const defaultSorting = { sort: "created", order: "desc" } as const;
// The Turnstile action the widget is rendered with and the Worker requires.
export const turnstileAction = Action.make("generate");
