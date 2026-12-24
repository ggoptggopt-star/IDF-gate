import { NextRequest, NextResponse } from 'next/server';
import { query, isTursoEnabled } from '@/lib/db';
import { requireRoles } from '@/lib/auth';

const TABLES_INFO: { [key: string]: { thaiName: string; desc: string } } = {
  departments: { thaiName: 'แผนกวิชา', desc: 'ข้อมูลแผนกวิชาเทคโนโลยีธุรกิจดิจิทัล' },
  class_groups: { thaiName: 'กลุ่มเรียน / ห้องเรียน', desc: 'ห้องเรียน ปวช.1 ถึง ปวส.2 และครูที่ปรึกษา' },
  users: { thaiName: 'ผู้ใช้งานระบบ (8 บทบาท)', desc: 'นักศึกษา, ครูผู้สอน, ผู้บริหาร, รปภ., แอดมิน' },
  courses_schedule: { thaiName: 'ตารางสอนและรายวิชา', desc: 'ตารางสอนจริง ภาคเรียนที่ 2/2569 สำหรับผูกครูขั้นที่ 1' },
  face_embeddings: { thaiName: 'ข้อมูลใบหน้า AI (128 มิติ)', desc: 'เวกเตอร์คุณลักษณะใบหน้า 128 มิติสำหรับ AI Face Recognition' },
  leave_requests: { thaiName: 'ใบคำร้องขออนุญาตออก', desc: 'ข้อมูลขอออก, ผลอนุมัติ 5 ขั้นตอน และพิกัดเช็คอิน GPS' },
  gate_exit_logs: { thaiName: 'ประวัติการผ่านไม้กั้น (Audit Log)', desc: 'บันทึกเวลาเปิดไม้กั้น ขาออก/ขากลับ และค่าความแม่นยำ AI' },
  chat_histories: { thaiName: 'ประวัติแชท Cloud Sync', desc: 'ซิงค์บทสนทนากับน้องเกต AI ข้ามอุปกรณ์ (มือถือ/คอม)' },
  gate_commands: { thaiName: 'คิวคำสั่ง Cloud ESP32', desc: 'คำสั่งเปิด/ปิด/แจ้งเตือนไม้กั้นที่ส่งผ่าน Cloud ไปยัง ESP32' },
  gate_devices: { thaiName: 'สถานะบอร์ด ESP32 (Heartbeat)', desc: 'สถานะออนไลน์, IP และค่าระยะเซนเซอร์ HC-SR04 ล่าสุด' },
};

export async function GET(req: NextRequest) {
  const auth = requireRoles(req, ['admin']);
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const tableName = searchParams.get('table');

    // 1. Get summary of all 7 tables
    const tableSummaries = await Promise.all(
      Object.keys(TABLES_INFO).map(async (name) => {
        try {
          const rows = await query<{ c: number }>(`SELECT COUNT(*) as c FROM ${name}`);
          const countRow = rows[0];
          return {
            name,
            thaiName: TABLES_INFO[name].thaiName,
            desc: TABLES_INFO[name].desc,
            count: countRow ? Number(countRow.c) : 0,
          };
        } catch (e) {
          return {
            name,
            thaiName: TABLES_INFO[name].thaiName,
            desc: TABLES_INFO[name].desc,
            count: 0,
          };
        }
      })
    );

    // 2. If specific table requested, return schema and rows (mask sensitive password_hash)
    if (tableName && TABLES_INFO[tableName]) {
      const rawData = await query<Record<string, any>>(`SELECT * FROM ${tableName} ORDER BY rowid DESC`);
      const tableData = tableName === 'users'
        ? rawData.map((row) => ({
            ...row,
            password_hash: row.password_hash ? '•••••••• (protected)' : null,
          }))
        : rawData;
      // Get column names
      const columns = tableData.length > 0 ? Object.keys(tableData[0]) : [];

      return NextResponse.json({
        success: true,
        dbMode: isTursoEnabled() ? 'Turso Cloud' : 'Local SQLite',
        tables: tableSummaries,
        currentTable: {
          name: tableName,
          thaiName: TABLES_INFO[tableName].thaiName,
          desc: TABLES_INFO[tableName].desc,
          columns,
          rows: tableData,
          total: tableData.length,
        },
      });
    }

    return NextResponse.json({
      success: true,
      dbMode: isTursoEnabled() ? 'Turso Cloud' : 'Local SQLite',
      tables: tableSummaries,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
