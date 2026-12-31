// Run after build-site.mjs. Intercept all requests to keep the browser offline.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function check(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.host !== 'demo.test') return route.abort();
    return route.fulfill({ path: '_site' + (url.pathname === '/' ? '/index.html' : url.pathname) });
  });
  await page.goto('http://demo.test/');
  await page.waitForSelector('#hero-slides');
  assert.equal(await page.locator('.tour').count(), 0);
  await page.goto('http://demo.test/intro.html#parallel');
  await page.waitForSelector('[data-tour=parallel][aria-pressed=true]');
  for (const name of ['handoff', 'parallel', 'mobile']) {
    await page.click('[data-tour=' + name + ']');
    const count = await page.locator('.steps button').count();
    assert.ok(count > 1);
    for (let i = 1; i < count; i++) {
      if (await page.locator('.swipe').count()) {
        const box = await page.locator('.swipe').boundingBox();
        await page.mouse.move(box.x + 12, box.y + 15);
        await page.mouse.down();
        await page.mouse.move(box.x + 95, box.y + 15);
        await page.mouse.up();
      } else {
        await page.click('button.pin,button.send,.next');
      }
      assert.equal(await page.textContent('.count'), (i + 1) + '/' + count);
      assert.ok(await page.locator('.tour').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    const chats = await page.locator('.thread').allTextContents();
    if (name === 'handoff') assert.match(chats[0], /Codex.*one charge/);
    if (name === 'parallel') assert.match(chats[0], /@claude,@codex/);
    if (name === 'mobile') {
      assert.match(chats[0], /24 checkout tests passed/);
      assert.equal(chats[0], chats[1]);
    }
    await page.click('.back');
    await page.click('.restart');
    await page.click('.play');
    assert.equal(await page.textContent('.count'), '1/' + count);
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
