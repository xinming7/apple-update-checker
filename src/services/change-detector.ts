import fs from 'node:fs';
import path from 'node:path';
import type { BetaUpdate, UpdateRecord, UpdatesData } from '../types';

export interface ChangeDetectionResult {
  updates: UpdateRecord[];
  betaChanges: BetaUpdate[];
}

/**
 * 读取上次检查数据，检测是否有新版本（含 Beta 变更）。
 * 保留旧实现的 seed / _fetchError / 读失败语义。
 */
export function detectChanges(
  current: Pick<UpdatesData, 'platforms' | 'betaUpdates'>,
  dataDir: string,
): ChangeDetectionResult | null {
  const prevFile = path.join(dataDir, 'updates.json');
  if (!fs.existsSync(prevFile)) {
    console.log('No previous data found, skipping change detection.');
    return null;
  }

  try {
    const prev = JSON.parse(fs.readFileSync(prevFile, 'utf-8')) as Partial<UpdatesData>;
    const newUpdates: UpdateRecord[] = [];

    for (const [key, platform] of Object.entries(current.platforms)) {
      const prevPlatform = prev.platforms?.[key];
      if (!prevPlatform) {
        console.log(`  ${key}: first run for this platform, seeding without notification.`);
        continue;
      }

      if (prevPlatform._fetchError) {
        console.log(`  ${key}: previous fetch failed, skipping comparison for this platform.`);
        continue;
      }

      const prevVersions = new Set(
        (prevPlatform.updates || []).map(u => `${u.version}-${u.build}`),
      );

      for (const u of platform.updates) {
        if (!prevVersions.has(`${u.version}-${u.build}`)) {
          newUpdates.push(u);
        }
      }
    }

    const prevBeta = prev.betaUpdates || [];
    const currBeta = current.betaUpdates || [];
    const betaChanges: BetaUpdate[] = [];
    for (const b of currBeta) {
      const found = prevBeta.find(p =>
        p.platform === b.platform && p.version === b.version && (p.betaNumber || 0) === (b.betaNumber || 0),
      );
      if (!found) betaChanges.push(b);
    }

    return { updates: newUpdates, betaChanges };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error reading previous data:', message);
    return null;
  }
}
