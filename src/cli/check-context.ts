import { ALL_PLATFORMS, parsePlatformFilter, platformKeysFor } from '../domain/platforms';

export const PLATFORM_FILTER = parsePlatformFilter(process.env.PLATFORMS);
export const PLATFORM_KEYS = platformKeysFor(PLATFORM_FILTER);
export { ALL_PLATFORMS };
