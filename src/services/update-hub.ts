import type { UpdateRecord } from '../types';
import { fetchWithRetry, fmtDate } from '../utils';

export const UPDATE_HUB_PROJECT = 'ios-update-check';
const BATCH_SIZE = 3;

interface HubResult {
  name?: string;
  recorded?: boolean;
  error?: string;
}

/** 同步新版本到 Update Hub；保留 404 自动注册再重试一次的语义。 */
export async function reportToUpdateHub(updates: UpdateRecord[]): Promise<void> {
  const hubUrl = (process.env.UPDATE_HUB_URL || '').replace(/\/+$/, '');
  const hubToken = process.env.UPDATE_HUB_TOKEN;
  if (!hubUrl || !hubToken) {
    console.log('Update Hub not configured, skipping.');
    return;
  }

  const headers = {
    'Authorization': `Bearer ${hubToken}`,
    'Content-Type': 'application/json',
  };

  const is404 = (err: unknown): boolean => /HTTP 404\b/.test(err instanceof Error ? err.message : String(err));

  const registerProject = async (): Promise<HubResult> => {
    const res = await fetchWithRetry(`${hubUrl}/api/projects`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: UPDATE_HUB_PROJECT, label: 'Apple 系统更新', type: 'version', icon: '🍎' }),
    });
    const result = await res.json<HubResult>().catch((): HubResult => ({}));
    console.log(`Update Hub: project ${UPDATE_HUB_PROJECT} registered (${result.name || 'ok'})`);
    return result;
  };

  const results: PromiseSettledResult<HubResult>[] = [];
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    const batch = updates.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.allSettled(batch.map(async (u) => {
      const payload = {
        version: u.version,
        title: `${u.platform} ${u.version}${u.build ? ` (${u.build})` : ''}`,
        body: u.postingDate ? `发布日期: ${fmtDate(u.postingDate)}` : '',
        status: 'changed',
        extra: { platform: u.platform, build: u.build, downloadSize: u.downloadSize, updateType: u._updateType },
      };
      const post = () => fetchWithRetry(`${hubUrl}/api/projects/${UPDATE_HUB_PROJECT}/updates`, {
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
