'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  ScanFace,
  UserCheck,
  Bell,
  RefreshCw,
  LogOut,
  Camera,
  CheckCircle2,
  ShieldCheck,
  ChevronRight,
  Sparkles,
  Lock,
  Eye,
  ImagePlus,
  Trash2,
  X,
  Loader2,
} from 'lucide-react';
import BankingFaceKycModal from '@/components/BankingFaceKycModal';
import UserAvatar, { isCustomAvatarUrl } from '@/components/UserAvatar';
import { compressImageFile } from '@/lib/imageCompressor';
import {
  loadFaceModels,
  detectSingleFaceFromVideo,
  extractFaceDescriptorFromImageSrc,
  findBestFaceMatch,
  EnrolledFaceRecord,
} from '@/lib/faceRecognition';

export default function ProfilePage() {
  const router = useRouter();
  const { user, isLoading, logout, refreshUsers } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [user, isLoading, router]);

  const [autoOpenGate, setAutoOpenGate] = useState(true);
  const [notifyParents, setNotifyParents] = useState(true);

  // Modals
  const [showTestScanModal, setShowTestScanModal] = useState(false);
  const [testScanState, setTestScanState] = useState<'idle' | 'scanning' | 'success' | 'failed'>('idle');
  const [testScanMsg, setTestScanMsg] = useState('');
  const [similarityScore, setSimilarityScore] = useState(0);
  const testScanVideoRef = useRef<HTMLVideoElement | null>(null);
  const testScanStreamRef = useRef<MediaStream | null>(null);
  const testScanActiveRef = useRef<boolean>(false);

  const [showReEnrollModal, setShowReEnrollModal] = useState(false);
  const [showPdpaModal, setShowPdpaModal] = useState(false);
  const [pdpaConsent, setPdpaConsent] = useState(Boolean(user?.pdpa_consented));

  // Avatar Menu & Photo Preview Modals
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);
  const [showAvatarPreview, setShowAvatarPreview] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarCameraInputRef = useRef<HTMLInputElement | null>(null);
  const avatarUploadInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user?.id) return;

    setAvatarBusy(true);
    try {
      const compressed = await compressImageFile(file);
      const formData = new FormData();
      formData.append('file', compressed, compressed.name || `avatar-${Date.now()}.webp`);

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const uploadData = await uploadRes.json();
      const uploadedUrl = uploadData.url || uploadData.fileUrl;
      if (!uploadData.success || !uploadedUrl) {
        alert(uploadData.error || 'อัปโหลดรูปโปรไฟล์ไม่สำเร็จ');
        return;
      }

      const saveRes = await fetch('/api/users/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, avatar_url: uploadedUrl }),
      });
      const saveData = await saveRes.json();
      if (saveData.success) {
        await refreshUsers();
        setShowAvatarMenu(false);
      } else {
        alert(saveData.error || 'บันทึกรูปโปรไฟล์ไม่สำเร็จ');
      }
    } catch (err) {
      console.error('Avatar upload error:', err);
      alert('เกิดข้อผิดพลาดในการอัปโหลดรูปโปรไฟล์');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleResetAvatar = async () => {
    if (!user?.id || avatarBusy) return;
    setAvatarBusy(true);
    try {
      const res = await fetch('/api/users/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, avatar_url: null }),
      });
      const data = await res.json();
      if (data.success) {
        await refreshUsers();
        setShowAvatarMenu(false);
      }
    } catch (err) {
      console.error('Reset avatar error:', err);
    } finally {
      setAvatarBusy(false);
    }
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  const getInitials = (name?: string) => {
    if (!name) return 'นศ';
    const parts = name.split(' ');
    if (parts.length >= 2) {
      return parts[0].charAt(0) + parts[1].charAt(0);
    }
    return name.slice(0, 2);
  };

  const stopTestScanCamera = () => {
    testScanActiveRef.current = false;
    if (testScanStreamRef.current) {
      testScanStreamRef.current.getTracks().forEach((t) => t.stop());
      testScanStreamRef.current = null;
    }
  };

  const closeTestScanModal = () => {
    stopTestScanCamera();
    setShowTestScanModal(false);
  };

  const handleTestScan = async () => {
    setShowTestScanModal(true);
    setTestScanState('scanning');
    setTestScanMsg('กำลังเปิดกล้องและโหลดโมเดล AI...');
    setSimilarityScore(0);
    testScanActiveRef.current = true;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      if (!testScanActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      testScanStreamRef.current = stream;
      if (testScanVideoRef.current) {
        testScanVideoRef.current.srcObject = stream;
        await testScanVideoRef.current.play().catch(() => {});
      }

      await loadFaceModels();
      const embRes = await fetch('/api/face/embeddings');
      const embData = await embRes.json();
      const allList: EnrolledFaceRecord[] = embData.success && Array.isArray(embData.embeddings) ? embData.embeddings : [];
      const myRecord = allList.find((e) => e.user_id === user?.id);

      if (!myRecord) {
        stopTestScanCamera();
        setTestScanState('failed');
        setTestScanMsg('บัญชีนี้ยังไม่ได้ลงทะเบียนใบหน้า กรุณากด "ลงทะเบียนใบหน้าใหม่" ก่อนครับ');
        return;
      }

      let myVec = myRecord.embedding_vector;
      if ((!myVec || myVec.length !== 128) && myRecord.snapshot_straight) {
        try {
          myVec = await extractFaceDescriptorFromImageSrc(myRecord.snapshot_straight);
          if (myVec && myVec.length === 128) {
            fetch('/api/face/embeddings', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: myRecord.user_id, embedding_vector: myVec }),
            }).catch(() => {});
          }
        } catch {}
      }

      if (!myVec || myVec.length !== 128) {
        stopTestScanCamera();
        setTestScanState('failed');
        setTestScanMsg('ไม่พบข้อมูลใบหน้า 128-D กรุณาลงทะเบียนใบหน้าใหม่อีกครั้งครับ');
        return;
      }

      setTestScanMsg('กรุณามองตรงไปที่กล้อง กำลังเทียบกับใบหน้าที่ลงทะเบียน...');
      const myEnrolled: EnrolledFaceRecord[] = [{ ...myRecord, embedding_vector: myVec }];

      for (let attempt = 0; attempt < 12 && testScanActiveRef.current; attempt++) {
        await new Promise((r) => setTimeout(r, 500));
        if (!testScanActiveRef.current || !testScanVideoRef.current) break;
        const det = await detectSingleFaceFromVideo(testScanVideoRef.current);
        if (!det) continue;

        const match = findBestFaceMatch(det.descriptor, myEnrolled, 0.55);
        const pct = Math.round(match.similarityScore * 1000) / 10;
        setSimilarityScore(pct);
        stopTestScanCamera();
        if (match.matched) {
          setTestScanState('success');
          setTestScanMsg('ใบหน้าตรงกับข้อมูลที่ลงทะเบียนไว้ พร้อมใช้งานที่ประตู 1 ครับ');
        } else {
          setTestScanState('failed');
          setTestScanMsg(`ใบหน้าไม่ตรงกับบัญชีนี้ (ความคล้าย ${pct}%) กรุณาลองใหม่ในที่แสงสว่างเพียงพอ`);
        }
        return;
      }

      if (testScanActiveRef.current) {
        stopTestScanCamera();
        setTestScanState('failed');
        setTestScanMsg('ไม่พบใบหน้าหน้ากล้อง กรุณามองตรงและลองใหม่อีกครั้งครับ');
      }
    } catch (err) {
      console.error('Profile test scan error:', err);
      stopTestScanCamera();
      setTestScanState('failed');
      setTestScanMsg('ไม่สามารถเปิดกล้องได้ กรุณาตรวจสอบสิทธิ์การใช้กล้องครับ');
    }
  };

  const startReEnrollCamera = () => {
    setShowReEnrollModal(true);
  };

  const closeReEnrollCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
    }
    setShowReEnrollModal(false);
  };

  const handleConfirmPdpa = async () => {
    if (!user) return;
    try {
      const res = await fetch('/api/users/pdpa-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, consent: true }),
      });
      const data = await res.json();
      if (data.success) {
        setPdpaConsent(true);
        setShowPdpaModal(false);
        await refreshUsers();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleLogout = () => {
    logout();
    router.push('/login');
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6 w-full mx-auto">
      {/* Top Header Section (Screen 4 Header) */}
      <div className="flex items-center justify-between pt-2">
        <h2 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
          ข้อมูลนักศึกษา & ใบหน้า AI
        </h2>

        {/* Right Button "ทดสอบสแกน" */}
        <button
          onClick={handleTestScan}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 text-[#0066CC] border border-blue-200 rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
        >
          <ScanFace className="w-4 h-4 text-[#0066CC]" />
          <span>ทดสอบสแกน</span>
        </button>
      </div>

      {/* Responsive 2-Column Grid on Tablet/Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6 items-start">
        {/* Left Column: Main Profile Card */}
        <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm text-center">
        {/* Large Interactive Avatar with Camera Badge */}
        <button
          type="button"
          onClick={() => setShowAvatarMenu(true)}
          className="relative w-24 h-24 mx-auto mb-3 block group cursor-pointer focus:outline-none"
          title="แตะเพื่อดูหรือเปลี่ยนรูปโปรไฟล์"
        >
          <div className="w-full h-full rounded-full bg-slate-100 border-4 border-[#0066CC] overflow-hidden shadow-sm transition-transform group-hover:scale-[1.03]">
            <UserAvatar
              src={user?.avatar_url}
              alt={user?.full_name || 'รูปโปรไฟล์'}
              className="w-full h-full"
            />
          </div>
          <div className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#0066CC] group-hover:bg-[#0055B3] text-white flex items-center justify-center border-2 border-white shadow-sm transition-colors">
            {avatarBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
          </div>
        </button>

        {/* Hidden Inputs for Native Camera & Gallery Upload */}
        <input
          type="file"
          ref={avatarCameraInputRef}
          accept="image/*"
          capture="user"
          onChange={handleAvatarFileSelected}
          className="hidden"
        />
        <input
          type="file"
          ref={avatarUploadInputRef}
          accept="image/*"
          onChange={handleAvatarFileSelected}
          className="hidden"
        />

        <h3 className="text-lg font-bold text-slate-900">
          {user?.full_name || 'นายอัครชา เปมะวิภาต'}
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          รหัสนักศึกษา {user?.username || '6731901001'} • {user?.group_code || 'ปวส.2/1'}
        </p>
        <p className="text-xs font-medium text-[#0066CC] mt-0.5">
          {user?.department_name || 'แผนกวิชาเทคโนโลยีธุรกิจดิจิทัล'} • วก.องครักษ์
        </p>

        {/* PDPA Consent Badge */}
        <div className="mt-3">
          {pdpaConsent || user?.pdpa_consented ? (
            <button
              onClick={() => setShowPdpaModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold hover:bg-emerald-100 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>ยินยอมรับทราบนโยบาย PDPA แล้ว ✓</span>
            </button>
          ) : (
            <button
              onClick={() => setShowPdpaModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[11px] font-semibold hover:bg-amber-100 transition-colors animate-pulse"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
              <span>กดยืนยันรับทราบนโยบาย PDPA (จำเป็น)</span>
            </button>
          )}
        </div>

        {/* 3 Stats Boxes (Screen 4 Stats) */}
        <div className="grid grid-cols-3 gap-2.5 mt-5">
          <div className="bg-[#F8FAFC] rounded-2xl p-3 text-center border border-slate-100">
            <p className="text-base font-extrabold text-[#0066CC]">4 ครั้ง</p>
            <p className="text-[10px] text-slate-400 mt-0.5">ขออนุญาตเทอมนี้</p>
          </div>
          <div className="bg-[#F8FAFC] rounded-2xl p-3 text-center border border-slate-100">
            <p className="text-base font-extrabold text-slate-800">100%</p>
            <p className="text-[10px] text-slate-400 mt-0.5">กลับตรงเวลา</p>
          </div>
          <div className="bg-[#F8FAFC] rounded-2xl p-3 text-center border border-slate-100">
            <p className="text-base font-extrabold text-[#10B981]">12 ครั้ง</p>
            <p className="text-[10px] text-slate-400 mt-0.5">ผ่านไม้กั้น AI</p>
          </div>
        </div>
      </div>

      {/* Right Column: Settings Card & Logout */}
      <div className="space-y-4">
        {/* Settings Card ("ข้อมูลที่ปรึกษา & การตั้งค่าใบหน้า") */}
        <div className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-4">
        <h4 className="text-xs font-bold text-slate-800">
          ข้อมูลที่ปรึกษา & การตั้งค่าใบหน้า
        </h4>

        {/* Row 1: Advisor Connected */}
        <div className="flex items-center justify-between py-1">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0066CC] flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-800">ครูที่ปรึกษาผู้อนุมัติ</p>
              <p className="text-[10px] text-slate-400">ครูอรรถเมธ ตะโกนา (แผนก ทธด.)</p>
            </div>
          </div>
          <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-[11px] font-semibold rounded-full border border-emerald-200">
            เชื่อมต่อแล้ว
          </span>
        </div>

        {/* Row 4: Re-enroll Face */}
        <button
          onClick={startReEnrollCamera}
          className="w-full flex items-center justify-between py-1 text-left group"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center group-hover:bg-blue-50 group-hover:text-[#0066CC] transition-colors">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-800">อัปเดตข้อมูลใบหน้า (Re-enroll Face)</p>
              <p className="text-[10px] text-slate-400">อัปเดตล่าสุด: วันนี้ (10 พ.ย. 2569)</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
        </button>

        {/* Row 5: View PDPA Policy */}
        <button
          onClick={() => setShowPdpaModal(true)}
          className="w-full flex items-center justify-between py-1 text-left group"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-100 transition-colors">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-800">นโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)</p>
              <p className="text-[10px] text-slate-400">ชีวมิติใบหน้า & พิกัดตำแหน่งเฉพาะช่วงเวลา</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
        </button>
      </div>

      {/* Logout Button */}
      <button
        onClick={handleLogout}
        className="w-full py-3 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-2xs"
      >
        <LogOut className="w-4 h-4" />
        <span>ออกจากระบบ</span>
      </button>
      </div>
      </div>

      {/* Real 128-D Test Scan Modal */}
      {showTestScanModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 max-w-xs w-full text-center shadow-xl space-y-3">
            {testScanState === 'scanning' ? (
              <div className="relative aspect-square w-44 mx-auto rounded-full overflow-hidden border-4 border-blue-500 bg-black shadow-md">
                <video
                  ref={testScanVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <div className="absolute inset-0 border-4 border-cyan-400/50 rounded-full animate-pulse pointer-events-none" />
              </div>
            ) : (
              <div
                className={`w-20 h-20 rounded-full border-4 mx-auto flex items-center justify-center ${
                  testScanState === 'success'
                    ? 'bg-emerald-50 border-emerald-500'
                    : 'bg-rose-50 border-rose-400'
                }`}
              >
                {testScanState === 'success' ? (
                  <CheckCircle2 className="w-10 h-10 text-emerald-600" />
                ) : (
                  <ScanFace className="w-10 h-10 text-rose-500" />
                )}
              </div>
            )}

            <h3 className="font-bold text-slate-800 text-sm">
              {testScanState === 'scanning'
                ? 'กำลังทดสอบสแกนใบหน้าจริง...'
                : testScanState === 'success'
                ? 'ผลการตรวจสอบใบหน้า AI: ผ่าน ✓'
                : 'ผลการตรวจสอบใบหน้า AI: ไม่ผ่าน'}
            </h3>

            {testScanState === 'scanning' && (
              <p className="text-[11px] text-slate-500">{testScanMsg}</p>
            )}

            {testScanState === 'success' && (
              <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-800">
                <p className="font-bold">ค่าความเหมือนจริง: {similarityScore}%</p>
                <p className="text-[11px] text-emerald-600 mt-0.5">{testScanMsg}</p>
              </div>
            )}

            {testScanState === 'failed' && (
              <div className="p-3 bg-rose-50 rounded-2xl border border-rose-200 text-xs text-rose-700">
                <p className="font-semibold">{testScanMsg}</p>
              </div>
            )}

            <button
              type="button"
              onClick={closeTestScanModal}
              className="w-full py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Banking e-KYC Face Liveness Modal */}
      <BankingFaceKycModal
        isOpen={showReEnrollModal}
        onClose={() => setShowReEnrollModal(false)}
        userId={user?.id}
        studentName={user?.full_name}
        onSuccess={() => {
          refreshUsers();
        }}
      />

      {/* PDPA Policy Modal */}
      {showPdpaModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-xs space-y-3 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center gap-2 text-blue-600 font-bold text-sm">
              <ShieldCheck className="w-5 h-5" />
              <span>นโยบายความยินยอมข้อมูลส่วนบุคคล (PDPA)</span>
            </div>
            <p className="text-slate-600 leading-relaxed text-[11px]">
              วิทยาลัยการอาชีพองครักษ์ ขอความยินยอมในการจัดเก็บและประมวลผลข้อมูลส่วนบุคคลของนักศึกษาเพื่อความปลอดภัยในการออกนอกสถานศึกษา:
            </p>
            <div className="bg-slate-50 p-3 rounded-2xl space-y-2 border border-slate-200/80 text-[11px]">
              <div className="flex items-start gap-1.5">
                <span className="font-bold text-slate-800 shrink-0">1. ข้อมูลชีวมิติ (Biometrics):</span>
                <span className="text-slate-600">จัดเก็บเวกเตอร์คุณลักษณะใบหน้า AI 512 มิติ สำหรับสแกนเปิดไม้กั้นอัตโนมัติ</span>
              </div>
              <div className="flex items-start gap-1.5">
                <span className="font-bold text-slate-800 shrink-0">2. พิกัดตำแหน่ง (GPS):</span>
                <span className="text-slate-600">ตรวจสอบพิกัดเฉพาะเมื่อกดเช็คอินถึงสถานที่ปลายทางและหน้าป้อมยามวิทยาลัยเท่านั้น (ไม่ติดตามนอกเวลา)</span>
              </div>
              <div className="flex items-start gap-1.5">
                <span className="font-bold text-slate-800 shrink-0">3. การคุ้มครอง:</span>
                <span className="text-slate-600">ข้อมูลถูกเข้ารหัสและใช้เพื่อวัตถุประสงค์ความปลอดภัยและระเบียบวินัยตามข้อบังคับ สอศ. เท่านั้น</span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowPdpaModal(false)}
                className="flex-1 py-2.5 bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl"
              >
                ปิด
              </button>
              <button
                onClick={handleConfirmPdpa}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>ยอมรับและยินยอม</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Avatar Action Popup Modal (View / Take Photo / Upload / Reset) */}
      {showAvatarMenu && (
        <div
          onClick={() => !avatarBusy && setShowAvatarMenu(false)}
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-5 max-w-xs w-full shadow-2xl space-y-2.5 animate-fadeIn"
          >
            <div className="flex items-center justify-between pb-1 border-b border-slate-100">
              <span className="text-sm font-bold text-slate-800">รูปโปรไฟล์</span>
              <button
                type="button"
                onClick={() => setShowAvatarMenu(false)}
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => {
                setShowAvatarMenu(false);
                setShowAvatarPreview(true);
              }}
              className="w-full py-3 px-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <Eye className="w-4 h-4" />
              </div>
              <span>ดูรูปโปรไฟล์</span>
            </button>

            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => avatarCameraInputRef.current?.click()}
              className="w-full py-3 px-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </div>
              <span>{avatarBusy ? 'กำลังบันทึกรูปภาพ...' : 'ถ่ายรูปโปรไฟล์'}</span>
            </button>

            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => avatarUploadInputRef.current?.click()}
              className="w-full py-3 px-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
            >
              <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <ImagePlus className="w-4 h-4" />
              </div>
              <span>{avatarBusy ? 'กำลังอัปโหลด...' : 'อัปโหลดรูปโปรไฟล์'}</span>
            </button>

            {isCustomAvatarUrl(user?.avatar_url) && (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={handleResetAvatar}
                className="w-full py-3 px-3.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <span>ลบรูป (กลับเป็นรูปไม่ระบุตัวตน)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full-Size Profile Photo Viewer Modal */}
      {showAvatarPreview && (
        <div
          onClick={() => setShowAvatarPreview(false)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-64 h-64 sm:w-72 sm:h-72 rounded-full overflow-hidden border-4 border-white/80 shadow-2xl bg-slate-200"
          >
            <UserAvatar
              src={user?.avatar_url}
              alt={user?.full_name || 'รูปโปรไฟล์'}
              className="w-full h-full"
            />
          </div>
          <p className="text-white font-bold text-sm mt-4">{user?.full_name || 'ผู้ใช้งาน'}</p>
          <p className="text-slate-300 text-xs mt-1">แตะที่ใดก็ได้เพื่อปิด</p>
        </div>
      )}
    </div>
  );
}
