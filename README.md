# 🦑 AgentSquid: AgentSquid.AI
```
    🦑 AGENT
    ██████╗ ██████╗ ██╗   ██╗██╗██████╗
   ██╔════╝██╔═══██╗██║   ██║██║██╔══██╗uid
   ╚█████╗ ██║   ██║██║   ██║██║██║  ██║
    ╚═══██╗██║▄▄ ██║██║   ██║██║██║  ██║
   ██████╔╝╚██████╔╝╚██████╔╝██║██████╔╝
   ╚═════╝  ╚══▀▀═╝  ╚═════╝ ╚═╝╚═════╝
```

**The Squid Manifesto: EVERY. TOKEN. COUNTS!**
* COUNT every token, every prompt!
* UNIFY your subscriptions, free tiers, and local models into one workplace.
* SHARE context explicitly across models, topics, sessions; clear sessions without fear!
* PARALLELIZE your prompts, no more waiting!
* INVOKE other agents only when you need it; #code@agent>@review!

## Full Documentation

→ [github.com/agent-squid/squid](https://github.com/agent-squid/squid)

## Homepage demo

For the architecture and trade-offs, see [ADR 0001 — Run guided demos in the Squid web client](adr/0001-squid-demo.md).

Build with `node scripts/build-site.mjs` and serve `_site/`. Open `/intro.html` for the interactive preview. Each build fingerprints the complete demo into `/demo-<hash>/` so all client assets share one version. If the HTML itself is cached, open `/intro.html?v=<new-value>` to request a fresh copy. The original homepage stays at `/`. Set `SQUID_REPO_ROOT` to a local Squid checkout to build offline. The site build packages the Squid chat client in `_site/demo/squid/` with its original HTML layout, styles and app scripts. It skips dependencies for unrelated tools such as charts and terminals. Each sandboxed iframe uses in-memory storage and a mock HTTP/WebSocket transport from `demo/offline.js`. The iframe policy blocks live API connections. The site's font requests still use Google Fonts.

`demo/player.js` sends a complete frame via postMessage. `demo/bridge.js` applies it with Squid's own history, route, composer and pin functions. These are internal client APIs. Run the browser check when updating Squid. The preview supports guided actions only.

Each entry in `demo/journeys.js` is a sequence of complete frames. Add a matching `data-tour` button to `intro.html` and use the key as a URL fragment, such as `/intro.html#mobile`. A frame supplies messages, a hint and optional action, draft, pins or phone history. A synced frame renders the same messages on both devices. The player simulates agents locally and never contacts a Squid server.

Run `node scripts/test-demo.cjs` after building with Playwright on the Node module path. For a sibling Squid checkout with its e2e dependencies installed, use `NODE_PATH=../squid/tests/e2e/node_modules CHROME_CHANNEL=chrome node scripts/test-demo.cjs`.

### Live preview

With Node and Python 3 installed, run `SQUID_REPO_ROOT=../squid python3 scripts/preview.py` from this repository. Open [the guided demo](http://127.0.0.1:8080/intro.html) or [the offline client](http://127.0.0.1:8080/explore.html). Use `--port 8081` if needed. The preview watches site inputs and Squid's UI, builds in temporary storage and reloads open pages after a successful build. A reload resets in-memory state. A failed build leaves the last good preview running. Check the terminal for errors. Restart after editing the preview server itself.

### Adding a demo feature

Use `explore.html` for unguided interaction with the sandboxed client. This mode skips the tour bridge. Squid initializes the composer, loads history and renders quota from synthetic data. Only the seeded interactions are supported. Sending real prompts and persisting changes are unavailable.

Extend `demo/offline.js` at the HTTP or WebSocket boundary first. Use the same records for the initial response and subsequent reconciliation (for example, `/history` and `history.check`). Exercise the native control in `scripts/test-demo.cjs`. Add a journey when a feature benefits from guided steps. Keep client rendering, colors and interaction logic in Squid.
