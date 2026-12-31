// Loaded after Squid's classic scripts. Keep client-specific calls here.
(() => {
  if (parent === window) return;
  let frame, phone, revision;
  function notify(type) {
    parent.postMessage({ type, revision }, '*');
  }
  const usage = document.createElement('div');
  usage.id = 'demo-usage';
  usage.setAttribute('role', 'group');
  usage.setAttribute('aria-label', 'Simulated usage');
  messages.before(usage);
  function drawUsage(active) {
    usage.hidden = !frame.usage;
    if (!frame.usage) return;
    usage.replaceChildren();
    for (const [agent, percent] of Object.entries(frame.usage)) {
      const gauge = document.createElement('div');
      const name = agent === 'claude' ? 'Claude' : 'Codex';
      gauge.textContent = name + ' ' + percent + '%';
      if (agent === active) gauge.setAttribute('aria-current', 'true');
      gauge.style.setProperty('--fill', percent + '%');
      gauge.style.setProperty('--tone', percent === 100 ? '#ff807b' : percent >= 90 ? '#ffc36b' : '#77c6b3');
      usage.append(gauge);
    }
  }
  function draw() {
    const rows = phone && frame.phone || frame.messages;
    const topic = (phone && frame.phoneTopic) || frame.topic || 'checkout';
    const draft = (!frame.phone || phone) && frame.draft;
    const agents = draft?.agents || rows.at(-1)?.agents || [rows.at(-1)?.agent || 'codex'];
    drawUsage(agents[0]);
    const routes = list => list.map(agent => ({ topic, agent }));
    routeTraversal = null;
    serverRouteEntries = ['release', 'checkout'].map((name, i) => ({
      route: '#' + name + '@codex', prompt: 'Run tests', time: Date.now() - i * 1000
    }));
    setTopicChip(topic, agents[0], false, 0, agents.length > 1 ? { broadcastAgents: routes(agents) } : {});
    input.value = draft?.text || '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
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
      if (row.state === 'busy') messages.append(makeWipBubble(item));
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
    messages.scrollTop = messages.scrollHeight;
    if (pin) pin.scrollIntoView({ block: 'nearest' });
    document.body.dataset.step = revision;
  }
  const style = document.createElement('style');
  style.textContent = '[data-demo-target]{opacity:1!important;outline:2px solid #77c6b3;outline-offset:2px}';
  style.textContent += `
    #demo-usage:not([hidden]) {display:flex; flex:none; gap:12px; padding:6px 12px; background:#171c21}
    #demo-usage > div {flex:1; padding:4px 8px; border:1px solid transparent; border-radius:6px;
      color:var(--tone); font:600 13px/1.3 system-ui; font-variant-numeric:tabular-nums}
    #demo-usage [aria-current] {border-color:var(--tone); background:#ffffff0d}
    #demo-usage > div::after {content:''; display:block; height:4px; margin-top:4px; border-radius:2px;
      background:linear-gradient(to right,var(--tone) var(--fill),#424b54 var(--fill))}
  `;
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
