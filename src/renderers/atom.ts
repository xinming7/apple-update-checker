import type { UpdatesData } from '../types';
import { escapeHtml, escapeXml, formatSize, updateTypeLabelPlain } from '../utils';

export const FEED_TITLE = 'Apple System Updates';
export const FEED_SUBTITLE = 'iOS, macOS, watchOS, tvOS, visionOS, XProtect 系统更新追踪';

export function formatFeedDate(isoStr?: string | null): string {
  if (!isoStr) return new Date().toISOString();
  const d = new Date(isoStr);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function generateAtomFeed(
  data: UpdatesData,
  repoUrl: string = process.env.REPO_URL || `https://github.com/${process.env.GITHUB_REPOSITORY || 'OWNER/REPO'}`,
): string {
  const now = new Date().toISOString();
  let entries = '';

  for (const [, platform] of Object.entries(data.platforms || {})) {
    if (!platform.updates || platform.updates.length === 0) continue;

    for (const u of platform.updates) {
      const title = `${u.platform} ${u.version}${u.build ? ` (${u.build})` : ''}`;
      const published = formatFeedDate(u.postingDate || u.firstSeen || data.lastChecked);
      const id = `tag:apple-update-checker,${published.split('T')[0]}:${u.platform}-${u.version}-${u.build}`;

      let content = `<p><strong>${escapeHtml(u.platform)}</strong> ${escapeHtml(u.version)}${u.build ? ` (${escapeHtml(u.build)})` : ''}</p>`;
      content += `<ul>`;
      const dateSource = u.postingDate || u.firstSeen;
      if (dateSource) content += `<li>发布日期: ${escapeHtml(new Date(dateSource).toLocaleDateString('zh-CN'))}</li>`;
      if (u.downloadSize) content += `<li>大小: ${formatSize(u.downloadSize)}</li>`;
      if (u._updateType) content += `<li>类型: ${updateTypeLabelPlain(u._updateType)}</li>`;
      content += `</ul>`;

      if (u._firmwareUrls && u._firmwareUrls.apple) {
        content += `<p><a href="${escapeHtml(u._firmwareUrls.apple)}">Apple 固件下载</a></p>`;
      }

      content += `<p><a href="${repoUrl}/blob/main/UPDATE_STATUS.md">查看详细信息</a></p>`;

      entries += `  <entry>
    <title>${escapeXml(title)}</title>
    <link href="${repoUrl}/blob/main/UPDATE_STATUS.md"/>
    <id>${id}</id>
    <published>${published}</published>
    <updated>${published}</updated>
    <summary>${escapeXml(u.platform)} ${escapeXml(u.version)} 更新</summary>
    <content type="html"><![CDATA[${content}]]></content>
    <category term="${escapeXml(u.platform)}" label="${escapeXml(u.platform)}"/>
  </entry>\n`;
    }
  }

  if (data.xprotect) {
    const xp = data.xprotect;
    const published = formatFeedDate(xp.lastChecked || data.lastChecked);
    const id = `tag:apple-update-checker,${published.split('T')[0]}:XProtect-${xp.version}`;
    const content = `<p><strong>XProtect</strong> 版本 ${escapeHtml(xp.version)}</p><p>签名日期: ${escapeHtml(xp.date)}</p>`;

    entries += `  <entry>
    <title>XProtect ${escapeXml(xp.version)}</title>
    <link href="${repoUrl}/blob/main/UPDATE_STATUS.md"/>
    <id>${id}</id>
    <published>${published}</published>
    <updated>${published}</updated>
    <summary>XProtect 安全签名更新</summary>
    <content type="html"><![CDATA[${content}]]></content>
    <category term="XProtect" label="XProtect"/>
  </entry>\n`;
  }

  if (data.betaUpdates && data.betaUpdates.length > 0) {
    for (const b of data.betaUpdates) {
      const betaVer = `${b.version}${b.betaNumber ? ` Beta ${b.betaNumber}` : ''}`;
      const title = `${b.platform} ${betaVer}`;
      const published = formatFeedDate(data.lastChecked);
      const id = `tag:apple-update-checker,${published.split('T')[0]}:${b.platform}-beta-${b.version}`;
      const content = `<p><strong>${escapeHtml(b.platform)}</strong> ${escapeHtml(betaVer)}</p><p>类型: Beta 版本</p>`;

      entries += `  <entry>
    <title>${escapeXml(title)}</title>
    <link href="${repoUrl}/blob/main/UPDATE_STATUS.md"/>
    <id>${id}</id>
    <published>${published}</published>
    <updated>${published}</updated>
    <summary>${escapeXml(b.platform)} ${escapeXml(betaVer)}</summary>
    <content type="html"><![CDATA[${content}]]></content>
    <category term="${escapeXml(b.platform)}" label="${escapeXml(b.platform)}"/>
  </entry>\n`;
    }
  }

  let latestDate = data.lastChecked || now;
  for (const platform of Object.values(data.platforms || {})) {
    for (const u of (platform.updates || [])) {
      const d = u.postingDate || u.firstSeen;
      if (d && d > latestDate) latestDate = d;
    }
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(FEED_TITLE)}</title>
  <subtitle>${escapeXml(FEED_SUBTITLE)}</subtitle>
  <link href="${repoUrl}/blob/main/feed.xml" rel="self" type="application/atom+xml"/>
  <link href="${repoUrl}" rel="alternate" type="text/html"/>
  <id>${repoUrl}</id>
  <updated>${new Date(latestDate).toISOString()}</updated>
  <author>
    <name>Apple Update Checker</name>
  </author>
${entries}</feed>`;
}
