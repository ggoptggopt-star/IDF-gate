import { NextRequest, NextResponse } from 'next/server';
import { seedDatabase } from '@/lib/seed';
import { execute, isTursoEnabled } from '@/lib/db';
import { requireRoles } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['admin']);
  if (auth.error) return auth.error;

  try {
    if (isTursoEnabled()) {
      // บน Turso Cloud: ล้างเฉพาะข้อมูลคำร้อง/ประวัติผ่านไม้กั้น/แชท/คิว ESP32 โดยไม่ลบบัญชีและข้อมูลใบหน้าที่ลงทะเบียนไว้แล้ว
      await execute(`DELETE FROM live_locations`);
      await execute(`DELETE FROM gate_exit_logs`);
      await execute(`DELETE FROM leave_requests`);
      await execute(`DELETE FROM gate_commands`);
      await execute(`DELETE FROM chat_histories`);

      return NextResponse.json({
        success: true,
        message: 'ล้างข้อมูลคำร้อง ประวัติผ่านประตู และแชททดสอบบน Turso Cloud เรียบร้อยแล้ว (คงข้อมูลผู้ใช้และใบหน้าไว้ครบ)',
      });
    }

    const result = seedDatabase();
    return NextResponse.json({ success: true, message: result.message });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
