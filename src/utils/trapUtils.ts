import { Client, ServiceLog, VisitMediaMeta } from '../types';

export function getClientTrapCount(client?: Partial<Client> | null): number {
  const n = Number(client?.numberOfTraps);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(50, Math.floor(n));
}

export function getTrapDisplayLabel(
  client: Partial<Client> | null | undefined,
  trapNumber: number,
  isAr: boolean
): string {
  const custom = client?.trapLabels?.[trapNumber - 1]?.trim();
  const base = isAr ? `مصيدة #${trapNumber}` : `Trap #${trapNumber}`;
  return custom ? `${base} (${custom})` : base;
}

export function getTrapShortBadge(
  trapNumber: number | undefined,
  isAr: boolean,
  trapLabel?: string
): string {
  const num = trapNumber && trapNumber >= 1 ? trapNumber : 1;
  const base = isAr ? `مصيدة #${num}` : `Trap #${num}`;
  return trapLabel ? `${base} • ${trapLabel}` : base;
}

export function resolveMediaTrapInfo(
  log: Partial<ServiceLog> | null | undefined,
  type: 'before' | 'after' | 'damage',
  url: string,
  fallbackIndex?: number
): { trapNumber?: number; trapLabel?: string } {
  if (!log) return {};
  const list =
    type === 'before'
      ? log.beforeMedia || []
      : type === 'after'
        ? log.afterMedia || []
        : log.damagePhotos || [];
  const metaList: VisitMediaMeta[] | undefined =
    type === 'before'
      ? log.beforeMediaMeta
      : type === 'after'
        ? log.afterMediaMeta
        : log.damageMediaMeta;

  if (!metaList || metaList.length === 0) return {};

  let idx = list.indexOf(url);
  if (idx === -1 && typeof fallbackIndex === 'number') {
    // Check if primary picture sits at index 0 in derived list when beforeMedia didn't include it
    if (
      (type === 'before' && url === log.beforePicture) ||
      (type === 'after' && url === log.afterPicture)
    ) {
      idx = 0;
    } else if (fallbackIndex >= 0 && fallbackIndex < metaList.length) {
      idx = fallbackIndex;
    }
  }

  if (idx >= 0 && metaList[idx]) {
    return {
      trapNumber: metaList[idx].trapNumber,
      trapLabel: metaList[idx].trapLabel,
    };
  }
  return {};
}

export function buildAlignedMediaMeta(
  mediaUrls: string[],
  existingMeta: VisitMediaMeta[] | undefined
): VisitMediaMeta[] {
  return mediaUrls.map((_, idx) => {
    const prev = existingMeta?.[idx];
    return {
      time24: prev?.time24 || '',
      time12: prev?.time12 || '',
      fullDateTime: prev?.fullDateTime || '',
      fileName: prev?.fileName || `media_${idx + 1}`,
      ...(prev?.trapNumber ? { trapNumber: prev.trapNumber } : {}),
      ...(prev?.trapLabel ? { trapLabel: prev.trapLabel } : {}),
    };
  });
}
