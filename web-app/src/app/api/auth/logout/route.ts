import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/auth';

export async function POST() {
  const res = NextResponse.json({ success: true, message: 'ออกจากระบบสำเร็จ' });
  clearSessionCookie(res);
  return res;
}
