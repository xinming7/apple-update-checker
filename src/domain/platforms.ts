import type { PlatformKey } from '../types';

export interface PlatformDefinition {
  name: string;
  icon: string;
}

export const ALL_PLATFORMS: Record<PlatformKey, PlatformDefinition> = {
  ios: { name: 'iOS', icon: '📱' },
  macos: { name: 'macOS', icon: '💻' },
  watchos: { name: 'watchOS', icon: '⌚' },
  tvos: { name: 'tvOS', icon: '📺' },
  visionos: { name: 'visionOS', icon: '🥽' },
};

export const ALL_PLATFORM_KEYS = Object.keys(ALL_PLATFORMS) as PlatformKey[];

/** 按平台显示名取图标（u.platform 存的是 name 而非 key，如 "iOS"）。 */
export function platformIcon(name: string): string {
  if (name === 'XProtect') return '🛡️';
  const hit = Object.values(ALL_PLATFORMS).find(p => p.name === name);
  return hit ? hit.icon : '📱';
}

/** 把 PLATFORMS 环境变量值解析为平台 key；无效项保留解析结果，由调用方按需过滤。 */
export function parsePlatformFilter(value: string | undefined): string[] | null {
  return value
    ? value.split(',').map(p => p.trim().toLowerCase()).filter(Boolean)
    : null;
}

export function platformKeysFor(filter: string[] | null): PlatformKey[] {
  return ALL_PLATFORM_KEYS.filter(key => !filter || filter.includes(key));
}
