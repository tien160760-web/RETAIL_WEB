import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

function sanitizeExt(filename: string, mimeType: string): string {
  const extFromName = path.extname(filename).toLowerCase();
  if (/^\.(jpg|jpeg|png|webp|gif|avif)$/.test(extFromName)) {
    return extFromName;
  }
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  if (mimeType === 'image/gif') return '.gif';
  if (mimeType === 'image/avif') return '.avif';
  return '.jpg';
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll('files');

    if (!files || files.length === 0) {
      return NextResponse.json(
        { error: 'Không có tệp hình ảnh nào được gửi lên.' },
        { status: 400 }
      );
    }

    const uploadDir = path.join(process.cwd(), 'public', 'uploads');
    await mkdir(uploadDir, { recursive: true });

    const origin = req.nextUrl.origin;
    const urls: string[] = [];

    for (const entry of files) {
      if (!(entry instanceof File)) continue;
      if (!ALLOWED_TYPES.has(entry.type)) {
        return NextResponse.json(
          {
            error: `Định dạng tệp "${entry.name}" không được hỗ trợ (chỉ nhận JPG, PNG, WEBP, GIF, AVIF).`,
          },
          { status: 400 }
        );
      }
      if (entry.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `Tệp "${entry.name}" vượt quá giới hạn 5MB.` },
          { status: 400 }
        );
      }

      const ext = sanitizeExt(entry.name, entry.type);
      const safeBase = path
        .basename(entry.name, path.extname(entry.name))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'img';
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeBase}${ext}`;

      const buffer = Buffer.from(await entry.arrayBuffer());
      await writeFile(path.join(uploadDir, fileName), buffer);

      urls.push(`${origin}/uploads/${fileName}`);
    }

    return NextResponse.json({ urls }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Không thể lưu tệp hình ảnh. Vui lòng thử lại.' },
      { status: 500 }
    );
  }
}
