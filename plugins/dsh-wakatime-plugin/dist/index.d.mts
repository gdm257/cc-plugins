import Schema from "@deepseek-ai/schemastery";
import { Context } from "@deepseek-ai/cordis";
//#region src/config.d.ts
type DigitGrouping = 'thousand' | 'myriad';
interface Config {
  enabled: boolean;
  locale: 'zh-CN' | 'en-US';
  reportInterval: number;
  reportEnabled: boolean;
  includeTokens: boolean;
  includePrompts: boolean;
  debug: boolean;
  tableBorders: boolean;
  digitGrouping: DigitGrouping;
}
declare const Config: Schema<Config>;
//#endregion
//#region src/config-manager/types.d.ts
interface StoredCredentialSlot {
  secret: string;
  type: 'api_key' | 'oauth';
  updatedAt: number;
}
interface StoredSameAccount {
  verdict: 'same' | 'different' | 'unknown';
  writeUpdatedAt: number;
  readUpdatedAt: number;
  checkedAt: number;
}
interface StoredSettings$1 {
  enabled?: boolean;
  reportInterval?: number;
  reportEnabled?: boolean;
  includeTokens?: boolean;
  includePrompts?: boolean;
  debug?: boolean;
  tableBorders?: boolean;
  digitGrouping?: 'thousand' | 'myriad';
  locale?: string;
}
interface StoredConfig {
  version: number;
  writeCredential?: StoredCredentialSlot;
  writeCredentialUpdatedAt?: number;
  readCredential?: StoredCredentialSlot;
  readCredentialUpdatedAt?: number;
  settingsUpdatedAt?: number;
  userId?: string;
  username?: string;
  accountUpdatedAt?: number;
  writeScope?: 'ok' | 'missing' | 'unknown';
  sameAccount?: StoredSameAccount;
  settings: StoredSettings$1;
}
interface ConfigManager {
  load(): Promise<StoredConfig | null>;
  save(config: StoredConfig): Promise<StoredConfig>;
  refresh(): Promise<StoredConfig | null>;
  isReadOnly(): boolean;
  isUnreadable(): boolean;
}
//#endregion
//#region src/config-manager/index.d.ts
declare class ConfigManagerImpl implements ConfigManager {
  private writeQueue;
  constructor(onError?: (message: string) => void);
  private lastKnown;
  private mtime;
  private onError?;
  private readOnly;
  private unreadable;
  isReadOnly(): boolean;
  isUnreadable(): boolean;
  load(): Promise<StoredConfig | null>;
  save(config: StoredConfig): Promise<StoredConfig>;
  refresh(): Promise<StoredConfig | null>;
}
//#endregion
//#region src/credential-format.d.ts
type CredentialType = 'api_key' | 'oauth';
type CredentialSlot = 'write' | 'read';
type CredentialRejectReason = 'empty' | 'client_secret' | 'api_key_format' | 'oauth_format' | 'unknown' | 'wrong_slot';
type CredentialDetection = {
  ok: true;
  type: CredentialType;
} | {
  ok: false;
  reason: CredentialRejectReason;
};
declare function detectCredentialType(input: string): CredentialDetection;
declare function detectSlotCredential(input: string, slot: CredentialSlot): CredentialDetection;
declare function maskCredential(secret: string): string;
//#endregion
//#region src/http/types.d.ts
declare class WakaTimeError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string);
}
interface AuthHeader {
  scheme: 'Bearer' | 'Basic';
  value: string;
}
interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: AuthHeader;
  noRetry?: boolean;
  maxRetries?: number;
  signal?: AbortSignal;
}
interface HttpClient {
  request<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
}
//#endregion
//#region src/http/index.d.ts
declare class FetchHttpClient implements HttpClient {
  request<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
  private backoff;
}
//#endregion
//#region src/auth/types.d.ts
interface UserProfile {
  userId?: string;
  username?: string;
}
type SameAccountVerdict = 'same' | 'different' | 'unknown';
interface SlotStatus {
  configured: boolean;
  fromEnv: boolean;
  maskedSecret?: string;
  updatedAt?: number;
}
interface SetCredentialResult {
  slot: CredentialSlot;
  maskedSecret: string;
  username?: string;
  existed: boolean;
  replaced: boolean;
  updatedAt: number;
  writeScope?: 'ok' | 'missing' | 'unknown';
  sameAccount: SameAccountVerdict;
  paired: boolean;
}
interface AuthStatus {
  configured: boolean;
  fromEnv: boolean;
  write: SlotStatus;
  read: SlotStatus;
  username?: string;
  writeScope?: 'ok' | 'missing' | 'unknown';
  sameAccount: SameAccountVerdict;
}
interface AuthManager {
  getWriteAuthHeader(): Promise<AuthHeader>;
  getReadAuthHeader(): Promise<AuthHeader>;
  getWriteSecret(): Promise<string | null>;
  getReadSecret(): Promise<string | null>;
  setCredential(slot: CredentialSlot, input: string): Promise<SetCredentialResult>;
  clearCredential(slot?: CredentialSlot): Promise<CredentialSlot[]>;
  onChange(listener: () => void): () => void;
  getStatus(options?: {
    resolveAccount?: boolean;
  }): Promise<AuthStatus>;
  fetchUserProfile(header: AuthHeader, signal?: AbortSignal): Promise<UserProfile>;
}
//#endregion
//#region src/auth/index.d.ts
interface ProfileFields {
  id?: string;
  username?: string | null;
  display_name?: string | null;
  full_name?: string | null;
  email?: string | null;
}
interface AuthLogger {
  warn?: (message: string) => void;
}
declare function pickUsername(user: ProfileFields): string | undefined;
declare class AuthManagerImpl implements AuthManager {
  private readonly http;
  private readonly configManager;
  private stored;
  private profileFailureAt;
  private readonly envWarned;
  private loaded;
  private readonly listeners;
  private writes;
  private readonly logger?;
  constructor(http: HttpClient, configManager: ConfigManager, logger?: AuthLogger);
  onChange(listener: () => void): () => void;
  getWriteSecret(): Promise<string | null>;
  getReadSecret(): Promise<string | null>;
  getWriteAuthHeader(): Promise<AuthHeader>;
  getReadAuthHeader(): Promise<AuthHeader>;
  setCredential(slot: CredentialSlot, input: string): Promise<SetCredentialResult>;
  private queueWrite;
  private applyCredential;
  private probeWriteScope;
  private checkSameAccount;
  clearCredential(slot?: CredentialSlot): Promise<CredentialSlot[]>;
  private applyClearCredential;
  getStatus(options?: {
    resolveAccount?: boolean;
  }): Promise<AuthStatus>;
  private slotStatus;
  private validateReadSecret;
  fetchUserProfile(header: AuthHeader, signal?: AbortSignal): Promise<UserProfile>;
  private slotSecret;
  private storedSlot;
  private sameAccountOf;
  private config;
  private setStored;
  private saveQuietly;
  private envSecret;
  private resolveUsername;
}
//#endregion
//#region src/auth/same-account.d.ts
interface ProbeLogger {
  warn?: (message: string) => void;
}
declare function probeSameAccount(http: HttpClient, writeHeader: AuthHeader, readHeader: AuthHeader, logger?: ProbeLogger, budgetMs?: number): Promise<SameAccountVerdict>;
//#endregion
//#region src/heartbeat/types.d.ts
type HeartbeatCategory = 'coding' | 'debugging' | 'researching' | 'ai coding' | 'learning';
type HeartbeatEntityType = 'file' | 'app' | 'domain' | 'url';
interface Heartbeat {
  entity: string;
  type: HeartbeatEntityType;
  time: number;
  category?: HeartbeatCategory;
  project?: string;
  branch?: string;
  ai_input_tokens?: number;
  ai_output_tokens?: number;
  ai_prompt_length?: number;
  ai_line_changes?: number;
  ai_session?: string;
  ai_cached_input_tokens?: number;
  machine_name?: string;
  user_agent?: string;
  language?: string;
  lines?: number;
  is_write?: boolean;
}
interface PendingHeartbeatEntry {
  heartbeat: Heartbeat;
  enqueuedAt: number;
  attempts: number;
}
interface FailedPushTask {
  id: string;
  heartbeat: Heartbeat;
  attempts: number;
  enqueuedAt: number;
  failedAt: number;
}
interface ReportEntry {
  id: string;
  time: number;
  kind: 'batch' | 'task';
  count: number;
  ok: boolean;
  state?: 'failed' | 'retried';
  error?: string;
  detail?: string;
  taskId?: string;
}
interface PendingHeartbeatState {
  queue: PendingHeartbeatEntry[];
  failed: FailedPushTask[];
  report: ReportEntry[];
}
interface TransmissionStatus {
  queued: number;
  failed: number;
  lastSuccessAt: number | null;
  rejected: {
    message: string;
    at: number;
  } | null;
}
interface HeartbeatEngine {
  enqueue(heartbeat: Heartbeat): void;
  push(): Promise<boolean>;
  retryFailedTask(id: string): boolean;
  whenIdle(): Promise<boolean>;
  restorePending(state: PendingHeartbeatState): void;
  pendingState(): PendingHeartbeatState;
  reportLog(): readonly ReportEntry[];
  transmissionStatus(): TransmissionStatus;
  resetTransmissionState(): void;
}
//#endregion
//#region src/heartbeat/index.d.ts
type TokenProvider = () => Promise<AuthHeader>;
interface EngineLogger {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}
interface HeartbeatEngineOptions {
  enabled: boolean;
  includeTokens: boolean;
  includePrompts: boolean;
  logger?: EngineLogger;
  onPendingChange?: (state: PendingHeartbeatState) => void;
}
declare class HeartbeatEngineImpl implements HeartbeatEngine {
  private readonly http;
  private readonly tokenProvider;
  private options;
  private queue;
  private failed;
  private batches;
  private tasks;
  private pushing;
  private inFlight;
  private inFlightBatch;
  private lastRejectLoggedAt;
  private retryableFailureStreak;
  private breakerOpenUntil;
  private lastSuccessAt;
  private credentialRejected;
  private singleBatch;
  constructor(http: HttpClient, tokenProvider: TokenProvider, options: HeartbeatEngineOptions);
  updateOptions(patch: Partial<HeartbeatEngineOptions>): void;
  enqueue(heartbeat: Heartbeat): void;
  private appendEntry;
  private findSameIdentity;
  push(): Promise<boolean>;
  whenIdle(): Promise<boolean>;
  private deliverBatch;
  private suppressesAttempt;
  private noteRetryableFailure;
  private notePushSuccess;
  retryFailedTask(id: string): boolean;
  restorePending(state: PendingHeartbeatState): void;
  resetTransmissionState(): void;
  transmissionStatus(): TransmissionStatus;
  pendingState(): PendingHeartbeatState;
  reportLog(): readonly ReportEntry[];
  private batchSize;
  private compressIfNeeded;
  private appendBatchReport;
  private appendTaskReport;
  private appendFailedTask;
  private deliver;
  private bulkResults;
  private bulkResponseEntries;
  private bulkEntryFailure;
  private prepare;
  private notifyPending;
  private log;
}
declare function normalizePendingState(value: unknown, onDrop?: (scope: string, count: number) => void): PendingHeartbeatState;
//#endregion
//#region src/stats/index.d.ts
interface SessionStats {
  sessionId: string;
  heartbeats: number;
  toolCalls: number;
  userMessages: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  lastPromptLength: number;
  promptChars: number;
  promptTokens: number;
  thinkingMs: number;
}
type StatsTotals = Omit<SessionStats, 'sessionId' | 'lastPromptLength'>;
interface StatsOptions {
  onChange?: (totals: StatsTotals) => void;
}
declare function emptyTotals(): StatsTotals;
declare function normalizeTotals(value: unknown): StatsTotals;
interface UsageLike {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}
declare class StatsTracker {
  private readonly options;
  private readonly sessions;
  private carried;
  constructor(options?: StatsOptions);
  seed(totals: unknown): void;
  get(sessionId: string): SessionStats;
  private trimSessions;
  recordAssistant(sessionId: string, usage: UsageLike | undefined, promptLength: number): SessionStats;
  recordToolCall(sessionId: string): SessionStats;
  recordUserMessage(sessionId: string, promptLength: number, promptTokens: number): SessionStats;
  recordThinking(sessionId: string, durationMs: number): SessionStats;
  drain(): StatsTotals;
  totals(): StatsTotals;
  private notify;
}
//#endregion
//#region src/log-throttle.d.ts
interface ThrottleLogger {
  warn?: (message: string) => void;
}
//#endregion
//#region src/sync/index.d.ts
interface CloudSummary {
  syncedAt: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  promptChars: number;
  sessions: number;
  promptEvents: number;
}
interface SyncOptions {
  force?: boolean;
}
type SyncFailure = 'unconfigured' | 'rejected' | 'failed';
declare class CloudSync {
  private readonly http;
  private readonly auth;
  private readonly logger?;
  private cache;
  private failure;
  constructor(http: HttpClient, auth: AuthManager, logger?: ThrottleLogger | undefined);
  lastFailure(): SyncFailure | undefined;
  reset(): void;
  sync(options?: SyncOptions): Promise<CloudSummary | null>;
}
//#endregion
//#region src/local-store/types.d.ts
interface StoreFile {
  version: number;
  updatedAt: number;
  stats: StatsTotals;
  cloud: CloudSummary | null;
  pending: PendingHeartbeatState;
}
//#endregion
//#region src/local-store/normalize.d.ts
declare function emptyStore(): StoreFile;
declare function normalizeStore(value: unknown, onDrop?: (scope: string, count: number) => void): StoreFile | null;
//#endregion
//#region src/local-store/resolve.d.ts
interface StatsView {
  aggregate: SessionStats;
  cloud: CloudSummary | null;
}
declare function resolveStatsView(file: StoreFile): StatsView;
//#endregion
//#region src/local-store/index.d.ts
interface LocalStoreOptions {
  logger?: {
    warn?: (message: string) => void;
  };
}
type LegacySource = 'store' | 'snapshots';
declare class LocalStore {
  private readonly options;
  private ready;
  private timer;
  private data;
  private baseline;
  private mtime;
  private writeBlocked;
  private blockedTransient;
  private futureVersion;
  private legacy;
  private migrating;
  private diskView;
  private cloudCleared;
  private ioChain;
  private persistRetryDelay;
  constructor(options?: LocalStoreOptions);
  load(): Promise<void>;
  reloadIfChanged(): Promise<boolean>;
  private reloadOnce;
  snapshot(): StoreFile;
  stats(): StatsTotals;
  pending(): PendingHeartbeatState;
  private view;
  setStats(totals: StatsTotals): void;
  setCloud(cloud: CloudSummary | null): void;
  setPending(pending: PendingHeartbeatState): void;
  save(): void;
  legacyStatus(): LegacySource | null;
  canRestorePending(): boolean;
  isWriteBlocked(): boolean;
  migrateLegacy(): Promise<StoreFile | null>;
  private runMigration;
  flush(): Promise<boolean>;
  private flushOnce;
  private schedulePersistRetry;
  private serialize;
  private touch;
  private scheduleSave;
  private path;
}
//#endregion
//#region src/project/index.d.ts
interface ProjectSample {
  project: string;
  branch?: string;
}
declare class ProjectDetector {
  private readonly defaultCwd;
  private readonly locations;
  private readonly branches;
  constructor(cwd?: string);
  project(cwd?: string): string;
  branch(cwd?: string): string | undefined;
  detect(cwd?: string): ProjectSample;
  private locate;
  private trimCache;
}
//#endregion
//#region src/collector/types.d.ts
interface CollectorOptions {
  heartbeat: HeartbeatEngine;
  stats: StatsTracker;
  project: ProjectDetector;
  logger?: EngineLogger;
}
//#endregion
//#region src/collector/index.d.ts
declare class SessionEventCollector {
  private readonly options;
  private readonly promptLengths;
  private readonly pendingPromptChars;
  private readonly stepTimings;
  constructor(options: CollectorOptions);
  private trimSessions;
  attach(ctx: Context): void;
  private recordToolCall;
  private handle;
  private dispatch;
}
//#endregion
//#region src/heartbeat/compress.d.ts
declare function mergeAdjacentEntries(earlier: PendingHeartbeatEntry, later: PendingHeartbeatEntry): PendingHeartbeatEntry;
interface CompressResult {
  queue: PendingHeartbeatEntry[];
  merged: number;
}
declare function compressPendingQueue(queue: readonly PendingHeartbeatEntry[], limit: number): CompressResult;
//#endregion
//#region src/runtime-config.d.ts
type WebConfigPatch = Partial<Pick<Config, 'enabled' | 'reportInterval' | 'reportEnabled' | 'includeTokens' | 'includePrompts' | 'debug' | 'tableBorders' | 'digitGrouping'>>;
type StoredSettings = StoredConfig['settings'];
declare class RuntimeConfig {
  private readonly configManager;
  private current;
  private readonly listeners;
  private writeChain;
  private readonly updatedKeys;
  constructor(initial: Config, configManager: ConfigManager);
  get(): Config;
  update(patch: WebConfigPatch): Promise<Config>;
  mergeStored(settings: StoredSettings | undefined): Promise<void>;
  onChange(listener: (config: Config) => void): () => void;
  private persist;
  private notify;
}
//#endregion
//#region src/tools/index.d.ts
interface WakatimeToolsOptions {
  auth: AuthManager;
  runtimeConfig: RuntimeConfig;
  resolveStats: () => StatsView;
  refresh?: () => Promise<boolean>;
  transmission?: () => TransmissionStatus;
  dataReadOnly?: () => boolean;
}
declare class WakatimeTools {
  private readonly options;
  constructor(options: WakatimeToolsOptions);
  register(ctx: Context): void;
  private handleConfig;
  private describeConfig;
  private setConfig;
  private setCredential;
}
//#endregion
//#region src/translation/index.d.ts
declare function translate(key: string, locale?: string): string;
declare function setLanguage(locale: string): string;
declare function getLanguage(): string;
//#endregion
//#region src/index.d.ts
declare const name = "wakatime";
declare const inject: string[];
declare function apply(ctx: Context, config: Config): void;
//#endregion
export { AuthManagerImpl, CloudSync, Config, ConfigManagerImpl, FetchHttpClient, HeartbeatEngineImpl, type LegacySource, LocalStore, ProjectDetector, RuntimeConfig, SessionEventCollector, StatsTracker, type StatsView, type StoreFile, WakaTimeError, WakatimeTools, apply, compressPendingQueue, detectCredentialType, detectSlotCredential, emptyStore, emptyTotals, getLanguage, inject, maskCredential, mergeAdjacentEntries, name, normalizePendingState, normalizeStore, normalizeTotals, pickUsername, probeSameAccount, resolveStatsView, setLanguage, translate };