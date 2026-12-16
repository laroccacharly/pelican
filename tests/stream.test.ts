import { expect, test } from "bun:test";
import { Effect, Stream } from "effect";
import { completion } from "../worker/openrouter";
import { extract } from "../worker/svg";
import { catalog } from "../worker/catalog";
import { parameters } from "../worker/provider";

const decode = (...events: string[]) => {
  const bytes = new TextEncoder().encode(events.map((data) => `data: ${data}\n\n`).join(""));
  return Effect.runPromise(completion(Stream.make(bytes.slice(0, 13), bytes.slice(13))));
};

test("OpenRouter sends usage separately from content and reasoning", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>🐦</text></svg>';
  const content = "Here it is:\n```svg\n" + svg + "\n```";
  const result = await decode(
    JSON.stringify({ choices: [{ delta: { reasoning: "hidden", content: null } }] }),
    JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] }),
    JSON.stringify({
      choices: [],
      usage: {
        completion_tokens: 11795,
        completion_tokens_details: { reasoning_tokens: 7438 },
        cost: 0.0294905,
      },
    }),
    "[DONE]",
  );
  expect(result).toEqual({
    text: content,
    thinking: 7438,
    output: 4357,
    cost: 0.0294905,
    error: null,
  });
  expect(extract(result.text)).toBe(svg);
  expect(extract('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>')).toBeNull();
});

test("free and unknown metrics stay distinct, interrupted streams fail", async () => {
  const data = JSON.stringify({ usage: { cost: 0, completion_tokens: 512 } });
  expect(await decode(data, "[DONE]")).toMatchObject({
    thinking: null,
    cost: 0,
    output: 512,
    error: null,
  });
  expect((await decode(data)).error).toBeTruthy();
});

test("catalog offers only text models, newest first, and caps output", () => {
  const entry = {
    id: "old",
    name: "Old",
    created: 1,
    context_length: 32768,
    top_provider: { max_completion_tokens: 4096 },
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    supported_parameters: [],
    pricing: { prompt: "0", completion: "0" },
  };
  const models = catalog({
    data: [
      entry,
      { ...entry, id: "image", architecture: { input_modalities: ["text"], output_modalities: ["image"] } },
      { ...entry, id: "music", architecture: { input_modalities: ["text", "audio"], output_modalities: ["text", "audio"] } },
      { ...entry, id: "toolcall", supported_parameters: ["tools", "tool_choice"] },
      { ...entry, id: "drawing", architecture: { input_modalities: ["text"], output_modalities: ["image", "text"] } },
      { ...entry, id: "new", created: 2, supported_parameters: ["reasoning"] },
    ],
  });
  expect(models.map((m) => m.value)).toEqual(["new", "old"]);
  expect(parameters(models[0])).toMatchObject({ reasoning: { effort: "high" }, max_tokens: 4096 });
  expect(parameters(models[1]).reasoning).toBeUndefined();
});
