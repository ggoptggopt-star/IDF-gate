import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { setSessionCookie } from '@/lib/auth';
import { User } from '@/types';

const FACE_MATCH_THRESHOLD = 0.40;
const FACE_MIN_MARGIN = 0.06;

function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const descriptor = body?.descriptor;

    if (!Array.isArray(descriptor) || descriptor.length !== 128) {
      return NextResponse.json(
        { success: false, error: 'ข้อมูลเวกเตอร์ใบหน้า 128 มิติไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const numericDescriptor = descriptor.map(Number);
    if (numericDescriptor.some((v) => !Number.isFinite(v))) {
      return NextResponse.json(
        { success: false, error: 'ค่าเวกเตอร์ใบหน้าไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const norm = Math.sqrt(numericDescriptor.reduce((acc, v) => acc + v * v, 0));
    if (norm < 0.2 || norm > 3.0) {
      return NextResponse.json(
        { success: false, error: 'ค่าเวกเตอร์ใบหน้าไม่อยู่ในช่วงปกติ' },
        { status: 400 }
      );
    }

    const rows = await query<{ user_id: string; embedding_vector: string }>(`
      SELECT fe.user_id, fe.embedding_vector
      FROM face_embeddings fe
      JOIN users u ON fe.user_id = u.id
      WHERE fe.is_active = 1 AND u.is_active = 1 AND fe.embedding_vector IS NOT NULL
    `);

    let bestUserId: string | null = null;
    let bestDistance = Infinity;
    let secondBestDistance = Infinity;

    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.embedding_vector);
        if (!Array.isArray(parsed) || parsed.length !== 128) continue;
        const vec = parsed.map(Number);
        if (vec.some((v) => !Number.isFinite(v))) continue;
        const dist = euclideanDistance(numericDescriptor, vec);
        if (dist < bestDistance) {
          if (bestUserId && bestUserId !== row.user_id) {
            secondBestDistance = bestDistance;
          }
          bestDistance = dist;
          bestUserId = row.user_id;
        } else if (bestUserId && row.user_id !== bestUserId && dist < secondBestDistance) {
          secondBestDistance = dist;
        }
      } catch {
        continue;
      }
    }

    const hasSufficientMargin =
      !Number.isFinite(secondBestDistance) || secondBestDistance - bestDistance >= FACE_MIN_MARGIN;

    if (!bestUserId || bestDistance > FACE_MATCH_THRESHOLD || !hasSufficientMargin) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบใบหน้าที่ตรงกับบัญชีในระบบ กรุณาลองใหม่หรือเข้าสู่ระบบด้วยรหัสผ่าน' },
        { status: 401 }
      );
    }

    const user = await queryOne<User>(`
      SELECT 
        u.id, u.username, u.full_name, u.role, u.class_group_id, u.department_id,
        u.phone, u.email, u.avatar_url,
        cg.group_code, cg.level,
        d.name as department_name
      FROM users u
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = ? AND u.is_active = 1
    `, bestUserId);

    if (!user) {
      return NextResponse.json({ success: false, error: 'ไม่พบบัญชีผู้ใช้งานในระบบ' }, { status: 404 });
    }

    const confidence = Math.max(0, Math.min(99.9, Number(((1 - bestDistance) * 100).toFixed(1))));
    const res = NextResponse.json({
      success: true,
      message: 'ยืนยันตัวตนด้วยใบหน้าสำเร็จ',
      user,
      confidence,
    });
    setSessionCookie(res, req, { id: user.id, username: user.username, role: user.role });
    return res;
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
