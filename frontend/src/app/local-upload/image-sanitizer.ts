import sharp from 'sharp';

const MAX_PIXELS = 8_000_000;
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MIME_FORMATS: Record<string, string[]> = {
  'image/jpeg': ['jpeg'], 'image/png': ['png'], 'image/webp': ['webp'],
  'image/gif': ['gif'], 'image/avif': ['heif', 'avif'],
};

function matchesImageSignature(bytes: Buffer, type: string): boolean {
  if (type === 'image/jpeg') return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (type === 'image/webp') return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (type === 'image/gif') return /^(GIF87a|GIF89a)$/.test(bytes.toString('ascii', 0, 6));
  if (type === 'image/avif') return bytes.toString('ascii', 4, 8) === 'ftyp' && /^(avif|avis)$/.test(bytes.toString('ascii', 8, 12));
  return false;
}

/** Decode an allowed static image and emit normalized WebP without original metadata. */
export async function sanitizeCatalogImage(bytes: Buffer, mime: string): Promise<Buffer> {
  if (bytes.length === 0 || bytes.length > MAX_INPUT_BYTES || !matchesImageSignature(bytes, mime)) {
    throw new Error('Invalid image input');
  }
  const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
  const meta = await image.metadata();
  if (!meta.format || !MIME_FORMATS[mime]?.includes(meta.format) || !meta.width || !meta.height
      || meta.width * meta.height > MAX_PIXELS || (meta.pages ?? 1) !== 1) {
    throw new Error('Unsupported image dimensions, animation or format');
  }
  const output = await image.rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 }).toBuffer();
  if (output.length > MAX_INPUT_BYTES) throw new Error('Normalized image too large');
  return output;
}
