import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

async function readUploadedFile(filename: string): Promise<Buffer | null> {
  const candidates = [
    path.join(process.cwd(), 'uploads', filename),
    path.join(process.cwd(), 'public', 'uploads', filename),
  ];

  for (const filePath of candidates) {
    try {
      return await readFile(filePath);
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;

  if (
    !filename ||
    !SAFE_FILENAME_RE.test(filename) ||
    filename.includes('..')
  ) {
    return NextResponse.json(
      { error: 'Tên tệp hình ảnh không hợp lệ.' },
      { status: 400 }
    );
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!contentType) {
    return NextResponse.json(
      { error: 'Định dạng hình ảnh không được hỗ trợ.' },
      { status: 404 }
    );
  }

  const fileBuffer = await readUploadedFile(filename);
  if (!fileBuffer) {
    return NextResponse.json(
      { error: 'Không tìm thấy tệp hình ảnh.' },
      { status: 404 }
    );
  }

  return new NextResponse(new Uint8Array(fileBuffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
