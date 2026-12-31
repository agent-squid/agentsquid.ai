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
