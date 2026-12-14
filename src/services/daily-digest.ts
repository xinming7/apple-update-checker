import type { DailyDigestData } from '../types';
import { escapeHtml } from '../utils';

export interface DailyDigestConfig {
  hubUrl: string;
  hubToken?: string;
  telegramToken?: string;
  chatId?: string;
}

/** 从环境变量读取 digest 配置；保留旧脚本在模块加载时读取的语义。 */
export function readDailyDigestConfig(): DailyDigestConfig {
  return {
    hubUrl: (process.env.UPDATE_HUB_URL || '').replace(/\/+$/, ''),
    hubToken: process.env.UPDATE_HUB_TOKEN,
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
  };
}

export function formatDailyDigestMessage(digest: DailyDigestData, hubUrl: string): string {
  const date = String(digest.date || new Date().toISOString()).slice(0, 10);
  const stats = digest.stats || {};
  const projects = Array.isArray(digest.projects) ? digest.projects : [];
  let msg = `📋 <b>Update Hub 每日汇总</b>\n\n`;
  msg += `📅 ${date}\n`;
  msg += `📊 共 <b>${escapeHtml(digest.total)}</b> 条更新`;

  const parts: string[] = [];
  if (stats.changed) parts.push(`🔵 ${stats.changed} 变更`);
  if (stats.errors) parts.push(`🔴 ${stats.errors} 异常`);
  if (stats.ok) parts.push(`🟢 ${stats.ok} 正常`);
  if (parts.length) msg += ` · ${parts.join(' · ')}`;
  msg += '\n\n';

  for (const proj of projects) {
    const updates = Array.isArray(proj.updates) ? proj.updates : [];
    msg += `${escapeHtml(proj.icon)} <b>${escapeHtml(proj.label)}</b> (${escapeHtml(proj.count)} 条)\n`;
    for (const u of updates.slice(0, 5)) {
      const icon = u.status === 'changed' ? '🔵' : u.status === 'error' ? '🔴' : u.status === 'warning' ? '🟡' : '🟢';
      msg += `  ${icon} ${escapeHtml(u.title)}`;
      if (u.version) msg += ` <code>v${escapeHtml(u.version)}</code>`;
      msg += '\n';
      if (u.diff_url && /^https?:\/\//.test(u.diff_url)) {
        msg += `    <a href="${escapeHtml(u.diff_url)}">查看详情</a>\n`;
      }
    }
    if (updates.length > 5) msg += `  ... 还有 ${updates.length - 5} 条\n`;
    msg += '\n';
  }

  msg += `🔗 <a href="${escapeHtml(hubUrl)}/">打开仪表盘</a>\n\n`;
  msg += `#每日汇总 #UpdateHub #更新同步平台`;
  return msg;
}
