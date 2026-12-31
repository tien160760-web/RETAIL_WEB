// With the frontend running: npm install --no-save --package-lock=false playwright-core
// Set CHROME_PATH to a local Chromium executable, then run node --test tests/purchase-receipts.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const branches = [
  { branch_id: 1, branch_name: 'Quận 1' },
  { branch_id: 2, branch_name: 'Cầu Giấy' },
];
let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
});
after(async () => browser?.close());

function order(id, status = 'PENDING_RECEIPT') {
  return {
    ...branches[id - 1], po_id: id, po_number: 'PO-' + id, status,
    items: [{ po_item_id: id, variant_id: 1, sku: 'SKU', ordered_qty: 2, received_qty: 0, unit_cost: 10 }],
  };
}

async function openPage(t) {
  const page = await browser.newPage({ baseURL });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => sessionStorage.setItem('retail_jwt_token', 'mock'));
  await page.route('**/api/v1/**', (route) => {
    const { pathname, searchParams: params } = new URL(route.request().url());
    const path = pathname.slice('/api/v1/'.length);
    const id = Number(params.get('branch_id') || 1);
    const send = (json) => route.fulfill({ json });
    const list = (items, total = items.length) => send({
      items, total, page: Number(params.get('page')), page_size: Number(params.get('page_size')),
    });
    if (path === 'auth/me') return send({ user_id: 3, roles: ['ADMIN'], branch_ids: [] });
    if (path === 'procurement/branches') return list(branches);
    if (path === 'purchase-orders') {
      const po = order(id, params.get('status'));
      if (params.get('page') === '2') po.po_number += '-PAGE2';
      if (po.status === 'PARTIALLY_RECEIVED') po.po_number += '-PART';
      return list([po], 10 + id);
    }
    if (path === 'purchase-orders/1') return send(order(1));
    if (path === 'purchase-orders/2') return send(order(2));
    if (path === 'purchase-receipts/1') return send({ receipt_id: 1, receipt_number: 'GRN-1' });
    if (path === 'purchase-receipts') {
      const code = params.get('q') || id;
      return list([{ ...branches[id - 1], receipt_id: id, receipt_number: 'GRN-' + code }], 10 + id);
    }
    return list([]);
  });
  await page.goto('/purchase-receipts');
  await page.getByText('PO-1', { exact: true }).waitFor();
  return { page, filter: page.getByLabel('Lọc theo chi nhánh') };
}

// Hold exactly one response until a newer request has rendered.
async function hold(page, matches) {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = page.waitForRequest((req) => matches(new URL(req.url())));
  await page.route(matches, async (route) => {
    await gate;
    await route.fallback();
  }, { times: 1 });
  return {
    started,
    async finish() {
      const request = await started;
      release();
      const response = await request.response();
      await response.finished();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    },
  };
}

test('late orders and counts cannot replace the active branch', async (t) => {
  const { page, filter } = await openPage(t);
  const old = await hold(page, (url) =>
    url.pathname.endsWith('/purchase-orders') && url.searchParams.get('branch_id') === '1' &&
    url.searchParams.get('page_size') === '10');
  await filter.selectOption('1');
  await old.started;
  await filter.selectOption('2');
  await page.getByText('PO-2', { exact: true }).waitFor();
  await old.finish();
  assert.equal(await filter.inputValue(), '2');
  assert.equal(await page.getByText('PO-1', { exact: true }).count(), 0);
  assert.ok(await page.getByText('Chờ nhận (12)', { exact: true }).isVisible());
  assert.ok(await page.getByText('Nhận một phần (12)', { exact: true }).isVisible());
});

test('history rejects a late response from another branch', async (t) => {
  const { page, filter } = await openPage(t);
  await page.getByText(/Lịch sử phiếu nhận \(/).click();
  const old = await hold(page, (url) =>
    url.pathname.endsWith('/purchase-receipts') && url.searchParams.get('branch_id') === '1');
  await filter.selectOption('1');
  await old.started;
  await filter.selectOption('2');
  await page.getByText('GRN-2').waitFor();
  await old.finish();
  assert.ok(await page.getByText('GRN-2').isVisible());
  assert.ok(await page.getByText('Lịch sử phiếu nhận (12)').isVisible());
});

test('a late page cannot overwrite a new order status', async (t) => {
  const { page } = await openPage(t);
  const old = await hold(page, (url) =>
    url.pathname.endsWith('/purchase-orders') && url.searchParams.get('page') === '2');
  await page.getByRole('button', { name: 'Sau', exact: true }).click();
  await old.started;
  await page.getByText(/Nhận một phần \(/).click();
  await page.getByText('PO-1-PART').waitFor();
  await old.finish();
  assert.ok(await page.getByText('PO-1-PART').isVisible());
});

test('an older receipt search cannot replace the latest query', async (t) => {
  const { page } = await openPage(t);
  await page.getByText(/Lịch sử phiếu nhận \(/).click();
  const search = page.getByPlaceholder(/Tìm theo mã phiếu/);
  const old = await hold(page, (url) => url.searchParams.get('q') === 'OLD');
  await search.fill('OLD');
  await old.started;
  await search.fill('NEW');
  await page.getByText('GRN-NEW').waitFor();
  await old.finish();
  assert.ok(await page.getByText('GRN-NEW').isVisible());
});

test('changing branch invalidates both loaded and in-flight order details', async (t) => {
  const { page, filter } = await openPage(t);
  const submit = page.getByRole('button', { name: 'Xác nhận nhập kho' });
  const old = await hold(page, (url) => url.pathname.endsWith('/purchase-orders/1'));
  await page.getByText('PO-1', { exact: true }).click();
  await old.started;
  await filter.selectOption('2');
  await page.getByText('PO-2', { exact: true }).waitFor();
  await old.finish();
  assert.equal(await submit.count(), 0);
  await page.getByText('PO-2', { exact: true }).click();
  await submit.waitFor();
  await filter.selectOption('1');
  await page.getByText('PO-1', { exact: true }).waitFor();
  assert.equal(await submit.count(), 0);
});

test('outdated errors cannot end loading or replace the latest data', async (t) => {
  const { page, filter } = await openPage(t);
  const pending = (branch) => (url) => url.pathname.endsWith('/purchase-orders') &&
    url.searchParams.get('branch_id') === branch && url.searchParams.get('page_size') === '10';
  await page.route(pending('1'), (route) => route.fulfill({ status: 500, json: {} }));
  const old = await hold(page, pending('1'));
  const current = await hold(page, pending('2'));
  await filter.selectOption('1');
  await old.started;
  await filter.selectOption('2');
  await current.started;
  await old.finish();
  assert.equal(await page.getByText('Thử lại', { exact: true }).count(), 0);
  assert.equal(await page.getByText('PO-1', { exact: true }).count(), 0);
  await current.finish();
  await page.getByText('PO-2', { exact: true }).waitFor();
});

test('closing receipt details invalidates the pending response', async (t) => {
  const { page } = await openPage(t);
  await page.getByText(/Lịch sử phiếu nhận \(/).click();
  const old = await hold(page, (url) => url.pathname.endsWith('/purchase-receipts/1'));
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await old.started;
  await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).click();
  await old.finish();
  assert.equal(await page.getByRole('dialog').count(), 0);
});

test('a mismatched PO detail cannot enable submission', async (t) => {
  const { page, filter } = await openPage(t);
  await filter.selectOption('2');
  await page.route('**/purchase-orders/2', (route) => route.fulfill({ json: order(1) }));
  await page.getByText('PO-2', { exact: true }).click();
  await page.getByText('Đơn nhập không thuộc chi nhánh đang chọn.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Xác nhận nhập kho' }).count(), 0);
});
