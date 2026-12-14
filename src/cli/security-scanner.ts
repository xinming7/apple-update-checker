#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import type { SecurityData, SecurityDetail, SecurityEntry } from '../types';
import {
  asSecurityDetail,
  fetchSecurityDetail,
  fetchSecurityUpdates,
  type ParsedSecurityDetail,
} from '../sources/apple-security';
import {
  detectDegraded,
  matchWithLocalData,
  sendDegradedAlert,
} from '../services/security-scan';
import { generateSecurityMarkdown } from '../renderers/security-status';

function projectRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

export async function main(): Promise<void> {
  console.log('=== Apple Security Updates Scanner ===');
  console.log('Time:', new Date().toISOString());
  console.log('');

  const root = projectRoot();
  const dataDir = path.join(root, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const entries = await fetchSecurityUpdates();

  if (entries.length === 0) {
    console.warn('No security entries found — table and link parsing both failed (Apple page changed?).');
    console.warn('Keeping previous security.json / SECURITY_STATUS.md untouched.');
    await sendDegradedAlert('列表页零条目：表格解析与备用链接解析都没命中');
    console.log('');
    console.log('=== SECURITY SCAN DEGRADED ===');
    return;
  }

  const matches = matchWithLocalData(entries, dataDir);
  const detailUrls = [...new Set([
    ...entries.slice(0, 3).map(e => e.url),
    ...matches.map(m => m.securityUrl),
  ])];
  const detailResults = await Promise.allSettled(detailUrls.map(url => fetchSecurityDetail(url)));

  const detailByUrl = new Map<string, ParsedSecurityDetail>();
  for (let i = 0; i < detailUrls.length; i++) {
    const result = detailResults[i];
    if (result.status === 'fulfilled' && result.value) detailByUrl.set(detailUrls[i], result.value);
  }

  for (const entry of entries) {
    const d = detailByUrl.get(entry.url);
    if (d) {
      entry.cveCount = d.cveCount;
      entry.date = entry.date || d.detailDate;
    }
  }

  const details: SecurityDetail[] = entries.slice(0, 3)
    .map(e => {
      const d = detailByUrl.get(e.url);
      return d ? asSecurityDetail(e, d) : null;
    })
    .filter((x): x is SecurityDetail => Boolean(x));

  const finalMatches = matchWithLocalData(entries, dataDir);
  const output: SecurityData = {
    lastScanned: new Date().toISOString(),
    totalEntries: entries.length,
    recentDetails: details,
    localMatches: finalMatches,
    entries,
  };

  const outputFile = path.join(dataDir, 'security.json');
  const degraded = detectDegraded(entries, outputFile);
  if (degraded) {
    console.warn('');
    console.warn(`DEGRADED: ${degraded}`);
    console.warn('Keeping previous security.json / SECURITY_STATUS.md untouched.');
    await sendDegradedAlert(degraded);
    console.log('');
    console.log('=== SECURITY SCAN DEGRADED ===');
    return;
  }

  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));
  console.log(`\nSaved to ${outputFile}`);

  const markdown = generateSecurityMarkdown(output);
  const mdFile = path.join(root, 'SECURITY_STATUS.md');
  fs.writeFileSync(mdFile, markdown);
  console.log(`Updated ${mdFile}`);

  console.log('\n=== Summary ===');
  console.log(`Total security entries: ${entries.length}`);
  for (const d of details) console.log(`  ${d.platform} ${d.version}: ${d.cveCount} CVEs`);
  if (finalMatches.length > 0) {
    console.log(`Matched with local updates: ${finalMatches.length}`);
    for (const m of finalMatches) console.log(`  ${m.platform} ${m.version}: ${m.cveCount} CVEs → ${m.securityUrl}`);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
