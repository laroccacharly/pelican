// `bun run admin <command>`: the Worker's admin API, with PELICAN_URL and PELICAN_ADMIN_API_KEY from the env, the
// vault or the OS keyring, where `bun run deploy login` stores them.

import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { FetchHttpClient } from "effect/http";
import { adminRequest } from "./client";
import { AdminSettings } from "./settings";

const print = (body: unknown) => Console.log(JSON.stringify(body, null, 2));
const id = Argument.Int("id").pipe(Argument.withDescription("The evaluation's ID, as `list` shows it"));

const list = Command.make(
  "list",
  { page: Flag.Int("page").pipe(Flag.withDefault(1), Flag.withDescription("The page, newest first")) },
  ({ page }) => adminRequest("GET", `evals?page=${page}`).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Lists every evaluation, with its state and whether it uses today's quota"));

const refund = Command.make("refund", { id }, ({ id }) =>
  adminRequest("POST", `evals/${id}/refund`).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Gives a finished evaluation's slot back to the daily quota"));

const remove = Command.make("delete", { id }, ({ id }) =>
  adminRequest("DELETE", `evals/${id}`).pipe(Effect.flatMap(print)),
).pipe(Command.withDescription("Deletes a finished evaluation from the gallery"));

const reset = Command.make("reset", {}, () => adminRequest("POST", "quota/reset").pipe(Effect.flatMap(print))).pipe(
  Command.withDescription("Refunds every finished evaluation in the current 24-hour window"),
);

const admin = Command.make("admin").pipe(Command.withSubcommands([list, refund, remove, reset]));

Command.run(admin, { version: "0.1.0" }).pipe(
  Effect.provide([AdminSettings.layer, FetchHttpClient.layer, BunServices.layer]),
  BunRuntime.runMain,
);
