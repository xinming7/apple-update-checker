import type { PlatformKey, UpdateRecord, UpdateType } from '../types';
import { ALL_PLATFORMS, ALL_PLATFORM_KEYS, platformKeysFor } from '../domain/platforms';
import { compareUpdatesDesc, versionToParts } from '../domain/version';
import { fetchWithRetry } from '../utils';
import type { FetchWithRetry } from '../utils/types';

export const PMV_URL = 'https://gdmf.apple.com/v2/pmv';

interface PmvAsset {
  ProductVersion?: string;
  ProductVersionExtra?: string;
  Build?: string;
  PostingDate?: string;
  SupportedDevices?: string[];
}

interface PmvData {
  PublicAssetSets?: Record<string, PmvAsset[]>;
  PublicBackgroundSecurityImprovements?: Record<string, PmvAsset[]>;
}

interface InternalUpdate extends UpdateRecord {
  _baseUrl?: string;
  _relativePath?: string;
}

export function classifyUpdate(
  version: string | undefined,
  build: string | undefined,
  title: string | undefined,
  versionExtra: unknown,
): UpdateType {
  if (title && /Rapid Security Response/i.test(title)) return 'security-response';
  if (versionExtra && /\(\s*[ab]\s*\)/i.test(String(versionExtra))) return 'security-response';
  if (version) {
    const parts = String(version).split('.');
    if (parts.length === 1) return 'major';
    if (parts.length === 2 && parts[1] === '0') return 'major';
  }
  return 'minor';
}

export function generateFirmwareUrls(update: Pick<InternalUpdate, '_baseUrl' | '_relativePath'>): { apple?: string } {
  const urls: { apple?: string } = {};
  if (update._baseUrl && update._relativePath) {
    urls.apple = update._baseUrl + update._relativePath;
  }
  return urls;
}

/** 按设备前缀判断平台（pmv 的 iOS 桶混装 iPhone/iPad/Watch/AppleTV/HomePod）。 */
export function classifyDevice(dev: unknown): PlatformKey {
  const d = String(dev || '');
  if (/^Watch/.test(d)) return 'watchos';
  if (/^AppleTV|^AudioAccessory/.test(d)) return 'tvos';
  if (/^RealityDevice/.test(d)) return 'visionos';
  if (/^Mac|^J\d|^VMA|^VMM|^X\d/.test(d)) return 'macos';
  return 'ios';
}

/** 取资产条目中占比最高的平台家族，避免混合设备列表误判。 */
export function platformKeyOf(entry: PmvAsset): PlatformKey | null {
  const counts: Partial<Record<PlatformKey, number>> = {};
  for (const dev of entry.SupportedDevices || []) {
    const k = classifyDevice(dev);
    counts[k] = (counts[k] || 0) + 1;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] as PlatformKey : null;
}

function toUpdate(platformKey: PlatformKey, entry: PmvAsset, extraSuffix?: string): InternalUpdate {
  const name = ALL_PLATFORMS[platformKey].name;
  const extra = entry.ProductVersionExtra ? String(entry.ProductVersionExtra) : '';
  const version = String(entry.ProductVersion);
  const build = entry.Build != null ? String(entry.Build) : undefined;
  return {
    platform: name,
    version,
    build,
    postingDate: entry.PostingDate != null ? String(entry.PostingDate) : undefined,
    title: `${name} ${version}${extraSuffix || extra}`,
    _updateType: classifyUpdate(version, build, `${name} ${version}${extra}`, extra),
    _firmwareUrls: {},
  };
}

/** 解析 gdmf/pmv JSON，按平台汇总最新版本。 */
export function parsePmvData(
  data: unknown,
  platformKeys: readonly PlatformKey[] = platformKeysFor(null),
): Partial<Record<PlatformKey, UpdateRecord[]>> {
  if (!data || typeof data !== 'object') throw new Error('Invalid pmv response');

  const pmv = data as PmvData;
  const buckets: Record<PlatformKey, InternalUpdate[]> = {
    ios: [], macos: [], watchos: [], tvos: [], visionos: [],
  };
  const push = (key: PlatformKey | null, entry: PmvAsset, extraSuffix?: string) => {
    if (!key || !platformKeys.includes(key)) return;
    if (!entry || !entry.ProductVersion || !entry.Build) return;
    buckets[key].push(toUpdate(key, entry, extraSuffix));
  };

  for (const [group, entries] of Object.entries(pmv.PublicAssetSets || {})) {
    for (const entry of entries || []) {
      const key = group === 'macOS' ? 'macos' : group === 'visionOS' ? 'visionos' : platformKeyOf(entry);
      push(key, entry);
    }
  }

  for (const [group, entries] of Object.entries(pmv.PublicBackgroundSecurityImprovements || {})) {
    for (const entry of entries || []) {
      const key = group === 'macOS' ? 'macos' : group === 'visionOS' ? 'visionos' : platformKeyOf(entry);
      const extra = entry.ProductVersionExtra ? ` ${entry.ProductVersionExtra}` : '';
      push(key, entry, extra);
    }
  }

  const result: Partial<Record<PlatformKey, UpdateRecord[]>> = {};
  for (const key of ALL_PLATFORM_KEYS) {
    const updates = buckets[key];
    updates.sort(compareUpdatesDesc);

    const byVersion = new Map<string, InternalUpdate>();
    for (const u of updates) {
      if (!byVersion.has(u.version)) byVersion.set(u.version, u);
    }
    const deduped = [...byVersion.values()];

    const rsr = deduped.filter(u => u._updateType === 'security-response');
    const nonRsr = deduped.filter(u => u._updateType !== 'security-response');

    let filtered: InternalUpdate[];
    if (nonRsr.length > 0) {
      const latestMajor = versionToParts(nonRsr[0].version)[0];
      const latestLine = nonRsr.filter(u => versionToParts(u.version)[0] === latestMajor);
      const latestStableVer = nonRsr[0].version;
      const newerRsr = rsr.filter(u => compareUpdatesDesc(u, { version: latestStableVer }) < 0);
      filtered = [...latestLine, ...newerRsr];
    } else {
      filtered = rsr;
    }

    filtered.sort(compareUpdatesDesc);
    result[key] = filtered.slice(0, 5);
    if (result[key]!.length > 0) {
      console.log(`  ${ALL_PLATFORMS[key].name}: ${result[key]!.map(u => `${u.version} (${u.build})`).join(', ')}`);
    }
  }
  return result;
}

export async function fetchPmvUpdates(
  platformKeys: readonly PlatformKey[] = platformKeysFor(null),
  fetchRetry: FetchWithRetry = fetchWithRetry,
): Promise<{ raw: PmvData; updates: Partial<Record<PlatformKey, UpdateRecord[]>> }> {
  console.log('Fetching gdmf/pmv catalog...');
  const response = await fetchRetry(PMV_URL, {
    curlFallback: true,
    headers: {
      'User-Agent': 'SoftwareUpdate (unknown version) CFNetwork/1408.0.4 Darwin/22.5.0',
      'Accept': 'application/json',
    },
  });
  const raw = await response.json<PmvData>();
  const updates = parsePmvData(raw, platformKeys);
  return { raw, updates };
}
