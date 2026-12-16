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
import { OUTPUT_MARKERS } from '../contracts/output-markers';

function projectRoot(): string {
  return path.resolve(__dirname, '..', '..');
}

export interface SecurityScannerOptions {
  rootDir?: string;
  fetchEntries?: () => Promise<SecurityEntry[]>;
  fetchDetail?: (url: string) => Promise<ParsedSecurityDetail | null>;
  sendAlert?: (reason: string) => Promise<void>;
  now?: () => string;
}

export interface SecurityScannerResult {
  degraded: boolean;
  reason?: string;
  output?: SecurityData;
}

export async function runSecurityScanner(options: SecurityScannerOptions = {}): Promise<SecurityScannerResult> {
  const root = options.rootDir ?? projectRoot();
  const fetchEntries = options.fetchEntries ?? fetchSecurityUpdates;
  const fetchDetail = options.fetchDetail ?? fetchSecurityDetail;
  const sendAlert = options.sendAlert ?? sendDegradedAlert;
  const now = options.now ?? (() => new Date().toISOString());

  const dataDir = path.join(root, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const entries = await fetchEntries();

  if (entries.length === 0) {
    const reason = '列表页零条目：表格解析与备用链接解析都没命中';
    console.warn('No security entries found — table and link parsing both failed (Apple page changed?).');
    console.warn('Keeping previous security.json / SECURITY_STATUS.md untouched.');
    await sendAlert(reason);
    console.log('');
    console.log(`=== ${OUTPUT_MARKERS.securityDegraded} ===`);
    return { degraded: true, reason };
  }

  const matches = matchWithLocalData(entries, dataDir);
  const detailUrls = [...new Set([
    ...entries.slice(0, 3).map(e => e.url),
    ...matches.map(m => m.securityUrl),
  ])];
  const detailResults = await Promise.allSettled(detailUrls.map(url => fetchDetail(url)));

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
    lastScanned: now(),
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
    await sendAlert(degraded);
    console.log('');
    console.log(`=== ${OUTPUT_MARKERS.securityDegraded} ===`);
    return { degraded: true, reason: degraded };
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

  return { degraded: false, output };
}

export async function main(): Promise<void> {
  console.log('=== Apple Security Updates Scanner ===');
  console.log('Time:', new Date().toISOString());
  console.log('');
  await runSecurityScanner();
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
