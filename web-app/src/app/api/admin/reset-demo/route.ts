import { NextRequest, NextResponse } from 'next/server';
import { seedDatabase } from '@/lib/seed';
import { requireRoles } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const auth = requireRoles(req, ['admin']);
  if (auth.error) return auth.error;

  try {
    const result = seedDatabase();
    return NextResponse.json({ success: true, message: result.message });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
