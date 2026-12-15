# Pelican

A public gallery of LLM responses to “Draw a pelican on a bicycle in SVG.” Built with Effect UI, Cloudflare Workers, D1 and [turnstile](https://github.com/laroccacharly/turnstile).

## Requirements

- Bun, Node.js and Chromium (or `bunx playwright install chromium`).
- For live generations, an OpenRouter key in the effect-lib keyring or environment. Local development uses Turnstile test keys but **real OpenRouter credits**.
- For deployment, a Cloudflare token with Workers, D1, Turnstile and DNS access on the app's zone, such as ccf's `worker` token. Alchemy creates the Turnstile widget. See `.env.example`.

## Installation

```sh
bun install
bun run test  # isolated Alchemy Dev stack with a fake OpenRouter and a fake Turnstile
bun dev       # http://localhost:3147
bun run deploy login  # once: the token, account, state passphrase, OpenRouter key and PELICAN_URL
bun run deploy
```
