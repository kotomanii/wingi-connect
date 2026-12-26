/**
 * HTML escaping & safe print-window helpers to prevent markup injection
 * when rendering client names, invoice labels, or titles in print previews.
 */
export function escapeHtml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizePrintTitle(title: unknown, fallback = 'Wingi Connect Document'): string {
  const clean = String(title ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);
  return escapeHtml(clean || fallback);
}
