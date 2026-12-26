import type { BetaUpdate, IntervalStats, UpdateRecord } from '../types';
import { ALL_PLATFORMS, platformIcon } from '../domain/platforms';
import {
  escapeHtml,
  fetchWithRetry,
  fmtDate,
  formatSize,
  truncateHtmlMessage,
  updateTypeLabelTg,
} from '../utils';
import { sendViaApprise, type AppriseFetch, type AppriseLevel } from './apprise';

export function formatTelegramMessage(
  newUpdates: UpdateRecord[],
  intervalStats: Record<string, IntervalStats> | null | undefined,
  betaUpdates: BetaUpdate[] | null | undefined,
  repoUrl: string = process.env.REPO_URL || `https://github.com/${process.env.GITHUB_REPOSITORY || 'OWNER/REPO'}`,
): string {
  let msg = '';

  if (newUpdates && newUpdates.length > 0) {
    msg += `🍎 <b>Apple 系统更新通知</b>\n\n`;
    msg += `检测到 <b>${newUpdates.length}</b> 个新版本：\n\n`;

    const groups: string[] = [];
    const groupMap = new Map<string, UpdateRecord[]>();
    for (const u of newUpdates) {
      if (!groupMap.has(u.platform)) {
        groupMap.set(u.platform, []);
        groups.push(u.platform);
      }
      groupMap.get(u.platform)!.push(u);
    }

    const betaByPlatform = new Map<string, BetaUpdate>();
    if (betaUpdates) {
      for (const b of betaUpdates) betaByPlatform.set(b.platform, b);
    }

    for (const platform of groups) {
      const updates = groupMap.get(platform)!;
      msg += `#${platform}更新\n\n`;

      for (const u of updates) {
        const typeLabel = updateTypeLabelTg(u._updateType || 'minor');
        msg += `${typeLabel}\n`;
        msg += `${platformIcon(u.platform)} <b>${escapeHtml(u.platform)}</b> ${escapeHtml(u.version)}`;
        if (u.build) msg += ` (${escapeHtml(u.build)})`;
        if (u.downloadSize) msg += ` [${formatSize(u.downloadSize)}]`;
        msg += '\n';
        if (u.postingDate) msg += `📅 发布日期: ${fmtDate(u.postingDate)}\n`;
        if (u._firmwareUrls && u._firmwareUrls.apple) {
          msg += `⬇️ <a href="${escapeHtml(u._firmwareUrls.apple)}">Apple 官方固件下载</a>\n`;
        }
        msg += '\n';
      }

      const beta = betaByPlatform.get(platform);
      if (beta) {
        msg += `🧪 <b>Beta 版本</b>\n`;
        msg += `${platformIcon(beta.platform)} <b>${escapeHtml(beta.platform)}</b> ${escapeHtml(beta.version)}`;
        if (beta.betaNumber) msg += ` Beta ${beta.betaNumber}`;
        msg += '\n\n';
      }
    }

    if (betaUpdates) {
      for (const b of betaUpdates) {
        if (!groups.includes(b.platform)) {
          msg += `#${b.platform}更新\n\n`;
          msg += `🧪 <b>Beta 版本</b>\n`;
          msg += `${platformIcon(b.platform)} <b>${escapeHtml(b.platform)}</b> ${escapeHtml(b.version)}`;
          if (b.betaNumber) msg += ` Beta ${b.betaNumber}`;
          msg += '\n\n';
        }
      }
    }
  } else if (betaUpdates && betaUpdates.length > 0) {
    msg += `🍎 <b>Apple Beta 版本检测</b>\n\n`;
    for (const b of betaUpdates) {
      msg += `#${b.platform}更新\n\n`;
      msg += `🧪 <b>Beta 版本</b>\n`;
      msg += `${platformIcon(b.platform)} <b>${escapeHtml(b.platform)}</b> ${escapeHtml(b.version)}`;
      if (b.betaNumber) msg += ` Beta ${b.betaNumber}`;
      msg += '\n\n';
    }
  }

  if (intervalStats) {
    const statEntries = Object.entries(intervalStats).filter(([, s]) => s.daysSinceLast != null);
    if (statEntries.length > 0) {
      msg += `📊 <b>更新间隔统计</b>\n`;
      for (const [platform, s] of statEntries) {
        const known = ALL_PLATFORMS[platform as keyof typeof ALL_PLATFORMS];
        const icon = known ? known.icon : '🛡️';
        const name = known?.name || platform;
        msg += `${icon} ${escapeHtml(name)}: 距上次更新 ${s.daysSinceLast} 天`;
        if (s.avgDays) msg += `，平均每 ${s.avgDays} 天更新一次`;
        msg += '\n';
      }
      msg += '\n';
    }
  }

  msg += `🔗 <a href="${escapeHtml(repoUrl)}/blob/main/UPDATE_STATUS.md">查看详细信息</a>`;
  return truncateHtmlMessage(msg);
}

/** 通过 Telegram Bot 发送通知；未配置时跳过。 */
export async function sendTelegramMessage(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.log('Telegram not configured, skipping notification.');
    return;
  }

  const url = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
    const result = await response.json<{ ok?: boolean; description?: string }>();
    if (result.ok) {
      console.log('Telegram notification sent successfully.');
    } else {
      console.warn('Telegram API error:', result.description);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('Failed to send Telegram notification:', message);
  }
}

export interface NotifyDeliveryOptions {
  level?: AppriseLevel;
  env?: NodeJS.ProcessEnv;
  appriseFetch?: AppriseFetch;
  appriseSleep?: (ms: number) => Promise<void>;
  sendTelegram?: (text: string) => Promise<void>;
}

/**
 * 统一通知出口：优先走 Apprise 网关，未配置或投递失败时回退直连 Telegram。
 * 两者都未配置时 sendTelegramMessage 只记日志并跳过。
 */
export async function sendNotification(
  text: string,
  options: NotifyDeliveryOptions = {},
): Promise<void> {
  const apprise = await sendViaApprise({
    body: text,
    level: options.level,
    env: options.env,
    fetchImpl: options.appriseFetch,
    sleepImpl: options.appriseSleep,
  });

  if (apprise.status === 'sent') {
    console.log(`Notification sent via Apprise (${apprise.attempts} attempt(s)).`);
    return;
  }
  if (apprise.status === 'failed') {
    const label = apprise.code ? `HTTP ${apprise.code}` : 'network error';
    console.warn(`Apprise delivery failed (${label}); falling back to Telegram.`);
  }

  await (options.sendTelegram ?? sendTelegramMessage)(text);
}
