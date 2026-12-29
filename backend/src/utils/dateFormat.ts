export const formatColomboDate = (value?: string | Date | null): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(d);
};

export const formatColomboDateShort = (value?: string | Date | null): string => {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(d);
};

/**
 * ISO `YYYY-MM-DD` in Asia/Colombo, for filenames where a sortable,
 * locale-free date is wanted. The sales export's DATE column uses
 * formatColomboDate (`DD/MM/YYYY`) instead, so the sheet matches the owner's
 * accounting format.
 */
export const formatColomboIsoDate = (value?: string | Date | null): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

/**
 * Inventory sale dates should follow the bill's sale date so historical bills
 * and backfilled sales land in the correct month instead of today's month.
 */
export const resolveBillSaleDate = (billDate?: string | Date | null, fallback: Date = new Date()): Date => {
  if (billDate instanceof Date) {
    return Number.isNaN(billDate.getTime()) ? fallback : billDate;
  }
  if (typeof billDate === 'string' && billDate.trim()) {
    const parsed = new Date(billDate);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
};