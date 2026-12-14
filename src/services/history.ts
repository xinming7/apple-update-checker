import type { IntervalStats, PlatformData, UpdateRecord, UpdatesData } from '../types';

export type HistoryRecord = Pick<UpdateRecord, 'version' | 'build' | 'postingDate' | 'firstSeen'>;
import { compareUpdatesDesc } from '../domain/version';

export const HISTORY_LIMIT = 20;

/**
 * 计算更新间隔统计。
 * 优先使用跨天累积的 _history，没有时才退回当前 updates。
 */
export function computeIntervalStats(data: Pick<UpdatesData, 'platforms'>): Record<string, IntervalStats> {
  const stats: Record<string, IntervalStats> = {};
  const dateOf = (u: UpdateRecord): string | undefined => u.postingDate || u.firstSeen;

  for (const [key, platform] of Object.entries(data.platforms)) {
    const history = Array.isArray(platform._history) && platform._history.length > 0
      ? platform._history
      : platform.updates;

    const sorted = [...(history || [])]
      .filter((u): u is UpdateRecord & { postingDate: string } | UpdateRecord & { firstSeen: string } => Boolean(dateOf(u)))
      .sort((a, b) => new Date(dateOf(b)!).getTime() - new Date(dateOf(a)!).getTime());

    if (sorted.length === 0) continue;

    const daysSinceLast = Math.floor(
      (Date.now() - new Date(dateOf(sorted[0])!).getTime()) / 86400000,
    );

    if (sorted.length < 2) {
      stats[key] = { daysSinceLast };
      continue;
    }

    const intervals: number[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const diff = new Date(dateOf(sorted[i])!).getTime() - new Date(dateOf(sorted[i + 1])!).getTime();
      if (diff > 0) intervals.push(Math.round(diff / 86400000));
    }

    if (intervals.length === 0) {
      stats[key] = { daysSinceLast };
      continue;
    }

    stats[key] = {
      avgDays: Math.round(intervals.reduce((s, d) => s + d, 0) / intervals.length),
      daysSinceLast,
      history: intervals,
    };
  }

  return stats;
}

/** 维护跨天累积的版本历史（最新在前，按 version-build 去重）。 */
export function updateHistory(
  platform: Pick<PlatformData, 'updates' | '_history'>,
  now: string,
): HistoryRecord[] {
  const prev = Array.isArray(platform._history) ? platform._history : [];
  const seen = new Map<string, HistoryRecord>();
  for (const u of prev) {
    const k = `${u.version}-${u.build}`;
    if (!seen.has(k)) seen.set(k, u);
  }
  for (const u of platform.updates || []) {
    const k = `${u.version}-${u.build}`;
    if (!seen.has(k)) {
      seen.set(k, {
        version: u.version,
        build: u.build,
        postingDate: u.postingDate,
        firstSeen: u.firstSeen || now,
      });
    }
  }
  return [...seen.values()]
    .sort(compareUpdatesDesc)
    .slice(0, HISTORY_LIMIT);
}
