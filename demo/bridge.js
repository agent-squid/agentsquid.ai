// Loaded after Squid's classic scripts. Keep client-specific calls here.
(() => {
  if (parent === window) return;
  let frame, phone, revision;
  function notify(type) {
    parent.postMessage({ type, revision }, '*');
  }
  // The composer can wrap after the frame renders, shrinking the chat viewport.
  function followConversation() {
    messages.scrollTop = messages.scrollHeight;
    const pin = messages.querySelector('.msg-pin-btn[data-demo-target]');
    if (pin) {
      const offset = pin.getBoundingClientRect().top - messages.getBoundingClientRect().top;
      if (offset < 0) messages.scrollTop += offset - 8;
    }
  }
  const chatLayout = new ResizeObserver(followConversation);
  let typingTimer;
  function showDraft(text) {
    clearTimeout(typingTimer);
    const animate = text && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    let length = animate ? 1 : text.length;
    function type() {
      input.value = text.slice(0, length);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (length < text.length) {
        length++;
        typingTimer = setTimeout(type, 30);
      }
    }
    type();
  }
  function switchAgent(topic, draft) {
    expandTopicChip();
    typingTimer = setTimeout(() => {
      semanticRouteBackspace();
      let suffix = draft.agents[0].slice(0, 2);
      function typeAgent() {
        if (suffix) {
          input.value += suffix[0];
          suffix = suffix.slice(1);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          typingTimer = setTimeout(typeAgent, 240);
          return;
        }
        typingTimer = setTimeout(() => {
          const index = acItems.findIndex(item => item.insert === '#' + topic + '@' + draft.agents[0]);
          if (index >= 0) _acSelect(index);
          else setTopicChip(topic, draft.agents[0]);
          hideAutocomplete();
          typingTimer = setTimeout(() => showDraft(draft.text), 150);
        }, 850);
      }
      typingTimer = setTimeout(typeAgent, 400);
    }, 450);
  }
  function draw() {
    hideAutocomplete();
    const rows = phone && frame.phone || frame.messages;
    const topic = (phone && frame.phoneTopic) || frame.topic || 'checkout';
    const draft = (!frame.phone || phone) && frame.draft;
    const agents = draft?.agents || rows.at(-1)?.agents || [rows.at(-1)?.agent || 'codex'];
    _providerMetadata = window.setDemoUsage(frame.usage);
    for (const info of Object.values(_providerMetadata)) {
      if (info.gauge.type !== 'none') info.color = AGENT_THEME_COLORS[info.gauge.type];
    }
    if (frame.usage) {
      for (const provider of Object.keys(_providerMetadata)) void fetchQuotaForBackend(provider);
    }
    const routes = list => list.map(agent => ({ topic, agent }));
    routeTraversal = null;
    serverRouteEntries = ['release', 'checkout'].map((name, i) => ({
      route: '#' + name + '@codex', prompt: 'Run tests', time: Date.now() - i * 1000
    }));
    const switching = frame.switchFrom && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTopicChip(topic, switching ? frame.switchFrom : agents[0], false, 0, agents.length > 1 ? { broadcastAgents: routes(agents) } : {});
    showDraft(switching ? '' : draft?.text || '');
    if (switching) switchAgent(topic, draft);
    messages.replaceChildren();
    if (!rows.length) messages.append(bootBanner);
    setPinnedItems((frame.pins || []).map(row => ({
      id: rows.indexOf(row) + 1, topic, agent: row.agent, content: row.text, selectedTrees: [topic]
    })));
    let prompt = '';
    rows.forEach((row, i) => {
      if (row.agents) {
        prompt = row.text;
        messages.append(makeUserBubble(prompt, topic, row.agents[0], null, false, 0, 'human',
          row.agents.length > 1 ? routes(row.agents) : null));
        return;
      }
      const item = { id: i + 1, topic, agent: row.agent, backend: row.agent, prompt,
        content: row.text, status: row.state === 'limit' ? 'error' : 'done' };
      if (row.state === 'busy') {
        const bubble = makeWipBubble(item);
        bubble.querySelector('.thinking-live').textContent = row.text;
        messages.append(bubble);
      }
      else appendHistoryItem(item, messages);
    });
    updatePinCount();
    const pin = messages.querySelector('.msg-pin-btn[data-msg-id="' + (rows.indexOf(frame.pin) + 1) + '"]');
    const target = pin || (draft && frame.send && document.getElementById('send-btn'));
    document.querySelectorAll('[data-demo-target]').forEach(el => el.removeAttribute('data-demo-target'));
    if (target) {
      target.dataset.demoTarget = '';
      target.style.visibility = 'visible';
    }
    input.readOnly = true;
    chatLayout.disconnect();
    chatLayout.observe(messages);
    for (const row of messages.children) chatLayout.observe(row);
    followConversation();
    document.body.dataset.step = revision;
  }
  const style = document.createElement('style');
  style.textContent = '[data-demo-target]{opacity:1!important;outline:2px solid #77c6b3;outline-offset:2px}';
  document.head.append(style);
  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'squid-frame') return;
    ({ frame, phone, revision } = event.data);
    draw();
  });
  // Only guided actions can change the scene. Never submit a real turn.
  document.addEventListener('click', event => {
    event.preventDefault();
    const target = event.target.closest('[data-demo-target]');
    if (!target?.matches('.msg-pin-btn')) event.stopImmediatePropagation();
    if (target) notify('advance');
  }, true);
  let start;
  inputArea.addEventListener('pointerdown', event => {
    if (!phone || !frame.swipe) return;
    notify('pause');
    start = event;
    inputArea.setPointerCapture(event.pointerId);
  });
  inputArea.addEventListener('pointerup', event => {
    if (!start || event.pointerType === 'touch') return;
    const dx = event.clientX - start.clientX;
    if (dx >= 48 && dx >= Math.abs(event.clientY - start.clientY) * 1.5) {
      traverseRouteHistory('previous', 'touch');
      if (stickyChip.topic === 'checkout') notify('advance');
    }
    start = null;
  });
  inputArea.addEventListener('touchend', () => {
    if (phone && frame.swipe && stickyChip.topic === 'checkout') notify('advance');
  });
  let bootBanner;
  Promise.all([bootBannerSettled, initialHistoryReady]).then(() => {
    bootBanner = messages.querySelector('.boot-banner') || document.createElement('div');
    notify('ready');
  });
})();
