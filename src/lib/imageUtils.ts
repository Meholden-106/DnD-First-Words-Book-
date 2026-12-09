export const ACCEPTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const ACCEPTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export function isValidImageFile(file: File): boolean {
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ACCEPTED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = ACCEPTED_IMAGE_MIME_TYPES.has(file.type.toLowerCase());
  return hasValidMime || hasValidExt;
}

export async function computeSha256(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function readImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 0, height: 0 });
    };
    img.src = url;
  });
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export interface CompressedImageResult {
  file: File;
  width: number;
  height: number;
  mimeType: string;
  ext: 'jpg' | 'webp';
  sha256: string;
}

const MAX_LONG_SIDE = 2000;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 - 16 * 1024;

export async function compressImageForGitHub(file: File): Promise<CompressedImageResult> {
  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width || 1;
  const srcHeight = img.naturalHeight || img.height || 1;

  const longSide = Math.max(srcWidth, srcHeight);
  const baseScale = longSide > MAX_LONG_SIDE ? MAX_LONG_SIDE / longSide : 1;

  const isJpegSource =
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    /\.jpe?g$/i.test(file.name);
  const preferredMime = isJpegSource ? 'image/jpeg' : 'image/webp';

  const scaleSteps = [1, 0.85, 0.72];
  const qualitySteps = [0.85, 0.78, 0.7, 0.62, 0.54];

  let chosenBlob: Blob | null = null;
  let chosenWidth = Math.max(1, Math.round(srcWidth * baseScale));
  let chosenHeight = Math.max(1, Math.round(srcHeight * baseScale));
  let chosenMime = preferredMime;

  for (const extraScale of scaleSteps) {
    const targetW = Math.max(1, Math.round(srcWidth * baseScale * extraScale));
    const targetH = Math.max(1, Math.round(srcHeight * baseScale * extraScale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas context unavailable for image compression.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const q of qualitySteps) {
      let blob = await canvasToBlob(canvas, preferredMime, q);
      let actualMime = preferredMime;
      if (!blob || (preferredMime === 'image/webp' && blob.type !== 'image/webp')) {
        blob = await canvasToBlob(canvas, 'image/jpeg', q);
        actualMime = 'image/jpeg';
      }
      if (!blob) continue;

      chosenBlob = blob;
      chosenWidth = targetW;
      chosenHeight = targetH;
      chosenMime = actualMime;

      if (blob.size <= MAX_UPLOAD_BYTES) {
        break;
      }
    }

    if (chosenBlob && chosenBlob.size <= MAX_UPLOAD_BYTES) {
      break;
    }
  }

  if (!chosenBlob) {
    throw new Error('Failed to compress image before upload.');
  }

  const ext: 'jpg' | 'webp' = chosenMime === 'image/webp' ? 'webp' : 'jpg';
  const stem = file.name.replace(/\.[^.]+$/, '') || 'illustration';
  const compressedFile = new File([chosenBlob], `${stem}.${ext}`, {
    type: chosenMime,
    lastModified: Date.now(),
  });
  const sha256 = await computeSha256(compressedFile);

  return {
    file: compressedFile,
    width: chosenWidth,
    height: chosenHeight,
    mimeType: chosenMime,
    ext,
    sha256,
  };
}

export function getExtensionFromFile(fileName: string, mimeType: string): string {
  const match = fileName.toLowerCase().match(/\.(png|jpe?g|webp)$/);
  if (match) {
    return match[1] === 'jpeg' ? 'jpg' : match[1];
  }
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export function slugifyProjectFolder(projectTitle: string): string {
  const cleaned = projectTitle
    .trim()
    .replace(/[&]/g, 'and')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return cleaned || 'Fantasy-First-Words';
}

export function slugifyPageFolder(pageNumber: number, pageTitle: string): string {
  const num = String(pageNumber).padStart(2, '0');
  const cleaned = pageTitle
    .trim()
    .replace(/[&]/g, 'and')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return `${num}-${cleaned || 'Page'}`;
}

export function formatExportFilename(
  pageNumber: number,
  assetName: string,
  originalFileName: string,
  mimeType: string
): string {
  const num = String(pageNumber).padStart(2, '0');
  const slug = assetName
    .trim()
    .toLowerCase()
    .replace(/[&/]/g, '_')
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const ext = getExtensionFromFile(originalFileName, mimeType);
  return `P${num}_${slug || 'illustration'}.${ext}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
