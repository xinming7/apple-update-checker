import type { SecurityDetail, SecurityEntry } from '../types';
import { fetchWithRetry } from '../utils';

export const APPLE_SECURITY_URL = 'https://support.apple.com/en-us/100100';

// 列表页日期格式实测为英式 "28 Sep 2026"（不是美式 "Sep 28, 2026"）。
export const LIST_DATE_RE = /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4})\b/;

// 详情页日期格式是另一套：全月名 "Released September 28, 2026"。
export const DETAIL_DATE_RE = /Released\s+([A-Z][a-z]+\s+\d{1,2},\s*\d{4})/;

// 版本号提取：平台名优先（macOS 要吃掉 "Tahoe"/"Sequoia" 这类代号）。
export const PLATFORM_VERSION_RE = /(?:iOS|iPadOS|macOS(?:\s+[A-Z][a-z]+)?|watchOS|tvOS|visionOS|Safari|Xcode)\s+(\d+(?:\.\d+)*)/i;

export interface VersionSection {
  title: string;
  date: string | null;
  body: string;
}

export function extractVersion(title: string): string | null {
  const m = title.match(PLATFORM_VERSION_RE);
  if (m) return m[1];
  const all = [...title.matchAll(/\d+(?:\.\d+)*/g)];
  return all.length ? all[all.length - 1][0] : null;
}

/** 从 Apple 安全公告页面提取更新条目。 */
export function parseSecurityPage(html: string): SecurityEntry[] {
  const entries: SecurityEntry[] = [];

  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const row = rowMatch[1];
    const linkMatch = row.match(/<a[^>]+href="([^"]+)"[^>]*>([^<]+)<\/a>/);
    if (!linkMatch) continue;

    const href = linkMatch[1];
    const title = linkMatch[2].trim();
    if (!href.includes('support.apple.com') || !title) continue;

    const dateMatch = row.match(LIST_DATE_RE);
    const dateStr = dateMatch ? dateMatch[1] : null;
    const version = extractVersion(title);

    let platform = 'Unknown';
    if (/iPadOS/i.test(title)) platform = 'iOS';
    else if (/iOS|iPhone/i.test(title)) platform = 'iOS';
    else if (/macOS|Mac/i.test(title)) platform = 'macOS';
    else if (/watchOS/i.test(title)) platform = 'watchOS';
    else if (/tvOS|Apple TV/i.test(title)) platform = 'tvOS';
    else if (/visionOS/i.test(title)) platform = 'visionOS';
    else if (/Safari/i.test(title)) platform = 'Safari';
    else if (/Xcode/i.test(title)) platform = 'Xcode';

    entries.push({
      title,
      platform,
      version,
      date: dateStr,
      url: href.startsWith('http') ? href : `https://support.apple.com${href}`,
      cveCount: 0,
    });
  }

  // 备用方案：提取 <a> 标签中的安全更新链接（兼容 HT<digits> 与数字 ID）。
  if (entries.length === 0) {
    console.log('  Table parsing failed, trying link extraction...');
    const linkRegex = /<a[^>]+href="(https:\/\/support\.apple\.com\/en-us\/(?:HT\d+|\d+)[^"]*)"[^>]*>((?:iOS|iPadOS|macOS|watchOS|tvOS|visionOS|Safari)\s+[\d.]+[^<]*)<\/a>/gi;
    let linkMatch: RegExpExecArray | null;

    while ((linkMatch = linkRegex.exec(html)) !== null) {
      const url = linkMatch[1];
      const title = linkMatch[2].trim();

      let platform = 'Unknown';
      if (/iOS/i.test(title)) platform = 'iOS';
      else if (/macOS/i.test(title)) platform = 'macOS';
      else if (/watchOS/i.test(title)) platform = 'watchOS';
      else if (/tvOS/i.test(title)) platform = 'tvOS';
      else if (/visionOS/i.test(title)) platform = 'visionOS';
      else if (/Safari/i.test(title)) platform = 'Safari';

      entries.push({
        title,
        platform,
        version: extractVersion(title),
        date: null,
        url,
        cveCount: 0,
      });
    }
  }

  console.log(`  Found ${entries.length} security update entries`);
  return entries;
}

export async function fetchSecurityUpdates(): Promise<SecurityEntry[]> {
  console.log('Fetching Apple Security Updates page...');
  const response = await fetchWithRetry(APPLE_SECURITY_URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
    },
  });
  return parseSecurityPage(await response.text());
}

/** 解码常见 HTML 实体（剥标签后残留的 &amp;/&lt;/&gt;/&quot;/&#39; 等）。 */
export function decodeEntities(s: string): string {
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

/** 从详情页定位版本小节。 */
export function findVersionSection(html: string): VersionSection | null {
  const h2Regex = /<h2[^>]*class="[^"]*gb-header[^"]*"[^>]*>([\s\S]*?)<\/h2>/gi;
  let m: RegExpExecArray | null;
  while ((m = h2Regex.exec(html)) !== null) {
    const title = m[1].replace(/<[^>]+>/g, '').trim();
    if (/^About\b/i.test(title)) continue;
    const body = html.slice(m.index + m[0].length);
    const dateMatch = body.match(DETAIL_DATE_RE);
    return { title, date: dateMatch ? dateMatch[1] : null, body };
  }
  return null;
}

export interface ParsedSecurityDetail {
  cves: string[];
  cveCount: number;
  descriptions: string[];
  summary: string | null;
  detailDate: string | null;
}

export function parseDetailPage(html: string): ParsedSecurityDetail {
  const cves: string[] = [];
  const descriptions: string[] = [];

  const cveRegex = /CVE-\d{4}-\d{4,}/g;
  let cveMatch: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((cveMatch = cveRegex.exec(html)) !== null) {
    const cve = cveMatch[0].toUpperCase();
    if (!seen.has(cve)) {
      seen.add(cve);
      cves.push(cve);
    }
  }

  const impactRegex = /(?:<li|<p|<td)[^>]*>[^<]*Impact[:\s]+([^<]+(?:<[^>]+>[^<]*)*)/gi;
  let impactMatch: RegExpExecArray | null;
  while ((impactMatch = impactRegex.exec(html)) !== null) {
    const desc = decodeEntities(impactMatch[1].replace(/<[^>]+>/g, '')).trim();
    if (desc.length > 5 && desc.length < 500) descriptions.push(desc);
  }

  const versionSection = findVersionSection(html);
  let summary: string | null = null;
  if (versionSection) {
    const avail = versionSection.body.match(
      /<p[^>]*class="[^"]*gb-paragraph[^"]*"[^>]*>((?:Available for|Impact):[\s\S]*?)<\/p>/i,
    );
    if (avail) summary = decodeEntities(avail[1].replace(/<[^>]+>/g, '')).trim().slice(0, 500);
  }

  return {
    cves: cves.slice(0, 50),
    cveCount: cves.length,
    descriptions: [...new Set(descriptions)].slice(0, 10),
    summary,
    detailDate: versionSection?.date || null,
  };
}

export async function fetchSecurityDetail(url: string): Promise<ParsedSecurityDetail | null> {
  console.log(`  Fetching detail: ${url}`);
  try {
    const response = await fetchWithRetry(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    return parseDetailPage(await response.text());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`  Detail fetch failed: ${message}`);
    return null;
  }
}

export function asSecurityDetail(entry: SecurityEntry, detail: ParsedSecurityDetail): SecurityDetail {
  return { ...entry, ...detail };
}
