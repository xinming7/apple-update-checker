#!/usr/bin/env node
import type { DailyDigestData } from '../types';
import { fetchWithRetry } from '../utils';
import { formatDailyDigestMessage, readDailyDigestConfig } from '../services/daily-digest';
import { readAppriseConfig } from '../services/apprise';
import { sendNotification } from '../services/notifier';

const config = readDailyDigestConfig();

async function fetchDigest(): Promise<DailyDigestData> {
  const res = await fetchWithRetry(`${config.hubUrl}/api/daily-digest`, {
    headers: { 'Authorization': `Bearer ${config.hubToken}` },
  });
  const data = await res.json<unknown>();
  if (!data || typeof data !== 'object') throw new Error('Invalid daily-digest response');
  return data as DailyDigestData;
}

export async function main(): Promise<void> {
  if (!config.hubUrl || !config.hubToken) {
    console.log('UPDATE_HUB_URL / UPDATE_HUB_TOKEN not configured, skip.');
    return;
  }
  if (!readAppriseConfig() && (!config.telegramToken || !config.chatId)) {
    console.log('APPRISE_URL / TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID not configured, skip.');
    return;
  }

  const digest = await fetchDigest();
  console.log(`Today: ${digest.total} updates`);
  if (!digest.total) {
    console.log('No updates today, skip notification.');
    return;
  }

  const msg = formatDailyDigestMessage(digest, config.hubUrl);
  await sendNotification(msg, { level: 'info' });
  console.log('Daily digest notification dispatched.');
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}
