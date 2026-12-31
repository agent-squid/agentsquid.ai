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

Build with `node scripts/build-site.mjs` and serve `_site/`. Open `/intro.html` for the interactive preview. The original homepage stays at `/`. Set `SQUID_REPO_ROOT` to a local Squid checkout to build offline. The build extracts Squid's prompt and broadcast tag renderers from `ui/app.js` into the generated `demo/client.js`. If upstream changes their signatures or dependencies, update `buildDemoClient` and run the browser check.

Each entry in `demo/journeys.js` is a sequence of complete frames. Add a matching `data-tour` button to `intro.html` and use the key as a URL fragment, such as `/intro.html#mobile`. A frame supplies messages, a hint and optional action, draft, pins or phone history. A synced frame renders the same messages on both devices. The player simulates agents locally and never contacts a Squid server.

Run `node scripts/test-demo.cjs` after building with Playwright on the Node module path. For a sibling Squid checkout with its e2e dependencies installed, use `NODE_PATH=../squid/tests/e2e/node_modules CHROME_CHANNEL=chrome node scripts/test-demo.cjs`.
