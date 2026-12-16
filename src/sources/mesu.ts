import type { PlatformKey, UpdateRecord } from '../types';
import { ALL_PLATFORMS } from '../domain/platforms';
import { extractDateFromUrl, normalizeVersion } from '../domain/version';
import { fetchWithRetry } from '../utils';
import type { FetchWithRetry } from '../utils/types';
import { generateFirmwareUrls } from './pmv';

export const MESU_FEEDS: Partial<Record<PlatformKey, string>> = {
  ios: 'https://mesu.apple.com/assets/com_apple_MobileAsset_SoftwareUpdate/com_apple_MobileAsset_SoftwareUpdate.xml',
  watchos: 'https://mesu.apple.com/assets/watch/com_apple_MobileAsset_SoftwareUpdate/com_apple_MobileAsset_SoftwareUpdate.xml',
  tvos: 'https://mesu.apple.com/assets/tv/com_apple_MobileAsset_SoftwareUpdate/com_apple_MobileAsset_SoftwareUpdate.xml',
};

type PlistValue = string | number | boolean | null | PlistValue[] | { [key: string]: PlistValue };
interface PlistDict { [key: string]: PlistValue }
type MesuAsset = PlistDict & {
  SUDocumentationID?: string;
  Build?: string;
  OSVersion?: string;
  PostingDate?: string;
  DownloadSize?: number | string;
  _DownloadSize?: number | string;
  RealUpdateAttributes?: PlistDict & { RealUpdateDownloadSize?: number | string };
  __BaseURL?: string;
  __RelativePath?: string;
};

interface MesuUpdate extends UpdateRecord {
  _baseUrl?: string;
  _relativePath?: string;
}

export function plistUnescape(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, ent: string) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X'
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      return Number.isNaN(code) ? m : String.fromCodePoint(code);
    }
    const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    return entities[ent] ?? m;
  });
}

/** 极简 XML plist 解析器，保留旧实现的递归下降语义。 */
export function parsePlist(xml: unknown): PlistValue | null {
  const cleaned = String(xml)
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c: string) => c.replace(/</g, '&lt;'));

  const tokens = cleaned.match(/<[^>]+>|[^<]+/g) || [];
  let pos = 0;

  const nextTag = (): string | undefined => {
    while (pos < tokens.length && !/^</.test(tokens[pos])) pos++;
    return tokens[pos++];
  };

  const parseTextUntil = (closeTag: string): string => {
    let text = '';
    while (pos < tokens.length && tokens[pos] !== closeTag) text += tokens[pos++];
    if (pos < tokens.length) pos++;
    return plistUnescape(text);
  };

  const selfClosingTag = (t: string): boolean => /\/>$/.test(t);

  const parseValue = (tag: string): PlistValue => {
    const selfClosing = selfClosingTag(tag);
    const name = (tag.match(/^<\s*([A-Za-z]+)/) || [, ''])[1];

    if (name === 'true') { if (!selfClosing) parseTextUntil('</true>'); return true; }
    if (name === 'false') { if (!selfClosing) parseTextUntil('</false>'); return false; }

    if (name === 'dict') {
      const obj: PlistDict = {};
      if (selfClosing) return obj;
      for (;;) {
        const t = nextTag();
        if (t == null || /^<\s*\/dict/.test(t)) break;
        if (/^<\s*key/.test(t)) {
          const key = selfClosingTag(t) ? '' : parseTextUntil('</key>');
          const vTag = nextTag();
          if (vTag == null || /^<\s*\//.test(vTag)) break;
          obj[key] = parseValue(vTag);
        }
      }
      return obj;
    }

    if (name === 'array') {
      const arr: PlistValue[] = [];
      if (selfClosing) return arr;
      for (;;) {
        const t = nextTag();
        if (t == null || /^<\s*\/array/.test(t)) break;
        if (/^<\s*\//.test(t)) break;
        arr.push(parseValue(t));
      }
      return arr;
    }

    return selfClosing ? '' : parseTextUntil(`</${name}>`);
  };

  for (;;) {
    const t = nextTag();
    if (t == null) return null;
    if (/^<\s*plist/.test(t)) {
      if (selfClosingTag(t)) return {};
      const inner = nextTag();
      return inner == null ? null : parseValue(inner);
    }
    return parseValue(t);
  }
}

/** 解析 mesu OTA plist，提取固件下载链接与大小。 */
export function parseMesuXML(xml: unknown, platformKey: PlatformKey): MesuUpdate[] {
  let root: PlistValue | null = null;
  try {
    root = parsePlist(xml);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`  plist parse failed for ${platformKey}: ${message}`);
    return [];
  }

  const assets = root && typeof root === 'object' && !Array.isArray(root) && Array.isArray(root.Assets)
    ? root.Assets as MesuAsset[]
    : [];
  if (!assets.length) {
    console.warn(`  No Assets array found for ${platformKey}`);
    return [];
  }

  const updates: MesuUpdate[] = [];
  const num = (v: unknown): number | undefined => {
    if (v == null) return undefined;
    const n = parseInt(String(v), 10);
    return Number.isNaN(n) ? undefined : n;
  };

  for (const asset of assets) {
    if (!asset || typeof asset !== 'object' || Array.isArray(asset)) continue;

    const docId = asset.SUDocumentationID != null ? String(asset.SUDocumentationID) : '';
    if (docId.startsWith('TetheredUpdateInfo')) continue;
    if (docId === 'PreRelease') continue;

    const build = asset.Build != null ? String(asset.Build) : undefined;
    if (build && /^99Z/.test(build)) continue;

    const rawVersion = asset.OSVersion != null ? String(asset.OSVersion) : null;
    if (!rawVersion) continue;
    const version = normalizeVersion(rawVersion);
    if (/^99(\.0)?$/.test(version)) continue;

    const realUpdateSize = asset.RealUpdateAttributes && typeof asset.RealUpdateAttributes === 'object'
      ? asset.RealUpdateAttributes.RealUpdateDownloadSize
      : undefined;

    const update: MesuUpdate = {
      platform: ALL_PLATFORMS[platformKey].name,
      version,
      build,
      postingDate: asset.PostingDate != null
        ? String(asset.PostingDate)
        : extractDateFromUrl(asset.__BaseURL),
      downloadSize: num(asset._DownloadSize ?? asset.DownloadSize ?? realUpdateSize),
      _baseUrl: asset.__BaseURL != null ? String(asset.__BaseURL) : undefined,
      _relativePath: asset.__RelativePath != null ? String(asset.__RelativePath) : undefined,
    };

    update._firmwareUrls = generateFirmwareUrls(update);
    updates.push(update);
  }

  return updates;
}

export async function fetchMesuUpdates(
  platformKey: PlatformKey,
  fetchRetry: FetchWithRetry = fetchWithRetry,
): Promise<MesuUpdate[] | null> {
  const url = MESU_FEEDS[platformKey];
  if (!url) return null;
  try {
    const response = await fetchRetry(url, {
      curlFallback: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
    });
    const xml = await response.text();
    const result = parseMesuXML(xml, platformKey);
    console.log(`  mesu ${ALL_PLATFORMS[platformKey].name}: ${result.length} releases`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`  mesu enrichment failed for ${platformKey}: ${message}`);
    return null;
  }
}

export function enrichWithMesu(
  updatesByPlatform: Partial<Record<PlatformKey, UpdateRecord[]>>,
  mesuByPlatform: Partial<Record<PlatformKey, MesuUpdate[] | null>>,
): void {
  for (const [key, mesuList] of Object.entries(mesuByPlatform) as [PlatformKey, MesuUpdate[] | null][]) {
    if (!mesuList) continue;
    const index = new Map(mesuList.map(u => [`${u.version}-${u.build}`, u]));
    for (const u of updatesByPlatform[key] || []) {
      const m = index.get(`${u.version}-${u.build}`);
      if (m) {
        if (m._firmwareUrls && m._firmwareUrls.apple) u._firmwareUrls = m._firmwareUrls;
        if (m.downloadSize) u.downloadSize = m.downloadSize;
      }
    }
  }
}
