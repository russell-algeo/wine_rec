/**
 * Shrinks large phone photos before upload and reports upload progress.
 *
 * Phone cameras produce 3-10 MB JPEGs (12-48 MP). The server OCR bounds its
 * baseline image to 2200x3200 anyway, so sending the full original only makes
 * the upload slow on mobile networks (and can exceed Vercel's 4.5 MB body cap).
 */

/** Longest edge kept after downscaling; matches the server's MAX_OCR_HEIGHT. */
export const MAX_UPLOAD_EDGE = 3200;
/** Files at or under this size are sent as-is unless they exceed MAX_UPLOAD_EDGE. */
export const DOWNSCALE_MIN_BYTES = 1.5 * 1024 * 1024;
const JPEG_QUALITY = 0.88;

export type UploadPhase = "preparing" | "uploading" | "processing";
export type UploadProgress = { phase: UploadPhase; percent: number | null };

/** Returns the target size that fits inside MAX_UPLOAD_EDGE, or null when no resize is needed. */
export function fitWithinEdge(width: number, height: number, maxEdge = MAX_UPLOAD_EDGE) {
  const longest = Math.max(width, height);
  if (!(longest > maxEdge)) return null;
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode failed")); };
    image.src = url;
  });
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}

/**
 * Downscale a large photo to a JPEG no larger than MAX_UPLOAD_EDGE on its
 * longest side. PDFs, small files and anything the browser cannot decode are
 * returned unchanged, so this never blocks an upload.
 */
export async function prepareUploadFile(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }
  try {
    // <img> decoding applies EXIF orientation, so the canvas gets upright pixels.
    const image = await loadImage(file);
    const target = fitWithinEdge(image.naturalWidth, image.naturalHeight);
    if (!target && file.size <= DOWNSCALE_MIN_BYTES) return file;
    const { width, height } = target ?? { width: image.naturalWidth, height: image.naturalHeight };
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    const blob = await canvasToJpeg(canvas);
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}

function errorMessage(xhr: XMLHttpRequest): string {
  const contentType = xhr.getResponseHeader("content-type") ?? "";
  const body = typeof xhr.responseText === "string" ? xhr.responseText : "";
  if (contentType.includes("application/json")) {
    try {
      const payload = JSON.parse(body) as { message?: string; error?: string };
      const message = payload.message ?? payload.error ?? "";
      if (message) return message;
    } catch {
      // fall through
    }
  } else if (body.trim()) {
    return body.trim();
  }
  if (xhr.status === 413) return "That photo is too large to upload. Try a smaller photo or a screenshot.";
  return `Request failed with ${xhr.status}`;
}

/**
 * POST a file as multipart form data, reporting progress. Uses XHR because
 * fetch() does not expose upload progress in browsers.
 */
export function postFileWithProgress<T>(
  url: string,
  file: File,
  onProgress: (progress: UploadProgress) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const formData = new FormData();
    formData.set("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      onProgress({
        phase: "uploading",
        percent: event.lengthComputable && event.total > 0 ? Math.min(100, Math.round((event.loaded / event.total) * 100)) : null,
      });
    };
    // Bytes are sent; the server is now storing the photo and queueing the job.
    xhr.upload.onload = () => onProgress({ phase: "processing", percent: null });
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as T);
        } catch {
          reject(new Error("Upload failed: unexpected response"));
        }
      } else {
        reject(new Error(errorMessage(xhr)));
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload canceled"));
    xhr.send(formData);
  });
}

/** Shrink (if useful) then upload, reporting each phase. */
export async function uploadPhoto<T>(
  url: string,
  file: File,
  onProgress: (progress: UploadProgress) => void,
): Promise<T> {
  onProgress({ phase: "preparing", percent: null });
  const prepared = await prepareUploadFile(file);
  onProgress({ phase: "uploading", percent: 0 });
  return postFileWithProgress<T>(url, prepared, onProgress);
}

/** Button label for a pending upload. */
export function uploadProgressLabel(progress: UploadProgress | null): string {
  if (!progress) return "Starting analysis…";
  switch (progress.phase) {
    case "preparing":
      return "Preparing photo…";
    case "uploading":
      return progress.percent === null ? "Uploading photo…" : `Uploading photo… ${progress.percent}%`;
    case "processing":
      return "Starting analysis…";
  }
}
