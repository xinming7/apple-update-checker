import type { UpdateRecord } from '../types';

/** mesu OTA feed 的 OSVersion 带 "9.9." 打码前缀（如 "9.9.27.0" 实为 27.0）。 */
export function normalizeVersion(v: unknown): string {
  const m = String(v).match(/^9\.9\.(.+)$/);
  return m ? m[1] : String(v);
}

/** 从固件 URL 中提取打包日期（如 .../031-31206-20150812-.../）。 */
export function extractDateFromUrl(url: unknown): string | undefined {
  const m = url ? String(url).match(/-(20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))-/) : null;
  if (!m) return undefined;
  const s = m[1];
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return Number.isNaN(new Date(iso).getTime()) ? undefined : iso;
}

export function versionToParts(v: string): number[] {
  return String(v).split('.').map(n => parseInt(n, 10) || 0);
}

/** 版本号降序比较（同版本按 build 降序）。 */
export function compareUpdatesDesc(
  a: Pick<UpdateRecord, 'version' | 'build'>,
  b: Pick<UpdateRecord, 'version' | 'build'>,
): number {
  const va = versionToParts(a.version);
  const vb = versionToParts(b.version);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] || 0) - (va[i] || 0);
    if (d !== 0) return d;
  }
  return String(b.build || '').localeCompare(String(a.build || ''));
}
