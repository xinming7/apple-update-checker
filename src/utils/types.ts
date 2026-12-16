export interface RequestInitLike {
  method?: string;
  headers?: Record<string, string | number | boolean>;
  body?: string;
  curlFallback?: boolean;
}

export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json<T = unknown>(): Promise<T>;
  text(): Promise<string>;
}

export type FetchWithRetry = (
  url: string,
  options?: RequestInitLike,
  retries?: number,
) => Promise<FetchLikeResponse>;
