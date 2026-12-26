import type { FetchLikeResponse } from '../utils/types';
import { sleep } from '../utils/http';
import { truncateHtmlMessage } from '../utils';

export const APPRISE_DEFAULT_KEY = 'tg';
/** 424（任一目标失败）与 5xx 的退避间隔；404 等其余 4xx 不重试。 */
export const APPRISE_RETRY_DELAYS_MS = [5000, 15000] as const;
export const APPRISE_TIMEOUT_MS = 20000;
/** Telegram 单条上限 4096，网关自动切分点不可控，正文先压到 3500 以内。 */
export const APPRISE_MAX_BODY = 3500;

export type AppriseLevel = 'info' | 'success' | 'warning' | 'failure';

export type AppriseFetch = (
  url: string,
  init: RequestInit,
) => Promise<Pick<FetchLikeResponse, 'ok' | 'status' | 'text'>>;

export interface AppriseConfig {
  url: string;
  key: string;
}

export interface AppriseSendOptions {
  body: string;
  level?: AppriseLevel;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: AppriseFetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

export type AppriseSendResult =
  | { status: 'skipped' }
  | { status: 'sent'; attempts: number }
  | { status: 'failed'; attempts: number; code?: number; retryable: boolean; detail?: string };

/** 读取网关配置：APPRISE_URL 必填，APPRISE_KEY 缺省为 tg。 */
export function readAppriseConfig(env: NodeJS.ProcessEnv = process.env): AppriseConfig | null {
  const url = (env.APPRISE_URL || '').trim().replace(/\/+$/, '');
  if (!url) return null;
  const key = (env.APPRISE_KEY || '').trim() || APPRISE_DEFAULT_KEY;
  return { url, key };
}

export function appriseNotifyUrl(config: AppriseConfig): string {
  return `${config.url}/notify/${encodeURIComponent(config.key)}`;
}

/** 424 = 至少一个目标失败或 tag 未命中；5xx = 网关内部错误；其余 4xx 是配置/调用错误。 */
export function isRetryableStatus(status: number): boolean {
  return status === 424 || status >= 500;
}

/** POST /notify/{KEY}；正文按 HTML 提交（标签由本项目 escapeHtml 生成）。 */
export async function sendViaApprise(options: AppriseSendOptions): Promise<AppriseSendResult> {
  const config = readAppriseConfig(options.env);
  if (!config) return { status: 'skipped' };

  const doFetch: AppriseFetch = options.fetchImpl ?? (fetch as unknown as AppriseFetch);
  const doSleep = options.sleepImpl ?? sleep;
  const url = appriseNotifyUrl(config);
  const body = new URLSearchParams({
    body: truncateHtmlMessage(options.body, APPRISE_MAX_BODY),
    format: 'html',
    type: options.level ?? 'info',
  }).toString();

  const maxAttempts = APPRISE_RETRY_DELAYS_MS.length + 1;
  let code: number | undefined;
  let detail: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(APPRISE_TIMEOUT_MS),
      });
      if (response.ok) return { status: 'sent', attempts: attempt };
      code = response.status;
      detail = (await response.text().catch(() => '')).trim().slice(0, 200);
      if (!isRetryableStatus(response.status)) {
        return { status: 'failed', attempts: attempt, code, retryable: false, detail };
      }
    } catch (err) {
      // 连接被拒绝 / 超时：按退避重试，最后一轮仍失败则交给调用方回退。
      code = undefined;
      detail = (err instanceof Error ? err.message : String(err)).slice(0, 200);
    }
    if (attempt < maxAttempts) await doSleep(APPRISE_RETRY_DELAYS_MS[attempt - 1]);
  }

  return { status: 'failed', attempts: maxAttempts, code, retryable: true, detail };
}
