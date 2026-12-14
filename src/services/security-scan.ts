import fs from 'node:fs';
import path from 'node:path';
import type { SecurityEntry, SecurityMatch, UpdatesData } from '../types';

/** 与本地 updates.json 匹配，补充 CVE 信息。 */
export function matchWithLocalData(securityEntries: SecurityEntry[], dataDir: string): SecurityMatch[] {
  const updatesFile = path.join(dataDir, 'updates.json');
  if (!fs.existsSync(updatesFile)) return [];

  try {
    const data = JSON.parse(fs.readFileSync(updatesFile, 'utf-8')) as UpdatesData;
    const matches: SecurityMatch[] = [];

    const seg2 = (v: string): string => v.split('.').slice(0, 2).join('.');
    const versionPrefixMatch = (local: string, announced: string): boolean => {
      const a = local.split('.');
      const b = announced.split('.');
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
      return true;
    };

    for (const [, platform] of Object.entries(data.platforms)) {
      if (!platform.updates || platform.updates.length === 0) continue;
      for (const u of platform.updates) {
        if (!u || !u.version) continue;
        const matchedEntry = securityEntries.find(e =>
          e.platform === platform.name
          && e.version
          && (seg2(u.version) === seg2(e.version) || versionPrefixMatch(u.version, e.version)),
        );
        if (matchedEntry) {
          matches.push({
            platform: platform.name,
            version: u.version,
            build: u.build,
            securityUrl: matchedEntry.url,
            securityTitle: matchedEntry.title,
            cveCount: matchedEntry.cveCount,
          });
          break;
        }
      }
    }
    return matches;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error matching with local data:', message);
    return [];
  }
}

/** 解析结果异常检测；返回 null 表示正常。 */
export function detectDegraded(entries: SecurityEntry[], outputFile: string): string | null {
  if (entries.length === 0) return 'no entries parsed';

  const noDate = entries.filter(e => !e.date).length;
  if (noDate / entries.length > 0.9) {
    return `${noDate}/${entries.length} entries have no date (Apple changed the date format?)`;
  }

  try {
    if (fs.existsSync(outputFile)) {
      const prev = JSON.parse(fs.readFileSync(outputFile, 'utf-8')) as { totalEntries?: number };
      if ((prev.totalEntries || 0) > 20 && entries.length < (prev.totalEntries || 0) * 0.5) {
        return `entry count dropped ${prev.totalEntries} → ${entries.length} (page changed?)`;
      }
    }
  } catch {
    // 上一份读不出来就不比较，不影响本次写入。
  }
  return null;
}

/** DEGRADED 告警旁路；失败不影响主流程。 */
export async function sendDegradedAlert(reason: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.log('Telegram not configured, DEGRADED alert only in logs.');
    return;
  }
  const text = `⚠️ <b>Apple 安全公告解析降级</b>\n\n${String(reason).replace(/[<>&]/g, '')}\n\n`
    + `已保留上一次的有效数据，未覆盖 <code>data/security.json</code>。\n`
    + `<a href="https://support.apple.com/en-us/100100">查看 Apple 公告页</a>`;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(15000),
    });
    console.log(res.ok ? 'DEGRADED alert sent to Telegram.' : `DEGRADED alert failed: HTTP ${res.status}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`DEGRADED alert failed: ${message}`);
  }
}
