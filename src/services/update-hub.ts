import type { UpdateRecord } from '../types';
import { fetchWithRetry, fmtDate } from '../utils';
import type { FetchWithRetry } from '../utils/types';

export const UPDATE_HUB_PROJECT = 'ios-update-check';
export const UPDATE_HUB_BATCH_SIZE = 3;
export const UPDATE_HUB_API = {
  registerProject: '/api/projects',
  updates: `/api/projects/${UPDATE_HUB_PROJECT}/updates`,
} as const;

interface HubResult {
  name?: string;
  recorded?: boolean;
  error?: string;
}

export interface UpdateHubOptions {
  hubUrl?: string;
  hubToken?: string;
  fetchRetry?: FetchWithRetry;
  env?: NodeJS.ProcessEnv;
}

/**
 * Sync new versions to Update Hub. A missing project (the first POST returns
 * 404) is registered once and the update POST is retried once.
 */
export async function reportToUpdateHub(
  updates: UpdateRecord[],
  options: UpdateHubOptions = {},
): Promise<void> {
  const env = options.env ?? process.env;
  const hubUrl = (options.hubUrl ?? env.UPDATE_HUB_URL ?? '').replace(/\/+$/, '');
  const hubToken = options.hubToken ?? env.UPDATE_HUB_TOKEN;
  if (!hubUrl || !hubToken) {
    console.log('Update Hub not configured, skipping.');
    return;
  }

  const fetchRetry = options.fetchRetry ?? fetchWithRetry;
  const headers = {
    'Authorization': `Bearer ${hubToken}`,
    'Content-Type': 'application/json',
  };

  const is404 = (err: unknown): boolean => /HTTP 404\b/.test(err instanceof Error ? err.message : String(err));

  const registerProject = async (): Promise<HubResult> => {
    const res = await fetchRetry(`${hubUrl}${UPDATE_HUB_API.registerProject}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: UPDATE_HUB_PROJECT, label: 'Apple 系统更新', type: 'version', icon: '🍎' }),
    });
    const result = await res.json<HubResult>().catch((): HubResult => ({}));
    console.log(`Update Hub: project ${UPDATE_HUB_PROJECT} registered (${result.name || 'ok'})`);
    return result;
  };

  const results: PromiseSettledResult<HubResult>[] = [];
  for (let i = 0; i < updates.length; i += UPDATE_HUB_BATCH_SIZE) {
    const batch = updates.slice(i, i + UPDATE_HUB_BATCH_SIZE);
    const batchResults = await Promise.allSettled(batch.map(async (u) => {
      const payload = {
        version: u.version,
        title: `${u.platform} ${u.version}${u.build ? ` (${u.build})` : ''}`,
        body: u.postingDate ? `发布日期: ${fmtDate(u.postingDate)}` : '',
        status: 'changed',
        extra: { platform: u.platform, build: u.build, downloadSize: u.downloadSize, updateType: u._updateType },
      };
      const post = () => fetchRetry(`${hubUrl}${UPDATE_HUB_API.updates}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      let res;
      try {
        res = await post();
      } catch (err) {
        if (!is404(err)) throw err;
        try {
          await registerProject();
        } catch (regErr) {
          const original = err instanceof Error ? err.message : String(err);
          const registration = regErr instanceof Error ? regErr.message : String(regErr);
          throw new Error(`project missing (${original}) and registration failed: ${registration}`);
        }
        res = await post();
      }
      const result = await res.json<HubResult>().catch((): HubResult => ({}));
      if (result.recorded === false) throw new Error(result.error || 'hub rejected the update');
      console.log(`Update Hub: ${u.platform} ${u.version} → ${result.recorded ? 'OK' : result.error || 'unknown'}`);
      return result;
    }));
    results.push(...batchResults);
  }

  const failed = results
    .map((r, i) => (r.status === 'rejected' ? { u: updates[i], err: r.reason } : null))
    .filter((x): x is { u: UpdateRecord; err: unknown } => Boolean(x));
  if (failed.length > 0) {
    console.warn(`Update Hub: ${failed.length}/${updates.length} reports failed`);
    for (const { u, err } of failed) {
      console.warn(`  ${u.platform} ${u.version}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
