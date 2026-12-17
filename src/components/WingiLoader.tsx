import React, { useEffect, useRef } from 'react';

const WINGI_LOGO_SRC = '/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png';

// Virtual coordinate space (scales crisply to any native DPR backing canvas)
const FULL_VIRTUAL_W = 1920;
const FULL_VIRTUAL_H = 1080;
const COMPACT_VIRTUAL_W = 640;
const COMPACT_VIRTUAL_H = 540;

// Timeline in seconds (total 3.65s; final 0.60s completely still as specified)
const T_DROP_APPEAR_END = 0.46;
const T_DROP_FALL_END = 0.88;
const T_RIPPLE_START = 0.86;
const T_RIPPLE_END = 1.50;
const T_ASSEMBLE_START = 1.02;
const T_PIPE_END = 2.22;
const T_RIBBON_END = 2.24;
const T_SPARKLE_BIG_START = 2.12;
const T_SPARKLE_BIG_END = 2.50;
const T_SPARKLE_SMALL_START = 2.20;
const T_SPARKLE_SMALL_END = 2.58;
const T_FINAL_DROP_START = 2.26;
const T_FINAL_DROP_END = 2.84;
const T_LIGHT_SWEEP_START = 2.70;
const T_LIGHT_SWEEP_END = 3.04;
const T_HOLD_START = 3.05;
const T_TOTAL = 3.65;
const T_LOOP_RESET_FADE = 0.26;

interface WingiLogoLayers {
  width: number;
  height: number;
  original: HTMLImageElement;
  pipe: HTMLCanvasElement;
  ribbonLeft: HTMLCanvasElement;
  ribbonRight: HTMLCanvasElement;
  droplet: HTMLCanvasElement;
  sparkleBig: HTMLCanvasElement;
  sparkleSmall: HTMLCanvasElement;
}

let cachedLayersPromise: Promise<WingiLogoLayers> | null = null;
let cachedLayersSync: WingiLogoLayers | null = null;
let cachedDropletSprite: HTMLCanvasElement | null = null;

function createOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Pre-renders the glossy 3D turquoise water droplet once into an offscreen sprite
 * so every animation frame blits at hardware GPU speed without re-creating gradients/clip paths.
 */
function getDropletSprite(): HTMLCanvasElement {
  if (cachedDropletSprite) return cachedDropletSprite;
  const sw = 240;
  const sh = 280;
  const c = createOffscreenCanvas(sw, sh);
  const ctx = c.getContext('2d');
  if (!ctx) {
    cachedDropletSprite = c;
    return c;
  }

  const cx = sw * 0.5;
  const cy = sh * 0.5;
  const rx = 56;
  const ry = 66;

  ctx.save();
  ctx.translate(cx, cy);

  // Soft volumetric turquoise aura around droplet
  const aura = ctx.createRadialGradient(0, ry * 0.12, rx * 0.12, 0, ry * 0.1, rx * 2.0);
  aura.addColorStop(0, 'rgba(35, 188, 195, 0.24)');
  aura.addColorStop(0.55, 'rgba(35, 188, 195, 0.07)');
  aura.addColorStop(1, 'rgba(35, 188, 195, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, ry * 0.1, rx * 2.0, 0, Math.PI * 2);
  ctx.fill();

  const buildPath = () => {
    ctx.beginPath();
    ctx.moveTo(0, -ry * 1.15);
    ctx.bezierCurveTo(rx * 0.34, -ry * 0.55, rx * 1.02, -ry * 0.05, rx, ry * 0.38);
    ctx.bezierCurveTo(rx * 1.0, ry * 0.92, rx * 0.48, ry * 1.1, 0, ry * 1.1);
    ctx.bezierCurveTo(-rx * 0.48, ry * 1.1, -rx * 1.0, ry * 0.92, -rx, ry * 0.38);
    ctx.bezierCurveTo(-rx * 1.02, -ry * 0.05, -rx * 0.34, -ry * 0.55, 0, -ry * 1.15);
    ctx.closePath();
  };

  buildPath();
  const bodyGrad = ctx.createRadialGradient(-rx * 0.24, ry * 0.15, rx * 0.08, 0, ry * 0.25, ry * 1.25);
  bodyGrad.addColorStop(0, '#6CF3F7');
  bodyGrad.addColorStop(0.32, '#23BCC3');
  bodyGrad.addColorStop(0.75, '#0F7F86');
  bodyGrad.addColorStop(1, '#063C42');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.save();
  buildPath();
  ctx.clip();

  // Internal caustic refraction
  const caustic = ctx.createRadialGradient(rx * 0.18, ry * 0.72, rx * 0.04, rx * 0.18, ry * 0.68, rx * 0.78);
  caustic.addColorStop(0, 'rgba(167, 251, 254, 0.80)');
  caustic.addColorStop(0.45, 'rgba(35, 188, 195, 0.35)');
  caustic.addColorStop(1, 'rgba(35, 188, 195, 0)');
  ctx.fillStyle = caustic;
  ctx.beginPath();
  ctx.ellipse(rx * 0.16, ry * 0.68, rx * 0.68, ry * 0.38, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Crisp studio specular reflection
  ctx.save();
  ctx.rotate(-0.36);
  const spec = ctx.createLinearGradient(-rx * 0.48, -ry * 0.22, -rx * 0.12, ry * 0.38);
  spec.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
  spec.addColorStop(0.55, 'rgba(210, 253, 255, 0.48)');
  spec.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.ellipse(-rx * 0.34, ry * 0.08, rx * 0.15, ry * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Fresnel rim
  buildPath();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = 'rgba(145, 248, 252, 0.45)';
  ctx.stroke();

  ctx.restore();
  ctx.restore();

  cachedDropletSprite = c;
  return c;
}

function splitLogoIntoExactLayers(img: HTMLImageElement): WingiLogoLayers {
  const w = img.naturalWidth || 532;
  const h = img.naturalHeight || 469;

  const base = createOffscreenCanvas(w, h);
  const bCtx = base.getContext('2d', { willReadFrequently: true });
  const pipe = createOffscreenCanvas(w, h);
  const ribbonLeft = createOffscreenCanvas(w, h);
  const ribbonRight = createOffscreenCanvas(w, h);
  const droplet = createOffscreenCanvas(w, h);
  const sparkleBig = createOffscreenCanvas(w, h);
  const sparkleSmall = createOffscreenCanvas(w, h);

  if (!bCtx) {
    return {
      width: w,
      height: h,
      original: img,
      pipe,
      ribbonLeft,
      ribbonRight,
      droplet,
      sparkleBig,
      sparkleSmall,
    };
  }

  bCtx.drawImage(img, 0, 0, w, h);
  const imgData = bCtx.getImageData(0, 0, w, h);
  const src = imgData.data;

  // Connected-component BFS over alpha >= 2 cleanly partitions the 6 disjoint Wingi logo shapes
  const totalPx = w * h;
  const visited = new Uint8Array(totalPx);
  const pipeData = bCtx.createImageData(w, h);
  const rLeftData = bCtx.createImageData(w, h);
  const rRightData = bCtx.createImageData(w, h);
  const dropData = bCtx.createImageData(w, h);
  const sBigData = bCtx.createImageData(w, h);
  const sSmallData = bCtx.createImageData(w, h);

  const queue = new Int32Array(totalPx);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const startIdx = y * w + x;
      if (visited[startIdx] || src[startIdx * 4 + 3] < 2) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let sumR = 0;
      let sumG = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur / w) | 0;
        const off = cur * 4;
        count++;
        sumX += cx;
        sumY += cy;
        sumR += src[off];
        sumG += src[off + 1];

        if (cx + 1 < w) {
          const n = cur + 1;
          if (!visited[n] && src[n * 4 + 3] >= 2) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx - 1 >= 0) {
          const n = cur - 1;
          if (!visited[n] && src[n * 4 + 3] >= 2) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy + 1 < h) {
          const n = cur + w;
          if (!visited[n] && src[n * 4 + 3] >= 2) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy - 1 >= 0) {
          const n = cur - w;
          if (!visited[n] && src[n * 4 + 3] >= 2) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const avgX = sumX / count;
      const avgY = sumY / count;
      const avgR = sumR / count;
      const avgG = sumG / count;
      const isTurquoise = avgG - avgR > 25;

      let targetBuf: Uint8ClampedArray;
      if (!isTurquoise) {
        targetBuf = pipeData.data;
      } else if (avgX > w * 0.88 && avgY < h * 0.12) {
        targetBuf = sBigData.data;
      } else if (avgX > w * 0.88 && avgY < h * 0.24) {
        targetBuf = sSmallData.data;
      } else if (avgY > h * 0.72 && avgX > w * 0.40 && avgX < w * 0.64) {
        targetBuf = dropData.data;
      } else if (avgX < w * 0.69) {
        targetBuf = rLeftData.data;
      } else {
        targetBuf = rRightData.data;
      }

      for (let i = 0; i < tail; i++) {
        const p = queue[i] * 4;
        targetBuf[p] = src[p];
        targetBuf[p + 1] = src[p + 1];
        targetBuf[p + 2] = src[p + 2];
        targetBuf[p + 3] = src[p + 3];
      }
    }
  }

  pipe.getContext('2d')?.putImageData(pipeData, 0, 0);
  ribbonLeft.getContext('2d')?.putImageData(rLeftData, 0, 0);
  ribbonRight.getContext('2d')?.putImageData(rRightData, 0, 0);
  droplet.getContext('2d')?.putImageData(dropData, 0, 0);
  sparkleBig.getContext('2d')?.putImageData(sBigData, 0, 0);
  sparkleSmall.getContext('2d')?.putImageData(sSmallData, 0, 0);

  return {
    width: w,
    height: h,
    original: img,
    pipe,
    ribbonLeft,
    ribbonRight,
    droplet,
    sparkleBig,
    sparkleSmall,
  };
}

function loadWingiLogoLayers(): Promise<WingiLogoLayers> {
  if (cachedLayersSync) return Promise.resolve(cachedLayersSync);
  if (cachedLayersPromise) return cachedLayersPromise;

  cachedLayersPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        getDropletSprite();
        const layers = splitLogoIntoExactLayers(img);
        cachedLayersSync = layers;
        resolve(layers);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (err) => reject(err);
    img.src = WINGI_LOGO_SRC;
  });

  return cachedLayersPromise;
}

if (typeof window !== 'undefined') {
  loadWingiLogoLayers().catch(() => {});
}

// Smooth fluid physics easing curves (quintic + sinusoidal for 60/120fps fluid cadence)
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
const easeOutQuint = (t: number): number => 1 - Math.pow(1 - clamp01(t), 5);
const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * clamp01(t)) - 1) * 0.5;
const easeInOutQuint = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
};
const easeOutBack = (t: number): number => {
  const x = clamp01(t);
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

export interface WingiLoaderProps {
  fullScreen?: boolean;
  size?: 'icon' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'reveal' | 'ambient';
  loop?: boolean;
  compact?: boolean;
  className?: string;
  onComplete?: () => void;
}

export default function WingiLoader({
  fullScreen = true,
  size = 'lg',
  variant = 'reveal',
  loop,
  compact,
  className = '',
  onComplete,
}: WingiLoaderProps) {
  const shouldLoop = loop ?? !onComplete;
  const isCompact = compact ?? (!fullScreen || size === 'icon' || size === 'xs' || size === 'sm');
  const stageW = isCompact ? COMPACT_VIRTUAL_W : FULL_VIRTUAL_W;
  const stageH = isCompact ? COMPACT_VIRTUAL_H : FULL_VIRTUAL_H;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const layersRef = useRef<WingiLogoLayers | null>(cachedLayersSync);
  const backingSizeRef = useRef<{ w: number; h: number }>({
    w: size === 'icon' ? 140 : isCompact ? 480 : 1280,
    h: size === 'icon' ? 120 : isCompact ? 405 : 720,
  });

  useEffect(() => {
    let active = true;
    if (!cachedLayersSync) {
      loadWingiLogoLayers()
        .then((layers) => {
          if (active) layersRef.current = layers;
        })
        .catch(() => {});
    } else {
      layersRef.current = cachedLayersSync;
    }
    return () => {
      active = false;
    };
  }, []);

  // Measure actual rendered pixel size * DPR so GPU fillrate stays ultra-fast at native monitor Hz (60/120fps)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const updateBacking = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
      if (rect.width > 0 && rect.height > 0) {
        const minW = size === 'icon' ? 128 : isCompact ? 260 : 640;
        const minH = size === 'icon' ? 110 : isCompact ? 220 : 360;
        const maxW = size === 'icon' ? 220 : isCompact ? 760 : 1920;
        const maxH = size === 'icon' ? 190 : isCompact ? 640 : 1080;
        backingSizeRef.current = {
          w: Math.max(minW, Math.min(maxW, Math.round(rect.width * dpr))),
          h: Math.max(minH, Math.min(maxH, Math.round(rect.height * dpr))),
        };
      }
    };

    updateBacking();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateBacking);
      ro.observe(canvas);
      return () => ro.disconnect();
    }
    return undefined;
  }, [size, isCompact]);

  useEffect(() => {
    if (variant !== 'reveal') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let completed = false;
    const startMs = performance.now();

    const dropletSprite = getDropletSprite();

    // Pre-allocate scratch offscreen canvases + cache 2D contexts outside the frame loop
    const scratchPipe = createOffscreenCanvas(532, 469);
    const scratchRibbonL = createOffscreenCanvas(532, 469);
    const scratchRibbonR = createOffscreenCanvas(532, 469);
    const scratchLogoSheen = createOffscreenCanvas(532, 469);

    const pCtx = scratchPipe.getContext('2d');
    const rlCtx = scratchRibbonL.getContext('2d');
    const rrCtx = scratchRibbonR.getContext('2d');
    const sCtx = scratchLogoSheen.getContext('2d');

    let mainCtx: CanvasRenderingContext2D | null = null;
    const cycleLen = shouldLoop ? T_TOTAL + T_LOOP_RESET_FADE : T_TOTAL;

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const targetW = backingSizeRef.current.w;
      const targetH = backingSizeRef.current.h;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        mainCtx = canvas.getContext('2d', { alpha: true });
      }
      if (!mainCtx) {
        mainCtx = canvas.getContext('2d', { alpha: true });
      }
      const ctx = mainCtx;
      if (!ctx) return;

      const rawElapsed = (now - startMs) / 1000;
      const elapsed = prefersReducedMotion
        ? T_TOTAL
        : shouldLoop
          ? rawElapsed % cycleLen
          : rawElapsed;
      const t = Math.min(elapsed, T_TOTAL);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, targetW, targetH);

      // Uniformly scale virtual stage into native DPR canvas for ultra-crisp subpixel fidelity
      const fitScale = Math.min(targetW / stageW, targetH / stageH);
      const offsetX = (targetW - stageW * fitScale) * 0.5;
      const offsetY = (targetH - stageH * fitScale) * 0.5;
      ctx.setTransform(fitScale, 0, 0, fitScale, offsetX, offsetY);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Smooth cosine fade between loops (only when looping continuously)
      let cycleAlpha = 1;
      if (shouldLoop && elapsed > T_TOTAL) {
        cycleAlpha = 1 - easeInOutSine((elapsed - T_TOTAL) / T_LOOP_RESET_FADE);
      } else if (shouldLoop && rawElapsed > cycleLen && elapsed < 0.14) {
        cycleAlpha = easeInOutSine(elapsed / 0.14);
      }
      ctx.globalAlpha = cycleAlpha;

      const layers = layersRef.current || cachedLayersSync;
      const logoAspect = layers ? layers.width / layers.height : 532 / 469;
      const logoH = isCompact ? stageH * 0.80 : 540;
      const logoW = logoH * logoAspect;
      const logoX = (stageW - logoW) * 0.5;
      const logoY = (stageH - logoH) * 0.5;
      const scaleX = logoW / (layers?.width || 532);
      const scaleY = logoH / (layers?.height || 469);

      if (prefersReducedMotion) {
        if (layers) {
          ctx.drawImage(layers.original, logoX, logoY, logoW, logoH);
        }
        if (!shouldLoop && !completed && now - startMs >= 600) {
          completed = true;
          onCompleteRef.current?.();
        } else if (!completed) {
          rafId = requestAnimationFrame(renderFrame);
        }
        return;
      }

      // Final completely-still hold phase (3.05s -> 3.65s = 0.60s still)
      if (t >= T_HOLD_START && layers) {
        ctx.drawImage(layers.original, logoX, logoY, logoW, logoH);

        if (!shouldLoop && elapsed >= T_TOTAL && !completed) {
          completed = true;
          onCompleteRef.current?.();
          return;
        }
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const impactX = stageW * 0.5;
      const impactY = logoY + 382 * scaleY;
      const unitScale = logoH / 540;
      const baseDropW = 104 * unitScale;
      const baseDropH = 122 * unitScale;

      // -----------------------------------------------------------------------
      // STAGE 1 & 2: Centered Floating 3D Droplet -> Smooth Gravity Fall -> Morph Impact
      // -----------------------------------------------------------------------
      if (t <= T_DROP_FALL_END + 0.08) {
        if (t <= T_DROP_APPEAR_END) {
          const fadeIn = easeOutQuint(t / 0.20);
          const breathe = 1 + Math.sin(t * 7.2) * 0.025;
          const floatOffset = Math.sin(t * 6.8) * 7.0 * unitScale;
          const dropCenterY = stageH * 0.42 + floatOffset;

          const refR = 54 * unitScale;
          const refGrad = ctx.createRadialGradient(impactX, impactY, 2 * unitScale, impactX, impactY, refR);
          refGrad.addColorStop(0, `rgba(35, 188, 195, ${0.18 * fadeIn * cycleAlpha})`);
          refGrad.addColorStop(1, 'rgba(35, 188, 195, 0)');
          ctx.fillStyle = refGrad;
          ctx.beginPath();
          ctx.ellipse(impactX, impactY, refR, 14 * unitScale, 0, 0, Math.PI * 2);
          ctx.fill();

          const dw = baseDropW * breathe;
          const dh = baseDropH * (2 - breathe);
          ctx.save();
          ctx.globalAlpha = fadeIn * cycleAlpha;
          ctx.drawImage(dropletSprite, impactX - dw * 0.5, dropCenterY - dh * 0.5, dw, dh);
          ctx.restore();
        } else {
          const fallP = clamp01((t - T_DROP_APPEAR_END) / (T_DROP_FALL_END - T_DROP_APPEAR_END));
          const g = Math.pow(fallP, 2.3);
          const startY = stageH * 0.42 + Math.sin(T_DROP_APPEAR_END * 6.8) * 7.0 * unitScale;
          const curY = lerp(startY, impactY - 6 * unitScale, g);

          // Organic liquid stretch during fall, then smooth surface squash into the ripple
          const splashP = t > T_DROP_FALL_END ? clamp01((t - T_DROP_FALL_END) / 0.08) : 0;
          const stretchY = splashP > 0
            ? lerp(1.16, 0.46, easeOutCubic(splashP))
            : 1 + 0.16 * Math.sin(fallP * Math.PI * 0.85);
          const stretchX = splashP > 0
            ? lerp(0.92, 1.55, easeOutCubic(splashP))
            : 1 - 0.08 * Math.sin(fallP * Math.PI * 0.85);
          const fadeImpact = 1 - easeInOutSine(splashP);

          const refRadius = lerp(54, 22, g) * unitScale;
          const refGrad = ctx.createRadialGradient(impactX, impactY, 1, impactX, impactY, refRadius);
          refGrad.addColorStop(0, `rgba(35, 188, 195, ${lerp(0.18, 0.62, g) * fadeImpact * cycleAlpha})`);
          refGrad.addColorStop(1, 'rgba(35, 188, 195, 0)');
          ctx.fillStyle = refGrad;
          ctx.beginPath();
          ctx.ellipse(impactX, impactY, refRadius, refRadius * 0.28, 0, 0, Math.PI * 2);
          ctx.fill();

          const dw = baseDropW * stretchX;
          const dh = baseDropH * stretchY;
          ctx.save();
          ctx.globalAlpha = fadeImpact * cycleAlpha;
          ctx.drawImage(dropletSprite, impactX - dw * 0.5, curY - dh * 0.5, dw, dh);
          ctx.restore();
        }
      }

      // -----------------------------------------------------------------------
      // STAGE 2/3: Silky 3D Perspective Turquoise Water Ripple on Impact
      // -----------------------------------------------------------------------
      if (t >= T_RIPPLE_START && t <= T_RIPPLE_END + 0.16) {
        const rp = clamp01((t - T_RIPPLE_START) / (T_RIPPLE_END - T_RIPPLE_START));
        const rEase = easeOutQuint(rp);

        const poolAlpha = (1 - easeInOutSine(clamp01((rp - 0.20) / 0.80))) * 0.48 * cycleAlpha;
        if (poolAlpha > 0.005) {
          const poolR = lerp(18, 170, rEase) * unitScale;
          const poolGrad = ctx.createRadialGradient(impactX, impactY, 3 * unitScale, impactX, impactY, poolR);
          poolGrad.addColorStop(0, `rgba(35, 188, 195, ${poolAlpha * 0.68})`);
          poolGrad.addColorStop(0.55, `rgba(35, 188, 195, ${poolAlpha * 0.28})`);
          poolGrad.addColorStop(1, 'rgba(35, 188, 195, 0)');
          ctx.fillStyle = poolGrad;
          ctx.beginPath();
          ctx.ellipse(impactX, impactY, poolR, poolR * 0.29, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        const ringAlpha = (1 - easeInOutSine(clamp01((rp - 0.14) / 0.86))) * 0.94 * cycleAlpha;
        if (ringAlpha > 0.01) {
          const rx1 = lerp(8, 250, rEase) * unitScale;
          const ry1 = rx1 * 0.28;
          ctx.save();
          ctx.strokeStyle = `rgba(35, 188, 195, ${ringAlpha})`;
          ctx.lineWidth = lerp(4.4, 1.2, rEase) * unitScale;
          ctx.beginPath();
          ctx.ellipse(impactX, impactY, rx1, ry1, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(175, 252, 254, ${ringAlpha * 0.58})`;
          ctx.lineWidth = lerp(2.2, 0.7, rEase) * unitScale;
          ctx.beginPath();
          ctx.ellipse(impactX, impactY, rx1 * 0.985, ry1 * 0.985, 0, Math.PI * 0.14, Math.PI * 0.86);
          ctx.stroke();
          ctx.restore();
        }

        const rp2 = clamp01((t - (T_RIPPLE_START + 0.08)) / (T_RIPPLE_END - T_RIPPLE_START));
        if (rp2 > 0) {
          const rEase2 = easeOutQuint(rp2);
          const ringAlpha2 = (1 - easeInOutSine(clamp01((rp2 - 0.12) / 0.88))) * 0.62 * cycleAlpha;
          if (ringAlpha2 > 0.01) {
            const rx2 = lerp(6, 172, rEase2) * unitScale;
            const ry2 = rx2 * 0.28;
            ctx.save();
            ctx.strokeStyle = `rgba(35, 188, 195, ${ringAlpha2})`;
            ctx.lineWidth = lerp(2.6, 0.9, rEase2) * unitScale;
            ctx.beginPath();
            ctx.ellipse(impactX, impactY, rx2, ry2, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // -----------------------------------------------------------------------
      // STAGE 3 & 4 (Simultaneous):
      // - Flowing turquoise ribbon rises smoothly from ripple to exact Wingi symbol
      // - Metallic-grey pipe assembles seamlessly from left to right
      // -----------------------------------------------------------------------
      if (t >= T_ASSEMBLE_START && layers) {
        const lw = layers.width;
        const lh = layers.height;

        // 4A. Metallic Pipe Left-to-Right Curved Assembly
        const pipeP = easeInOutQuint(clamp01((t - T_ASSEMBLE_START) / (T_PIPE_END - T_ASSEMBLE_START)));
        if (pipeP > 0.004 && pCtx) {
          pCtx.clearRect(0, 0, lw, lh);
          pCtx.globalCompositeOperation = 'source-over';
          pCtx.drawImage(layers.pipe, 0, 0);

          const frontX = lerp(-24, 340, pipeP);
          const feather = 46;
          pCtx.globalCompositeOperation = 'destination-in';
          const maskGrad = pCtx.createLinearGradient(frontX - feather, 160, frontX + feather * 0.55, 250);
          maskGrad.addColorStop(0, 'rgba(255,255,255,1)');
          maskGrad.addColorStop(0.68, 'rgba(255,255,255,0.92)');
          maskGrad.addColorStop(1, 'rgba(255,255,255,0)');
          pCtx.fillStyle = maskGrad;
          pCtx.fillRect(0, 0, lw, lh);

          if (pipeP < 0.996) {
            const rimAlpha = Math.sin(pipeP * Math.PI) * 0.36;
            pCtx.globalCompositeOperation = 'source-atop';
            const rimGrad = pCtx.createLinearGradient(frontX - 38, 120, frontX + 14, 260);
            rimGrad.addColorStop(0, 'rgba(255,255,255,0)');
            rimGrad.addColorStop(0.55, `rgba(235, 242, 250, ${rimAlpha})`);
            rimGrad.addColorStop(1, 'rgba(255,255,255,0)');
            pCtx.fillStyle = rimGrad;
            pCtx.fillRect(0, 0, lw, lh);
          }

          ctx.drawImage(scratchPipe, logoX, logoY, logoW, logoH);
        }

        // 3. Flowing Turquoise Liquid Ribbon Morph
        const ribP = easeInOutSine(clamp01((t - T_ASSEMBLE_START) / (T_RIBBON_END - T_ASSEMBLE_START)));
        if (ribP > 0.004) {
          const bridgeEnd = 1.62;
          if (t < bridgeEnd) {
            const bp = clamp01((t - T_ASSEMBLE_START) / (bridgeEnd - T_ASSEMBLE_START));
            const bridgeFade = Math.sin(bp * Math.PI);
            const targetAnchorX = logoX + 356 * scaleX;
            const targetAnchorY = logoY + 372 * scaleY;
            const tipProgress = easeOutQuint(clamp01(bp * 1.45));
            const tipX = lerp(impactX, targetAnchorX, tipProgress);
            const tipY = lerp(impactY, targetAnchorY, tipProgress);

            ctx.save();
            ctx.globalAlpha = bridgeFade * 0.88 * cycleAlpha;
            const bridgeGrad = ctx.createLinearGradient(impactX, impactY, tipX, tipY);
            bridgeGrad.addColorStop(0, 'rgba(35, 188, 195, 0)');
            bridgeGrad.addColorStop(0.35, '#23BCC3');
            bridgeGrad.addColorStop(1, '#58ECEF');
            ctx.strokeStyle = bridgeGrad;
            ctx.lineCap = 'round';
            ctx.lineWidth = lerp(7, 21, bridgeFade) * unitScale;
            ctx.beginPath();
            ctx.moveTo(impactX, impactY);
            ctx.quadraticCurveTo(
              lerp(impactX, targetAnchorX, 0.45),
              impactY - 22 * scaleY,
              tipX,
              tipY
            );
            ctx.stroke();
            ctx.restore();
          }

          const leftP = easeOutQuint(clamp01(ribP / 0.72));
          if (rlCtx && leftP > 0.004) {
            rlCtx.clearRect(0, 0, lw, lh);
            rlCtx.globalCompositeOperation = 'source-over';
            rlCtx.drawImage(layers.ribbonLeft, 0, 0);

            rlCtx.globalCompositeOperation = 'destination-in';
            const maxRad = 375;
            const curRad = lerp(20, maxRad, leftP);
            const rGrad = rlCtx.createRadialGradient(362, 385, Math.max(0, curRad - 60), 362, 385, curRad);
            rGrad.addColorStop(0, 'rgba(255,255,255,1)');
            rGrad.addColorStop(0.72, 'rgba(255,255,255,0.92)');
            rGrad.addColorStop(1, 'rgba(255,255,255,0)');
            rlCtx.fillStyle = rGrad;
            rlCtx.fillRect(0, 0, lw, lh);

            if (leftP < 0.992) {
              rlCtx.globalCompositeOperation = 'source-atop';
              const menGrad = rlCtx.createRadialGradient(362, 385, Math.max(0, curRad - 56), 362, 385, curRad);
              menGrad.addColorStop(0, 'rgba(255,255,255,0)');
              menGrad.addColorStop(0.55, `rgba(155, 251, 254, ${0.44 * (1 - leftP * 0.6)})`);
              menGrad.addColorStop(1, 'rgba(255,255,255,0)');
              rlCtx.fillStyle = menGrad;
              rlCtx.fillRect(0, 0, lw, lh);
            }

            ctx.drawImage(scratchRibbonL, logoX, logoY, logoW, logoH);
          }

          const rightP = easeInOutQuint(clamp01((ribP - 0.22) / 0.78));
          if (rrCtx && rightP > 0.004) {
            rrCtx.clearRect(0, 0, lw, lh);
            rrCtx.globalCompositeOperation = 'source-over';
            rrCtx.drawImage(layers.ribbonRight, 0, 0);

            const frontY = lerp(375, -20, rightP);
            const featherY = 58;
            rrCtx.globalCompositeOperation = 'destination-in';
            const yGrad = rrCtx.createLinearGradient(420, frontY + featherY, 445, frontY - featherY * 0.55);
            yGrad.addColorStop(0, 'rgba(255,255,255,1)');
            yGrad.addColorStop(0.7, 'rgba(255,255,255,0.92)');
            yGrad.addColorStop(1, 'rgba(255,255,255,0)');
            rrCtx.fillStyle = yGrad;
            rrCtx.fillRect(0, 0, lw, lh);

            if (rightP < 0.992) {
              rrCtx.globalCompositeOperation = 'source-atop';
              const sGrad = rrCtx.createLinearGradient(420, frontY + 48, 445, frontY - 12);
              sGrad.addColorStop(0, 'rgba(255,255,255,0)');
              sGrad.addColorStop(0.55, `rgba(160, 252, 254, ${0.46 * (1 - rightP * 0.5)})`);
              sGrad.addColorStop(1, 'rgba(255,255,255,0)');
              rrCtx.fillStyle = sGrad;
              rrCtx.fillRect(0, 0, lw, lh);
            }

            ctx.drawImage(scratchRibbonR, logoX, logoY, logoW, logoH);
          }
        }
      }

      // -----------------------------------------------------------------------
      // STAGE 5: Two Small Turquoise Sparkles Appear with Subtle Glow
      // -----------------------------------------------------------------------
      if (layers) {
        const drawSparkle = (
          sparkCanvas: HTMLCanvasElement,
          cxLogo: number,
          cyLogo: number,
          tStart: number,
          tEnd: number,
          glowRadius: number
        ) => {
          if (t < tStart) return;
          const sp = clamp01((t - tStart) / (tEnd - tStart));
          const scale = sp >= 1 ? 1 : easeOutBack(sp);
          const alpha = easeOutQuint(clamp01(sp * 1.45));
          const bloom = Math.sin(clamp01(sp) * Math.PI) * 0.54;

          const px = logoX + cxLogo * scaleX;
          const py = logoY + cyLogo * scaleY;

          ctx.save();
          if (bloom > 0.01) {
            const g = ctx.createRadialGradient(px, py, 2, px, py, glowRadius * scaleX);
            g.addColorStop(0, `rgba(128, 248, 252, ${bloom})`);
            g.addColorStop(0.45, `rgba(35, 188, 195, ${bloom * 0.55})`);
            g.addColorStop(1, 'rgba(35, 188, 195, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, glowRadius * scaleX, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.globalAlpha = alpha * cycleAlpha;
          ctx.translate(px, py);
          ctx.scale(scale, scale);
          ctx.translate(-px, -py);
          ctx.drawImage(sparkCanvas, logoX, logoY, logoW, logoH);
          ctx.restore();
        };

        drawSparkle(layers.sparkleBig, 512, 28, T_SPARKLE_BIG_START, T_SPARKLE_BIG_END, 34);
        drawSparkle(layers.sparkleSmall, 504, 79, T_SPARKLE_SMALL_START, T_SPARKLE_SMALL_END, 22);
      }

      // -----------------------------------------------------------------------
      // STAGE 6: Final Turquoise Droplet Falls Gently Into Exact Original Position
      // -----------------------------------------------------------------------
      if (t >= T_FINAL_DROP_START && layers) {
        const dp = clamp01((t - T_FINAL_DROP_START) / (T_FINAL_DROP_END - T_FINAL_DROP_START));
        const posEase = easeOutQuint(dp);
        const alpha = easeOutCubic(clamp01(dp * 2.5));
        const dropOffsetY = lerp(-46 * scaleY, 0, posEase);
        const dropScale = lerp(0.72, 1.0, posEase);
        const cx = logoX + 279 * scaleX;
        const cy = logoY + 419 * scaleY;

        ctx.save();
        ctx.globalAlpha = alpha * cycleAlpha;
        ctx.translate(cx, cy + dropOffsetY);
        ctx.scale(dropScale, dropScale);
        ctx.translate(-cx, -cy);
        ctx.drawImage(layers.droplet, logoX, logoY, logoW, logoH);
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // STAGE 7: Silky Studio Lighting Sweep & Final Settle
      // -----------------------------------------------------------------------
      if (t >= T_LIGHT_SWEEP_START && layers) {
        const lp = clamp01((t - T_LIGHT_SWEEP_START) / (T_LIGHT_SWEEP_END - T_LIGHT_SWEEP_START));
        const settleMix = easeInOutSine(lp);

        ctx.save();
        ctx.globalAlpha = settleMix * cycleAlpha;
        ctx.drawImage(layers.original, logoX, logoY, logoW, logoH);
        ctx.restore();

        if (lp < 1 && sCtx) {
          const lw = layers.width;
          const lh = layers.height;
          sCtx.clearRect(0, 0, lw, lh);
          sCtx.globalCompositeOperation = 'source-over';
          sCtx.drawImage(layers.original, 0, 0);
          sCtx.globalCompositeOperation = 'source-in';

          const sweepX = lerp(-120, lw + 140, easeInOutSine(lp));
          const sheen = sCtx.createLinearGradient(sweepX - 95, 0, sweepX + 95, lh * 0.65);
          const strength = Math.sin(lp * Math.PI) * 0.24;
          sheen.addColorStop(0, 'rgba(255,255,255,0)');
          sheen.addColorStop(0.5, `rgba(255,255,255,${strength})`);
          sheen.addColorStop(1, 'rgba(255,255,255,0)');
          sCtx.fillStyle = sheen;
          sCtx.fillRect(0, 0, lw, lh);

          ctx.drawImage(scratchLogoSheen, logoX, logoY, logoW, logoH);
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [variant, shouldLoop, isCompact, stageW, stageH]);

  const gpuShadowClass =
    size === 'icon'
      ? ''
      : '[filter:drop-shadow(0_4px_12px_rgba(15,23,42,0.14))]';

  if (variant === 'reveal') {
    if (size === 'icon') {
      return (
        <span
          className={`inline-flex items-center justify-center bg-transparent shrink-0 align-middle overflow-visible select-none ${className}`}
          aria-label="Loading"
        >
          <canvas
            ref={canvasRef}
            width={140}
            height={120}
            className="w-full h-full object-contain block bg-transparent will-change-transform [transform:translateZ(0)]"
          />
        </span>
      );
    }

    const sizeBoxClass = fullScreen
      ? 'w-full h-full max-w-[1920px] max-h-[1080px]'
      : size === 'xs'
        ? 'w-28 h-24'
        : size === 'sm'
          ? 'w-44 h-36'
          : size === 'md'
            ? 'w-64 h-52'
            : size === 'xl'
              ? 'w-[420px] h-[340px]'
              : 'w-80 h-64';

    const wrapperClass = fullScreen
      ? `fixed inset-0 z-[99999] bg-transparent flex items-center justify-center overflow-hidden select-none ${className}`
      : `w-full py-6 bg-transparent flex items-center justify-center overflow-hidden select-none ${className}`;

    return (
      <div className={wrapperClass} aria-label="Wingi Solutions Loading">
        <canvas
          ref={canvasRef}
          width={isCompact ? 480 : 1280}
          height={isCompact ? 405 : 720}
          className={`${sizeBoxClass} object-contain block bg-transparent will-change-transform [transform:translateZ(0)] ${gpuShadowClass}`}
        />
      </div>
    );
  }

  // Fallback static transparent mark if ambient explicitly requested
  const containerClasses = fullScreen
    ? `fixed inset-0 z-[99999] bg-transparent flex flex-col items-center justify-center p-6 ${className}`
    : `w-full py-12 flex flex-col items-center justify-center p-6 bg-transparent ${className}`;

  const sizeClass =
    size === 'icon'
      ? 'w-6 h-6'
      : size === 'xs'
        ? 'w-28 h-28'
        : size === 'sm'
          ? 'w-40 h-40'
          : size === 'md'
            ? 'w-56 h-56'
            : size === 'xl'
              ? 'w-[380px] h-[380px]'
              : 'w-72 h-72';

  return (
    <div className={containerClasses}>
      <div className={`relative ${sizeClass} flex items-center justify-center bg-transparent p-1 overflow-visible`}>
        <img
          src={WINGI_LOGO_SRC}
          alt="Wingi Solutions"
          className="w-full h-full object-contain bg-transparent"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
}

export function WingiInlineLoader({ className = 'w-6 h-6' }: { className?: string }) {
  return <WingiLoader fullScreen={false} size="icon" compact loop className={className} />;
}
