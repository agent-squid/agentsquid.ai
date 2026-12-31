// The iframe has an opaque origin. Keep even direct visits ephemeral.
(() => {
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
  const health = { ok: true, status: 'ok', backends: {}, providers: {}, harnesses: agents.map(({ name }) => ({ id: name, label: name, installed: true })) };
  const fixtures = {
    '/health': health, '/config/agents': agents, '/queue': [], '/processes': [],
    '/topics': ['checkout', 'release'], '/history': { items: [], has_more: false },
    '/history/prompts': { prompts: [], routes: [] }
  };
  window.fetch = async request => {
    const { pathname } = new URL(request.url || request, location.href);
    return Response.json(fixtures[pathname] ?? {});
  };
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    constructor() {
      super();
      queueMicrotask(() => {
        this.readyState = 1;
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
    close() { this.readyState = 3; }
  };
})();
