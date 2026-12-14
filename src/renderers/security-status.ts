import type { SecurityData } from '../types';
import { mdCell } from '../utils';

export function generateSecurityMarkdown(data: SecurityData): string {
  const lastScanned = new Date(data.lastScanned).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });

  let md = `# Apple 安全更新追踪\n\n`;
  md += `> 最后扫描: ${lastScanned}\n\n`;
  md += `> 数据来源: [Apple Security Updates](https://support.apple.com/en-us/100100)\n\n`;

  if (data.localMatches && data.localMatches.length > 0) {
    md += `## 🔒 当前版本安全信息\n\n`;
    md += `| 平台 | 版本 | CVE 数量 | 安全公告 |\n`;
    md += `|------|------|----------|----------|\n`;
    for (const m of data.localMatches) {
      md += `| ${mdCell(m.platform)} | ${mdCell(m.version)} | ${m.cveCount} | [查看](${m.securityUrl}) |\n`;
    }
    md += '\n';
  }

  if (data.recentDetails && data.recentDetails.length > 0) {
    md += `## 📋 最近安全公告详情\n\n`;
    for (const entry of data.recentDetails) {
      md += `### ${mdCell(entry.title)}\n\n`;
      md += `- **平台**: ${mdCell(entry.platform)}\n`;
      if (entry.version) md += `- **版本**: ${mdCell(entry.version)}\n`;
      if (entry.date) md += `- **发布日期**: ${mdCell(entry.date)}\n`;
      md += `- **CVE 数量**: ${entry.cveCount}\n`;
      md += `- **详情**: [${entry.url}](${entry.url})\n`;

      if (entry.summary) md += `\n**摘要**: ${mdCell(entry.summary)}\n`;

      if (entry.cves && entry.cves.length > 0) {
        md += `\n**CVE 列表**:\n`;
        for (const cve of entry.cves.slice(0, 10)) md += `- ${mdCell(cve)}\n`;
        if (entry.cves.length > 10) md += `- ... 还有 ${entry.cves.length - 10} 个\n`;
      }

      if (entry.descriptions && entry.descriptions.length > 0) {
        md += `\n**影响描述**:\n`;
        for (const desc of entry.descriptions.slice(0, 5)) md += `- ${mdCell(desc)}\n`;
      }
      md += '\n';
    }
  }

  md += `## 📚 完整安全公告索引\n\n`;
  md += `共 ${data.totalEntries} 条记录\n\n`;
  md += `---\n*此文件由 GitHub Actions 自动更新*\n`;
  return md;
}
