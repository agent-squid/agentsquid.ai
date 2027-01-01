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
    '/topics': [{ name: 'checkout', agent: 'claude' }, { name: 'release', agent: 'codex' }], '/history': { items: [], has_more: false },
    '/history/prompts': { prompts: [], routes: [] }
  };
  const exploring = new URL(document.baseURI).searchParams.has('explore');
  if (exploring) localStorage.setItem('squid_sticky_chip', JSON.stringify({ topic: 'checkout', agent: 'claude' }));
  const samples = [
    ['checkout', 'claude', 'Trace the duplicate charge.', 'The retry creates a second payment key. Reuse the original key.'],
    ['checkout', 'codex', 'Test the retry fix.', 'All 24 checkout tests passed. Two requests produced one charge.'],
    ['release', 'codex', 'Build the release candidate.', 'Build passed. Ready to deploy.']
  ];
  const history = samples.map(([topic, agent, prompt, content], index) => ({
    id: index + 1, topic, agent, backend: agent, prompt, content, status: 'done',
    timestamp: new Date(Date.now() - (samples.length - index) * 60000).toISOString()
  })).reverse();
  fixtures['/prompts/recent'] = {
    // Squid also resolves route providers from recent prompt metadata during startup.
    agents: Object.fromEntries(agents.map(agent => [agent.name, agent])),
    items: history.map(item => item.prompt),
    routes: history.map(({ topic, agent, prompt, timestamp }) => ({
      route: '#' + topic + '@' + agent, prompt, created_at: timestamp
    }))
  };
  // Supply offline readings through the same endpoints as the Squid client.
  window.setDemoUsage = (usage = { claude: 95, codex: 20 }) => {
    for (const { provider, name } of agents) {
      const percent = usage[name];
      providers[provider].gauge = { type: name };
      fixtures['/quota/provider/' + provider] = {
        status: 'ok', raw: percent, used_percent: percent,
        seven_day: { used_percent: name === 'claude' ? 82 : 34 }
      };
    }
    return { agents, providers, readings: agents.map(({ provider }) => ({
      provider, data: fixtures['/quota/provider/' + provider]
    })) };
  };
  window.setDemoUsage();
  window.fetch = async (request, options) => {
    const { pathname, searchParams } = new URL(request.url || request, document.baseURI);
    if (exploring && pathname === '/history') {
      const items = history.filter(item => ['topic', 'agent'].every(key =>
        !searchParams.get(key) || item[key] === searchParams.get(key)));
      return Response.json({ items, has_more: false });
    }
    if (exploring && (options?.method || request.method || 'GET') !== 'GET') {
      return Response.json({ detail: 'Unavailable in the offline demo' }, { status: 403 });
    }
    if (pathname === '/health') {
      for (const { provider, name } of agents) providers[provider].color = AGENT_THEME_COLORS[name];
    }
    return Response.json(fixtures[pathname] ?? {});
  };
  // Tours can open midway through a conversation. Reconcile the visible
  // replies against that frame instead of treating them as deleted on connect.
  let guidedHistory = [];
  window.setDemoHistory = items => { guidedHistory = items; };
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
      else if (frame.type === 'history.check') {
        const { ids, bookmarked, marked_bad } = frame.payload;
        const records = exploring ? history : guidedHistory;
        const items = bookmarked || marked_bad ? [] : records.filter(item => ids.includes(item.id));
        this.emit('command.result', { ok: true, items }, frame.request_id);
      }
      else if (frame.request_id) this.emit('command.result',
        frame.type === 'health.check' ? health : { ok: true, items: [] }, frame.request_id);
    }
    close() { this.readyState = WebSocket.CLOSED; }
  };
})();
