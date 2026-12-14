import type { BetaUpdate, PlatformKey } from '../types';
import { ALL_PLATFORMS, platformKeysFor } from '../domain/platforms';
import { compareUpdatesDesc } from '../domain/version';
import { fetchWithRetry } from '../utils';

const DEV_DOCS_SLUGS: Partial<Record<PlatformKey, string>> = {
  ios: 'ios-ipados',
  macos: 'macos',
  watchos: 'watchos',
  tvos: 'tvos',
  visionos: 'visionos',
};

export function parseBetaVersion(text: string, platformName: string): BetaUpdate | null {
  // 匹配 "iOS & iPadOS 27.2 Beta 2 Release Notes" 等标题。
  const pattern = new RegExp(
    `(?:iOS\\s*(?:&\\s*iPadOS)?|${platformName})\\s+(\\d+\\.\\d+(?:\\.\\d+)?)\\s+[A-Za-z\\s]*?Beta\\s*(\\d+)?`,
    'gi',
  );
  let best: BetaUpdate | null = null;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const version = match[1];
    const betaNum = match[2] ? parseInt(match[2], 10) : 0;
    if (!best || compareUpdatesDesc({ version }, { version: best.version }) < 0
      || (version === best.version && betaNum > (best.betaNumber || 0))) {
      best = { platform: platformName, version, betaNumber: betaNum };
    }
  }
  return best;
}

/** 从 Apple Developer Docs 提取各平台的最新 Beta 版本。 */
export async function fetchBetaFromDevDocs(
  platformKeys: readonly PlatformKey[] = platformKeysFor(null),
): Promise<BetaUpdate[]> {
  console.log('Fetching Beta info from Developer Docs...');
  const results: BetaUpdate[] = [];

  const tasks = platformKeys.map(async (key) => {
    const slug = DEV_DOCS_SLUGS[key];
    if (!slug) return;
    const url = `https://developer.apple.com/tutorials/data/documentation/${slug}-release-notes.json`;
    try {
      const response = await fetchWithRetry(url, {
        curlFallback: true,
        headers: { 'Accept': 'application/json' },
      });
      const text = await response.text();
      const platformName = ALL_PLATFORMS[key].name;
      const best = parseBetaVersion(text, platformName);
      if (best) {
        results.push(best);
        console.log(`  ${platformName}: ${best.version} Beta ${best.betaNumber || 0}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`  Developer Docs fetch failed for ${key}: ${message}`);
    }
  });

  await Promise.allSettled(tasks);
  return results;
}
