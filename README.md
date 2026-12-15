# Pelican

A public gallery of LLM responses to “Draw a pelican on a bicycle in SVG.” Built with Effect UI, Cloudflare Workers and D1.

## Requirements

- Bun, Node.js and Chromium (or `bunx playwright install chromium`).
- For live generations, an OpenRouter key in the effect-lib keyring or environment. Local development uses Turnstile test keys but **real OpenRouter credits**.
- For deployment, Cloudflare access to `laroccadev.com` (Workers, D1 and Turnstile). Alchemy creates the Turnstile widget.

## Installation

```sh
bun install
bun run test  # isolated Alchemy Dev stack with fake services
bun dev       # http://localhost:3147
```
