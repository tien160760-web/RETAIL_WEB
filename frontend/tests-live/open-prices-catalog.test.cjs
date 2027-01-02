const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const dir = path.resolve(__dirname, '../../backend/data/open_prices_catalog');
const rows = readdirSync(dir).filter(f => /^part-.*\.json$/.test(f)).sort().flatMap(f => JSON.parse(readFileSync(path.join(dir, f))));
const archived = require('../../backend/data/real_catalog.json');
const base = process.env.BASE_URL || 'http://127.0.0.1:3000';

test('real 2,000-product snapshot is paginated and browsable through actual API and UI', async () => {
  const all = [];
  for (let p = 1; p <= Math.ceil((rows.length)/100); p++) {
    const response = await fetch(`${base}/api/v1/products?page=${p}&page_size=100`);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.total, rows.length);
    all.push(...page.items);
  }
  assert.equal(new Set(all.map(p => p.product_id)).size, rows.length);
  assert.equal(rows.length, 2000);
  assert.equal(rows.reduce((total, r) => total + r.images.length, 0), 6000);
  assert.deepEqual(new Set(all.map(p => p.slug)), new Set(rows.map(r => 'off-'+r.code)));
  assert.ok(!all.some(p => archived.some(a => a.slug === p.slug)), 'Archived CellphoneS products must not be imported');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${base}/shop/products`, {waitUntil:'domcontentloaded'});
    await page.locator('.customer-product-card').first().waitFor();
    for (const r of [rows[0], rows[999], rows[1999]]) {
      const product = all.find(p => p.slug === 'off-'+r.code);
      assert.equal(Number(product.base_price), r.reference_price_vnd);
      const detailRes = await fetch(`${base}/api/v1/products/${product.product_id}`);
      assert.equal(detailRes.status, 200);
      const detail = await detailRes.json();
      assert.deepEqual(detail.images.map(i => i.image_url), r.images);
      await page.goto(`${base}/shop/products/${product.product_id}`, {waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:r.name,exact:true}).waitFor();
      assert.equal(await page.locator('.customer-detail-thumbnails button').count(),3);
      // External photo bytes are verified separately against the published image index;
      // this assertion checks actual database/API/UI wiring, not external network uptime.
      const srcs = await page.locator('.customer-detail-thumbnails button img').evaluateAll(list=>list.map(img=>img.getAttribute('src')));
      assert.deepEqual(srcs,r.images);
    }
    const adminPath = await fetch(`${base}/api/v1/admin/products?page_size=100`);
    assert.equal(adminPath.status, 401);
    assert.ok(process.env.LIVE_ADMIN_USERNAME && process.env.LIVE_ADMIN_PASSWORD, 'Missing CI-only admin account');
    await page.goto(`${base}/login`, {waitUntil:'domcontentloaded'});
    await page.locator('form input[type=text]').first().fill(process.env.LIVE_ADMIN_USERNAME);
    await page.locator('form input[type=password]').first().fill(process.env.LIVE_ADMIN_PASSWORD);
    const adminList = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/admin/products' && r.status() === 200);
    await page.locator('form button[type=submit]').click();
    await page.waitForURL('**/products');
    const adminPage = await (await adminList).json();
    assert.equal(adminPage.total, 2000);
    assert.ok(adminPage.items.length > 0);
    assert.ok(adminPage.items.every(p => p.slug.startsWith('off-')));
    console.log('Admin authenticated, 2000 products; unauthorized admin API returned 401.');
  } finally { await browser.close(); }
  console.log(`Real catalog API: ${all.length} unique products over all pages, actual 3-photo galleries for 3 sampled items.`);
});
