import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { getBangkokNowSql } from '@/lib/bangkokTime';

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if (auth.error) return auth.error;

    const { user_id: requestedUserId, consent, initial_lat, initial_lng } = await req.json();

    if (requestedUserId && requestedUserId !== auth.session.id && auth.session.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์แก้ไขข้อมูล PDPA ของบัญชีอื่น' }, { status: 403 });
    }

    const user_id =
      auth.session.role === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim()
        ? requestedUserId.trim()
        : auth.session.id;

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
