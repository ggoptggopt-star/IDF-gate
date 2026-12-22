import { NextRequest, NextResponse } from 'next/server';
import { put } from '@vercel/blob';
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB fallback cap (client auto-compresses images to ~100-250 KB)
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
]);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.jfif', '.png', '.webp', '.gif', '.heic', '.heif', '.pdf']);

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ success: false, error: 'ไม่พบไฟล์ที่อัปโหลด' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { success: false, error: 'ไฟล์มีขนาดใหญ่เกิน 50 MB กรุณาเลือกไฟล์ที่เล็กลง' },
        { status: 413 }
      );
    }

    const ext = path.extname(file.name || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const isAllowedExt = ALLOWED_EXTENSIONS.has(ext);
    const isAllowedMime = !mime || ALLOWED_MIME_TYPES.has(mime) || mime.startsWith('image/');
    if (!isAllowedExt || !isAllowedMime) {
      return NextResponse.json(
        { success: false, error: 'อนุญาตเฉพาะไฟล์รูปภาพ (.jpg, .png, .webp, .heic) หรือเอกสาร .pdf เท่านั้น' },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const safeBase = path.basename(file.name, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'file';
    const safeName = `${Date.now()}-${safeBase}${ext}`;

    // Cloud mode (Vercel Blob): persistent public HTTPS URL
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const blob = await put(`uploads/attachments/${safeName}`, buffer, {
        access: 'public',
        contentType: file.type || (ext === '.pdf' ? 'application/pdf' : 'image/webp'),
      });
      return NextResponse.json({ success: true, url: blob.url, fileUrl: blob.url });
    }

    // On Vercel/serverless without Blob token yet, filesystem is read-only (EROFS):
    // return an inline data URI (client auto-compresses images to ~100KB WebP) so uploads still persist in Turso!
    const contentType = file.type || (ext === '.pdf' ? 'application/pdf' : 'image/webp');
    if (process.env.VERCEL === '1' || process.env.VERCEL_ENV || process.cwd().startsWith('/var/task')) {
      const dataUrl = `data:${contentType};base64,${buffer.toString('base64')}`;
      return NextResponse.json({ success: true, url: dataUrl, fileUrl: dataUrl });
    }

    // Local mode: save to public/uploads/attachments (with EROFS fallback)
    try {
      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'attachments');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filePath = path.join(uploadDir, safeName);
      fs.writeFileSync(filePath, buffer);

      const fileUrl = `/uploads/attachments/${safeName}`;
      return NextResponse.json({ success: true, url: fileUrl, fileUrl });
    } catch {
      const dataUrl = `data:${contentType};base64,${buffer.toString('base64')}`;
      return NextResponse.json({ success: true, url: dataUrl, fileUrl: dataUrl });
    }
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
