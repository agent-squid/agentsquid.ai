// Loaded after Squid's classic scripts. Keep client-specific calls here.
(() => {
  if (parent === window || new URL(document.baseURI).searchParams.has('explore')) return;
  let frame, phone, revision;
  function notify(type) {
    parent.postMessage({ type, revision }, '*');
  }
  // The composer can wrap after the frame renders, shrinking the chat viewport.
  function followConversation() {
    const pin = messages.querySelector('.msg-pin-btn[data-demo-target]');
    let top = messages.scrollHeight - messages.clientHeight;
    if (pin) {
      const view = messages.getBoundingClientRect();
      const reply = pin.closest('.assistant').getBoundingClientRect();
      const button = pin.getBoundingClientRect();
      // Show the reply from its start, keeping the pin reachable on short screens.
      top = Math.min(top, messages.scrollTop + Math.max(reply.top - view.top - 8, button.bottom - view.bottom + 8));
    }
    const smooth = frame.recipients && frame.pin || frame.pins?.length > 1;
    messages.scrollTo({ top, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }
  const chatLayout = new ResizeObserver(() => {
    followConversation();
    alignFinger();
  });
  const routePopupHoldMs = 2200;
  let typingTimer;
  function showDraft(text) {
    clearTimeout(typingTimer);
    // Restoring an empty composer isn't a keystroke. Suggestions intercept swipes.
    if (!text) {
      input.value = '';
      handleComposerInput(hideAutocomplete);
      return;
    }
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  // On phones the native chip scrolls horizontally beside the composer tools.
  function revealRecipients() {
    if (topicChipEl.classList.contains('origin-broadcast')) {
      topicChipEl.scrollLeft = topicChipEl.scrollWidth;
    }
  }
  new ResizeObserver(revealRecipients).observe(topicChipEl);
  function addAgent(draft) {
    clearTimeout(typingTimer);
    input.value = draft.text;
    expandTopicChip();
    const suffix = ',@' + draft.agents[1];
    let index = 0;
    function type() {
      input.setRangeText(suffix[index++], input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (index < suffix.length) typingTimer = setTimeout(type, 220);
      else typingTimer = setTimeout(() => {
        _maybeCollapseExpandedSlug(true);
        revealRecipients();
        hideAutocomplete();
      }, routePopupHoldMs);
    }
    typingTimer = setTimeout(type, 500);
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
        }, routePopupHoldMs);
      }
      typingTimer = setTimeout(typeAgent, 400);
    }, 450);
  }
  // A guided frame is a complete snapshot, including the route and its meters.
  // Seed Squid's own renderer even if startup discovery hasn't populated its caches.
  function restoreQuota(usage, agent) {
    const { agents, providers, readings } = window.setDemoUsage(usage);
    for (const { name, provider } of agents) providers[provider].color = AGENT_THEME_COLORS[name];
    Object.assign(_providerMetadata, providers);
    mergeAgentCache(agents);
    for (const { provider, data } of readings) {
      renderQuotaLoaded(provider, {
        raw: data.raw, pct: data.used_percent, resetAt: null, title: '',
        sevenDay: { pct: data.seven_day.used_percent, resetAt: null }
      });
    }
    setVisibleQuotaBackend(agents.find(item => item.name === agent)?.provider);
  }
  function draw() {
    hideAutocomplete();
    const rows = phone && frame.phone || frame.messages;
    const topic = (phone && frame.phoneTopic) || frame.topic || 'checkout';
    const draft = (!frame.phone || phone) && frame.draft;
    const agents = frame.recipients || draft?.agents || rows.at(-1)?.agents || [rows.at(-1)?.agent || 'codex'];
    const routes = list => list.map(agent => ({ topic, agent }));
    routeTraversal = null;
    const adding = frame.addAgent && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const switching = frame.switchFrom && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    restoreQuota(frame.usage, switching ? frame.switchFrom : agents[0]);
    setTopicChip(topic, switching ? frame.switchFrom : agents[0], false, 0, !adding && agents.length > 1 ? { broadcastAgents: routes(agents) } : {});
    revealRecipients();
    if (adding) addAgent(draft);
    else if (frame.send && frame.pins?.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showDraft('');
      typingTimer = setTimeout(() => showDraft(draft.text), 650);
    } else showDraft(switching ? '' : draft?.text || '');
    if (switching) switchAgent(topic, draft);
    const previousScroll = messages.scrollTop;
    messages.replaceChildren();
    if (!rows.length) messages.append(bootBanner);
    setPinnedItems((frame.pins || []).map(row => ({
      id: rows.indexOf(row) + 1, topic, agent: row.agent, content: row.context
        ? row.text + '\n\nChanged files from this response:\n<changed_files>\n' +
          row.context[0].files.map(file => file.path).join('\n') + '\n</changed_files>'
        : row.text, selectedTrees: [topic]
    })));
    const completed = [];
    let prompt = '';
    rows.forEach((row, i) => {
      if (row.agents) {
        prompt = row.text;
        messages.append(makeUserBubble(prompt, topic, row.agents[0], null, false, 0, 'human',
          row.agents.length > 1 ? routes(row.agents) : null));
        return;
      }
      const item = { id: i + 1, topic, agent: row.agent, backend: row.agent, prompt,
        content: row.text, context: row.context, status: row.state === 'limit' ? 'error' : 'done' };
      if (row.state === 'busy') {
        const bubble = makeWipBubble(item);
        bubble.querySelector('.thinking-live').textContent = row.text;
        messages.append(bubble);
      }
      else {
        completed.push(item);
        appendHistoryItem(item, messages);
      }
    });
    window.setDemoHistory(completed);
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
    messages.scrollTop = previousScroll;
    followConversation();
    document.body.dataset.step = revision;
  }
  const style = document.createElement('style');
  style.textContent = `
    [data-demo-target] { opacity:1!important }
    .demo-finger {
      position:fixed; top:0; left:0; z-index:2147483647; pointer-events:none;
      width:40px; height:40px; margin:-20px; border-radius:50%;
      background:rgb(255 91 27 / 25%); opacity:0;
    }
    .demo-finger::after {
      content:''; position:absolute; inset:0; border-radius:inherit;
      border:2px solid #ff5b1b; opacity:0;
    }
    .demo-finger.tap::after { animation:demo-ripple 340ms ease-out }
    @keyframes demo-ripple {
      from { opacity:.75; transform:scale(.65) }
      to { opacity:0; transform:scale(1.45) }
    }`;
  document.head.append(style);
  const finger = document.createElement('div');
  finger.className = 'demo-finger';
  finger.setAttribute('aria-hidden', 'true');
  document.body.append(finger);
  let approachTimer, tapTimer, lastPin;
  // Keep the animation relative to its target as the composer reflows.
  let anchor;
  function alignFinger() {
    if (!anchor) return;
    const rect = anchor.target.getBoundingClientRect();
    finger.style.left = (rect.left + rect.width / 2 - anchor.x) + 'px';
    finger.style.top = (rect.top + rect.height / 2 - anchor.y) + 'px';
  }
  window.addEventListener('resize', alignFinger);
  messages.addEventListener('scroll', alignFinger);
  function stopGesture() {
    anchor = null;
    finger.style.left = finger.style.top = '0px';
    clearTimeout(approachTimer);
    clearTimeout(tapTimer);
    finger.classList.remove('tap');
    for (const animation of finger.getAnimations()) animation.cancel();
    finger.style.opacity = 0;
  }
  function gesture(duration) {
    stopGesture();
    const swipe = phone && frame.swipe;
    const target = swipe ? input : document.querySelector('[data-demo-target]');
    if (!target) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const present = () => {
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      anchor = { target, x, y };
      const position = (dx, dy, scale = 1) => `translate(${dx}px,${dy}px) scale(${scale})`;
      const end = position(x, y);
      finger.style.transform = end;
      if (!duration || reduced) {
        finger.style.opacity = 1;
        return;
      }
      const start = frame.pin && lastPin ? lastPin : position(x - 36, y + 18);
      if (frame.pin) lastPin = end;
      finger.animate(swipe ? [
        { transform:position(x - 56, y), opacity:0 },
        { transform:position(x - 56, y, .82), opacity:1, offset:.2 },
        { transform:position(x + 56, y), opacity:1, offset:.82 },
        { transform:position(x + 56, y), opacity:0 }
      ] : [
        { transform:start, opacity:0 },
        { transform:start, opacity:1, offset:.12 },
        { transform:end, opacity:1, offset:.57 },
        { transform:position(x, y, .72), opacity:1, offset:.77 },
        { transform:end, opacity:1, offset:.9 },
        { transform:end, opacity:0 }
      ], { duration:1400, easing:'linear' });
      if (!swipe) tapTimer = setTimeout(() => finger.classList.add('tap'), 1060);
    };
    if (!duration || reduced) present();
    else approachTimer = setTimeout(present, Math.max(0, duration - 1400));
  }
  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== location.origin) return;
    if (event.data?.type === 'squid-gesture' && event.data.revision === revision) {
      gesture(event.data.duration);
      return;
    }
    if (event.data?.type !== 'squid-frame') return;
    stopGesture();
    if (!event.data.frame.pin || !frame?.pin) lastPin = null;
    ({ frame, phone, revision } = event.data);
    draw();
  });
  // Only guided actions can change the scene. Never submit a real turn.
  document.addEventListener('click', event => {
    if (event.target.closest('.tool-block-history .tool-toggle, .gitdiff-file-toggle')) {
      notify('pause');
      return;
    }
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
