import type { UpdateType } from '../types';

export function mdCell(v: unknown): string {
  return String(v == null ? '-' : v).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim() || '-';
}

export function formatSize(bytes: number): string {
  if (bytes > 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

/** 纯文本标签（RSS feed 等非 emoji 场景） */
export function updateTypeLabelPlain(type: UpdateType | string): string {
  const labels: Record<string, string> = {
    'major': '大版本更新',
    'minor': '小版本更新',
    'security-response': '安全响应 (RSR)',
    'security': '安全补丁',
    'xprotect': 'XProtect 更新',
    'beta': 'Beta 版本'
  };
  return labels[type] || '更新';
}

/** 带 emoji 前缀的 Telegram 用标签 */
export function updateTypeLabelTg(type: UpdateType | string): string {
  const labels: Record<string, string> = {
    'major': '🟢 大版本更新',
    'minor': '🔵 小版本更新',
    'security-response': '🔴 安全响应 (RSR)',
    'security': '🟡 安全补丁',
    'xprotect': '🛡️ XProtect 更新',
    'beta': '🧪 Beta 版本'
  };
  return labels[type] || '📦 更新';
}

export function fmtDate(isoStr: string | null | undefined): string {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
}
