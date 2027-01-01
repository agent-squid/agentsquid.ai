// The iframe has an opaque origin. Keep even direct visits ephemeral.
(() => {
  // The sandbox blocks access to the native service worker getter.
  Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => { throw new Error('Offline demo'); } } });
  for (const key of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    Object.defineProperty(window, key, { value: {
      getItem: k => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, String(v)),
      removeItem: k => values.delete(k),
      clear: () => values.clear(),
      key: n => [...values.keys()][n] ?? null,
      get length() { return values.size; }
    } });
  }
  const agents = ['claude', 'codex'].map(name => ({
    name, harness: name, backend: name, provider: name === 'claude' ? 'anthropic' : 'openai'
  }));
  const providers = Object.fromEntries(agents.map(({ provider }) =>
    [provider, { gauge_authed: true }]));
  const health = { ok: true, status: 'ok', backends: {}, providers, harnesses: agents.map(({ name }) => ({ id: name, label: name, installed: true })) };
  const fixtures = {
    '/health': health, '/config/agents': agents, '/queue': [], '/processes': [],
    '/topics/checkout/agents/history': [{ agent: 'claude' }],
    '/topics': ['checkout', 'release'], '/history': { items: [], has_more: false },
    '/history/prompts': { prompts: [], routes: [] }
  };
  // Supply offline readings through the same endpoints as the Squid client.
  window.setDemoUsage = usage => {
    for (const { provider, name } of agents) {
      const percent = usage?.[name];
      providers[provider].gauge = { type: percent == null ? 'none' : name };
      fixtures['/quota/provider/' + provider] = percent == null ? { status: 'none' }
        : { status: 'ok', raw: percent, used_percent: percent,
            seven_day: { used_percent: name === 'claude' ? 82 : 34 } };
    }
    return providers;
  };
  window.setDemoUsage();
  window.fetch = async request => {
    const { pathname } = new URL(request.url || request, location.href);
    return Response.json(fixtures[pathname] ?? {});
  };
  window.WebSocket = class extends EventTarget {
    // Squid compares socket?.readyState with CONNECTING before opening a socket.
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = WebSocket.CONNECTING;
    constructor() {
      super();
      queueMicrotask(() => {
        if (this.readyState !== WebSocket.CONNECTING) return;
        this.readyState = WebSocket.OPEN;
        this.onopen?.();
        this.emit('hello', { heartbeat_seconds: 3600 });
      });
    }
    emit(type, payload, request_id) {
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ v: 1, type, payload, request_id }) }));
    }
    send(raw) {
      const frame = JSON.parse(raw);
      if (frame.type === 'subscribe') this.emit('subscribed', {});
      else if (frame.request_id) this.emit('command.result',
        frame.type === 'health.check' ? health : { ok: true, items: [] }, frame.request_id);
    }
    close() { this.readyState = WebSocket.CLOSED; }
  };
})();
