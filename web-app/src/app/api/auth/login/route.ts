import { NextRequest, NextResponse } from 'next/server';
import { queryOne, execute } from '@/lib/db';
import { hashPassword, verifyPassword, setSessionCookie } from '@/lib/auth';
import { User } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();

    if (!username) {
      return NextResponse.json({ success: false, error: 'กรุณากรอกรหัสนักศึกษาหรือบุคลากร' }, { status: 400 });
    }

    if (!password) {
      return NextResponse.json({ success: false, error: 'กรุณากรอกรหัสผ่าน' }, { status: 400 });
    }

    const userRow = await queryOne<User & { password_hash?: string }>(`
      SELECT 
        u.id, u.username, u.password_hash, u.full_name, u.role, u.class_group_id, u.department_id,
        u.phone, u.email, u.avatar_url,
        cg.group_code, cg.level,
        d.name as department_name
      FROM users u
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE (u.username = ? OR u.full_name LIKE ?) AND u.is_active = 1
    `, username.trim(), `%${username.trim()}%`);

    if (!userRow) {
      return NextResponse.json({ success: false, error: 'ไม่พบบัญชีผู้ใช้งานในระบบ' }, { status: 404 });
    }

    const { valid, needsRehash } = verifyPassword(String(password), userRow.password_hash);
    if (!valid) {
      return NextResponse.json({ success: false, error: 'รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง' }, { status: 401 });
    }

    // Transparently upgrade legacy plaintext password to scrypt hash
    if (needsRehash) {
      try {
        const newHash = hashPassword(String(password).trim());
        await execute(`UPDATE users SET password_hash = ? WHERE id = ?`, newHash, userRow.id);
      } catch (rehashErr) {
        console.warn('Password rehash skipped:', rehashErr);
      }
    }

    const { password_hash: _omit, ...user } = userRow;

    const res = NextResponse.json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ',
      user,
    });
    setSessionCookie(res, req, { id: user.id, username: user.username, role: user.role });
    return res;
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
