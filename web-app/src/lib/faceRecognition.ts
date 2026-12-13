// Client-side 128-D Deep Learning Face Recognition using @vladmandic/face-api
// Runs 100% locally in the browser against models in /public/models/

export interface EnrolledFaceRecord {
  user_id: string;
  full_name: string;
  student_code: string;
  group_code?: string | null;
  snapshot_straight?: string | null;
  embedding_vector?: number[] | null;
}

export interface FaceDetectionResult {
  descriptor: Float32Array;
  box: { x: number; y: number; width: number; height: number };
  score: number;
}

export interface FaceMatchResult {
  matched: boolean;
  student: EnrolledFaceRecord | null;
  distance: number;
  secondBestDistance: number;
  similarityScore: number; // 0..1
}

export const STRICT_FACE_LOGIN_THRESHOLD = 0.40;
export const STRICT_FACE_MIN_MARGIN = 0.06;

let faceApiModule: any = null;
let modelsLoadedPromise: Promise<void> | null = null;

async function getFaceApi() {
  if (!faceApiModule) {
    faceApiModule = await import('@vladmandic/face-api');
  }
  return faceApiModule;
}

export async function loadFaceModels(): Promise<void> {
  if (modelsLoadedPromise) return modelsLoadedPromise;

  modelsLoadedPromise = (async () => {
    const faceapi = await getFaceApi();
    const MODEL_URL = '/models';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
  })();

  return modelsLoadedPromise;
}

export async function detectSingleFaceFromVideo(
  videoEl: HTMLVideoElement
): Promise<FaceDetectionResult | null> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return null;
  }
  await loadFaceModels();
  const faceapi = await getFaceApi();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 416,
    scoreThreshold: 0.55,
  });

  const det = await faceapi
    .detectSingleFace(videoEl, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!det) return null;

  return {
    descriptor: det.descriptor as Float32Array,
    box: {
      x: det.detection.box.x,
      y: det.detection.box.y,
      width: det.detection.box.width,
      height: det.detection.box.height,
    },
    score: det.detection.score,
  };
}

export async function extractFaceDescriptorFromImageSrc(
  imageSrc: string
): Promise<number[] | null> {
  if (typeof window === 'undefined' || !imageSrc) return null;
  await loadFaceModels();
  const faceapi = await getFaceApi();

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = (err) => reject(err);
    el.src = imageSrc;
  });

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.35,
  });

  const det = await faceapi
    .detectSingleFace(img, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!det || !det.descriptor) return null;
  return Array.from(det.descriptor as Float32Array);
}

export function euclideanDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function findBestFaceMatch(
  liveDescriptor: Float32Array | number[],
  enrolledList: EnrolledFaceRecord[],
  maxDistanceThreshold = STRICT_FACE_LOGIN_THRESHOLD,
  minMargin = STRICT_FACE_MIN_MARGIN
): FaceMatchResult {
  let bestStudent: EnrolledFaceRecord | null = null;
  let bestDistance = Infinity;
  let secondBestDistance = Infinity;

  for (const stu of enrolledList) {
    if (!stu.embedding_vector || stu.embedding_vector.length !== 128) continue;
    const dist = euclideanDistance(liveDescriptor, stu.embedding_vector);
    if (dist < bestDistance) {
      if (bestStudent && bestStudent.user_id !== stu.user_id) {
        secondBestDistance = bestDistance;
      }
      bestDistance = dist;
      bestStudent = stu;
    } else if (bestStudent && stu.user_id !== bestStudent.user_id && dist < secondBestDistance) {
      secondBestDistance = dist;
    }
  }

  // Convert Euclidean distance (typically 0.0 - 1.0) into an intuitive similarity score (0..1)
  const similarityScore = Number.isFinite(bestDistance)
    ? Math.max(0, Math.min(0.999, 1 - bestDistance * 0.7))
    : 0;

  const hasSufficientMargin =
    !Number.isFinite(secondBestDistance) || secondBestDistance - bestDistance >= minMargin;

  if (bestStudent && bestDistance <= maxDistanceThreshold && hasSufficientMargin) {
    return {
      matched: true,
      student: bestStudent,
      distance: bestDistance,
      secondBestDistance,
      similarityScore,
    };
  }

  return {
    matched: false,
    student: null,
    distance: bestDistance,
    secondBestDistance,
    similarityScore,
  };
}
