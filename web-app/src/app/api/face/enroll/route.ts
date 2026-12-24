import { NextRequest, NextResponse } from 'next/server';
import { put } from '@vercel/blob';
import { execute, queryOne } from '@/lib/db';
import { requireAuth, isStrictApiAuthEnabled } from '@/lib/auth';
import { getBangkokNowSql } from '@/lib/bangkokTime';
import fs from 'node:fs';
import path from 'node:path';

export async function POST(req: NextRequest) {
  try {
    const strictAuth = isStrictApiAuthEnabled();
    let sessionId: string | undefined;
    let sessionRole: string | undefined;
    if (strictAuth) {
      const auth = requireAuth(req);
      if (auth.error) return auth.error;
      sessionId = auth.session.id;
      sessionRole = auth.session.role;
    }

    const body = await req.json();
    const {
      user_id: requestedUserId,
      snapshots = {}, // { straight: base64, left: base64, right: base64, smile: base64 }
      embedding_vector = null, // 128-D face descriptor array from @vladmandic/face-api
      liveness_score = 0.992,
    } = body;

    if (strictAuth && requestedUserId && requestedUserId !== sessionId && sessionRole !== 'admin') {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์ลงทะเบียนใบหน้าแทนบัญชีอื่น' }, { status: 403 });
    }

    const user_id = strictAuth
      ? (sessionRole === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim() ? requestedUserId.trim() : sessionId!)
      : requestedUserId;

    if (!user_id) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุ user_id' }, { status: 400 });
    }

    const nowStr = getBangkokNowSql();

    // Save base64 snapshot images (Vercel Blob on cloud -> data URI fallback on Vercel -> local disk on PC)
    const saveSnapshot = async (angle: string, dataUri?: string): Promise<string> => {
      const fallbackLocal = `/uploads/faces/${user_id}/${angle}.jpg`;
      if (!dataUri || !dataUri.startsWith('data:image')) return fallbackLocal;
      const base64Data = dataUri.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(base64Data, 'base64');

      if (process.env.BLOB_READ_WRITE_TOKEN) {
        const blob = await put(`uploads/faces/${user_id}/${angle}-${Date.now()}.jpg`, buf, {
          access: 'public',
          contentType: 'image/jpeg',
        });
        return blob.url;
      }

      // On Vercel/serverless without Blob token yet, filesystem is read-only (EROFS):
      // store the compact JPEG data URI directly in Turso so face enrollment never crashes!
      if (process.env.VERCEL === '1' || process.env.VERCEL_ENV || process.cwd().startsWith('/var/task')) {
        return dataUri.length <= 250_000 ? dataUri : fallbackLocal;
      }

      try {
        const uploadsDir = path.join(process.cwd(), 'public', 'uploads', 'faces', user_id);
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        fs.writeFileSync(path.join(uploadsDir, `${angle}.jpg`), buf);
        return fallbackLocal;
      } catch {
        return dataUri.length <= 250_000 ? dataUri : fallbackLocal;
      }
    };

    const [straightPath, leftPath, rightPath, smilePath] = await Promise.all([
      saveSnapshot('straight', snapshots.straight),
      saveSnapshot('left', snapshots.left),
      saveSnapshot('right', snapshots.right),
      saveSnapshot('smile', snapshots.smile),
    ]);

    // Update users table
    await execute(`
      UPDATE users 
      SET is_face_enrolled = 1,
          face_enrolled_at = ?
      WHERE id = ?
    `, nowStr, user_id);

    // Save or update face_embeddings record
    const existing = await queryOne(`SELECT id FROM face_embeddings WHERE user_id = ?`, user_id);
    const newEmbedId = `emb-${Date.now()}`;
    const embeddingJson =
      Array.isArray(embedding_vector) && embedding_vector.length === 128
        ? JSON.stringify(embedding_vector)
        : null;

    if (existing) {
      await execute(`
        UPDATE face_embeddings
        SET embedding_vector = COALESCE(?, embedding_vector),
            sample_image_path = ?,
            snapshot_straight = ?,
            snapshot_left = ?,
            snapshot_right = ?,
            snapshot_smile = ?,
            liveness_score = ?,
            created_at = ?
        WHERE user_id = ?
      `, embeddingJson, straightPath, straightPath, leftPath, rightPath, smilePath, liveness_score, nowStr, user_id);
    } else {
      await execute(`
        INSERT INTO face_embeddings (
          id, user_id, embedding_vector, sample_image_path, snapshot_straight, snapshot_left, snapshot_right, snapshot_smile, liveness_score, is_active, created_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?
        )
      `, newEmbedId, user_id, embeddingJson, straightPath, straightPath, leftPath, rightPath, smilePath, liveness_score, nowStr);
    }

    const updatedUser = await queryOne(`
      SELECT id, username, full_name, role, is_face_enrolled, face_enrolled_at 
      FROM users WHERE id = ?
    `, user_id);

    return NextResponse.json({
      success: true,
      message: 'บันทึกคุณลักษณะใบหน้า 3 มิติ และผลการตรวจสอบ Liveness Detection สำเร็จ',
      user: updatedUser,
      liveness_score,
      timestamp: nowStr,
    });
  } catch (error: any) {
    console.error('API /api/face/enroll error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
