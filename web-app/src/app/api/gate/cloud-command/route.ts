import { NextRequest, NextResponse } from 'next/server';
import { execute, queryOne } from '@/lib/db';
import { requireRoles } from '@/lib/auth';
import crypto from 'crypto';

const COMMAND_TTL_MS = 30_000; // คำสั่งที่ค้างเกิน 30 วินาทีถือว่าหมดอายุ (ป้องกันไม้กั้นเปิดย้อนหลัง)
const DEVICE_ONLINE_WINDOW_MS = 12_000; // ESP32 ส่ง heartbeat ทุก ~0.8-2 วิ ถือว่าออนไลน์หากเห็นภายใน 12 วิ

function normalizeGateId(raw: string | null | undefined): string {
  const cleaned = String(raw || 'gate1')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned || 'gate1';
}

function checkEsp32Secret(req: NextRequest): boolean {
  const expected = process.env.ESP32_GATE_SECRET?.trim();
  if (!expected) return true; // ไม่ได้ตั้ง secret ไว้ -> อนุญาตให้ ESP32 เชื่อมต่อได้ทันที
  const urlSecret = req.nextUrl.searchParams.get('secret') || '';
  const headerSecret = req.headers.get('x-gate-secret') || '';
  return urlSecret === expected || headerSecret === expected;
}

/**
 * POST /api/gate/cloud-command
 * เรียกจากหน้า /gate (admin หรือ guard) เพื่อส่งคำสั่งเปิด/ปิด/แจ้งเตือนไปยังบอร์ด ESP32 ผ่าน Cloud
 */
export async function POST(req: NextRequest) {
  try {
    const authResult = await requireRoles(req, ['admin', 'guard']);
    if (authResult.error) {
      return authResult.error;
    }

    const body = await req.json();
    const gateId = normalizeGateId(body?.gate_id);
    const command = String(body?.command || '').trim().toLowerCase();

    if (!['open', 'deny', 'close'].includes(command)) {
      return NextResponse.json(
        { success: false, error: 'คำสั่งไม่ถูกต้อง (รองรับ open, deny, close)' },
        { status: 400 }
      );
    }

    const now = Date.now();
    const id = `gcmd-${crypto.randomBytes(6).toString('hex')}`;
    const payload = {
      student_code: String(body?.student_code || '').slice(0, 24),
      code: String(body?.code || '').slice(0, 24),
      direction: body?.direction === 'return' ? 'return' : 'exit',
      reason: String(body?.reason || '').slice(0, 32),
    };

    // ล้างคำสั่งเก่าที่หมดอายุแล้วเพื่อไม่ให้ตารางโตเกินไป
    await execute(
      `DELETE FROM gate_commands WHERE created_at < ? OR (status = 'consumed' AND created_at < ?)`,
      now - 5 * 60_000,
      now - 60_000
    );

    await execute(
      `INSERT INTO gate_commands (id, gate_id, command, payload_json, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)`,
      id,
      gateId,
      command,
      JSON.stringify(payload),
      now
    );

    const device = await queryOne<{ last_seen_at: number; distance_cm: number | null; ip: string | null }>(
      `SELECT last_seen_at, distance_cm, ip FROM gate_devices WHERE gate_id = ?`,
      gateId
    );
    const online = Boolean(device && now - Number(device.last_seen_at) <= DEVICE_ONLINE_WINDOW_MS);

    return NextResponse.json({
      success: true,
      id,
      gate_id: gateId,
      command,
      device_online: online,
    });
  } catch (error: any) {
    console.error('Cloud Gate Command POST Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

/**
 * GET /api/gate/cloud-command
 * - mode=status : ให้หน้าเว็บ /gate เช็คสถานะออนไลน์ + ระยะเซนเซอร์ HC-SR04 ของบอร์ด ESP32
 * - ค่าเริ่มต้น (ESP32 Polling) : บอร์ด ESP32 ยิงมาดึงคำสั่งใหม่และอัปเดต heartbeat + distance_cm
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const gateId = normalizeGateId(searchParams.get('gate_id'));
    const mode = searchParams.get('mode');
    const now = Date.now();

    if (mode === 'status') {
      const device = await queryOne<{
        gate_id: string;
        ip: string | null;
        distance_cm: number | null;
        is_open: number | null;
        last_seen_at: number;
      }>(`SELECT * FROM gate_devices WHERE gate_id = ?`, gateId);

      const online = Boolean(device && now - Number(device.last_seen_at) <= DEVICE_ONLINE_WINDOW_MS);
      return NextResponse.json({
        success: true,
        gate_id: gateId,
        online,
        ip: device?.ip || null,
        distance_cm: device?.distance_cm != null ? Number(device.distance_cm) : null,
        is_open: Boolean(device?.is_open),
        last_seen_ms_ago: device ? Math.max(0, now - Number(device.last_seen_at)) : null,
      });
    }

    // โหมด ESP32 Polling
    if (!checkEsp32Secret(req)) {
      return NextResponse.json({ success: false, error: 'Invalid gate secret' }, { status: 401 });
    }

    const distanceParam = searchParams.get('distance_cm');
    const distanceCm = distanceParam !== null && distanceParam !== '' && !Number.isNaN(Number(distanceParam))
      ? Number(distanceParam)
      : null;
    const ipParam = (searchParams.get('ip') || '').slice(0, 64) || null;
    const isOpenParam = searchParams.get('is_open') === '1' || searchParams.get('is_open') === 'true' ? 1 : 0;

    // อัปเดตสถานะ Heartbeat ของบอร์ด ESP32
    await execute(
      `INSERT INTO gate_devices (gate_id, ip, distance_cm, is_open, last_seen_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(gate_id) DO UPDATE SET
         ip = COALESCE(excluded.ip, gate_devices.ip),
         distance_cm = COALESCE(excluded.distance_cm, gate_devices.distance_cm),
         is_open = excluded.is_open,
         last_seen_at = excluded.last_seen_at`,
      gateId,
      ipParam,
      distanceCm,
      isOpenParam,
      now
    );

    // หมดอายุคำสั่งที่ค้างนานเกิน 30 วินาที
    await execute(
      `UPDATE gate_commands SET status = 'expired'
       WHERE gate_id = ? AND status = 'pending' AND created_at < ?`,
      gateId,
      now - COMMAND_TTL_MS
    );

    // ดึงคำสั่งที่รออยู่ล่าสุด 1 รายการ
    const pending = await queryOne<{
      id: string;
      command: string;
      payload_json: string | null;
      created_at: number;
    }>(
      `SELECT id, command, payload_json, created_at
       FROM gate_commands
       WHERE gate_id = ? AND status = 'pending'
       ORDER BY created_at ASC
       LIMIT 1`,
      gateId
    );

    if (!pending) {
      return NextResponse.json({
        success: true,
        hasCommand: false,
        command: 'none',
      });
    }

    // ทำเครื่องหมายว่า ESP32 รับคำสั่งไปแล้ว
    await execute(
      `UPDATE gate_commands SET status = 'consumed', consumed_at = ? WHERE id = ?`,
      now,
      pending.id
    );

    let payload: Record<string, any> = {};
    try {
      if (pending.payload_json) payload = JSON.parse(pending.payload_json);
    } catch {}

    return NextResponse.json({
      success: true,
      hasCommand: true,
      id: pending.id,
      command: pending.command,
      student_code: payload.student_code || 'PASS',
      code: payload.code || '#GP-2569',
      direction: payload.direction || 'exit',
      reason: payload.reason || 'NO ACTIVE PASS',
    });
  } catch (error: any) {
    console.error('Cloud Gate Command GET Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
