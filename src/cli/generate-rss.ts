#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import type { UpdatesData } from '../types';
import { generateAtomFeed } from '../renderers/atom';

function projectRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

export async function main(): Promise<void> {
  console.log('=== RSS Feed Generator ===');

  if (!process.env.REPO_URL && !process.env.GITHUB_REPOSITORY) {
    console.error('ERROR: REPO_URL / GITHUB_REPOSITORY not set.');
    console.error('Refusing to generate feed.xml with placeholder OWNER/REPO links.');
    console.error('Set REPO_URL, e.g.: REPO_URL=https://github.com/xinming7/apple-update-checker npm run rss');
    process.exit(1);
  }

  const root = projectRoot();
  const dataFile = path.join(root, 'data', 'updates.json');
  if (!fs.existsSync(dataFile)) {
    console.error('No updates.json found. Run npm run check first.');
    process.exit(1);
  }

  let data: UpdatesData;
  try {
    data = JSON.parse(fs.readFileSync(dataFile, 'utf-8')) as UpdatesData;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Failed to parse updates.json: ${message}`);
    process.exit(1);
  }

  const feed = generateAtomFeed(data);
  const feedFile = path.join(root, 'feed.xml');
  fs.writeFileSync(feedFile, feed);
  console.log(`Generated: ${feedFile}`);

  let entryCount = 0;
  for (const platform of Object.values(data.platforms || {})) {
    entryCount += (platform.updates || []).length;
  }
  if (data.xprotect) entryCount++;
  if (data.betaUpdates) entryCount += data.betaUpdates.length;
  console.log(`Total entries: ${entryCount}`);
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
