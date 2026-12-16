// `bun run smoke` and `bun run smoke:manual`: finds the deployed app and Cloudflare's DNS answer for its host, then
// runs a Playwright project against it, so the browser reaches a just-deployed domain whatever the machine's
// resolver still caches.

import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";
import * as CloudflareDns from "effect-lib/cloudflare-dns";
import { FetchHttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { playwrightConfig, playwrightEnv, projects } from "./constants";
import { PlaywrightFailed } from "./errors";
import { SmokeSettings } from "./settings";

// Chromium's rule for reaching `hostname` at the address Cloudflare gave, or none to use the machine's resolver.
const hostRules = (hostname: string, address: Option.Option<string>) =>
  Option.match(address, { onNone: () => "", onSome: (ip) => `MAP ${hostname} ${ip}` });

const runPlaywright = Effect.fn("runPlaywright")(function* (project: (typeof projects)[number]) {
  const { url } = yield* SmokeSettings;
  const address = yield* CloudflareDns.lookup(url.hostname);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const playwright = ChildProcess.make("playwright", ["test", "-c", playwrightConfig, "--project", project], {
    env: { [playwrightEnv.url]: url.origin, [playwrightEnv.hostRules]: hostRules(url.hostname, address) },
    extendEnv: true,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const exitCode = yield* spawner
    .exitCode(playwright)
    .pipe(Effect.mapError((error) => new PlaywrightFailed({ message: `could not run playwright: ${error.message}` })));
  if (exitCode !== ChildProcessSpawner.ExitCode(0)) {
    return yield* new PlaywrightFailed({ message: `playwright exited with ${exitCode}` });
  }
});

const smoke = Command.make("smoke", { project: Argument.Literals("project", projects) }, ({ project }) =>
  runPlaywright(project),
);

Command.run(smoke, { version: "0.1.0" }).pipe(
  Effect.provide([SmokeSettings.layer, FetchHttpClient.layer, BunServices.layer]),
  BunRuntime.runMain,
);
