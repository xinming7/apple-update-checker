import type { UpdatesData } from '../types';
import { fmtDate, formatSize, mdCell } from '../utils';

export function generateMarkdown(data: UpdatesData): string {
  const lastChecked = new Date(data.lastChecked).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

  let md = `# Apple 系统更新状态\n\n`;
  md += `> 最后检查: ${lastChecked}\n\n`;
  md += `| 平台 | 最新版本 | Build | 类型 | 大小 | 发布日期 | 距今 |\n`;
  md += `|------|----------|-------|------|------|----------|------|\n`;

  const intervalStats = data._intervalStats || {};

  for (const [key, platform] of Object.entries(data.platforms)) {
    const latest = platform.updates[0];
    if (latest) {
      const date = fmtDate(latest.postingDate || latest.firstSeen);
      const typeLabel = latest._updateType === 'major' ? '🟢 大版本'
        : latest._updateType === 'security-response' ? '🔴 RSR'
        : latest._updateType === 'security' ? '🟡 安全'
        : '🔵 小版本';
      const size = latest.downloadSize ? formatSize(latest.downloadSize) : '-';
      const stat = intervalStats[key];
      const daysAgo = stat?.daysSinceLast != null ? `${stat.daysSinceLast}天` : '-';
      md += `| ${mdCell(platform.name)} | ${mdCell(latest.version)} | ${mdCell(latest.build)} | ${typeLabel} | ${size} | ${mdCell(date)} | ${daysAgo} |\n`;
    } else if (platform._fetchError) {
      md += `| ${platform.name} | ⚠️ 抓取失败 | - | - | - | - | - |\n`;
    } else {
      md += `| ${platform.name} | - | - | - | - | - | - |\n`;
    }
  }

  if (data.xprotect) {
    md += `| 🛡️ XProtect | ${data.xprotect.version} | ${data.xprotect.version} | 安全 | - | ${data.xprotect.date || '-'} | - |\n`;
  }

  if (data.betaUpdates && data.betaUpdates.length > 0) {
    md += `\n## 🧪 Beta 版本\n\n`;
    md += `| 平台 | Beta 版本 |\n`;
    md += `|------|----------|\n`;
    for (const b of data.betaUpdates) {
      const betaVer = `${b.version}${b.betaNumber ? ` Beta ${b.betaNumber}` : ''}`;
      md += `| ${mdCell(b.platform)} | ${mdCell(betaVer)} |\n`;
    }
  }

  const statsEntries = Object.entries(intervalStats).filter(([, s]) => s.daysSinceLast != null);
  if (statsEntries.length > 0) {
    md += `\n## 📊 更新间隔统计\n\n`;
    md += `| 平台 | 平均间隔 | 距上次更新 | 历史间隔 |\n`;
    md += `|------|----------|------------|----------|\n`;
    for (const [key, s] of statsEntries) {
      const name = data.platforms[key]?.name || key;
      const history = s.history ? s.history.slice(0, 5).map(d => `${d}天`).join(' → ') : '-';
      const avg = s.avgDays != null ? `${s.avgDays}天` : '-';
      md += `| ${mdCell(name)} | ${avg} | ${s.daysSinceLast}天 | ${history} |\n`;
    }
  }

  const withLinks = Object.entries(data.platforms).filter(([, p]) =>
    p.updates[0] && p.updates[0]._firmwareUrls && Object.keys(p.updates[0]._firmwareUrls).length > 0,
  );
  if (withLinks.length > 0) {
    md += `\n## ⬇️ 固件下载\n\n`;
    for (const [, platform] of withLinks) {
      const latest = platform.updates[0];
      md += `### ${platform.name} ${latest.version}\n\n`;
      if (latest._firmwareUrls?.apple) md += `- [Apple 官方固件](${latest._firmwareUrls.apple})\n`;
      md += '\n';
    }
  }

  md += `\n## 历史记录\n\n`;
  for (const [, platform] of Object.entries(data.platforms)) {
    if (platform.updates.length > 0) {
      md += `### ${platform.name}\n\n`;
      for (const u of platform.updates) {
        const typeIcon = u._updateType === 'major' ? '🟢'
          : u._updateType === 'security-response' ? '🔴'
          : u._updateType === 'security' ? '🟡' : '🔵';
        md += `- ${typeIcon} ${u.version}${u.build ? ` (${u.build})` : ''}`;
        if (u.downloadSize) md += ` [${formatSize(u.downloadSize)}]`;
        if (u.postingDate || u.firstSeen) md += ` - ${fmtDate(u.postingDate || u.firstSeen)}`;
        if (u._firmwareUrls?.apple) md += ` [下载](${u._firmwareUrls.apple})`;
        md += '\n';
      }
      md += '\n';
    }
  }

  md += `---\n*此文件由 GitHub Actions 自动更新*\n`;
  return md;
}
