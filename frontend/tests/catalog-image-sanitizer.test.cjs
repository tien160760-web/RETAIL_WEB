const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

// Uses synthetic image fixtures only; never accesses production storage.
test('catalog upload decodes and normalizes allowed static images', async () => {
  const { sanitizeCatalogImage } = await import('../src/app/local-upload/image-sanitizer.ts');
  const png = await sharp({create:{width:16,height:12,channels:3,background:'red'}}).png().toBuffer();
  const out = await sanitizeCatalogImage(png,'image/png');
  const meta = await sharp(out).metadata();
  assert.equal(meta.format,'webp'); assert.equal(meta.width,16); assert.equal(meta.height,12);
  await assert.rejects(() => sanitizeCatalogImage(png,'image/jpeg'));
  await assert.rejects(() => sanitizeCatalogImage(png.subarray(0,12),'image/png'));
  await assert.rejects(() => sanitizeCatalogImage(Buffer.alloc(5*1024*1024+1),'image/png'));
});


test('deployed upload requires configured HTTPS public origin', async () => {
  const { resolvePublicOrigin } = await import('../src/app/local-upload/public-origin.ts');
  assert.equal(resolvePublicOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(resolvePublicOrigin('http://untrusted.invalid', 'https://shop.example.com', true), 'https://shop.example.com');
  assert.throws(() => resolvePublicOrigin('http://untrusted.invalid', undefined, true));
  assert.throws(() => resolvePublicOrigin('http://localhost:3000', 'http://shop.example.com', true));
  assert.throws(() => resolvePublicOrigin('http://localhost:3000', 'https://shop.example.com/path', true));
});
