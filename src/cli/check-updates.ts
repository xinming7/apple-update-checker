#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import type { BetaUpdate, PlatformData, PlatformKey, UpdateRecord, UpdatesData } from '../types';
import { ALL_PLATFORMS, PLATFORM_FILTER, PLATFORM_KEYS } from './check-context';
import { enrichWithMesu, fetchMesuUpdates } from '../sources/mesu';
import { fetchPmvUpdates } from '../sources/pmv';
import { fetchBetaFromDevDocs } from '../sources/beta';
import { checkXProtectUpdate } from '../sources/xprotect';
import { detectChanges } from '../services/change-detector';
import { computeIntervalStats, updateHistory } from '../services/history';
import { formatTelegramMessage, sendTelegramMessage } from '../services/notifier';
import { reportToUpdateHub } from '../services/update-hub';
import { generateMarkdown } from '../renderers/update-status';
import { updateTypeLabelTg } from '../utils';

function projectRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

export async function main(): Promise<void> {
  console.log('=== Apple Update Checker ===');
  console.log('Time:', new Date().toISOString());
  if (PLATFORM_FILTER) console.log(`Platform filter: ${PLATFORM_KEYS.join(', ')}`);
  console.log('');

  const root = projectRoot();
  const dataDir = path.join(root, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const outputFile = path.join(dataDir, 'updates.json');
  let prevData: UpdatesData | null = null;
  if (fs.existsSync(outputFile)) {
    try {
      prevData = JSON.parse(fs.readFileSync(outputFile, 'utf-8')) as UpdatesData;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`Failed to parse previous updates.json: ${message}`);
    }
  }

  let updatesByPlatform: Partial<Record<PlatformKey, UpdateRecord[]>>;
  let pmvRaw: unknown = null;
  let pmvError: unknown = null;
  try {
    const pmv = await fetchPmvUpdates(PLATFORM_KEYS);
    updatesByPlatform = pmv.updates;
    pmvRaw = pmv.raw;
  } catch (err) {
    pmvError = err;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`ERROR: fetch gdmf/pmv failed: ${message}`);
    updatesByPlatform = Object.fromEntries(PLATFORM_KEYS.map(k => [k, []])) as Partial<Record<PlatformKey, UpdateRecord[]>>;
  }

  const mesuResults = await Promise.allSettled(PLATFORM_KEYS.map(k => fetchMesuUpdates(k)));
  const mesuByPlatform: Partial<Record<PlatformKey, Awaited<ReturnType<typeof fetchMesuUpdates>>>> = {};
  PLATFORM_KEYS.forEach((key, i) => {
    mesuByPlatform[key] = mesuResults[i].status === 'fulfilled' ? mesuResults[i].value : null;
  });
  enrichWithMesu(updatesByPlatform, mesuByPlatform);

  const betaUpdates = await fetchBetaFromDevDocs(PLATFORM_KEYS);
  const xpResult = await checkXProtectUpdate(dataDir, pmvRaw).catch(() => null);

  const now = new Date().toISOString();
  const output: UpdatesData = { lastChecked: now, platforms: {} };

  for (const key of PLATFORM_KEYS) {
    const updates = updatesByPlatform[key] || [];
    const prevPlatform = prevData?.platforms?.[key];
    const prevSeen = new Map(
      (prevPlatform?.updates || []).map(u => [`${u.version}-${u.build}`, u.firstSeen]),
    );
    for (const u of updates) u.firstSeen = prevSeen.get(`${u.version}-${u.build}`) || now;

    output.platforms[key] = {
      name: ALL_PLATFORMS[key].name,
      updates,
      _history: updateHistory({ updates, _history: prevPlatform?._history }, now),
      ...(pmvError && updates.length === 0 ? { _fetchError: true } : {}),
    };
  }

  if (prevData?.platforms) {
    for (const [key, val] of Object.entries(prevData.platforms)) {
      if (!output.platforms[key]) {
        const { _fetchError, ...rest } = val;
        output.platforms[key] = rest;
      }
    }
  }

  if (xpResult) {
    output.xprotect = {
      name: 'XProtect',
      version: xpResult.version,
      date: (xpResult as UpdateRecord & { date?: string | null }).date ?? undefined,
      lastChecked: now,
    };
  } else if (prevData?.xprotect) {
    output.xprotect = prevData.xprotect;
  }

  if (betaUpdates && betaUpdates.length > 0) output.betaUpdates = betaUpdates;

  const changeResult = detectChanges(output, dataDir);
  const newUpdates = changeResult?.updates || [];
  const betaChanges = changeResult?.betaChanges || [];
  if (xpResult) newUpdates.push(xpResult);

  const intervalStats = computeIntervalStats(output);
  output._intervalStats = intervalStats;

  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));
  console.log(`Saved to ${outputFile}`);

  const markdown = generateMarkdown(output);
  const readmePath = path.join(root, 'UPDATE_STATUS.md');
  fs.writeFileSync(readmePath, markdown);
  console.log(`Updated ${readmePath}`);

  console.log('');
  console.log('=== Summary ===');
  for (const [, platform] of Object.entries(output.platforms)) {
    const latest = platform.updates[0];
    if (latest) {
      const type = updateTypeLabelTg(latest._updateType || 'minor');
      console.log(`${platform.name}: ${latest.version}${latest.build ? ` (${latest.build})` : ''} ${type}`);
    } else if (platform._fetchError) {
      console.log(`${platform.name}: FETCH FAILED`);
    } else {
      console.log(`${platform.name}: No data`);
    }
  }

  if (newUpdates.length > 0) {
    console.log('');
    console.log('=== NEW UPDATES DETECTED ===');
    for (const u of newUpdates) console.log(`NEW: ${u.platform} ${u.version} (${u.build})`);
    await sendTelegramMessage(formatTelegramMessage(newUpdates, intervalStats, betaUpdates));
    await reportToUpdateHub(newUpdates);
  } else if (betaChanges.length > 0) {
    console.log('');
    console.log('=== NEW BETA DETECTED ===');
    for (const b of betaChanges) console.log(`BETA: ${b.platform} ${b.version} Beta ${b.betaNumber || ''}`);
    await sendTelegramMessage(formatTelegramMessage([], intervalStats, betaChanges));
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
