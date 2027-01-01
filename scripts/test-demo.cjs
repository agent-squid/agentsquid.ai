// Run after build-site.mjs. Intercept all requests to keep the browser offline.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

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
    return route.fulfill({ path: '_site' + (url.pathname === '/' ? '/index.html' : url.pathname) });
  });
  await page.goto('http://demo.test/');
  await page.waitForSelector('#hero-slides');
  assert.equal(await page.locator('.tour').count(), 0);
  await page.goto('http://demo.test/intro.html#parallel');
  await page.waitForSelector('[data-tour=parallel][aria-pressed=true]');
  if (width === 1280) {
    assert.equal((await page.locator('.stage').boundingBox()).height, 760);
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
    await page.locator('.steps button').nth(9).click();
    await desktop.locator('#autocomplete').filter({ hasText: 'codex' }).waitFor();
    await input.evaluate(el => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error(el.value)), 3000);
      el.addEventListener('input', () => {
        if (el.value === '#checkout@co') { clearTimeout(timeout); resolve(); }
      });
    }));
    await desktop.locator('#codex-5h-pct').waitFor();
    await desktop.locator('#topic-chip').filter({ hasText: 'codex' }).waitFor();
    await desktop.locator('#autocomplete').waitFor({ state: 'hidden' });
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
  for (const name of ['handoff', 'parallel', 'mobile']) {
    await page.click('[data-tour=' + name + ']');
    const count = await page.locator('.steps button').count();
    assert.ok(count > 1);
    for (let i = 1; i < count; i++) {
      const desktop = page.frameLocator('.desktop');
      const phone = page.frameLocator('.phone');
      const client = name === 'mobile' && (i === 2 || i === 3) ? phone : desktop;
      const revision = await page.getAttribute('.stage', 'data-revision');
      await client.locator('body[data-step="' + revision + '"]').waitFor({ state: 'attached' });
      if (name === 'handoff') {
        const messages = client.locator('#messages > .msg');
        const working = [2, 4, 6, 11].includes(i);
        assert.equal(await messages.count(), Math.min(i - 1, 6) + Number(i === 11) + Number(working));
        assert.equal(await client.locator('.msg-thinking').count(), Number(working));
        if (working) {
          assert.match(await messages.last().locator('.thinking-live').textContent(), /…$/);
          for (const control of ['.thinking-kill-btn', '.thinking-edit-btn']) {
            assert.ok(await messages.last().locator(control).isVisible(), control);
          }
        }
        const codex = i >= 10;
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
        assert.equal(await client.locator('#quota-display:visible, #codex-quota-display:visible').count(), 0);
      }
      if (name === 'handoff' && i === 1 && width === 1280) {
        await page.click('.view-toggle');
        assert.equal(await desktop.locator('body').evaluate(() => innerWidth), 375);
        await page.click('.view-toggle');
        assert.ok(await desktop.locator('body').evaluate(() => innerWidth > 768));
      }
      async function point(selector) {
        const iframe = page.locator(client === phone ? '.phone' : '.desktop');
        await iframe.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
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
      } else if ((name === 'handoff' && [1, 3, 5, 7, 8, 10].includes(i)) || (name === 'parallel' && i === 2) || (name === 'mobile' && i === 3)) {
        const { x, y } = await point('[data-demo-target]');
        await page.mouse.click(x, y);
      } else await page.click('.next');
      await page.getByText((i + 1) + '/' + count, { exact: true }).waitFor({ state: 'attached' });
      assert.ok(await page.locator('.tour').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    const expected = { handoff: 'one charge', parallel: 'simultaneous retries', mobile: '24 checkout tests passed' }[name];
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
