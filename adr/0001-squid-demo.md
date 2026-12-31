# ADR 0001 — Run guided demos in the Squid web client

**Accepted · 2026-12-31 · agentsquid.ai**

## Context

Visitors should be able to try switching agents after a quota limit, comparing parallel replies and continuing work on a phone. They should recognize the same controls when they install Squid. The first preview reused two message renderers but recreated the surrounding interface. That left the website responsible for reproducing the composer, pin controls and mobile gestures as Squid evolved.

The preview runs on static GitHub Pages. It must work without a running Squid server, credentials, repository access or paid agent calls. Each journey must also support direct links, skipping steps and replay.

## Decision

Build a copy of the production chat client into the website and run it in sandboxed iframes. The website owns the guided scenarios and their timing. Squid owns the chat UI and native touch behavior. Keep the preview at [intro.html](../intro.html) while the existing homepage stays at `/`.

### Build and release

[The site builder](../scripts/build-site.mjs) packages selected files into `_site/demo/squid/`. It copies the app scripts and stylesheet unchanged, adapts the HTML for local assets and demo scripts, and omits dependencies for unrelated features such as terminals and charts. The generated client is a build artifact. Maintain demo code in this repository and client code in Squid.

[Pages](../.github/workflows/deploy-pages.yml) uses the supplied `squid_sha` when present and otherwise reads Squid's `main` branch through `SQUID_RAW_BASE`. Local builds can use `SQUID_REPO_ROOT`. A website build refreshes the copy. Running the demo does not fetch client code from a visitor's Squid installation. Squid releases require no extra packaging step.

### Playback and isolation

1. [Journeys](../demo/journeys.js) define complete snapshots. The [player](../demo/player.js) can jump directly to any step without replaying prior actions.
2. The player loads the same client URL at desktop or phone width (820 or 375 CSS pixels). During the mobile journey, two independent instances can show different topics and then receive the same conversation. On narrow screens visitors can switch between views.
3. [The offline adapter](../demo/offline.js) installs in-memory storage and mock HTTP and WebSocket responses before the app starts. The iframe sandbox allows scripts and omits same-origin privileges. Its content security policy blocks live API connections. Google Fonts can still load.
4. [The bridge](../demo/bridge.js) receives snapshots through `postMessage` and calls Squid's internal rendering and composer functions. It checks the parent window and origin. The player checks the sending frame and ignores actions from stale revisions. Guided actions advance the script.

The shared snapshot simulates synchronization. It does not establish a device connection or test server-side persistence. Use synthetic data only. Arbitrary prompts and unrestricted client navigation are outside the demo's scope.

## Alternatives considered

- **Maintain a separate chat UI.** Smaller initial download, but each new interaction requires a second implementation and can diverge from Squid.
- **Connect to a live Squid instance.** This would exercise real synchronization, but requires a backend, access controls and cleanup between visitors. Live agent output also makes replay unpredictable.

## Consequences and verification

The client download is larger and each iframe runs its own app. Changes to upstream HTML, startup requests or internal functions can break the preview even when the website source is unchanged. A successful static build alone cannot detect those failures.

Follow the [README browser check](../README.md#homepage-demo) after changes to the client or demo. [The test](../scripts/test-demo.cjs) exercises the three journeys at desktop and mobile widths, including touch navigation and the final reply on both screens. The Pages workflow does not currently run this check.

If upstream changes repeatedly break the bridge, consider a small supported adapter in Squid. If a release needs reproducible client assets, build against a specific Squid commit.
