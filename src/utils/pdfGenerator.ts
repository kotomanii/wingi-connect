let sharedCanvasCtx: CanvasRenderingContext2D | null = null;

/**
 * Fallback converter for OKLCH and OKLAB color strings to RGB/RGBA.
 * Uses exact math formulas from CSS Color Module Level 4.
 */
function okColorToRgbFallback(colorStr: string): string {
  try {
    const isOklab = colorStr.toLowerCase().startsWith('oklab');
    const content = colorStr.slice(colorStr.indexOf('(') + 1, colorStr.lastIndexOf(')')).trim();
    if (!content) return 'rgb(100, 116, 139)';

    const parts = content.split('/');
    const colorPartsStr = parts[0].trim();
    const alphaStr = parts[1] ? parts[1].trim() : null;

    const rawComp = colorPartsStr.split(/[\s,]+/).filter(Boolean);
    if (rawComp.length < 3) return 'rgb(100, 116, 139)';

    let L = rawComp[0].endsWith('%') ? parseFloat(rawComp[0]) / 100 : parseFloat(rawComp[0]);
    if (isNaN(L)) L = 0.5;

    let a = 0;
    let b = 0;

    if (isOklab) {
      a = parseFloat(rawComp[1]);
      b = parseFloat(rawComp[2]);
      if (isNaN(a)) a = 0;
      if (isNaN(b)) b = 0;
    } else {
      let C = rawComp[1].endsWith('%') ? parseFloat(rawComp[1]) / 100 : parseFloat(rawComp[1]);
      let H = parseFloat(rawComp[2]);
      if (isNaN(C)) C = 0;
      if (isNaN(H)) H = 0;
      const hRad = (H * Math.PI) / 180;
      a = C * Math.cos(hRad);
      b = C * Math.sin(hRad);
    }

    let alpha = 1;
    if (alphaStr) {
      alpha = alphaStr.endsWith('%') ? parseFloat(alphaStr) / 100 : parseFloat(alphaStr);
      if (isNaN(alpha)) alpha = 1;
    }

    // OKLAB to linear RGB
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

    // Linear sRGB to gamma-corrected sRGB
    const gammaCorrect = (x: number) => {
      if (x <= 0) return 0;
      if (x >= 1) return 255;
      const c = x > 0.0031308 ? 1.055 * Math.pow(x, 1 / 2.4) - 0.055 : 12.92 * x;
      return Math.round(Math.max(0, Math.min(255, c * 255)));
    };

    const r = gammaCorrect(rLin);
    const g = gammaCorrect(gLin);
    const bComp = gammaCorrect(bLin);

    if (alpha < 1) {
      return `rgba(${r}, ${g}, ${bComp}, ${alpha.toFixed(2)})`;
    }
    return `rgb(${r}, ${g}, ${bComp})`;
  } catch (err) {
    return 'rgb(100, 116, 139)';
  }
}

/**
 * Converts a single oklch or oklab color string to standard rgb/rgba/hex using Canvas 2D or fallback math.
 */
function convertSingleOkColor(colorStr: string): string {
  if (typeof document !== 'undefined' && !sharedCanvasCtx) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      sharedCanvasCtx = canvas.getContext('2d');
    } catch (_) {}
  }

  if (sharedCanvasCtx) {
    try {
      sharedCanvasCtx.fillStyle = '#010203';
      sharedCanvasCtx.fillStyle = colorStr;
      const computed = sharedCanvasCtx.fillStyle;
      if (
        computed &&
        computed !== '#010203' &&
        !computed.toLowerCase().includes('oklch') &&
        !computed.toLowerCase().includes('oklab') &&
        !computed.toLowerCase().includes('color-mix')
      ) {
        return computed;
      }
    } catch (_) {}
  }

  if (colorStr.toLowerCase().includes('color-mix')) {
    return 'rgba(100, 116, 139, 0.25)';
  }
  return okColorToRgbFallback(colorStr);
}

function replaceBalancedColorMix(inputStr: string): string {
  let out = inputStr;
  let safety = 0;
  while (/color-mix\s*\(/i.test(out) && safety < 200) {
    safety++;
    const match = /color-mix\s*\(/i.exec(out);
    if (!match) break;
    const startIdx = match.index;
    let depth = 0;
    let endIdx = -1;
    for (let i = startIdx + match[0].length - 1; i < out.length; i++) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx === -1) break;
    const expr = out.slice(startIdx, endIdx + 1);
    const resolved = convertSingleOkColor(expr);
    out = out.slice(0, startIdx) + resolved + out.slice(endIdx + 1);
  }
  return out;
}

/**
 * Converts any oklch, oklab, or color-mix color string to standard rgb/rgba/hex.
 */
export function convertOklchToRgb(inputStr: string): string {
  if (!inputStr || typeof inputStr !== 'string') return inputStr;
  const lower = inputStr.toLowerCase();
  if (!lower.includes('oklch') && !lower.includes('oklab') && !lower.includes('color-mix')) {
    return inputStr;
  }
  const okColorRegex = /(?:oklch|oklab)\s*\([^()]+\)/gi;
  let result = inputStr.replace(okColorRegex, (match) => convertSingleOkColor(match));
  if (result.toLowerCase().includes('color-mix')) {
    result = replaceBalancedColorMix(result);
  }
  return result;
}

/**
 * Creates a Proxy over a CSSStyleDeclaration that intercepts any property returning oklab, oklch, or color-mix
 * and replaces it with standard RGB/RGBA so html2canvas never throws "unsupported color function".
 */
export function createSafeComputedStyleProxy(style: CSSStyleDeclaration): CSSStyleDeclaration {
  return new Proxy(style, {
    get(target, prop) {
      let val: any;
      try {
        val = Reflect.get(target, prop, target);
      } catch (_) {
        return undefined;
      }
      if (typeof val === 'string') {
        const lower = val.toLowerCase();
        if (lower.includes('oklab') || lower.includes('oklch') || lower.includes('color-mix')) {
          return convertOklchToRgb(val);
        }
        return val;
      }
      if (typeof val === 'function') {
        if (prop === 'getPropertyValue') {
          return (propertyName: string) => {
            const rawVal = target.getPropertyValue(propertyName);
            if (typeof rawVal === 'string') {
              const lower = rawVal.toLowerCase();
              if (lower.includes('oklab') || lower.includes('oklch') || lower.includes('color-mix')) {
                return convertOklchToRgb(rawVal);
              }
            }
            return rawVal;
          };
        }
        return val.bind(target);
      }
      return val;
    }
  });
}

function hasUnsupportedColorFn(cssText?: string | null): boolean {
  if (!cssText) return false;
  const lower = cssText.toLowerCase();
  return lower.includes('oklch') || lower.includes('oklab') || lower.includes('color-mix');
}

/**
 * Sanitizes all oklch, oklab, and color-mix color references in the cloned document so html2canvas
 * can parse stylesheets and inline styles without throwing "unsupported color function".
 */
export function sanitizeOklchInDoc(clonedDoc: Document, elementId: string) {
  try {
    // 0. Hook clonedDoc.defaultView.getComputedStyle so ANY read by html2canvas returns safe rgb/rgba
    if (clonedDoc.defaultView) {
      try {
        const origDefaultViewComputed = clonedDoc.defaultView.getComputedStyle.bind(clonedDoc.defaultView);
        clonedDoc.defaultView.getComputedStyle = function(el: Element, pseudoElt?: string | null) {
          const comp = origDefaultViewComputed(el, pseudoElt);
          return createSafeComputedStyleProxy(comp);
        };
      } catch (_) {}
    }

    // Helper to recursively clean CSS rules while preserving :root CSS custom properties
    const cleanCssRules = (rules: CSSRuleList, parentContainer: CSSStyleSheet | CSSGroupingRule) => {
      for (let i = rules.length - 1; i >= 0; i--) {
        const rule = rules[i];
        try {
          const cssText = rule.cssText || '';
          const lowerText = cssText.toLowerCase();

          // Remove @supports (color: color-mix(...)) blocks; Tailwind always emits hex fallbacks before @supports
          if (lowerText.startsWith('@supports') && lowerText.includes('color-mix')) {
            parentContainer.deleteRule(i);
            continue;
          }

          if ((rule as any).cssRules) {
            cleanCssRules((rule as any).cssRules, rule as unknown as CSSGroupingRule);
            continue;
          }

          if (hasUnsupportedColorFn(cssText)) {
            const styleRule = rule as CSSStyleRule;
            if (styleRule.style) {
              // Convert declarations in-place (preserves :root --color-* tokens & Tailwind classes!)
              for (let p = styleRule.style.length - 1; p >= 0; p--) {
                const propName = styleRule.style.item(p);
                const propVal = styleRule.style.getPropertyValue(propName);
                if (hasUnsupportedColorFn(propVal)) {
                  const priority = styleRule.style.getPropertyPriority(propName);
                  const converted = convertOklchToRgb(propVal);
                  if (!hasUnsupportedColorFn(converted)) {
                    styleRule.style.setProperty(propName, converted, priority);
                  } else {
                    styleRule.style.removeProperty(propName);
                  }
                }
              }
            } else {
              parentContainer.deleteRule(i);
            }
          }
        } catch (_) {
          try {
            parentContainer.deleteRule(i);
          } catch (__) {}
        }
      }
    };

    // 0. Clean all style sheets in clonedDoc
    try {
      const sheets = clonedDoc.styleSheets;
      for (let s = 0; s < sheets.length; s++) {
        try {
          const sheet = sheets[s];
          if (sheet.cssRules) {
            cleanCssRules(sheet.cssRules, sheet);
          }
        } catch (_) {}
      }
    } catch (_) {}

    // 0.1 Clean or remove external stylesheet links if CORS prevents rule access
    const linkElements = clonedDoc.querySelectorAll('link[rel="stylesheet"]');
    linkElements.forEach((link) => {
      try {
        const sheet = (link as HTMLLinkElement).sheet;
        if (sheet && sheet.cssRules) {
          cleanCssRules(sheet.cssRules, sheet);
        } else {
          link.remove();
        }
      } catch (_) {
        link.remove();
      }
    });

    // 1. Fall back to raw <style> textContent sanitization only if CSSOM rules were inaccessible
    const styleElements = clonedDoc.querySelectorAll('style');
    styleElements.forEach((style) => {
      try {
        if (style.sheet && style.sheet.cssRules && style.sheet.cssRules.length > 0) {
          return;
        }
      } catch (_) {}
      if (style.textContent && hasUnsupportedColorFn(style.textContent)) {
        style.textContent = convertOklchToRgb(style.textContent);
      }
    });

    // 1.5 Inject safety style override (force light mode on export capture)
    clonedDoc.documentElement.classList.remove('dark');
    const safetyStyle = clonedDoc.createElement('style');
    safetyStyle.textContent = `
      * {
        color-scheme: light !important;
      }
    `;
    clonedDoc.head.appendChild(safetyStyle);

    // 2. Sanitize all element inline style attributes
    const allElements = clonedDoc.querySelectorAll('*');
    allElements.forEach((node) => {
      const el = node as HTMLElement;

      if (el.style && el.style.cssText && hasUnsupportedColorFn(el.style.cssText)) {
        el.style.cssText = convertOklchToRgb(el.style.cssText);
      }

      ['fill', 'stroke', 'color', 'background-color', 'border-color'].forEach((attr) => {
        const val = el.getAttribute(attr);
        if (val && hasUnsupportedColorFn(val)) {
          el.setAttribute(attr, convertOklchToRgb(val));
        }
      });
    });

    // 3. Prepare target element for html2canvas with safe RGB/RGBA computed colors
    const clonedElem = clonedDoc.getElementById(elementId);
    if (clonedElem) {
      clonedElem.style.maxHeight = 'none';
      clonedElem.style.height = 'auto';
      clonedElem.style.overflow = 'visible';
      clonedElem.style.position = 'static';

      const colorProps = [
        'backgroundColor',
        'color',
        'borderTopColor',
        'borderRightColor',
        'borderBottomColor',
        'borderLeftColor',
        'outlineColor',
        'textDecorationColor',
        'boxShadow',
        'fill',
        'stroke',
      ] as const;

      const targetSubtree = Array.from(clonedElem.querySelectorAll('*')).concat(clonedElem);
      targetSubtree.forEach((node) => {
        const elementNode = node as HTMLElement;
        if (elementNode && elementNode.style) {
          try {
            const comp = clonedDoc.defaultView ? clonedDoc.defaultView.getComputedStyle(elementNode) : null;
            if (comp) {
              for (const prop of colorProps) {
                const val = comp[prop];
                if (typeof val === 'string' && hasUnsupportedColorFn(val)) {
                  (elementNode.style as any)[prop] = convertOklchToRgb(val);
                }
              }
            }
          } catch (_) {}
        }
      });
    }
  } catch (err) {
    console.warn('Error sanitizing oklch/oklab/color-mix colors in document:', err);
  }
}

/**
 * Detects if current user agent is Safari
 */
export function isSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Safari/i.test(ua) && !/Chrome|Android|Edg|OPR/i.test(ua);
}

/**
 * Detects if current user agent is a mobile browser (iOS / Android)
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

/**
 * Generates a PDF from an HTML element and triggers a download or document view in the browser.
 * Fully compatible with desktop and mobile browsers (iOS Safari & Android Chrome).
 * Enforces a strict MAXIMUM 1 TO 2 PAGES limit for official certificates and documents.
 * 
 * @param elementId The HTML element ID to render into a PDF
 * @param filename The desired filename for download (e.g. "Invoice_WNG-INV-1001.pdf")
 * @returns Promise<File | null> Returns the generated PDF file object if successful
 */
/**
 * Renders an HTML element onto a jsPDF canvas and returns the generated PDF Blob and File objects.
 * Does not trigger an automatic browser download, making it ideal for Web Share API file sharing.
 */
export async function generateElementPdfBlob(
  elementOrId: string | HTMLElement, 
  filename: string,
  options?: { maxPages?: number; scale?: number }
): Promise<{ blob: Blob; file: File; blobUrl: string } | null> {
  try {
    const element = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
    if (!element) {
      console.error(`Element not found for PDF generation:`, elementOrId);
      return null;
    }

    const targetId = typeof elementOrId === 'string' ? elementOrId : (element.id || (element.id = 'pdf-export-target-' + Date.now()));
    const isSafariBrowser = isSafari();

    // Ensure all images are fully loaded and pre-converted to Base64 data URLs
    const origImages = Array.from(element.querySelectorAll('img'));
    await Promise.all(
      origImages.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 4000);
          img.onload = () => { clearTimeout(timeout); resolve(); };
          img.onerror = () => { clearTimeout(timeout); resolve(); };
        });
      })
    );

    const imageSrcMap = new Map<HTMLImageElement, string>();
    origImages.forEach((img) => {
      try {
        if (img.src && img.src.startsWith('data:image/')) {
          imageSrcMap.set(img, img.src);
          return;
        }
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const dataUrl = canvas.toDataURL('image/png');
            imageSrcMap.set(img, dataUrl);
          }
        }
      } catch (err) {
        console.warn('Canvas dataURL conversion skipped for image:', img.src, err);
      }
    });

    // Reset element scroll position to top (0) so header is captured completely
    const originalScrollTop = element.scrollTop;
    const originalScrollLeft = element.scrollLeft;
    element.scrollTop = 0;
    element.scrollLeft = 0;

    // Determine target dimensions and guard mobile/Safari 16.7MP canvas limit
    const scrollWidth = Math.max(element.scrollWidth, element.clientWidth, 800);
    const scrollHeight = Math.max(element.scrollHeight, element.clientHeight, 900);
    const maxCanvasPixels = 14_000_000;
    let requestedScale = options?.scale ?? (isSafariBrowser ? 1.5 : 2);
    if (scrollWidth * scrollHeight * requestedScale * requestedScale > maxCanvasPixels) {
      requestedScale = Math.max(0.85, Math.sqrt(maxCanvasPixels / (scrollWidth * scrollHeight)));
    }

    const canvasOptions: Record<string, any> = {
      scale: requestedScale,
      useCORS: true,
      allowTaint: false,
      logging: false,
      backgroundColor: '#ffffff',
      scrollX: 0,
      scrollY: 0,
      windowWidth: scrollWidth,
      windowHeight: scrollHeight,
      width: scrollWidth,
      height: scrollHeight,
      imageTimeout: 15000,
      onclone: (clonedDoc: Document) => {
        sanitizeOklchInDoc(clonedDoc, targetId);

        const clonedElem = clonedDoc.getElementById(targetId);
        if (clonedElem) {
          clonedDoc.body.innerHTML = '';
          clonedDoc.body.appendChild(clonedElem);

          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.margin = '0';
          clonedDoc.body.style.padding = '0';
          clonedDoc.body.style.width = `${scrollWidth}px`;
          clonedDoc.body.style.height = 'auto';
          clonedDoc.body.style.overflow = 'visible';

          clonedElem.style.position = 'relative';
          clonedElem.style.top = '0';
          clonedElem.style.left = '0';
          clonedElem.style.margin = '0';
          clonedElem.style.padding = '24px';
          clonedElem.style.backgroundColor = '#ffffff';
          clonedElem.style.color = '#0f172a';
          clonedElem.style.overflow = 'visible';
          clonedElem.style.maxHeight = 'none';
          clonedElem.style.height = 'auto';
          clonedElem.style.width = `${scrollWidth}px`;
          clonedElem.style.boxSizing = 'border-box';
          clonedElem.style.zIndex = '1';
          clonedElem.scrollTop = 0;
          clonedElem.scrollLeft = 0;

          const scrollables = clonedElem.querySelectorAll('*');
          scrollables.forEach((el) => {
            const htmlEl = el as HTMLElement;
            if (htmlEl.scrollTop) htmlEl.scrollTop = 0;
            if (htmlEl.scrollLeft) htmlEl.scrollLeft = 0;
            if (htmlEl.style) {
              if (htmlEl.style.overflow === 'hidden' || htmlEl.style.overflow === 'auto' || htmlEl.style.overflow === 'scroll') {
                htmlEl.style.overflow = 'visible';
              }
            }
          });
        }

        if (clonedDoc.defaultView) {
          clonedDoc.defaultView.scrollTo(0, 0);
        }

        const clonedElemForImg = clonedDoc.getElementById(targetId) || clonedDoc.body;
        const clonedImages = Array.from(clonedElemForImg.querySelectorAll('img'));
        clonedImages.forEach((clonedImg, idx) => {
          const origImg = origImages[idx];
          if (origImg && imageSrcMap.has(origImg)) {
            clonedImg.src = imageSrcMap.get(origImg)!;
            clonedImg.removeAttribute('crossorigin');
            clonedImg.removeAttribute('referrerpolicy');
          } else if (clonedImg.src && !clonedImg.src.startsWith('data:')) {
            try { clonedImg.crossOrigin = 'anonymous'; } catch (_) {}
          }
        });
      }
    };

    let canvas: HTMLCanvasElement;
    const rawGetComputedStyle = typeof window !== 'undefined' ? window.getComputedStyle : null;
    const origWindowGetComputedStyle = rawGetComputedStyle ? rawGetComputedStyle.bind(window) : null;
    if (rawGetComputedStyle && origWindowGetComputedStyle) {
      try {
        window.getComputedStyle = function(el: Element, pseudoElt?: string | null) {
          const comp = origWindowGetComputedStyle(el, pseudoElt);
          return createSafeComputedStyleProxy(comp);
        };
      } catch (_) {}
    }

    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);

    try {
      canvas = await html2canvas(element, canvasOptions);
    } catch (renderError) {
      console.warn('High quality canvas render failed, trying fallback scale 1.2:', renderError);
      canvasOptions.scale = 1.2;
      canvasOptions.useCORS = true;
      canvasOptions.allowTaint = false;
      canvas = await html2canvas(element, canvasOptions);
    } finally {
      if (rawGetComputedStyle) {
        try {
          window.getComputedStyle = rawGetComputedStyle;
        } catch (_) {}
      }
      try {
        element.scrollTop = originalScrollTop;
        element.scrollLeft = originalScrollLeft;
      } catch (_) {}
    }

    // Safely get image data URL (prefer JPEG when image is tall to keep email archive PDFs crisp & compact)
    let imgData: string;
    let imgFmt: 'PNG' | 'JPEG' = 'PNG';
    try {
      if (options?.maxPages && options.maxPages > 2) {
        imgData = canvas.toDataURL('image/jpeg', 0.92);
        imgFmt = 'JPEG';
      } else {
        imgData = canvas.toDataURL('image/png');
        imgFmt = 'PNG';
      }
    } catch (dataUrlErr) {
      console.warn('canvas.toDataURL PNG failed, retrying JPEG format:', dataUrlErr);
      imgData = canvas.toDataURL('image/jpeg', 0.92);
      imgFmt = 'JPEG';
    }

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pdfWidth = pdf.internal.pageSize.getWidth(); // 210mm
    const pdfHeight = pdf.internal.pageSize.getHeight(); // 297mm

    const originalImgWidth = pdfWidth;
    const originalImgHeight = (canvas.height * pdfWidth) / canvas.width;

    const maxPages = Math.max(1, Math.min(12, options?.maxPages ?? 2));
    let targetImgWidth = originalImgWidth;
    let targetImgHeight = originalImgHeight;

    // Fit slightly oversized single page cleanly, and cap at maxPages without squishing multi-trap certificates
    if (originalImgHeight <= pdfHeight * 1.12) {
      const scaleFactor = pdfHeight / originalImgHeight;
      targetImgHeight = pdfHeight;
      targetImgWidth = originalImgWidth * scaleFactor;
      if (targetImgWidth > pdfWidth) {
        targetImgWidth = pdfWidth;
      }
    } else if (originalImgHeight > pdfHeight * maxPages) {
      const maxAllowedHeight = pdfHeight * maxPages;
      const scaleFactor = maxAllowedHeight / originalImgHeight;
      targetImgHeight = maxAllowedHeight;
      targetImgWidth = originalImgWidth * scaleFactor;
      if (targetImgWidth > pdfWidth) {
        targetImgWidth = pdfWidth;
      }
    }

    const xOffset = (pdfWidth - targetImgWidth) / 2;
    const totalPages = Math.max(1, Math.ceil((targetImgHeight - 2) / pdfHeight));

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      if (pageIdx > 0) {
        pdf.addPage();
      }
      pdf.addImage(imgData, imgFmt, xOffset, -(pageIdx * pdfHeight), targetImgWidth, targetImgHeight);
    }

    const blob = pdf.output('blob');
    let pdfFile: File;
    try {
      if (typeof File === 'function') {
        pdfFile = new File([blob], filename, { type: 'application/pdf' });
      } else {
        pdfFile = Object.assign(blob, { name: filename, lastModified: Date.now(), webkitRelativePath: '' }) as File;
      }
    } catch (_) {
      pdfFile = Object.assign(blob, { name: filename, lastModified: Date.now(), webkitRelativePath: '' }) as File;
    }
    const blobUrl = URL.createObjectURL(blob);

    return { blob, file: pdfFile, blobUrl };
  } catch (error) {
    console.error('Error in generateElementPdfBlob:', error);
    return null;
  }
}

/**
 * Triggers a standard browser download link for a Blob or Blob URL.
 */
export function triggerBlobDownload(blobOrUrl: Blob | string, filename: string): void {
  try {
    const isBlob = typeof blobOrUrl !== 'string';
    const url = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
    const downloadAnchor = document.createElement('a');
    downloadAnchor.href = url;
    downloadAnchor.download = filename;
    downloadAnchor.target = '_self';
    downloadAnchor.rel = 'noopener noreferrer';
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    setTimeout(() => {
      try {
        document.body.removeChild(downloadAnchor);
        if (isBlob) {
          URL.revokeObjectURL(url);
        }
      } catch (_) {}
    }, 4000);
  } catch (err) {
    console.warn('triggerBlobDownload anchor failed:', err);
  }
}

/**
 * Generates a PDF from an HTML element and triggers a download in the browser.
 * Fully compatible with desktop and mobile browsers.
 */
export async function downloadElementAsPdf(elementOrId: string | HTMLElement, filename: string): Promise<File | null> {
  const result = await generateElementPdfBlob(elementOrId, filename);
  if (!result) {
    try { window.print(); } catch (_) {}
    return null;
  }

  triggerBlobDownload(result.blob, filename);
  return result.file;
}

export interface SharePdfOptions {
  title?: string;
  text?: string;
  onStatus?: (status: 'generating' | 'sharing' | 'shared' | 'downloading' | 'downloaded' | 'cancelled' | 'error') => void;
}

/**
 * Implements the Web Share API in document views.
 * When called:
 * 1. Generates the PDF Blob and File.
 * 2. Checks if 'navigator.share' is supported and can share files.
 * 3. If supported, shares the generated blob as a file via navigator.share.
 * 4. If not supported (or share fails/cancels), falls back to a standard download link.
 */
export async function shareOrDownloadPdf(
  elementOrId: string | HTMLElement,
  filename: string,
  options?: SharePdfOptions
): Promise<{ shared: boolean; downloaded: boolean; file: File | null }> {
  options?.onStatus?.('generating');

  const result = await generateElementPdfBlob(elementOrId, filename);
  if (!result) {
    console.warn('Could not generate PDF blob, falling back to window.print()');
    try { window.print(); } catch (_) {}
    options?.onStatus?.('error');
    return { shared: false, downloaded: false, file: null };
  }

  const { blob, file } = result;

  // Check if 'navigator.share' is supported
  const isNavigatorShareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const canShareFiles = isNavigatorShareSupported && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  if (canShareFiles) {
    options?.onStatus?.('sharing');
    try {
      await navigator.share({
        files: [file],
        title: options?.title || filename,
        text: options?.text || options?.title || filename
      });
      options?.onStatus?.('shared');
      return { shared: true, downloaded: false, file };
    } catch (shareErr: any) {
      if (shareErr?.name === 'AbortError') {
        // User deliberately cancelled or dismissed the share modal
        options?.onStatus?.('cancelled');
        return { shared: false, downloaded: false, file };
      }
      console.warn('navigator.share failed, falling back to standard download link:', shareErr);
      options?.onStatus?.('downloading');
      triggerBlobDownload(blob, filename);
      options?.onStatus?.('downloaded');
      return { shared: false, downloaded: true, file };
    }
  } else {
    // navigator.share is not supported or does not support file payloads:
    // Fall back to a standard download link
    options?.onStatus?.('downloading');
    triggerBlobDownload(blob, filename);
    options?.onStatus?.('downloaded');
    return { shared: false, downloaded: true, file };
  }
}

/**
 * Formats phone numbers for WhatsApp API links (e.g., 0543056752 -> 971543056752)
 */
export function formatWhatsAppPhone(phone: string): string {
  if (!phone) return '';
  let clean = phone.replace(/\s+/g, '').replace(/[-()]/g, '').replace(/\+/g, '');
  if (clean.startsWith('05')) {
    clean = '971' + clean.substring(1);
  } else if (clean.length === 9 && clean.startsWith('5')) {
    clean = '971' + clean;
  }
  return clean;
}

/**
 * Dispatches a WhatsApp message and optionally shares/downloads a PDF document file.
 * Pre-opens the window synchronously to prevent browser popup blockers from blocking WhatsApp.
 */
export async function sendWhatsAppWithPdf({
  phone,
  messageText,
  elementId,
  pdfFilename
}: {
  phone: string;
  messageText: string;
  elementId?: string;
  pdfFilename?: string;
}): Promise<void> {
  const cleanPhone = formatWhatsAppPhone(phone);
  const encodedText = encodeURIComponent(messageText);
  const waUrl = cleanPhone 
    ? `https://wa.me/${cleanPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;

  // Pre-open window synchronously inside user click turn to defeat popup blockers!
  let waWindow: Window | null = null;
  
  // Check if Web Share API with files is natively available on device (e.g. Mobile iOS/Android)
  const canUseNativeShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  if (!canUseNativeShare) {
    try {
      waWindow = window.open('about:blank', '_blank');
      if (waWindow) {
        waWindow.document.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Opening WhatsApp...</title>
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
            </head>
            <body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#0f172a;color:#f8fafc;">
              <div style="text-align:center;padding:30px;background:#1e293b;border-radius:20px;box-shadow:0 10px 25px rgba(0,0,0,0.5);border:1px solid #334155;max-width:400px;width:90%;">
                <div style="font-size:36px;margin-bottom:12px;">📄 💬</div>
                <h2 style="font-size:18px;margin:0 0 8px 0;color:#38bdf8;">Preparing Certificate & WhatsApp</h2>
                <p style="font-size:13px;color:#94a3b8;margin:0 0 20px 0;line-height:1.5;">Generating your official PDF document. Redirecting to WhatsApp shortly...</p>
                <a id="direct-link" href="${waUrl}" style="display:inline-block;padding:12px 24px;background:#10b981;color:white;text-decoration:none;font-weight:bold;font-size:13px;border-radius:12px;box-shadow:0 4px 12px rgba(16,185,129,0.3);">Click Here to Open WhatsApp</a>
              </div>
            </body>
          </html>
        `);
      }
    } catch (e) {
      console.warn('Could not pre-open window:', e);
    }
  }

  // Generate PDF file if elementId and pdfFilename provided
  let pdfFile: File | null = null;
  if (elementId && pdfFilename) {
    pdfFile = await downloadElementAsPdf(elementId, pdfFilename);
  }

  // Attempt Web Share API if supported
  if (pdfFile && navigator.share && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
    try {
      if (waWindow && !waWindow.closed) {
        waWindow.close();
      }
      await navigator.share({
        files: [pdfFile],
        title: pdfFilename,
        text: messageText,
      });
      return;
    } catch (shareErr) {
      console.log('Native Web Share cancelled or failed, falling back to direct WhatsApp link:', shareErr);
    }
  }

  // Direct redirect to WhatsApp
  if (waWindow && !waWindow.closed) {
    waWindow.location.href = waUrl;
  } else {
    // Fallback if window pre-opening was blocked
    try {
      window.location.href = waUrl;
    } catch (_) {
      window.open(waUrl, '_blank');
    }
  }
}
