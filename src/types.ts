// Shared data models for the TypeScript migration.
// The initial migration is intentionally behavior-preserving: these types describe
// the existing JSON/CLI contracts rather than introducing new runtime behavior.

export type PlatformKey =
  | 'ios'
  | 'macos'
  | 'watchos'
  | 'tvos'
  | 'visionos';

export type UpdateType =
  | 'major'
  | 'minor'
  | 'security-response'
  | 'security'
  | 'xprotect'
  | 'beta';

export type UpdateStatus = 'ok' | 'changed' | 'error' | 'warning';

export interface FirmwareUrls {
  apple?: string;
}

export interface UpdateRecord {
  platform: string;
  version: string;
  build?: string;
  postingDate?: string;
  firstSeen?: string;
  title?: string;
  downloadSize?: number;
  _updateType?: UpdateType;
  _firmwareUrls?: FirmwareUrls;
}

export interface IntervalStats {
  avgDays?: number;
  daysSinceLast?: number;
  history?: number[];
}

export type HistoryRecord = Pick<UpdateRecord, 'version' | 'build' | 'postingDate' | 'firstSeen'>;

export interface PlatformData {
  name: string;
  updates: UpdateRecord[];
  _history?: HistoryRecord[];
  _fetchError?: boolean;
}

export interface BetaUpdate {
  platform: string;
  version: string;
  betaNumber?: number;
}

export interface XProtectRecord {
  name: 'XProtect';
  version: string;
  date?: string | null;
  lastChecked?: string;
}

export interface UpdatesData {
  lastChecked: string;
  platforms: Record<string, PlatformData>;
  xprotect?: XProtectRecord;
  betaUpdates?: BetaUpdate[];
  _intervalStats?: Record<string, IntervalStats>;
}

export interface SecurityEntry {
  title: string;
  platform: string;
  version: string | null;
  date: string | null;
  url: string;
  cveCount: number;
}

export interface SecurityDetail extends SecurityEntry {
  cves: string[];
  descriptions: string[];
  summary?: string | null;
  detailDate?: string | null;
}

export interface SecurityMatch {
  platform: string;
  version: string;
  build?: string;
  cveCount: number;
  securityUrl: string;
  securityTitle?: string;
}

export interface SecurityData {
  lastScanned: string;
  totalEntries: number;
  recentDetails: SecurityDetail[];
  localMatches: SecurityMatch[];
  entries: SecurityEntry[];
}

export interface SecurityScanResult {
  data: SecurityData;
  degraded: boolean;
}

export interface AppConfig {
  platforms: PlatformKey[];
  telegramBotToken?: string;
  telegramChatId?: string;
  updateHubUrl?: string;
  updateHubToken?: string;
  repoUrl: string;
}

export interface DailyDigestProject {
  icon?: string;
  label?: string;
  count?: number;
  updates?: DailyDigestUpdate[];
}

export interface DailyDigestUpdate {
  title?: string;
  version?: string;
  status?: UpdateStatus;
  diff_url?: string;
}

export interface DailyDigestData {
  date?: string;
  total?: number;
  stats?: {
    changed?: number;
    errors?: number;
    ok?: number;
  };
  projects?: DailyDigestProject[];
}
