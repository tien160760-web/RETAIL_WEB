import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink } from 'node:fs/promises';
import { sanitizeCatalogImage } from './image-sanitizer';
import { resolvePublicOrigin } from './public-origin';
import path from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

const BACKEND_ORIGIN = (
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  'http://127.0.0.1:8012'
).replace(/\/+$/, '');

const MAX_FILES = 8;
const MAX_REQUEST_BYTES = 10 * 1024 * 1024;
async function boundedFormData(req: NextRequest): Promise<FormData | null> {
  const length = req.headers.get('content-length');
  if (length && Number(length) > MAX_REQUEST_BYTES) return null;
  if (!req.body) return new FormData();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    size += step.value.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(step.value);
  }
  return new Request(req.url, {
    method: 'POST',
    headers: { 'Content-Type': req.headers.get('content-type') || '' },
    body: new Uint8Array(Buffer.concat(chunks)),
  }).formData();
}

async function verifyAdminAuth(
  req: NextRequest
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Phiên đăng nhập không hợp lệ hoặc thiếu JWT token (401 Unauthorized).',
    };
  }

  try {
    const meRes = await fetch(`${BACKEND_ORIGIN}/api/v1/auth/me`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });

    if (meRes.status === 401) {
      return {
        ok: false,
        status: 401,
        error: 'Token đã hết hạn hoặc không hợp lệ (401 Unauthorized).',
      };
    }

    if (meRes.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'Tài khoản bị từ chối quyền truy cập (403 Forbidden).',
      };
    }

    if (!meRes.ok) {
      return {
        ok: false,
        status: 502,
        error: 'Không thể xác thực quyền quản trị với máy chủ Backend.',
      };
    }

    const profile = (await meRes.json().catch(() => null)) as {
      is_active?: boolean;
      roles?: string[];
    } | null;

    const isActive = profile?.is_active === true;
    const isAdmin =
      Array.isArray(profile?.roles) && profile.roles.includes('ADMIN');

    if (!isActive || !isAdmin) {
      return {
        ok: false,
        status: 403,
        error: 'Chỉ Quản trị viên (ADMIN) mới có quyền tải ảnh sản phẩm lên (403 Forbidden).',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Không thể kết nối tới Backend để kiểm tra quyền Quản trị viên.',
    };
  }
}

export async function POST(req: NextRequest) {
  const authCheck = await verifyAdminAuth(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { error: authCheck.error },
      { status: authCheck.status }
    );
  }

  try {
    const formData = await boundedFormData(req);
    if (formData === null) return NextResponse.json({ error: 'Dung lượng yêu cầu vượt 10MB.' }, { status: 413 });
    const files = formData.getAll('files');

    if (!files || files.length === 0 || files.length > MAX_FILES) {
      return NextResponse.json(
        { error: 'Không có tệp hình ảnh nào được gửi lên.' },
        { status: 400 }
      );
    }

    // Lưu vào thư mục uploads/ ngoài public/ và phục vụ qua Route Handler /uploads/[filename]
    // để hoạt động ổn định trên cả next dev lẫn bản build (next start).
    const uploadDir = path.join(process.cwd(), 'uploads');
    await mkdir(uploadDir, { recursive: true });

    const origin = resolvePublicOrigin(req.nextUrl.origin, process.env.FRONTEND_PUBLIC_ORIGIN, process.env.RETAIL_FRONTEND_PRODUCTION === 'true');
    const urls: string[] = [];

    const validated: { name: string; buffer: Buffer }[] = [];
    for (const entry of files) {
      if (!(entry instanceof File)) return NextResponse.json({ error: 'Tệp không hợp lệ.' }, { status: 400 });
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

      const ext = ".webp";
      const safeBase =
        path
          .basename(entry.name, path.extname(entry.name))
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'img';
      const fileName = `${randomUUID()}-${safeBase}${ext}`;

      try {
        const buffer = await sanitizeCatalogImage(Buffer.from(await entry.arrayBuffer()), entry.type);
        validated.push({ name: fileName, buffer });
      } catch {
        return NextResponse.json({ error: 'Ảnh bị hỏng, quá lớn, sai định dạng hoặc có nhiều khung hình.' }, { status: 400 });
      }
    }
    const written: string[] = [];
    try {
      for (const { name, buffer } of validated) {
        const destination = path.join(uploadDir, name);
        const handle = await open(destination, 'wx');
        written.push(destination);
        try {
          await handle.writeFile(buffer);
        } finally {
          await handle.close();
        }
        urls.push(`${origin}/uploads/${name}`);
      }
    } catch (err) {
      await Promise.allSettled(written.map(file => unlink(file)));
      throw err;
    }

    if (urls.length === 0) {
      return NextResponse.json(
        { error: 'Không có tệp hình ảnh hợp lệ nào được gửi lên.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ urls }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Không thể lưu tệp hình ảnh. Vui lòng thử lại.' },
      { status: 500 }
    );
  }
}
