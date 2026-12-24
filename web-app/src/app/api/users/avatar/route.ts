import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';
import { requireAuth, isStrictApiAuthEnabled } from '@/lib/auth';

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
    const { user_id: requestedUserId, avatar_url } = body || {};

    if (strictAuth && requestedUserId && requestedUserId !== sessionId && sessionRole !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'ไม่มีสิทธิ์แก้ไขรูปโปรไฟล์ของบัญชีอื่น' },
        { status: 403 }
      );
    }

    const user_id = strictAuth
      ? (sessionRole === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim() ? requestedUserId.trim() : sessionId!)
      : requestedUserId;

    if (!user_id || typeof user_id !== 'string') {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุ user_id' },
        { status: 400 }
      );
    }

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
