/**
 * Client-side automatic image compressor.
 * Accepts any image size (10MB, 20MB, 50MB+) and compresses it via Canvas
 * down to ~100-250 KB (max 1280px longest edge, WebP with JPEG fallback)
 * while preserving crisp text readability for AI Vision / OCR.
 */
export async function compressImageFile(
  file: File,
  options?: {
    maxDimension?: number;
    targetMaxBytes?: number;
  }
): Promise<File> {
  const maxDimension = options?.maxDimension ?? 1280;
  const targetMaxBytes = options?.targetMaxBytes ?? 250 * 1024; // ~250 KB target

  // Non-image files (e.g. PDF) pass through unchanged
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return file;
  }

  // Already tiny image (<= 120 KB): skip unnecessary re-encode
  if (file.size <= 120 * 1024) {
    return file;
  }

  try {
    const img = await loadImageFromFile(file);
    const origWidth = img.naturalWidth || img.width;
    const origHeight = img.naturalHeight || img.height;
    if (!origWidth || !origHeight) return file;

    let targetWidth = origWidth;
    let targetHeight = origHeight;
    if (origWidth > maxDimension || origHeight > maxDimension) {
      if (origWidth >= origHeight) {
        targetWidth = maxDimension;
        targetHeight = Math.max(1, Math.round((origHeight * maxDimension) / origWidth));
      } else {
        targetHeight = maxDimension;
        targetWidth = Math.max(1, Math.round((origWidth * maxDimension) / origHeight));
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    // White background so transparent PNGs convert cleanly
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // Prefer WebP for smallest size; fallback to JPEG if unsupported
    const supportsWebp = canvas.toDataURL('image/webp').startsWith('data:image/webp');
    const outputMime = supportsWebp ? 'image/webp' : 'image/jpeg';
    const outputExt = supportsWebp ? '.webp' : '.jpg';

    const qualitySteps = [0.78, 0.65, 0.55, 0.45, 0.35];
    let bestBlob: Blob | null = null;

    for (const q of qualitySteps) {
      const blob = await canvasToBlob(canvas, outputMime, q);
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= targetMaxBytes) {
        break;
      }
    }

    if (!bestBlob || bestBlob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([bestBlob], `${baseName}${outputExt}`, {
      type: outputMime,
      lastModified: Date.now(),
    });
  } catch (err) {
    console.warn('Client image compression fallback to original:', err);
    return file;
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}
