import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, ConfigProvider, Effect, Option } from "effect";
import { encryptedState } from "effect-lib/alchemy";
import { bunKeyring } from "effect-lib/credentials";
import Worker from "./worker";
import { Database } from "./worker/app";

const credentials = ConfigProvider.layerAdd(
  Effect.gen(function* () {
    const key = yield* Config.option(Config.Redacted("OPENROUTER_API_KEY"));
    if (Option.isSome(key)) return ConfigProvider.fromUnknown({});
    const stored = yield* bunKeyring().get("OPENROUTER_API_KEY").pipe(Effect.orDie);
    return ConfigProvider.fromUnknown({ OPENROUTER_API_KEY: Option.getOrUndefined(stored) });
  }),
);

export default Alchemy.Stack(
  "pelican",
  { providers: Cloudflare.providers(), state: encryptedState },
  Effect.gen(function* () {
    const database = yield* Database;
    const worker = yield* Worker;
    return { database: database.databaseName, url: worker.url };
  }).pipe(Effect.provide(credentials)),
);
