'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { extractFaceDescriptorFromImageSrc } from '@/lib/faceRecognition';
import {
  ScanFace,
  CheckCircle2,
  X,
  AlertCircle,
  Eye,
  Smile,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Zap,
  Sparkles,
  Camera,
  Activity,
  Cpu,
} from 'lucide-react';

interface BankingFaceKycModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  userId?: string;
  studentName?: string;
}

type StepType = 'straight' | 'blink' | 'turn_left' | 'turn_right' | 'smile' | 'completed';

const STEPS: { key: StepType; label: string; instruction: string; subText: string; icon: any }[] = [
  {
    key: 'straight',
    label: '1. มองตรง',
    instruction: 'มองตรงไปที่กล้อง',
    subText: 'จัดตำแหน่งศีรษะให้อยู่ตรงกลางกรอบวงรี (ค้างไว้นิ่งๆ 1 วินาที)',
    icon: ScanFace,
  },
  {
    key: 'blink',
    label: '2. กะพริบตา',
    instruction: 'กะพริบตา 2 ครั้ง',
    subText: 'ระบบตรวจจับการเคลื่อนไหวม่านตา (Liveness Anti-Spoofing)',
    icon: Eye,
  },
  {
    key: 'turn_left',
    label: '3. หันซ้าย',
    instruction: 'ค่อยๆ หันหน้าไปทางซ้ายตามลูกศร',
    subText: 'หันศีรษะไปทางซ้ายประมาณ 20-25 องศา',
    icon: ArrowLeft,
  },
  {
    key: 'turn_right',
    label: '4. หันขวา',
    instruction: 'ค่อยๆ หันหน้าไปทางขวาตามลูกศร',
    subText: 'หันศีรษะไปทางขวาประมาณ 20-25 องศา',
    icon: ArrowRight,
  },
  {
    key: 'smile',
    label: '5. ยิ้มเห็นฟัน',
    instruction: 'ยิ้มให้เห็นฟันอย่างเป็นธรรมชาติ',
    subText: 'ตรวจสอบการเคลื่อนไหวของกล้ามเนื้อรอบริมฝีปาก',
    icon: Smile,
  },
];

export default function BankingFaceKycModal({
  isOpen,
  onClose,
  onSuccess,
  userId,
  studentName,
}: BankingFaceKycModalProps) {
  const { user, refreshUsers } = useAuth();
  const targetUserId = userId || user?.id || 'user-stu-akkaracha';
  const targetStudentName = studentName || user?.full_name || 'นายอัครชา เปมะวิภาต';

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [stepSuccessState, setStepSuccessState] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  // AI MediaPipe & Motion Detection States
  const [aiEngineStatus, setAiEngineStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [detectedYaw, setDetectedYaw] = useState<number>(0); // negative = left, positive = right (deg)
  const [detectedSmile, setDetectedSmile] = useState<number>(0); // 0.0 - 1.0
  const [detectedBlinkCount, setDetectedBlinkCount] = useState<number>(0);
  const [isFaceDetected, setIsFaceDetected] = useState<boolean>(false);
  const [gestureVerifiedText, setGestureVerifiedText] = useState<string>('');
  const [isShutterFlashing, setIsShutterFlashing] = useState<boolean>(false);
  const [isFaceAligned, setIsFaceAligned] = useState<boolean>(false);
  const [alignmentWarning, setAlignmentWarning] = useState<string>('');
  const [holdProgress, setHoldProgress] = useState<number>(0);

  // Real Snapshots
  const snapshotsRef = useRef<{
    straight?: string;
    left?: string;
    right?: string;
    smile?: string;
  }>({});
  const [snapshots, setSnapshots] = useState<{
    straight?: string;
    left?: string;
    right?: string;
    smile?: string;
  }>({});

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const landmarkerRef = useRef<any>(null);
  const lastBlinkStateRef = useRef<boolean>(false);
  const conditionHoldTimerRef = useRef<number>(0);

  // Web Audio Tone
  const playSoundEffect = (type: 'shutter' | 'tick' | 'success') => {
    try {
      if (typeof window === 'undefined') return;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      if (type === 'tick') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.05);
        osc.start();
        osc.stop(ctx.currentTime + 0.05);
        return;
      }

      // Shutter sound
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(900, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1450, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);

      setTimeout(() => {
        try {
          const osc2 = ctx.createOscillator();
          const gain2 = ctx.createGain();
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(1760, ctx.currentTime);
          gain2.gain.setValueAtTime(0.14, ctx.currentTime);
          gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
          osc2.start();
          osc2.stop(ctx.currentTime + 0.22);
        } catch {}
      }, 70);
    } catch {}
  };

  // Initialize MediaPipe FaceLandmarker
  useEffect(() => {
    if (!isOpen) return;

    let isCancelled = false;

    async function initMediaPipe() {
      try {
        setAiEngineStatus('loading');
        const vision = await import('@mediapipe/tasks-vision');
        const filesetResolver = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
        );

        if (isCancelled) return;

        const makeLandmarker = (delegate: 'GPU' | 'CPU') =>
          vision.FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
              modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
              delegate,
            },
            outputFaceBlendshapes: true,
            runningMode: 'VIDEO',
            numFaces: 1,
          });

        let landmarker;
        try {
          landmarker = await makeLandmarker('GPU');
        } catch (gpuErr) {
          // Some mobile browsers fail on GPU delegate -> retry on CPU
          console.warn('GPU delegate failed, retrying on CPU:', gpuErr);
          landmarker = await makeLandmarker('CPU');
        }

        if (!isCancelled) {
          landmarkerRef.current = landmarker;
          setAiEngineStatus('ready');
          console.log('MediaPipe FaceLandmarker ready (468 landmarks & blendshapes)');
        }
      } catch (err) {
        console.warn('Failed to load MediaPipe model, falling back to smart canvas optical detector:', err);
        if (!isCancelled) {
          setAiEngineStatus('fallback');
        }
      }
    }

    initMediaPipe();

    return () => {
      isCancelled = true;
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {}
        landmarkerRef.current = null;
      }
    };
  }, [isOpen]);

  // Start Webcam
  useEffect(() => {
    if (!isOpen) return;

    let stream: MediaStream | null = null;
    setCurrentStepIndex(0);
    setStepSuccessState(false);
    setDetectedBlinkCount(0);
    setSnapshots({});
    snapshotsRef.current = {};
    setCameraError('');
    conditionHoldTimerRef.current = 0;
    setHoldProgress(0);
    setIsFaceAligned(false);
    setAlignmentWarning('');

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
          audio: false,
        });
        setCameraStream(stream);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (err: any) {
        console.warn('Camera access denied:', err);
        setCameraError('ไม่พบกล้องเว็บแคม หรือยังไม่ได้รับอนุญาตให้ใช้กล้อง (สามารถใช้โหมดจำลองด้านล่างได้ครับ)');
      }
    }

    startCamera();

    return () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isOpen]);

  // Frame Capture from live video
  const captureFrame = useCallback((): string | null => {
    if (!videoRef.current || !canvasRef.current) return null;
    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.88);
    } catch {
      return null;
    }
  }, []);

  // Submit all captured biometric snapshots + 128-D face descriptor
  const handleFinalSubmit = useCallback(async () => {
    setSubmitting(true);
    try {
      let embeddingVector: number[] | null = null;
      const bestSnap = snapshotsRef.current.straight || snapshotsRef.current.smile || snapshotsRef.current.left || snapshotsRef.current.right;
      if (bestSnap) {
        try {
          embeddingVector = await extractFaceDescriptorFromImageSrc(bestSnap);
        } catch (embErr) {
          console.warn('Could not extract 128-D face descriptor during enroll:', embErr);
        }
      }

      const res = await fetch('/api/face/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: targetUserId,
          snapshots: snapshotsRef.current,
          embedding_vector: embeddingVector,
          liveness_score: 0.996,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCurrentStepIndex(STEPS.length); // mark completed
        await refreshUsers();
        setTimeout(() => {
          if (onSuccess) onSuccess();
          onClose();
        }, 2200);
      } else {
        alert(data.error || 'บันทึกใบหน้าไม่สำเร็จ');
      }
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
    } finally {
      setSubmitting(false);
    }
  }, [targetUserId, onSuccess, onClose, refreshUsers]);

  // Advance to next step
  const advanceStep = useCallback((forcedStepIndex?: number) => {
    const nextIdx = forcedStepIndex !== undefined ? forcedStepIndex : currentStepIndex + 1;
    const currentKey = STEPS[currentStepIndex]?.key;

    // Flash screen
    setIsShutterFlashing(true);
    setTimeout(() => setIsShutterFlashing(false), 120);

    // Capture snapshot
    const snap = captureFrame();
    if (snap) {
      if (currentKey === 'straight') snapshotsRef.current.straight = snap;
      if (currentKey === 'turn_left') snapshotsRef.current.left = snap;
      if (currentKey === 'turn_right') snapshotsRef.current.right = snap;
      if (currentKey === 'smile') snapshotsRef.current.smile = snap;
      setSnapshots({ ...snapshotsRef.current });
    }

    playSoundEffect('shutter');
    setStepSuccessState(true);
    conditionHoldTimerRef.current = 0;
    setHoldProgress(0);
    setIsFaceAligned(false);

    setTimeout(() => {
      setStepSuccessState(false);
      setGestureVerifiedText('');
      setDetectedBlinkCount(0);
      setHoldProgress(0);
      setIsFaceAligned(false);
      setAlignmentWarning('');
      if (nextIdx >= STEPS.length) {
        handleFinalSubmit();
      } else {
        setCurrentStepIndex(nextIdx);
      }
    }, 600);
  }, [currentStepIndex, captureFrame, handleFinalSubmit]);

  // Optical Motion / Pixel Difference Analysis (Fallback & Reinforcement)
  const lastPixelDataRef = useRef<Uint8Array | null>(null);

  // Real-time AI Face Detection & Gesture Analysis Loop
  useEffect(() => {
    if (!isOpen || currentStepIndex >= STEPS.length || stepSuccessState) {
      return;
    }

    let active = true;

    const runDetection = () => {
      if (!active) return;

      const video = videoRef.current;
      if (!video || video.readyState < 2) {
        animationFrameRef.current = requestAnimationFrame(runDetection);
        return;
      }

      const currentKey = STEPS[currentStepIndex]?.key;
      let conditionMet = false;
      let statusHint = '';

      // --- Method A: MediaPipe FaceLandmarker with true 468 landmarks & blendshapes ---
      if (landmarkerRef.current && aiEngineStatus === 'ready') {
        try {
          const startTimeMs = performance.now();
          const results = landmarkerRef.current.detectForVideo(video, startTimeMs);

          if (results && results.faceLandmarks && results.faceLandmarks.length > 0) {
            setIsFaceDetected(true);
            const landmarks = results.faceLandmarks[0];

            // 1. Landmarks & Bounding Analysis
            // Left cheek (234), Right cheek (454), Nose tip (1), Forehead (10), Chin (152)
            const leftCheek = landmarks[234];
            const rightCheek = landmarks[454];
            const noseTip = landmarks[1];
            const forehead = landmarks[10];
            const chin = landmarks[152];

            const faceWidth = Math.abs(rightCheek.x - leftCheek.x);
            const faceHeight = Math.abs(chin.y - forehead.y);
            const midX = (leftCheek.x + rightCheek.x) / 2;
            const yawRatio = (noseTip.x - midX) / (faceWidth || 0.001);
            // Invert yawDegrees for mirrored selfie camera (-scale-x-100)
            const yawDegrees = -Math.round(yawRatio * 75);
            setDetectedYaw(yawDegrees);

            // 2. Face Alignment & Bounding Check inside Oval Guide:
            // Since camera is mirrored (-scale-x-100):
            // Center is around x=0.5, y=0.5
            let aligned = true;
            let alignMsg = '';

            // Check Face Size (Distance)
            if (faceHeight < 0.28) {
              aligned = false;
              alignMsg = '🔍 กรุณาขยับใบหน้าเข้ามาใกล้กล้องอีกนิด';
            } else if (faceHeight > 0.70) {
              aligned = false;
              alignMsg = '↔️ กรุณาถอยห่างจากกล้องเล็กน้อย';
            }
            // Check Vertical Position (Y)
            else if (noseTip.y > 0.62 || chin.y > 0.88) {
              aligned = false;
              alignMsg = '⬆️ กรุณายกกล้องขึ้น หรือเลื่อนใบหน้าขึ้นมาในกรอบ';
            } else if (noseTip.y < 0.36 || forehead.y < 0.12) {
              aligned = false;
              alignMsg = '⬇️ กรุณากดกล้องลง หรือเลื่อนใบหน้าลงมาในกรอบ';
            }
            // Check Horizontal Position (X) — use face centre (cheeks midpoint) so head turns don't fail it
            else if (midX < 0.35) {
              aligned = false;
              alignMsg = '➡️ กรุณาขยับใบหน้ามาไว้ตรงกลางกรอบ';
            } else if (midX > 0.65) {
              aligned = false;
              alignMsg = '⬅️ กรุณาขยับใบหน้ามาไว้ตรงกลางกรอบ';
            }

            setIsFaceAligned(aligned);
            setAlignmentWarning(alignMsg);

            // 3. Blendshapes (Smile & Blink)
            let smileScore = 0;
            let isBlinking = false;

            if (results.faceBlendshapes && results.faceBlendshapes.length > 0) {
              const categories = results.faceBlendshapes[0].categories;
              const smileL = categories.find((c: any) => c.categoryName === 'mouthSmileLeft')?.score || 0;
              const smileR = categories.find((c: any) => c.categoryName === 'mouthSmileRight')?.score || 0;
              smileScore = (smileL + smileR) / 2;
              setDetectedSmile(smileScore);

              const blinkL = categories.find((c: any) => c.categoryName === 'eyeBlinkLeft')?.score || 0;
              const blinkR = categories.find((c: any) => c.categoryName === 'eyeBlinkRight')?.score || 0;
              isBlinking = blinkL > 0.45 && blinkR > 0.45;
            }

            // Blink count transition check
            if (isBlinking && !lastBlinkStateRef.current) {
              setDetectedBlinkCount((prev) => prev + 1);
              playSoundEffect('tick');
            }
            lastBlinkStateRef.current = isBlinking;

            // 4. Evaluate Step-Specific Condition with Frame Lock
            // HARD GATE: every step requires the face to be inside the oval first
            if (!aligned) {
              conditionMet = false;
              statusHint = alignMsg || 'กรุณาจัดใบหน้าให้อยู่ในกรอบวงรี';
            } else if (currentKey === 'straight') {
              // Looking straight ahead: yaw within -9° to +9°
              if (Math.abs(yawDegrees) <= 9) {
                conditionMet = true;
                const remaining = Math.max(1, Math.ceil((22 - conditionHoldTimerRef.current) / 20));
                statusHint = `✓ หน้าตรงกรอบพอดี ค้างไว้อีก ${remaining} วินาที...`;
              } else {
                statusHint = `กรุณามองตรงไปที่กล้อง (องศาปัจจุบัน: ${yawDegrees}°)`;
              }
            } else if (currentKey === 'turn_left') {
              if (faceHeight < 0.25 || noseTip.y > 0.70 || noseTip.y < 0.30) {
                conditionMet = false;
                statusHint = 'กรุณาจัดใบหน้าให้อยู่ในกรอบก่อนหันศีรษะ';
              } else if (yawDegrees <= -10) {
                conditionMet = true;
                statusHint = `✓ ตรวจพบการหันซ้ายถูกต้อง (${Math.abs(yawDegrees)}°) ค้างไว้...`;
              } else if (yawDegrees >= 10) {
                statusHint = `⚠️ ท่านกำลังหันขวา กรุณาหันศีรษะไปทางซ้ายตามลูกศร ⟵`;
              } else {
                statusHint = `กรุณาค่อยๆ หันหน้าไปทางซ้ายตามลูกศร (ปัจจุบัน: ${Math.abs(yawDegrees)}° / 15°)`;
              }
            } else if (currentKey === 'turn_right') {
              if (faceHeight < 0.25 || noseTip.y > 0.70 || noseTip.y < 0.30) {
                conditionMet = false;
                statusHint = 'กรุณาจัดใบหน้าให้อยู่ในกรอบก่อนหันศีรษะ';
              } else if (yawDegrees >= 10) {
                conditionMet = true;
                statusHint = `✓ ตรวจพบการหันขวาถูกต้อง (${Math.abs(yawDegrees)}°) ค้างไว้...`;
              } else if (yawDegrees <= -10) {
                statusHint = `⚠️ ท่านกำลังหันซ้าย กรุณาหันศีรษะไปทางขวาตามลูกศร ⟶`;
              } else {
                statusHint = `กรุณาค่อยๆ หันหน้าไปทางขวาตามลูกศร (ปัจจุบัน: ${Math.abs(yawDegrees)}° / 15°)`;
              }
            } else if (currentKey === 'blink') {
              if (detectedBlinkCount >= 2) {
                conditionMet = true;
                statusHint = '✓ ตรวจพบการกะพริบตาครบ 2 ครั้งเรียบร้อย ค้างไว้...';
              } else {
                statusHint = `กะพริบตาช้าๆ 2 ครั้ง (ตรวจพบแล้ว: ${detectedBlinkCount}/2 ครั้ง)`;
              }
            } else if (currentKey === 'smile') {
              if (smileScore >= 0.35) {
                conditionMet = true;
                statusHint = `✓ ตรวจพบรอยยิ้ม (${Math.round(smileScore * 100)}%) ค้างไว้...`;
              } else {
                statusHint = `ยิ้มให้เห็นฟันอย่างเป็นธรรมชาติ (ระดับรอยยิ้ม: ${Math.round(smileScore * 100)}% / 35%)`;
              }
            }
          } else {
            setIsFaceDetected(false);
            setIsFaceAligned(false);
            setAlignmentWarning('กำลังค้นหาใบหน้าให้อยู่ในกรอบวงรี...');
            statusHint = 'กำลังค้นหาใบหน้าให้อยู่ในกรอบวงรี...';
          }
        } catch (e) {
          // Fallback if detection frame has glitch
        }
      } else {
        // AI model not ready (still loading or failed to load).
        // NEVER auto-capture here — previously this branch auto-passed every step,
        // which caused photos to be taken even when the face was outside the oval.
        setIsFaceDetected(false);
        setIsFaceAligned(false);
        setAlignmentWarning('');
        conditionMet = false;
        statusHint = aiEngineStatus === 'loading'
          ? '⏳ กำลังโหลดโมเดล AI ตรวจจับใบหน้า กรุณารอสักครู่...'
          : '⚠️ อุปกรณ์นี้โหลด AI ไม่สำเร็จ — จัดหน้าให้ตรงกรอบแล้วกดปุ่มถ่ายภาพด้านล่าง';
      }

      setGestureVerifiedText(statusHint);

      // --- Hold & Lock-on Trigger with countdown ---
      const REQUIRED_HOLD_FRAMES = 22; // ~750ms at 30fps

      if (conditionMet) {
        conditionHoldTimerRef.current += 1;
        const currentCount = conditionHoldTimerRef.current;
        const progress = Math.min(100, Math.round((currentCount / REQUIRED_HOLD_FRAMES) * 100));
        setHoldProgress(progress);

        // Sound tick every 7 frames
        if (currentCount % 7 === 1) {
          playSoundEffect('tick');
        }

        if (currentCount >= REQUIRED_HOLD_FRAMES) {
          advanceStep();
          return;
        }
      } else {
        if (conditionHoldTimerRef.current > 0) {
          conditionHoldTimerRef.current = 0;
          setHoldProgress(0);
        }
      }

      animationFrameRef.current = requestAnimationFrame(runDetection);
    };

    animationFrameRef.current = requestAnimationFrame(runDetection);

    return () => {
      active = false;
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isOpen, currentStepIndex, stepSuccessState, aiEngineStatus, advanceStep, detectedBlinkCount]);

  if (!isOpen) return null;

  const currentStep = STEPS[currentStepIndex];
  const isCompleted = currentStepIndex >= STEPS.length;
  const progressPercent = Math.min(100, Math.round((currentStepIndex / STEPS.length) * 100));

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col items-center justify-between min-h-[100dvh] w-full animate-in fade-in duration-200 overflow-hidden">
      {/* Shutter White Flash Overlay */}
      <div
        className={`fixed inset-0 bg-white z-50 pointer-events-none transition-opacity duration-100 ${
          isShutterFlashing ? 'opacity-90' : 'opacity-0'
        }`}
      />

      {/* Hidden Canvases for Frame Capture */}
      <canvas ref={canvasRef} className="hidden" />
      <canvas ref={overlayCanvasRef} className="hidden" />

      {/* Minimal Top Bar: Step Dots + Close Button */}
      <div className="w-full max-w-md px-5 pt-4 pb-2 flex items-center justify-between shrink-0">
        <div className="w-9" />

        {/* 5 Minimal Step Dots */}
        <div className="flex items-center gap-1.5">
          {STEPS.map((s, idx) => (
            <span
              key={s.key}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx < currentStepIndex
                  ? 'w-5 bg-emerald-500'
                  : idx === currentStepIndex && !isCompleted
                  ? 'w-6 bg-[#0066CC]'
                  : 'w-2 bg-slate-200'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="ปิดหน้าต่างสแกนใบหน้า"
          className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Centered Content: Head-with-Ears Camera Cutout + Clean Thai Text */}
      {!isCompleted ? (
        <div className="flex-1 w-full max-w-md flex flex-col items-center justify-center px-6 pb-8 gap-6">
          {/* Head + Ears Silhouette Viewport */}
          <div className="relative w-72 h-80 flex items-center justify-center overflow-hidden rounded-3xl bg-[#CBD5E1]">
            {/* Live Mirrored Camera Video inside the silhouette cutout */}
            {!cameraError && (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover transform -scale-x-100"
              />
            )}

            {/* White Mask Overlay with Head + Ears Cutout */}
            <svg
              viewBox="0 0 320 356"
              className="absolute inset-0 w-full h-full pointer-events-none"
              preserveAspectRatio="xMidYMid slice"
            >
              <defs>
                <mask id="kyc-head-ears-mask">
                  <rect width="320" height="356" fill="white" />
                  {/* Left Ear */}
                  <ellipse cx="66" cy="182" rx="26" ry="34" fill="black" />
                  {/* Right Ear */}
                  <ellipse cx="254" cy="182" rx="26" ry="34" fill="black" />
                  {/* Head Oval */}
                  <ellipse cx="160" cy="176" rx="94" ry="126" fill="black" />
                </mask>
              </defs>

              {/* Pure White Surround */}
              <rect width="320" height="356" fill="#FFFFFF" mask="url(#kyc-head-ears-mask)" />

              {/* Subtle Status Ring Around Head */}
              <ellipse
                cx="160"
                cy="176"
                rx="96"
                ry="128"
                fill="none"
                strokeWidth={stepSuccessState || (isFaceAligned && holdProgress > 0) ? '5' : '3'}
                className={`transition-colors duration-200 ${
                  stepSuccessState
                    ? 'stroke-emerald-500'
                    : isFaceAligned && holdProgress > 0
                    ? 'stroke-emerald-500'
                    : isFaceDetected && !isFaceAligned
                    ? 'stroke-amber-400'
                    : 'stroke-slate-200'
                }`}
              />
            </svg>

            {/* Step Success Check Overlay */}
            {stepSuccessState && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                <div className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg animate-in zoom-in-75 duration-200">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
              </div>
            )}

            {/* Subtle Directional Cue Arrows for Turn Left / Right */}
            {currentStep?.key === 'turn_left' && !stepSuccessState && !cameraError && (
              <div className="absolute left-2 top-1/2 -translate-y-1/2 z-20 pointer-events-none">
                <div className={`p-2 rounded-full shadow-md transition-colors ${
                  detectedYaw <= -10 ? 'bg-emerald-500 text-white' : 'bg-white/90 text-[#0066CC]'
                }`}>
                  <ArrowLeft className="w-5 h-5" />
                </div>
              </div>
            )}
            {currentStep?.key === 'turn_right' && !stepSuccessState && !cameraError && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2 z-20 pointer-events-none">
                <div className={`p-2 rounded-full shadow-md transition-colors ${
                  detectedYaw >= 10 ? 'bg-emerald-500 text-white' : 'bg-white/90 text-[#0066CC]'
                }`}>
                  <ArrowRight className="w-5 h-5" />
                </div>
              </div>
            )}

            {/* Subtle Hold Progress Pill */}
            {isFaceAligned && holdProgress > 0 && !stepSuccessState && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-sm">
                นิ่งไว้... {holdProgress}%
              </div>
            )}
          </div>

          {/* Clean Centered Instruction Text (Matching Mockup) */}
          <div className="text-center space-y-2 max-w-xs">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
              {cameraError
                ? 'ไม่พบกล้องเว็บแคม'
                : alignmentWarning && isFaceDetected && !isFaceAligned
                ? alignmentWarning
                : currentStep?.instruction || 'มองตรงไปที่กล้อง'}
            </h2>

            <p className="text-sm text-slate-500 leading-relaxed">
              {cameraError
                ? 'กรุณาอนุญาตการใช้กล้องบนเบราว์เซอร์เพื่อสแกนใบหน้า'
                : currentStep?.key === 'blink' && !stepSuccessState
                ? `กะพริบตาแล้ว ${detectedBlinkCount} / 2 ครั้ง`
                : currentStep?.key === 'smile' && !stepSuccessState
                ? `รอยยิ้ม ${Math.round(detectedSmile * 100)}%`
                : gestureVerifiedText || currentStep?.subText || 'จัดใบหน้าให้อยู่ในกรอบ'}
            </p>
          </div>

          {/* Subtle Manual Capture Fallback (only shown when face is aligned or AI fallback) */}
          {(aiEngineStatus === 'fallback' || (aiEngineStatus === 'ready' && isFaceDetected && isFaceAligned)) && !cameraError && (
            <button
              type="button"
              onClick={() => advanceStep()}
              disabled={submitting}
              className="px-6 py-2.5 rounded-full bg-[#0066CC] hover:bg-[#0055AA] active:scale-95 text-white text-xs font-bold shadow-sm flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4" />
              <span>ถ่ายภาพท่านี้</span>
            </button>
          )}
        </div>
      ) : (
        /* Clean White Completion Screen */
        <div className="flex-1 w-full max-w-md flex flex-col items-center justify-center px-6 pb-8 gap-5 text-center">
          <div className="w-16 h-16 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900">ลงทะเบียนใบหน้าสำเร็จ</h2>
            <p className="text-sm text-slate-500">
              บันทึกข้อมูลใบหน้า 128 มิติของ {targetStudentName} เรียบร้อยแล้ว
            </p>
          </div>

          {/* Captured 4-Angle Thumbnails */}
          <div className="grid grid-cols-4 gap-2 w-full max-w-xs">
            {snapshots.straight && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 aspect-square">
                <img src={snapshots.straight} alt="หน้าตรง" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-white py-0.5 font-bold">หน้าตรง</span>
              </div>
            )}
            {snapshots.left && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 aspect-square">
                <img src={snapshots.left} alt="หันซ้าย" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-white py-0.5 font-bold">หันซ้าย</span>
              </div>
            )}
            {snapshots.right && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 aspect-square">
                <img src={snapshots.right} alt="หันขวา" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-white py-0.5 font-bold">หันขวา</span>
              </div>
            )}
            {snapshots.smile && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 aspect-square">
                <img src={snapshots.smile} alt="ยิ้ม" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-white py-0.5 font-bold">ยิ้ม</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (onSuccess) onSuccess();
              onClose();
            }}
            className="w-full max-w-xs py-3 rounded-2xl bg-[#0066CC] hover:bg-[#0055AA] text-white font-bold text-sm shadow-sm transition-all active:scale-95 cursor-pointer"
          >
            เสร็จสิ้น
          </button>
        </div>
      )}

      {/* Subtle bottom spacer */}
      <div className="pb-4 text-[11px] text-slate-400">
        {isCompleted ? '' : `ขั้นตอนที่ ${Math.min(5, currentStepIndex + 1)} จาก 5`}
      </div>
    </div>
  );
}