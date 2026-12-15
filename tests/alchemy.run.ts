import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as State from "alchemy/State";
import { Effect } from "effect";
import TestWorker from "./worker";

export default Alchemy.Stack(
  "pelican-test",
  { providers: Cloudflare.providers(), state: State.localState() },
  Effect.gen(function* () {
    return { url: (yield* TestWorker).url };
  }),
);
