import { execFileSync as childExecFileSync } from 'node:child_process';
import type { RequestInitLike, FetchLikeResponse } from './types';

export const MAX_RETRIES = 3;
export const RETRY_DELAY_MS = 2000;
export const FETCH_TIMEOUT_MS = 30000;

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getExecFileSync() {
  return childExecFileSync;
}

/**
 * 带重试的 fetch。
 * 当 options.curlFallback 为 true 时，优先用 curl（系统证书库）请求，fetch 作 fallback。
 * 适用于 Apple CDN 等 Node.js undici 无法信任证书链的场景。
 */
export async function fetchWithRetry(
  url: string,
  options?: RequestInitLike,
  retries: number = MAX_RETRIES,
): Promise<FetchLikeResponse> {
  const { curlFallback, ...fetchOptions } = options || {};

  const doFetch = (u: string, opts: RequestInitLike): Promise<FetchLikeResponse> => {
    const init: RequestInit = {
      ...(opts as RequestInit),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    };
    return fetch(u, init) as unknown as Promise<FetchLikeResponse>;
  };

  for (let i = 0; i < retries; i++) {
    try {
      let response: FetchLikeResponse;
      if (curlFallback) {
        try {
          response = curlGet(url, fetchOptions);
        } catch (curlErr) {
          const message = curlErr instanceof Error ? curlErr.message : String(curlErr);
          console.warn(`  curl failed: ${message}, trying fetch...`);
          response = await doFetch(url, fetchOptions);
        }
      } else {
        response = await doFetch(url, fetchOptions);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`  Attempt ${i + 1}/${retries} failed: ${message}`);
      if (i < retries - 1) await sleep(RETRY_DELAY_MS * (i + 1));
      else throw err;
    }
  }

  throw new Error(`fetchWithRetry exhausted ${retries} attempts`);
}

/**
 * curl 获取（execFileSync 数组参数，防 shell 注入）
 * 仅在 curlFallback 模式下被 fetchWithRetry 内部调用
 */
export function curlGet(urlStr: string, options: RequestInitLike = {}): FetchLikeResponse {
  const execFileSync = getExecFileSync();
  const args = ['-sSk', '--connect-timeout', '15', '--max-time', '30'];
  const method = options.method || 'GET';
  args.push('-X', method);
  for (const [k, v] of Object.entries(options.headers || {})) {
    args.push('-H', `${k}: ${String(v)}`);
  }
  if (options.body) args.push('-d', String(options.body));
  args.push(urlStr);

  try {
    const stdout = execFileSync('curl', args, {
      encoding: 'utf-8',
      timeout: FETCH_TIMEOUT_MS + 5000,
      maxBuffer: 5 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const text = typeof stdout === 'string' ? stdout : String(stdout);
    if (!text || !text.trim()) {
      throw new Error('curl returned empty response');
    }
    return {
      ok: true,
      status: 200,
      json: () => Promise.resolve(JSON.parse(text)),
      text: () => Promise.resolve(text),
    };
  } catch (err) {
    const exception = err as NodeJS.ErrnoException & { stderr?: string | Buffer; status?: number };
    const stderr = exception.stderr ? String(exception.stderr).trim() : '';
    const status = (err as NodeJS.ErrnoException & { status?: number }).status || '?';
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`curl failed (exit ${status}): ${stderr || message}`);
  }
}
