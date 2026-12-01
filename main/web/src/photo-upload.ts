/**
 * Uploads a wine-list photo with progress, shrinking it only when it would not
 * fit through the upload limit.
 *
 * Server OCR works best on the original pixels: it crops the list out of the
 * full-resolution photo before bounding it to 2200x3200. Re-encoding a photo
 * that already fits measurably hurts small print (a Nov 30 test dropped 2 of 24
 * wines), so photos under UPLOAD_LIMIT_BYTES are always sent untouched.
 */

/** Vercel functions reject request bodies over 4.5 MB; leave room for multipart overhead. */
export const UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
/** Longest edges tried, largest first, when a photo must shrink to fit. */
export const SHRINK_EDGES = [4096, 3200, 2400] as const;
/** Kept for callers that size previews; the largest edge a shrunk photo keeps. */
export const MAX_UPLOAD_EDGE = SHRINK_EDGES[0];
const JPEG_QUALITY = 0.92;

export type UploadPhase = "preparing" | "uploading" | "processing";
export type UploadProgress = { phase: UploadPhase; percent: number | null };

/** True when a file is too large to upload as-is. */
export function needsShrink(sizeBytes: number): boolean {
  return sizeBytes > UPLOAD_LIMIT_BYTES;
}

/** Returns the target size that fits inside maxEdge, or null when no resize is needed. */
export function fitWithinEdge(width: number, height: number, maxEdge: number = MAX_UPLOAD_EDGE) {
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
 * Send photos that fit the upload limit unchanged. Only a photo over the limit
 * is re-encoded, at the largest size that fits. PDFs, GIFs, SVGs and anything
 * the browser cannot decode are returned unchanged, so this never blocks an upload.
 */
export async function prepareUploadFile(file: File): Promise<File> {
  if (!needsShrink(file.size)) return file;
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }
  try {
    // <img> decoding applies EXIF orientation, so the canvas gets upright pixels.
    const image = await loadImage(file);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return file;
    for (const edge of SHRINK_EDGES) {
      const { width, height } =
        fitWithinEdge(image.naturalWidth, image.naturalHeight, edge) ?? { width: image.naturalWidth, height: image.naturalHeight };
      canvas.width = width;
      canvas.height = height;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, width, height);
      const blob = await canvasToJpeg(canvas);
      if (blob && !needsShrink(blob.size)) {
        const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
      }
    }
    return file;
  } catch {
    return file;
  }
}

function errorMessage(xhr: XMLHttpRequest): string {
  // Vercel answers an oversize body with its own plain-text 413 page, so
  // check the status before reading the body.
  if (xhr.status === 413) return "That photo is too large to upload. Try a smaller photo or a screenshot.";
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
