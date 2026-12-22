import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { user_id, avatar_url } = body || {};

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
