import { NextRequest, NextResponse } from 'next/server';
import { queryOne } from '@/lib/db';

export async function GET(req: NextRequest) {
  try {
    const studentId = req.nextUrl.searchParams.get('student_id');
    if (!studentId) {
      return NextResponse.json({ success: true, activeTrip: null });
    }

    // Active trip = student has passed exit gate (completed_exit) and trip is NOT yet completed
    const activeTrip = await queryOne<{
      id: string;
      request_code: string;
      trip_stage: string | null;
      destination_name: string | null;
      is_return_required: number;
      dest_arrived_at: string | null;
      overall_status: string;
    }>(
      `
      SELECT id, request_code, trip_stage, destination_name, is_return_required, dest_arrived_at, overall_status
      FROM leave_requests
      WHERE student_id = ?
        AND overall_status = 'completed_exit'
        AND COALESCE(trip_stage, 'heading_to_dest') != 'completed'
        AND NOT (is_return_required = 0 AND dest_arrived_at IS NOT NULL)
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
      `,
      studentId
    );

    return NextResponse.json({
      success: true,
      activeTrip: activeTrip || null,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, activeTrip: null, error: error.message },
      { status: 500 }
    );
  }
}
