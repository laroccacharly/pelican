import { DOMParser, onWarningStopParsing } from "@xmldom/xmldom";

export const extract = (text: string) => {
  const start = text.search(/<svg[\s>]/);
  const end = text.lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  const svg = text.slice(start, end + 6);
  try {
    const root = new DOMParser({ onError: onWarningStopParsing }).parseFromString(
      svg,
      "image/svg+xml",
    ).documentElement;
    return root?.tagName === "svg" && root.namespaceURI === "http://www.w3.org/2000/svg"
      ? svg
      : null;
  } catch {
    return null;
  }
};
