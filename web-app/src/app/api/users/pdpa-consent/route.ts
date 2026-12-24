import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';
import { requireAuth, isStrictApiAuthEnabled } from '@/lib/auth';
import { getBangkokNowSql } from '@/lib/bangkokTime';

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

    const { user_id: requestedUserId, consent, initial_lat, initial_lng } = await req.json();

    if (strictAuth && requestedUserId && requestedUserId !== sessionId && sessionRole !== 'admin') {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์แก้ไขข้อมูล PDPA ของบัญชีอื่น' }, { status: 403 });
    }

    const user_id = strictAuth
      ? (sessionRole === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim() ? requestedUserId.trim() : sessionId!)
      : requestedUserId;

    if (!user_id) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุ user_id' }, { status: 400 });
    }

    const nowStr = getBangkokNowSql();
    
    if (initial_lat && initial_lng) {
      await execute(`
        UPDATE users 
        SET pdpa_consented = ?, 
            pdpa_consented_at = ?,
            home_lat = COALESCE(home_lat, ?),
            home_lng = COALESCE(home_lng, ?)
        WHERE id = ?
      `, consent ? 1 : 0, consent ? nowStr : null, initial_lat, initial_lng, user_id);
    } else {
      await execute(`
        UPDATE users 
        SET pdpa_consented = ?, pdpa_consented_at = ?
        WHERE id = ?
      `, consent ? 1 : 0, consent ? nowStr : null, user_id);
    }

    const updated = await queryOne(`SELECT id, username, full_name, role, pdpa_consented, pdpa_consented_at, home_lat, home_lng FROM users WHERE id = ?`, user_id);
    return NextResponse.json({ success: true, user: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
