#!/usr/bin/env node
import type { DailyDigestData } from '../types';
import { fetchWithRetry, truncateHtmlMessage } from '../utils';
import { formatDailyDigestMessage, readDailyDigestConfig } from '../services/daily-digest';

const config = readDailyDigestConfig();

async function fetchDigest(): Promise<DailyDigestData> {
  const res = await fetchWithRetry(`${config.hubUrl}/api/daily-digest`, {
    headers: { 'Authorization': `Bearer ${config.hubToken}` },
  });
  const data = await res.json<unknown>();
  if (!data || typeof data !== 'object') throw new Error('Invalid daily-digest response');
  return data as DailyDigestData;
}

async function sendTelegram(text: string): Promise<{ ok?: boolean; description?: string }> {
  const truncated = truncateHtmlMessage(text);
  const res = await fetchWithRetry(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: config.chatId,
      text: truncated,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  const result = await res.json<{ ok?: boolean; description?: string }>();
  if (!result.ok) throw new Error(`Telegram: ${result.description}`);
  return result;
}

export async function main(): Promise<void> {
  if (!config.hubUrl || !config.hubToken) {
    console.log('UPDATE_HUB_URL / UPDATE_HUB_TOKEN not configured, skip.');
    return;
  }
  if (!config.telegramToken || !config.chatId) {
    console.log('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not configured, skip.');
    return;
  }

  const digest = await fetchDigest();
  console.log(`Today: ${digest.total} updates`);
  if (!digest.total) {
    console.log('No updates today, skip notification.');
    return;
  }

  const msg = formatDailyDigestMessage(digest, config.hubUrl);
  await sendTelegram(msg);
  console.log('Telegram sent successfully.');
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}
