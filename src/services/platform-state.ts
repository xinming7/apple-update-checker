import type { PlatformData, UpdatesData } from '../types';

/**
 * Preserve data for platforms excluded by PLATFORMS filtering while clearing
 * a previous fetch-error marker from the retained snapshot.
 */
export function preserveUnselectedPlatforms(
  output: Pick<UpdatesData, 'platforms'>,
  prevData?: Pick<UpdatesData, 'platforms'> | null,
): void {
  for (const [key, value] of Object.entries(prevData?.platforms || {})) {
    if (!output.platforms[key]) {
      const { _fetchError, ...rest } = value as PlatformData;
      output.platforms[key] = rest;
    }
  }
}
