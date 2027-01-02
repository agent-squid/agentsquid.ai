// Run after build-site.mjs. Intercept all requests to keep the browser offline.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function checkFinger(client) {
  const aligned = await client.locator('[data-demo-target]').evaluate(async target => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const finger = document.querySelector('.demo-finger');
    const a = finger.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    return getComputedStyle(finger).opacity === '1' &&
      Math.abs(a.left + a.right - b.left - b.right) < 2 &&
      Math.abs(a.top + a.bottom - b.top - b.bottom) < 2;
  });
  assert.ok(aligned, 'Paused fingertip should stay centered on its target');
}

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: 'reduce', hasTouch: width < 600 });
  page.setDefaultTimeout(4000);
  const errors = [];
  const demoPaths = new Set();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.host !== 'demo.test') return route.abort();
    if (url.pathname.startsWith('/demo')) demoPaths.add(url.pathname);
    return route.fulfill({ path: '_site' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '') });
  });
  await page.goto('http://demo.test/campaign.html');
  const campaign = page.frameLocator('.desktop');
  await campaign.locator('body[data-step]').waitFor({ state: 'attached' });
  if (width === 1280) {
    assert.equal((await page.locator('.desktop').boundingBox()).width, 420);
    await page.click('.view-toggle');
    await checkFinger(campaign);
    assert.equal(await page.locator('.desktop').getAttribute('title'), 'Squid desktop demo');
    await page.click('.view-toggle');
    await checkFinger(campaign);
    assert.equal(await page.locator('.desktop').getAttribute('title'), 'Squid phone demo');
    assert.equal(await campaign.locator('.demo-finger').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(255, 91, 27, 0.25)');
  }
  await campaign.locator('#input').evaluate(() => reconcileRenderedHistory());
  assert.equal(await campaign.locator('.assistant.history-item').count(), 2);
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  // Advance from the campaign's opening draft to the limit and both pins.
  await campaign.locator('#send-btn').evaluate(el => el.click());
  await page.click('.play');
  await campaign.locator('.msg-pin-btn[data-demo-target]').waitFor({ timeout: 12000 });
  await page.click('.play');
  for (let selected = 0; selected <= 2; selected++) {
    const state = await campaign.locator('#input').evaluate(() => ({
      pins: getPinnedItems().map(item => item.id), label: pinBtn.title, agent: stickyChip.agent
    }));
    assert.equal(state.agent, 'codex');
    assert.deepEqual(state.pins, [[], [4], [2, 4]][selected]);
    if (selected) assert.match(state.label, new RegExp(selected + ' ready to send'));
    if (selected < 2) {
      assert.equal(await campaign.locator('.msg-pin-btn[data-demo-target]').getAttribute('data-msg-id'), selected ? '2' : '4');
      const revision = await page.getAttribute('.stage', 'data-revision');
      await campaign.locator('.msg-pin-btn[data-demo-target]').evaluate(el => el.click());
      await campaign.locator('body[data-step="' + (Number(revision) + 1) + '"]').waitFor({ state: 'attached' });
    }
  }
  const compact = width <= 620;
  assert.equal(await page.locator('.choices button:visible').count(), 4);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const selectedDemo = () => page.getAttribute('.choices [aria-pressed=true]', 'data-tour');
  for (const name of ['review', 'parallel', 'mobile']) {
    await page.click('[data-tour=' + name + ']');
    assert.equal(new URL(page.url()).hash, '#' + name);
    assert.equal(await selectedDemo(), name);
    await campaign.locator('body[data-step="' + await page.getAttribute('.stage', 'data-revision') + '"]').waitFor();
  }
  await page.reload();
  await campaign.locator('body[data-step]').waitFor();
  assert.equal(await selectedDemo(), 'mobile');
  await page.setViewportSize({ width: compact ? 1280 : 390, height: 860 });
  assert.equal(await selectedDemo(), 'mobile');
  await page.setViewportSize({ width, height: 860 });
  assert.equal(await page.locator('.coach, .steps, .back').count(), 0);
  await page.click('.restart');
  await page.click('.play');
  assert.equal(await page.textContent('.play'), 'Play');
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.equal(await selectedDemo(), 'mobile');
  await page.click('.hero a[href="#install"]');
  await page.click('#copy');
  await page.locator('#status').filter({ hasText: 'Command selected' }).waitFor();
  assert.equal(await page.evaluate(() => getSelection().toString()), await page.locator('code').textContent());
  await page.click('.browse');
  await page.fill('dialog input', 'Claude ran out of tokens');
  assert.equal(await page.locator('dialog .results a').count(), 1);
  await page.fill('dialog input', 'feedback');
  assert.equal(await page.getAttribute('dialog .results a:first-child', 'href'), '#feedback');
  await page.fill('dialog input', 'pin multiple');
  await page.press('dialog input', 'Enter');
  assert.equal(await page.textContent('.current-demo'), 'Pin multiple replies');
  await page.reload();
  await page.locator('.current-demo').filter({ hasText: 'Pin multiple replies' }).waitFor();
  await page.click('.browse');
  await page.click('dialog > a');
  await page.waitForSelector('article h2');
  assert.equal(await page.textContent('article h2'), 'Pin multiple replies');
  await page.click('.next');
  assert.match(await page.textContent('.guide p'), /^2\//);
  await page.click('.prev');
  if (compact) await page.click('aside .browse');
  const directory = page.locator(compact ? 'dialog' : 'aside');
  await directory.getByRole('button', { name: 'Mobile', exact: true }).click();
  await directory.locator('a[href="#swipe"]').click();
  assert.equal(await page.textContent('article h2'), 'Switch topics with a swipe');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click('.related a:first-child');
  await page.waitForFunction(() => document.title.startsWith('Continue a desktop'));
  await page.goBack();
  await page.waitForFunction(() => document.title.startsWith('Switch topics'));
  await page.goto('http://demo.test/explore.html');
  const sandbox = page.frameLocator('iframe');
  await sandbox.locator('#messages .assistant.history-item').last().waitFor();
  await sandbox.locator('#quota-5h-pct').waitFor();
  assert.equal(await sandbox.locator('#quota-pie-arc').getAttribute('stroke'), '#AE5332');
  assert.ok(await sandbox.locator('#input').isEditable());
  assert.equal(await sandbox.locator('#messages .assistant.history-item').count(), 3);
  await page.goto('http://demo.test/');
  await page.waitForSelector('#hero-slides');
  assert.equal(await page.locator('.tour').count(), 0);
  await page.goto('http://demo.test/intro.html#parallel');
  await page.waitForSelector('[data-tour=parallel][aria-pressed=true]');
  if (width === 1280) {
    assert.equal((await page.locator('.stage').boundingBox()).height, 688);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.click('[data-tour=handoff]');
    const input = page.frameLocator('.desktop').locator('#input');
    await page.frameLocator('.desktop').locator('body[data-step="' + await page.getAttribute('.stage', 'data-revision') + '"]').waitFor({ state: 'attached' });
    const samples = await input.evaluate(el => new Promise(resolve => {
      const values = [];
      setTimeout(() => resolve([]), 3500);
      function record() {
        values.push(el.value);
        if (el.value.endsWith('retry?')) {
          el.removeEventListener('input', record);
          resolve(values);
        }
      }
      el.addEventListener('input', record);
      record();
    }));
    assert.ok(samples.length > 2);
    for (let i = 1; i < samples.length; i++) {
      assert.equal(samples[i].slice(0, -1), samples[i - 1]);
    }
    const desktop = page.frameLocator('.desktop');
    await desktop.locator('#send-btn').click();
    await desktop.locator('.msg-thinking').waitFor();
    await desktop.locator('.msg-thinking').waitFor({ state: 'detached', timeout: 3000 });
    await desktop.locator('.msg.assistant').filter({ hasText: 'idempotency key' }).waitFor();
    await page.getByRole('button', { name: /Codex is taking over/ }).click();
    await desktop.locator('#autocomplete').filter({ hasText: 'codex' }).waitFor();
    await input.evaluate(el => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error(el.value)), 3000);
      el.addEventListener('input', () => {
        if (el.value === '#checkout@co') { clearTimeout(timeout); resolve(); }
      });
    }));
    await page.waitForTimeout(1600);
    assert.ok(await desktop.locator('#autocomplete').isVisible(), 'Allow time to read the route suggestions');
    await desktop.locator('#codex-5h-pct').waitFor();
    await desktop.locator('#topic-chip').filter({ hasText: 'codex' }).waitFor();
    await desktop.locator('#autocomplete').waitFor({ state: 'hidden' });
    await page.click('[data-tour=parallel]');
    await page.click('.next');
    await desktop.locator('#autocomplete').filter({ hasText: 'codex' }).waitFor();
    await input.evaluate(el => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(el.value)), 3000);
      function check() {
        if (!el.value.startsWith('#checkout@claude,@co ')) return;
        clearTimeout(timer);
        el.removeEventListener('input', check);
        resolve();
      }
      el.addEventListener('input', check);
      check();
    }));
    await desktop.locator('#topic-chip.origin-broadcast').waitFor();
    assert.equal(await input.inputValue(), 'Review the retry fix before release.');
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
  if (width === 390) {
    // Keep a paused mobile client open beyond Squid's five-second health timeout.
    const client = page.frameLocator('.desktop');
    await client.locator('body[data-step]').waitFor({ state: 'attached' });
    await page.waitForTimeout(6500);
    const banner = client.locator('#connection-banner');
    assert.equal(await banner.isVisible(), false, await banner.innerText());
  }
  for (const name of ['handoff', 'parallel', 'review', 'mobile']) {
    await page.click('[data-tour=' + name + ']');
    const count = await page.locator('.steps button').count();
    assert.ok(count > 1);
    for (let i = 1; i < count; i++) {
      const desktop = page.frameLocator('.desktop');
      const phone = page.frameLocator('.phone');
      const client = name === 'mobile' && (i === 2 || i === 3 || (width < 600 && i === 4)) ? phone : desktop;
      const revision = await page.getAttribute('.stage', 'data-revision');
      await client.locator('body[data-step="' + revision + '"]').waitFor({ state: 'attached' });
      if (name === 'handoff') {
        const messages = client.locator('#messages > .msg');
        const scroll = await client.locator('#messages').evaluate(async el => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const pin = el.querySelector('.msg-pin-btn[data-demo-target]')?.getBoundingClientRect();
          const view = el.getBoundingClientRect();
          return { gap: el.scrollHeight - el.clientHeight - el.scrollTop,
            pinVisible: !!pin && pin.top >= view.top && pin.bottom <= view.bottom };
        });
        if (i === 9 || i === 10) assert.ok(scroll.pinVisible, 'Context pin must be visible');
        else assert.ok(Math.abs(scroll.gap) <= 1, 'Chat scrolled away from latest message at step ' + i);
        if (i === 7) assert.match(await messages.last().innerText(), /Usage limit reached/);
        const working = [2, 4, 6, 12].includes(i);
        assert.equal(await messages.count(), Math.min(i - 1, 6) + Number(i === 12) + Number(working));
        assert.equal(await client.locator('.msg-thinking').count(), Number(working));
        if (working) {
          assert.match(await messages.last().locator('.thinking-live').textContent(), /…$/);
          for (const control of ['.thinking-kill-btn', '.thinking-edit-btn']) {
            assert.ok(await messages.last().locator(control).isVisible(), control);
          }
        }
        const codex = i >= 8;
        if (i === 12) assert.equal(await client.locator('#input').evaluate(() => getPinnedItems().length), 0);
        if (width === 390 && i === 3) {
          // Recover the active provider when the initial agent list was empty.
          await client.locator('#input').evaluate(async () => {
            _agentsCache = [];
            await loadPromptHistory();
            await updateActiveQuotaGauge();
          });
        }
        const gauge = client.locator(codex ? '#codex-5h-pct' : '#quota-5h-pct');
        await gauge.waitFor({ state: 'visible' });
        const prefix = codex ? '#codex' : '#quota';
        assert.equal(await client.locator(prefix + '-7d-label').textContent(), codex ? '34' : '82');
        for (const arc of ['-pie-arc', '-7d-arc']) {
          assert.equal(await client.locator(prefix + arc).getAttribute('stroke'), codex ? '#7070a0' : '#AE5332');
        }
        assert.equal(await gauge.textContent(), codex ? '20' : i < 3 ? '95' : i < 5 ? '97' : i < 7 ? '99' : '100');
        assert.ok(await client.locator(codex ? '#quota-display' : '#codex-quota-display').isHidden());
      } else {
        if (name === 'parallel' && i >= 2) {
          const recipients = await client.locator('#topic-chip').evaluate(chip => {
            const bounds = chip.getBoundingClientRect();
            return [...chip.querySelectorAll('.chip-broadcast-agent')].filter(agent => {
              const rect = agent.getBoundingClientRect();
              return rect.width && rect.left >= bounds.left && rect.right <= bounds.right;
            }).map(agent => agent.textContent);
          });
          assert.deepEqual(recipients, ['@claude', '@codex']);
        }
        if (name === 'review') {
          if (i === 3) {
            const files = client.locator('.gitdiff-file-path');
            assert.deepEqual(await files.allTextContents(), ['coupon.ts', 'coupon.test.ts']);
            assert.ok(await files.last().isVisible());
          }
          if (i === 4 || i === 7) {
            const pins = await client.locator('#input').evaluate(() => getPinnedItems());
            assert.equal(pins.length, 1);
            assert.equal(pins[0].agent, i === 4 ? 'claude' : 'codex');
            assert.match(pins[0].content, i === 4 ? /coupon\.ts\ncoupon\.test\.ts/ : /deadline is exclusive/);
          }
        }
        const codex = name === 'mobile' || (name === 'review' && i >= 4 && i <= 6);
        const prefix = codex ? '#codex' : '#quota';
        await client.locator(prefix + '-5h-pct').waitFor({ state: 'visible', timeout: 3000 });
        for (const arc of ['-pie-arc', '-7d-arc']) {
          assert.equal(await client.locator(prefix + arc).getAttribute('stroke'), codex ? '#7070a0' : '#AE5332');
        }
      }
      if (name === 'handoff' && i === 1 && width === 1280) {
        await page.click('.view-toggle');
        assert.ok(await desktop.locator('body').evaluate(() => innerWidth > 768));
        await page.click('.view-toggle');
        assert.equal(await desktop.locator('body').evaluate(() => innerWidth), 420);
      }
      async function point(selector) {
        const iframe = page.locator(client === phone ? '.phone' : '.desktop');
        // Keep the scaled composer away from Chrome's bottom hit-test boundary.
        await iframe.evaluate(el => {
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
          if (innerWidth >= 600 && el.classList.contains('phone') && el.getBoundingClientRect().bottom > innerHeight - 120) {
            window.scrollBy({ top: 120, behavior: 'instant' });
          }
        });
        await client.locator(selector).evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const rect = await iframe.boundingBox();
        const offset = await client.locator(selector).evaluate(el => {
          const r = el.getBoundingClientRect();
          return [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
        });
        return { x: rect.x + offset[0] * rect.width, y: rect.y + offset[1] * rect.height };
      }
      if (name === 'mobile' && i === 2) {
        const { x, y } = await point('#input');
        if (width < 600) {
          const cdp = await page.context().newCDPSession(page);
          for (const [type, delta] of [['touchStart', 0], ['touchMove', 70], ['touchEnd', 70]]) {
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + delta, y }] });
          }
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 65, y);
          await page.mouse.up();
        }
      } else if ((name === 'handoff' && [1, 3, 5, 9, 10, 11].includes(i)) || (name === 'review' && [1, 3, 4, 6, 7].includes(i)) || (name === 'parallel' && i === 2) || (name === 'mobile' && i === 3)) {
        const { x, y } = await point('[data-demo-target]');
        await page.mouse.click(x, y);
      } else await page.click('.next');
      await page.getByText((i + 1) + '/' + count, { exact: true }).waitFor({ state: 'attached' });
      assert.ok(await page.locator('.tour').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    const expected = { handoff: 'one charge', parallel: 'simultaneous retries', review: 'All three cases pass', mobile: '24 checkout tests passed' }[name];
    for (const selector of name === 'mobile' ? ['.desktop', '.phone'] : ['.desktop']) {
      await page.frameLocator(selector).locator('#messages .msg.assistant').filter({ hasText: expected }).waitFor({ state: 'attached' });
    }
    if (name === 'handoff') {
      const chat = page.frameLocator('.desktop').locator('#messages');
      const gap = await chat.evaluate(async el => {
        const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await settle();
        const bottomGap = () => el.scrollHeight - el.clientHeight - el.scrollTop;
        const initial = bottomGap();
        el.style.maxHeight = '180px';
        await settle();
        const resized = bottomGap();
        const overflow = el.scrollHeight > el.clientHeight;
        el.style.removeProperty('max-height');
        return { initial, resized, overflow };
      });
      assert.ok(gap.overflow && gap.initial <= 1 && gap.resized <= 1, JSON.stringify(gap));
    }
    if (width < 600 && name === 'mobile') {
      await page.click('.view-toggle');
      assert.ok(await page.isVisible('.desktop'));
      assert.ok(await page.isHidden('.phone'));
    }
    await page.click('.back');
    await page.click('.restart');
    await page.click('.play');
    assert.equal(await page.textContent('.count'), '1/' + count);
  }
  const prefix = new URL(await page.locator('script[type=module][src$="/player.js"]').evaluate(el => el.src)).pathname.split('/')[1];
  assert.match(prefix, /^demo-[a-f0-9]{16}$/);
  for (const pathname of demoPaths) assert.ok(pathname.startsWith('/' + prefix + '/'), pathname);
  for (const asset of ['player.js', 'tour.css', 'journeys.js', 'bridge.js', 'offline.js', 'squid/index.html', 'squid/app.js', 'squid/style.css']) {
    assert.ok(demoPaths.has('/' + prefix + '/' + asset), asset);
  }
  if (width === 390) {
    // Squid previews sandbox the tour itself. Its child cannot navigate to
    // another document protected by frame-ancestors 'self'.
    await page.route('http://demo.test/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/preview') return route.fulfill({
        contentType: 'text/html',
        body: '<iframe sandbox="allow-scripts" src="/intro.html" width="375" height="800"></iframe>',
      });
      return route.fulfill({ path: '_site' + path, headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Security-Policy': "sandbox allow-scripts; frame-ancestors 'self'",
      } });
    });
    await page.goto('http://demo.test/preview');
    await page.frameLocator("iframe").locator(".desktop[data-ready=true]").waitFor();
    const tour = page.frameLocator('iframe');
    await tour.locator('[data-tour=parallel]').click();
    const revision = await tour.locator('.stage').getAttribute('data-revision');
    await tour.frameLocator('.desktop').locator('body[data-step="' + revision + '"] #messages .msg').first().waitFor();
    const embedded = tour.frameLocator('.desktop');
    await embedded.locator('#input').evaluate(() => {
      _providerMetadata = {};
      _agentsCache = [];
      setVisibleQuotaBackend(null);
    });
    await tour.locator('[data-tour=handoff]').click();
    const meter = embedded.locator('#quota-5h-pct');
    await meter.waitFor({ state: 'visible' });
    assert.equal(await meter.textContent(), '95');
    assert.ok(await meter.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const help = document.getElementById('help-btn').getBoundingClientRect();
      return rect.left >= 0 && rect.right <= help.left && rect.bottom <= innerHeight &&
        document.getElementById('quota-display').contains(
          document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }), 'Native meter must be unobstructed beside Help');
    await tour.locator('a[href="explore.html"]').click();
    const explorer = tour.frameLocator('iframe[title="Squid offline client"]');
    await explorer.locator('#messages .assistant.history-item').first().waitFor();
    assert.equal(await explorer.locator('#messages .assistant.history-item').count(), 3);
    assert.ok(await explorer.locator('#input').isEditable());
    await tour.locator('a[href="intro.html"]').click();
    await tour.locator('.desktop[data-ready=true]').waitFor();
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Demo passed at ' + width + 'px');
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
  try {
    for (const width of [1280, 390, 320]) await check(browser, width);
  } finally {
    await browser.close();
  }
})();
