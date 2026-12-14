import fs from 'node:fs';
import path from 'node:path';
import type { UpdateRecord } from '../types';
import { fetchWithRetry } from '../utils';
import { PMV_URL } from './pmv';

export interface XProtectEntry {
  version: string;
  date: string | null;
}

/** 递归查找响应中的 XProtect 版本字段。 */
export function findXProtectEntry(node: unknown, depth = 0): XProtectEntry | null {
  if (depth > 6 || node == null) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findXProtectEntry(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (/xprotect/i.test(k)) {
        const version = String(v && typeof v === 'object'
          ? ((v as Record<string, unknown>).version || (v as Record<string, unknown>).ProductVersion || '')
          : v);
        const m = version.match(/(\d{4,8})/);
        if (m) {
          const raw = m[1];
          let date: string | null = null;
          if (/^\d{8}$/.test(raw)) {
            const iso = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
            if (!Number.isNaN(new Date(iso).getTime())) date = iso;
          }
          return { version: raw, date };
        }
      }
      const hit = findXProtectEntry(v, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

/** XProtect 检测入口；当前 gdmf/pmv 通常不含该数据，失败时返回 null。 */
export async function fetchXProtectVersion(rawData?: unknown): Promise<XProtectEntry | null> {
  console.log('Checking XProtect version...');
  try {
    let data = rawData;
    if (!data) {
      const response = await fetchWithRetry(PMV_URL, {
        curlFallback: true,
        headers: {
          'User-Agent': 'SoftwareUpdate (unknown version) CFNetwork/1408.0.4 Darwin/22.5.0',
          'Accept': 'application/json',
        },
      });
      data = await response.json();
    }
    const hit = findXProtectEntry(data);
    if (hit) {
      console.log(`  XProtect version: ${hit.version}${hit.date ? ` (${hit.date})` : ''}`);
      return hit;
    }
    console.log('  XProtect 数据暂不可用（gdmf/pmv 不含 XProtect，需接入 Pallas），跳过');
    return null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`  XProtect fetch failed: ${message}`);
    return null;
  }
}

/** 检查 XProtect 是否有新版本，并在可用时更新 xprotect.json。 */
export async function checkXProtectUpdate(dataDir: string, rawData?: unknown): Promise<UpdateRecord | null> {
  const xp = await fetchXProtectVersion(rawData);
  if (!xp) return null;

  const prevFile = path.join(dataDir, 'xprotect.json');
  let prevVersion: string | null = null;

  if (fs.existsSync(prevFile)) {
    try {
      prevVersion = (JSON.parse(fs.readFileSync(prevFile, 'utf-8')) as { version?: string }).version || null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`  Failed to parse xprotect.json: ${message}`);
    }
  }

  fs.writeFileSync(prevFile, JSON.stringify({ version: xp.version, date: xp.date, checkedAt: new Date().toISOString() }, null, 2));

  if (prevVersion && prevVersion !== xp.version) {
    return {
      platform: 'XProtect',
      version: xp.version,
      build: xp.version,
      postingDate: new Date().toISOString(),
      _updateType: 'xprotect',
      title: `XProtect ${xp.version}${xp.date ? ` (${xp.date})` : ''}`,
    };
  }
  return null;
}
