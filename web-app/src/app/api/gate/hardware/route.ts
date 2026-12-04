import { NextRequest, NextResponse } from 'next/server';
import { requireRoles } from '@/lib/auth';

// Validate local IPv4 or mDNS hostname to prevent unsafe arbitrary URLs
function isValidEsp32Host(ip: string): boolean {
  const trimmed = ip.trim();
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/;
  const localHostRegex = /^[a-zA-Z0-9-]+\.local(:\d{1,5})?$/;
  return ipv4Regex.test(trimmed) || localHostRegex.test(trimmed);
}

// GET /api/gate/hardware?ip=192.168.1.105 — Ping ESP32 & read live HC-SR04 status
export async function GET(req: NextRequest) {
  const auth = requireRoles(req, ['admin', 'guard']);
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const ip = (searchParams.get('ip') || '').trim();

    if (!ip || !isValidEsp32Host(ip)) {
      return NextResponse.json(
        { success: false, online: false, error: 'รูปแบบ IP ของบอร์ด ESP32 ไม่ถูกต้อง (เช่น 192.168.1.105 หรือ 192.168.4.1)' },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch(`http://${ip}/gate/status`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timeout);

      if (!res.ok) {
        return NextResponse.json({
          success: false,
          online: false,
          error: `บอร์ดตอบกลับสถานะ HTTP ${res.status}`,
        });
      }

      const data = await res.json();
      return NextResponse.json({
        success: true,
        online: true,
        status: data,
      });
    } catch (err: any) {
      clearTimeout(timeout);
      return NextResponse.json({
        success: false,
        online: false,
        error: err?.name === 'AbortError'
          ? `เชื่อมต่อบอร์ด ${ip} หมดเวลา (ตรวจสอบว่าต่อ Wi-Fi วงเดียวกันหรือไม่)`
          : `ไม่สามารถติดต่อบอร์ด ${ip} ได้`,
      });
    }
  } catch (error: any) {
    return NextResponse.json({ success: false, online: false, error: error.message }, { status: 500 });
  }
}

// POST /api/gate/hardware — Forward open/close/deny command from Next.js server to ESP32 over LAN
export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['admin', 'guard']);
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const {
      ip = '',
      command = 'open', // 'open' | 'close' | 'deny'
      student_code = '',
      code = '',
      direction = 'exit',
      reason = '',
    } = body;

    const cleanIp = String(ip).trim();
    if (!cleanIp || !isValidEsp32Host(cleanIp)) {
      return NextResponse.json({ success: false, error: 'IP ของบอร์ด ESP32 ไม่ถูกต้อง' }, { status: 400 });
    }

    if (!['open', 'close', 'deny'].includes(command)) {
      return NextResponse.json({ success: false, error: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
    }

    const params = new URLSearchParams();
    if (command === 'open') {
      if (student_code) params.set('student_code', String(student_code));
      if (code) params.set('code', String(code));
      if (direction) params.set('direction', String(direction));
    } else if (command === 'deny') {
      if (reason) params.set('reason', String(reason));
    }

    const queryStr = params.toString();
    const targetUrl = `http://${cleanIp}/gate/${command}${queryStr ? `?${queryStr}` : ''}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const data = await res.json().catch(() => ({}));
      return NextResponse.json({ success: res.ok, hardware: data });
    } catch (err: any) {
      clearTimeout(timeout);
      return NextResponse.json(
        {
          success: false,
          error: err?.name === 'AbortError'
            ? `ส่งคำสั่งไปที่ ${cleanIp} หมดเวลา`
            : `ไม่สามารถส่งคำสั่งไปยังบอร์ด ${cleanIp} ได้`,
        },
        { status: 502 }
      );
    }
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
