const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const catalog = require('../../backend/data/real_catalog.json');

// This suite runs only in the isolated real backend + PostgreSQL + frontend CI job.
// No API interception, no supplier/customer/order/stock fabrication.
test('actual catalog is served by PostgreSQL → FastAPI → Next.js; gallery images open', async () => {
  const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
  const listRes = await fetch(`${base}/api/v1/products?page_size=100`);
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.equal(list.total, catalog.length);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${base}/shop/products`, { waitUntil: 'domcontentloaded' });
    await page.locator('.customer-product-card').first().waitFor();
    let verified = 0;
    for (const expected of catalog) {
      const item = list.items.find(p => p.slug === expected.slug);
      assert.ok(item, `missing catalog slug ${expected.slug}`);
      const res = await fetch(`${base}/api/v1/products/${item.product_id}`);
      assert.equal(res.status, 200);
      const detail = await res.json();
      assert.equal(detail.images.length, expected.images.length);
      const expectedURLs = expected.images.map(image => new URL(image.path, base).href);
      assert.deepEqual(detail.images.map(image => image.image_url).sort(), expectedURLs.slice().sort());
      for (const url of expectedURLs) {
        const image = await fetch(url);
        assert.equal(image.status, 200);
        assert.match(image.headers.get('content-type') || '', /^image\/jpeg/);
        assert.ok((await image.arrayBuffer()).byteLength > 0);
      }
      await page.goto(`${base}/shop/products/${item.product_id}`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: item.product_name, exact: true }).waitFor();
      const thumbs = page.locator('.customer-detail-thumbnails button');
      await thumbs.first().waitFor();
      assert.equal(await thumbs.count(), expected.images.length);
      const main = page.locator('.customer-detail-main-image img');
      for (let i = 0; i < expected.images.length; i++) {
        const thumb = thumbs.nth(i);
        const selected = await thumb.locator('img').getAttribute('src');
        assert.ok(expectedURLs.includes(selected));
        await thumb.click();
        await page.waitForFunction(({ url }) => {
          const img = document.querySelector('.customer-detail-main-image img');
          return img && img.getAttribute('src') === url && img.complete && img.naturalWidth > 0;
        }, { url: selected });
        await main.waitFor({ state: 'visible' });
        verified++;
      }
    }
    assert.equal(verified, catalog.reduce((sum, item) => sum + item.images.length, 0));
    console.log(`Live catalog: ${catalog.length} products and ${verified} independently decoded gallery photo selections.`);
    const adminPath = await fetch(`${base}/api/v1/admin/products?page_size=100`);
    assert.equal(adminPath.status, 401);
    // Test fixture administrator, initialized explicitly on this disposable CI DB.
    assert.ok(process.env.LIVE_ADMIN_USERNAME && process.env.LIVE_ADMIN_PASSWORD, 'Missing CI-only admin account');
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('form input[type=text]').first().fill(process.env.LIVE_ADMIN_USERNAME);
    await page.locator('form input[type=password]').first().fill(process.env.LIVE_ADMIN_PASSWORD);
    await page.locator('form button[type=submit]').click();
    await page.waitForURL('**/products');
    await page.getByText(catalog[0].name, { exact: false }).first().waitFor();
    console.log('Actual admin login and product access succeeded; unauthorized admin API rejected.');
  } finally {
    await browser.close();
  }
});
