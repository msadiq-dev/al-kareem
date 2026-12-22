const ALLOWED_BANNER_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_RAW_BANNER_BYTES = 5 * 1024 * 1024;
const TARGET_BANNER_BYTES = 300 * 1024;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Selected file could not be read as an image.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Image compression failed.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

export async function compressBannerImage(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
}> {
  const rawMime = file.type.toLowerCase();
  if (!ALLOWED_BANNER_MIMES.has(rawMime)) {
    throw new Error('Only JPG, PNG, and WEBP image files are allowed.');
  }
  if (file.size > MAX_RAW_BANNER_BYTES) {
    throw new Error('Image is larger than 5 MB. Please choose a smaller file.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await loadImageElement(dataUrl);
  const outMime = rawMime === 'image/png' || rawMime === 'image/webp' ? 'image/webp' : 'image/jpeg';

  let maxWidth = 1920;
  let bestBlob: Blob | null = null;
  let finalW = img.width;
  let finalH = img.height;

  const qualitySteps = [0.84, 0.74, 0.64, 0.54];
  for (const widthCap of [1920, 1600, 1280]) {
    maxWidth = widthCap;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    finalW = Math.max(1, Math.round(img.width * scale));
    finalH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = finalW;
    canvas.height = finalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize browser image compressor.');
    ctx.drawImage(img, 0, 0, finalW, finalH);

    for (const q of qualitySteps) {
      const blob = await canvasToBlob(canvas, outMime, q);
      bestBlob = blob;
      if (blob.size <= TARGET_BANNER_BYTES) {
        return { blob, mimeType: outMime, width: finalW, height: finalH };
      }
    }
  }

  if (!bestBlob) throw new Error('Failed to compress banner image.');
  if (bestBlob.size > MAX_RAW_BANNER_BYTES) {
    throw new Error('Compressed image still exceeds 5 MB. Please choose a smaller file.');
  }
  return { blob: bestBlob, mimeType: outMime, width: finalW, height: finalH };
}

export async function uploadBannerToCloudinary(
  file: File,
  authToken: string | null,
  onStatus?: (msg: string) => void
): Promise<{ url: string; publicId: string; compressedKb: number }> {
  onStatus?.('Compressing banner image...');
  const compressed = await compressBannerImage(file);

  onStatus?.('Requesting upload signature...');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'AL-Sadie-Web',
  };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const signRes = await fetch('/api/upload/sign', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      purpose: 'banner',
      mimeType: compressed.mimeType,
      fileSize: compressed.blob.size,
    }),
  });
  const signJson = await signRes.json().catch(() => ({ success: false, error: 'Upload signing failed.' }));
  if (!signRes.ok || !signJson.success || !signJson.data?.configured) {
    throw new Error(
      signJson.message ||
        signJson.error ||
        'Cloudinary is not configured yet. Add Cloudinary credentials on the server.'
    );
  }

  const sign = signJson.data;
  onStatus?.('Uploading banner to Cloudinary...');
  const ext = compressed.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'banner';
  const form = new FormData();
  form.append('file', compressed.blob, `${baseName}.${ext}`);
  form.append('api_key', sign.apiKey);
  form.append('timestamp', String(sign.timestamp));
  form.append('folder', sign.folder);
  form.append('type', sign.uploadType);
  if (sign.allowedFormats) {
    form.append('allowed_formats', sign.allowedFormats);
  }
  form.append('signature', sign.signature);

  const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloudName}/image/upload`, {
    method: 'POST',
    body: form,
  });
  const cldJson = (await cldRes.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    error?: { message?: string };
  };
  if (!cldRes.ok || !cldJson.secure_url || !cldJson.public_id) {
    throw new Error(cldJson.error?.message || 'Cloudinary upload failed.');
  }
  if (!cldJson.public_id.startsWith(`${sign.folder}/`)) {
    throw new Error('Unexpected upload folder returned by Cloudinary.');
  }

  return {
    url: cldJson.secure_url,
    publicId: cldJson.public_id,
    compressedKb: Math.max(1, Math.round(compressed.blob.size / 1024)),
  };
}
