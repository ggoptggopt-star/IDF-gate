import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';
import { requireAuth } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if (auth.error) return auth.error;

    const body = await req.json();
    const { user_id: requestedUserId, avatar_url } = body || {};

    if (requestedUserId && requestedUserId !== auth.session.id && auth.session.role !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'ไม่มีสิทธิ์แก้ไขรูปโปรไฟล์ของบัญชีอื่น' },
        { status: 403 }
      );
    }

    const user_id =
      auth.session.role === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim()
        ? requestedUserId.trim()
        : auth.session.id;

    const cleanUrl =
      typeof avatar_url === 'string' && avatar_url.trim().length > 0
        ? avatar_url.trim()
        : null;

    const existing = await queryOne<{ id: string }>(`SELECT id FROM users WHERE id = ?`, user_id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบบัญชีผู้ใช้งาน' },
        { status: 404 }
      );
    }

    await execute(`UPDATE users SET avatar_url = ? WHERE id = ?`, cleanUrl, user_id);

    return NextResponse.json({
      success: true,
      avatar_url: cleanUrl,
    });
  } catch (error: any) {
    console.error('POST /api/users/avatar error:', error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
