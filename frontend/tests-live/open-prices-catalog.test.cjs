const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const dir = path.resolve(__dirname, '../../backend/data/open_prices_catalog');
const rows = readdirSync(dir).filter(f => /^part-.*\.json$/.test(f)).sort().flatMap(f => JSON.parse(readFileSync(path.join(dir, f))));
const oldCount = require('../../backend/data/real_catalog.json').length;
const base = process.env.BASE_URL || 'http://127.0.0.1:3000';

test('real 2,000-product snapshot is paginated and browsable through actual API and UI', async () => {
  const all = [];
  for (let p = 1; p <= Math.ceil((rows.length + oldCount)/100); p++) {
    const response = await fetch(`${base}/api/v1/products?page=${p}&page_size=100`);
    assert.equal(response.status, 200);
    const page = await response.json();
    assert.equal(page.total, rows.length + oldCount);
    all.push(...page.items);
  }
  assert.equal(new Set(all.map(p => p.product_id)).size, rows.length + oldCount);
  assert.deepEqual(new Set(all.filter(p => p.slug.startsWith('off-')).map(p => p.slug)), new Set(rows.map(r => 'off-'+r.code)));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
  } finally { await browser.close(); }
  console.log(`Real catalog API: ${all.length} unique products over all pages, actual 3-photo galleries for 3 sampled items.`);
});
