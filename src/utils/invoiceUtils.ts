// Standardized Invoice and Reference formatting utilities
// Strict format: YYYYMMDD-XXX (Year Month Day - max 3 letters/numbers)

export function formatInvoiceRef(
  record: { id?: string; createdAt?: string; dueDate?: string; billingPeriod?: string } | null | undefined
): string {
  if (!record) {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}${mm}${dd}-001`;
  }

  let dateObj = new Date();
  if (record.createdAt) {
    const parsed = new Date(record.createdAt);
    if (!isNaN(parsed.getTime())) dateObj = parsed;
  } else if (record.dueDate) {
    const parsed = new Date(record.dueDate);
    if (!isNaN(parsed.getTime())) dateObj = parsed;
  }

  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const datePart = `${yyyy}${mm}${dd}`;

  let suffix = '001';
  if (record.id) {
    const clean = record.id.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (clean.length >= 3) {
      suffix = clean.slice(-3);
    } else if (clean.length > 0) {
      suffix = clean.padStart(3, '0');
    }
  }

  // Ensure suffix is strictly maximum 3 characters
  suffix = suffix.substring(0, 3);

  return `${datePart}-${suffix}`;
}

export function formatReceiptRef(
  record: { id?: string; createdAt?: string; dueDate?: string } | null | undefined
): string {
  if (!record) {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}${mm}${dd}-REC`;
  }

  let dateObj = new Date();
  if (record.createdAt) {
    const parsed = new Date(record.createdAt);
    if (!isNaN(parsed.getTime())) dateObj = parsed;
  } else if (record.dueDate) {
    const parsed = new Date(record.dueDate);
    if (!isNaN(parsed.getTime())) dateObj = parsed;
  }

  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const datePart = `${yyyy}${mm}${dd}`;

  let suffix = 'R01';
  if (record.id) {
    const clean = record.id.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (clean.length >= 3) {
      suffix = clean.slice(-3);
    } else if (clean.length > 0) {
      suffix = clean.padStart(3, '0');
    }
  }

  suffix = suffix.substring(0, 3);

  return `${datePart}-${suffix}`;
}
