/**
 * Compresses an image file to WebP (max 1080px on longest side) in the browser
 * before sending 1 to 3 screenshots to the AI Scanner worker.
 */
export async function compressImageToWebP(
  file: File,
  maxDimension = 1080,
  quality = 0.82
): Promise<{ mimeType: 'image/webp' | 'image/png'; base64: string; previewUrl: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto de compresión');
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/webp', quality);
    const mimeType = dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/webp';
    const base64 = dataUrl.split(',')[1] ?? '';
    return {
      mimeType,
      base64,
      previewUrl: dataUrl,
    };
  } finally {
    bitmap.close();
  }
}
