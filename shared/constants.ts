import { Action } from "turnstile/shared";

export const prompt = "Draw a pelican on a bicycle in SVG.";
export const dailyLimit = 5;
export const pageSize = 24;
// The Turnstile action the widget is rendered with and the Worker requires.
export const turnstileAction = Action.make("generate");
