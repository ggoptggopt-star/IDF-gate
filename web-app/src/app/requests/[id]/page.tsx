'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { LeaveRequest, GateExitLog } from '@/types';
import {
  ChevronLeft,
  Calendar,
  Clock,
  MapPin,
  BookOpen,
  CheckCircle2,
  XCircle,
  Navigation,
  ExternalLink,
  Image as ImageIcon,
  ShieldCheck,
  AlertTriangle,
  X,
  Loader2,
} from 'lucide-react';

function formatCleanName(name?: string | null, fallback = 'คุณครู'): string {
  if (!name) return fallback;
  let clean = name.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*วก\.องครักษ์\s*/g, '').trim();
  clean = clean.replace(/^(ครู|อาจารย์|นาย|นางสาว|นาง)\s*/, '').trim();
  return clean.startsWith('คุณ') ? clean : `คุณ${clean}`;
}

function getCategoryLabel(category?: string | null): string {
  switch (category) {
    case 'medical':
      return 'พบแพทย์ / ป่วย';
    case 'department':
      return 'งานแผนก / วิทยาลัย';
    case 'parent_pickup':
      return 'ผู้ปกครองมารับ';
    default:
      return 'ธุระส่วนตัว';
  }
}

function getStatusBadge(status: string, currentStep: number) {
  switch (status) {
    case 'approved':
      return {
        label: 'อนุมัติแล้ว ✓',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'completed_exit':
      return {
        label: 'กำลังเดินทางนอกวิทยาลัย',
        cls: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'returned':
      return {
        label: 'กลับเข้าวิทยาลัยแล้ว ✓',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'rejected':
      return {
        label: 'ไม่อนุมัติ',
        cls: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    case 'cancelled':
      return {
        label: 'ยกเลิกแล้ว',
        cls: 'bg-slate-100 text-slate-600 border-slate-200',
      };
    case 'expired':
      return {
        label: 'หมดอายุแล้ว',
        cls: 'bg-slate-100 text-slate-500 border-slate-200',
      };
    default:
      return {
        label: `รอพิจารณา (ขั้นที่ ${currentStep}/5)`,
        cls: 'bg-amber-50 text-amber-700 border-amber-200',
      };
  }
}

function RequestDetailContent() {
  const params = useParams();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const requestId = String(params?.id || '');

  const [request, setRequest] = useState<LeaveRequest | null>(null);
  const [gateLogs, setGateLogs] = useState<GateExitLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  const loadDetail = async () => {
    if (!requestId) return;
    try {
      const res = await fetch(`/api/requests/${requestId}`);
      const data = await res.json();
      if (data.success && data.request) {
        setRequest(data.request);
        setGateLogs(data.gateLogs || []);
        setError(null);
      } else {
        setError(data.error || 'ไม่พบข้อมูลคำร้อง');
      }
    } catch (err) {
      console.error('Failed to load request detail:', err);
      setError('ไม่สามารถโหลดข้อมูลคำร้องได้');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [requestId]);

  const handleCancelRequest = async () => {
    if (!request || !user) return;
    setIsCancelling(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: user.id }),
      });
      const data = await res.json();
      if (data.success && data.request) {
        setRequest(data.request);
        setShowCancelConfirm(false);
      } else {
        alert(data.error || 'ไม่สามารถยกเลิกคำร้องได้');
      }
    } catch {
      alert('เกิดข้อผิดพลาดในการยกเลิกคำร้อง');
    } finally {
      setIsCancelling(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-2 text-slate-500">
          <Loader2 className="w-7 h-7 animate-spin text-[#0066CC]" />
          <p className="text-xs font-medium">กำลังโหลดรายละเอียดคำร้อง...</p>
        </div>
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] p-4 md:p-8 max-w-2xl mx-auto">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-[#0066CC] mb-6 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>กลับหน้าแรก</span>
        </button>
        <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-3 shadow-sm">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">{error || 'ไม่พบข้อมูลใบคำร้อง'}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0066CC] text-white text-xs font-bold rounded-xl"
          >
            กลับหน้าแรก
          </Link>
        </div>
      </div>
    );
  }

  const badge = getStatusBadge(request.overall_status, request.current_step);
  const canCancel =
    user?.id === request.student_id &&
    request.overall_status === 'pending' &&
    (request.current_step === 1 || (request.current_step === 2 && !request.step1_teacher_id));

  const canOpenTrip =
    request.overall_status === 'approved' || request.overall_status === 'completed_exit';

  const isStep1AutoSkipped = !request.step1_teacher_id && request.step1_status === 'approved';

  const steps = [
    {
      step: 1,
      roleTitle: 'ครูผู้สอนประจำวิชา',
      name: isStep1AutoSkipped
        ? 'ไม่มีครูประจำวิชาสอน'
        : formatCleanName(request.step1_approver_name, 'คุณครูประจำวิชา'),
      status: request.step1_status,
      remark: request.step1_remark,
      actedAt: request.step1_acted_at,
      autoSkipped: isStep1AutoSkipped,
    },
    {
      step: 2,
      roleTitle: 'ครูที่ปรึกษา',
      name: formatCleanName(request.step2_approver_name, 'คุณครูที่ปรึกษา'),
      status: request.step2_status,
      remark: request.step2_remark,
      actedAt: request.step2_acted_at,
      autoSkipped: false,
    },
    {
      step: 3,
      roleTitle: 'หัวหน้าแผนกวิชา',
      name: formatCleanName(request.step3_approver_name, 'คุณพัฒนา กลมพันธ์'),
      status: request.step3_status,
      remark: request.step3_remark,
      actedAt: request.step3_acted_at,
      autoSkipped: false,
    },
    {
      step: 4,
      roleTitle: 'เจ้าหน้าที่งานปกครอง',
      name: formatCleanName(request.step4_approver_name, 'คุณเจ้าหน้าที่งานปกครอง'),
      status: request.step4_status,
      remark: request.step4_remark,
      actedAt: request.step4_acted_at,
      autoSkipped: false,
    },
    {
      step: 5,
      roleTitle: 'รองผู้อำนวยการ',
      name: formatCleanName(request.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์'),
      status: request.step5_status,
      remark: request.step5_remark,
      actedAt: request.step5_acted_at,
      autoSkipped: false,
    },
  ];

  const evidencePhotos = [
    { label: '1. รูปหลักฐานแนบคำร้อง', url: request.attachment_path },
    { label: '2. รูปเช็คอินถึงจุดหมาย', url: request.dest_checkin_photo_path },
    { label: '3. รูปยืนยันกลับวิทยาลัย', url: request.return_checkin_photo_path },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7FA] pb-10">
      {/* Top Sticky Header (No Bottom Nav on this page) */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#0066CC] font-bold text-xs px-2.5 py-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>ย้อนกลับ</span>
          </button>

          <div className="text-center">
            <p className="text-xs font-extrabold text-slate-900">รายละเอียดคำร้อง</p>
            <p className="text-[10px] font-mono text-slate-500">{request.request_code}</p>
          </div>

          <span className={`px-2.5 py-1 text-[10px] font-bold rounded-full border ${badge.cls}`}>
            {badge.label}
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-3xl mx-auto p-4 md:p-6 space-y-4">
        {/* Card 1: Core Leave Information */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-50 text-[#0066CC] text-[10px] font-bold mb-1.5">
                {getCategoryLabel(request.category)}
              </span>
              <h1 className="text-base font-extrabold text-slate-900 leading-snug">
                {request.reason}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                ผู้ขออนุญาต: <span className="font-semibold text-slate-700">{request.student_name}</span> ({request.student_code}) • {request.group_code || '-'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 flex items-start gap-2.5">
              <Calendar className="w-4 h-4 text-[#0066CC] shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-slate-400 font-semibold">วันที่ขออนุญาต</p>
                <p className="font-bold text-slate-800 mt-0.5">{request.leave_date}</p>
              </div>
            </div>

            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-[#0066CC] shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-slate-400 font-semibold">ช่วงเวลาออก – กลับ</p>
                <p className="font-bold text-slate-800 mt-0.5">
                  {request.allowed_start_time} –{' '}
                  {request.allowed_end_time === 'ไม่กลับ'
                    ? 'ไม่กลับเข้าวิทยาลัย'
                    : `${request.allowed_end_time} น.`}
                </p>
              </div>
            </div>

            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 flex items-start gap-2.5 sm:col-span-2">
              <MapPin className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] text-slate-400 font-semibold">สถานที่ปลายทาง</p>
                <p className="font-bold text-slate-800 mt-0.5">
                  {request.destination_name || 'นอกสถานศึกษา'}
                </p>
                {request.destination_lat && request.destination_lng && (
                  <a
                    href={`https://www.google.com/maps?q=${request.destination_lat},${request.destination_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0066CC] hover:underline mt-1"
                  >
                    <span>เปิดดูพิกัดใน Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 flex items-start gap-2.5 sm:col-span-2">
              <BookOpen className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-slate-400 font-semibold">คาบเรียนที่เกี่ยวข้อง</p>
                <p className="font-bold text-slate-800 mt-0.5">
                  {request.course_name
                    ? request.course_name
                    : isStep1AutoSkipped
                    ? 'ไม่มีคาบเรียนที่มีครูผู้สอน (คาบว่าง / พักเที่ยง / เรียนรู้ด้วยตนเอง)'
                    : 'ไม่ระบุรายวิชา'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: 5-Step Approval Pipeline */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0066CC]" />
              <span>สายพานการพิจารณา 5 ขั้นตอน</span>
            </h2>
            <span className="text-[10px] text-slate-400 font-semibold">
              ยื่นเมื่อ {request.created_at}
            </span>
          </div>

          <div className="space-y-2.5">
            {steps.map((s) => {
              const isApproved = s.status === 'approved' && !s.autoSkipped;
              const isRejected = s.status === 'rejected';
              const isCurrent =
                request.overall_status === 'pending' && request.current_step === s.step;

              return (
                <div
                  key={s.step}
                  className={`rounded-2xl p-3 border flex items-start justify-between gap-3 ${
                    s.autoSkipped
                      ? 'bg-sky-50/70 border-sky-200'
                      : isApproved
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : isRejected
                      ? 'bg-rose-50/70 border-rose-200'
                      : isCurrent
                      ? 'bg-amber-50/80 border-amber-300 ring-1 ring-amber-300/60'
                      : 'bg-slate-50/60 border-slate-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        s.autoSkipped
                          ? 'bg-sky-500 text-white'
                          : isApproved
                          ? 'bg-emerald-500 text-white'
                          : isRejected
                          ? 'bg-rose-500 text-white'
                          : isCurrent
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {s.autoSkipped ? '⏭' : isApproved ? '✓' : isRejected ? '✕' : s.step}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        ขั้นที่ {s.step}: {s.roleTitle}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">{s.name}</p>
                      {s.remark && (
                        <p className="text-[10px] text-slate-500 mt-1 bg-white/80 rounded-lg px-2 py-1 border border-slate-200/70">
                          หมายเหตุ: {s.remark}
                        </p>
                      )}
                      {s.actedAt && (
                        <p className="text-[9px] text-slate-400 mt-1">เวลา: {s.actedAt}</p>
                      )}
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      s.autoSkipped
                        ? 'bg-sky-100 text-sky-700'
                        : isApproved
                        ? 'bg-emerald-100 text-emerald-700'
                        : isRejected
                        ? 'bg-rose-100 text-rose-700'
                        : isCurrent
                        ? 'bg-amber-200 text-amber-900'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {s.autoSkipped
                      ? 'ข้ามขั้น 1'
                      : isApproved
                      ? 'อนุมัติแล้ว'
                      : isRejected
                      ? 'ไม่อนุมัติ'
                      : isCurrent
                      ? 'รอพิจารณา'
                      : 'รอคิว'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Card 3: 3-Point Evidence Photos */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-3">
          <h2 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
            <ImageIcon className="w-4 h-4 text-[#0066CC]" />
            <span>หลักฐานภาพประกอบ (3 จุด)</span>
          </h2>

          <div className="grid grid-cols-3 gap-2.5">
            {evidencePhotos.map((item) => (
              <div
                key={item.label}
                className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100 flex flex-col items-center text-center"
              >
                <p className="text-[10px] font-bold text-slate-600 mb-2 leading-tight">
                  {item.label}
                </p>
                {item.url ? (
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(item.url!)}
                    className="w-full aspect-square rounded-xl overflow-hidden border border-slate-200 hover:opacity-90 transition-opacity cursor-pointer bg-white"
                  >
                    <img
                      src={item.url}
                      alt={item.label}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <div className="w-full aspect-square rounded-xl border border-dashed border-slate-200 flex items-center justify-center text-[10px] text-slate-400">
                    ไม่มีรูปภาพ
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Card 4: Gate Scan Audit Logs (if any) */}
        {gateLogs.length > 0 && (
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-2.5">
            <h2 className="text-xs font-extrabold text-slate-900">ประวัติการสแกนผ่านไม้กั้น</h2>
            <div className="space-y-2">
              {gateLogs.map((log) => (
                <div
                  key={log.id}
                  className="bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-100 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-800">
                      {log.direction === 'exit' ? '🚪 ขาออกนอกวิทยาลัย' : '🏫 ขากลับเข้าวิทยาลัย'}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{log.gate_opened_at}</p>
                  </div>
                  {log.similarity_score != null && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                      AI {(Number(log.similarity_score) * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          {canOpenTrip && (
            <Link
              href={`/trip/${request.id}`}
              className="px-4 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Navigation className="w-4 h-4" />
              <span>เปิดหน้าเดินทางสด (Live Trip)</span>
            </Link>
          )}

          {canCancel && !showCancelConfirm && (
            <button
              type="button"
              onClick={() => setShowCancelConfirm(true)}
              className="px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              <span>ยกเลิกคำขอนี้</span>
            </button>
          )}
        </div>

        {/* Inline Cancel Confirmation */}
        {showCancelConfirm && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3">
            <p className="text-xs font-bold text-rose-900">
              ยืนยันการยกเลิกคำร้อง {request.request_code} ใช่หรือไม่?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleCancelRequest}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isCancelling ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกคำขอ'}
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setShowCancelConfirm(false)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                ไม่ยกเลิก
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Fullscreen Image Preview Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={previewUrl}
            alt="ภาพหลักฐานขยาย"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

export default function RequestDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-2 text-slate-500">
            <Loader2 className="w-7 h-7 animate-spin text-[#0066CC]" />
            <p className="text-xs font-medium">กำลังโหลดรายละเอียดคำร้อง...</p>
          </div>
        </div>
      }
    >
      <RequestDetailContent />
    </Suspense>
  );
}
