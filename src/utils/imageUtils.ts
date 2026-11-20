/**
 * Encodes a canvas cleanly using WebP when supported (25-35% smaller wire transfer at the same resolution),
 * falling back transparently to JPEG on legacy browsers.
 */
export function encodeCanvasOptimized(canvas: HTMLCanvasElement, quality = 0.72): string {
  try {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp && webp.startsWith('data:image/webp')) {
      return webp;
    }
  } catch (_) {}
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Utility function to compress images for faster cloud transfer while preserving clarity
 */
export function compressImage(
  base64Str: string,
  maxDim = 800,
  quality = 0.65
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = base64Str;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxDim) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        }
      } else {
        if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        resolve(encodeCanvasOptimized(canvas, quality));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
  });
}
