import { invoke } from "@tauri-apps/api/core";

export interface RelayRouteInfo {
  id: number;
  route: string;
  description: string;
  url: string;
  color: string;
}

export interface RelayAnnouncement {
  id: number;
  content: string;
  publishDate: string;
  type: string;
}

export interface RelaySiteStatus {
  baseUrl: string;
  systemName: string;
  registerEnabled: boolean;
  passwordLoginEnabled: boolean;
  passwordRegisterEnabled: boolean;
  emailVerification: boolean;
  turnstileCheck: boolean;
  quotaPerUnit: number;
  quotaDisplayType: string;
  displayInCurrency: boolean;
  customCurrencySymbol: string;
  routes: RelayRouteInfo[];
  announcements: RelayAnnouncement[];
}

export interface RelayUserProfile {
  id: number;
  username: string;
  displayName: string;
  email: string;
  group: string;
  role: number;
  status: number;
  quota: number;
  usedQuota: number;
  requestCount: number;
  affCode: string;
  balanceUsd: number;
  usedUsd: number;
  balanceFormatted: string;
  usedFormatted: string;
}

export interface RelaySessionSnapshot {
  loggedIn: boolean;
  baseUrl: string;
  authMode: string;
  user: RelayUserProfile | null;
  quotaPerUnit: number;
  quotaDisplayType: string;
  updatedAt: string;
}

export interface RelayTokenInfo {
  id: number;
  name: string;
  key: string;
  maskedKey: string;
  status: number;
  remainQuota: number;
  usedQuota: number;
  unlimitedQuota: boolean;
  group: string;
  expiredTime: number;
}

export interface RelayRouteLatency {
  route: string;
  description: string;
  url: string;
  ok: boolean;
  latencyMs: number | null;
  error: string | null;
}

export interface CodexProviderGroup {
  provider: string;
  count: number;
  isActive: boolean;
  sampleTitles: string[];
}

export interface CodexSessionScanResult {
  activeProvider: string;
  totalThreads: number;
  visibleThreads: number;
  hiddenThreads: number;
  jsonlCount: number;
  dbPaths: string[];
  providers: CodexProviderGroup[];
  codexRunning: boolean;
}

export interface CodexLocalizationStatus {
  enabled: boolean;
  localeOverride: string | null;
  asarPath: string | null;
  asarPatched: boolean;
  backupExists: boolean;
  canPatchAsar: boolean;
}

export interface RelayLoginOutcome {
  require2fa: boolean;
  message: string | null;
  session: RelaySessionSnapshot | null;
}

export interface CodexInstallStatus {
  downloading: boolean;
  stage: string;
  percent: number;
  downloadedBytes: number;
  totalBytes: number | null;
  message: string;
  filePath: string | null;
  cachedInstallerPath: string | null;
  cachedInstallerName: string | null;
}

export interface CodexReleaseInfo {
  mirrorBaseUrl: string;
  installed: boolean;
  installedPath: string | null;
  installedVersion: string | null;
  installedBuild: number | null;
  latestVersion: string | null;
  latestBuild: number | null;
  pubDate: string | null;
  downloadUrl: string | null;
  contentLength: number | null;
  sha256: string | null;
  updateAvailable: boolean;
  status: "not_installed" | "update_available" | "up_to_date" | "check_failed" | string;
  cachedInstallerPath: string | null;
  cachedInstallerName: string | null;
  error: string | null;
}

export interface CodexOverview {
  desktopInstalled: boolean;
  desktopPath: string | null;
  desktopVersion: string | null;
  desktopBuild: number | null;
  desktopRunning: boolean;
  desktopDownloadUrl: string | null;
  cachedInstallerPath: string | null;
  cachedInstallerName: string | null;
  cliInstalled: boolean;
  cliVersion: string | null;
  cliPath: string | null;
  codexHome: string;
  activeProvider: string;
  activeBaseUrl: string | null;
  activeModel: string | null;
  hasApiKey: boolean;
  remoteCompactionEnabled: boolean;
  requestCompressionEnabled: boolean;
  localization: CodexLocalizationStatus;
  sessions: CodexSessionScanResult;
}

export interface CodexInstallProgress {
  stage: string;
  percent: number;
  downloadedBytes: number;
  totalBytes: number | null;
  message: string;
  filePath: string | null;
}

export interface ApplyRelayConfigResult {
  providerName: string;
  baseUrl: string;
  configPath: string;
  backupPath: string | null;
  hiddenThreads: number;
  recoveredThreads: number;
  remoteCompactionEnabled: boolean;
  requestCompressionEnabled: boolean;
  cleanedAuthConflict: boolean;
  backedUpAuthJson: boolean;
  configuredModel: string | null;
  verified: boolean;
  verifyWarning: string | null;
  restartedCodex: boolean;
  codexInstalled: boolean;
  codexRunning: boolean;
}

export interface OneClickSetupResult {
  tokenName: string;
  tokenGroup: string;
  createdNewToken: boolean;
  providerName: string;
  baseUrl: string;
  model: string;
  verified: boolean;
  verifyWarning: string | null;
  cleanedAuthConflict: boolean;
  backedUpAuthJson: boolean;
  recoveredThreads: number;
  restartedCodex: boolean;
  codexInstalled: boolean;
  codexRunning: boolean;
  steps: string[];
}

export interface OneClickOptimizeResult {
  fixedIssuesCount: number;
  filesRemoved: number;
  bytesFreed: number;
  sqliteSavedBytes: number;
  backedUpAuthJson: boolean;
  launchOptimized: boolean;
  steps: string[];
}

export interface SmartLaunchReport {
  elapsedMs: number;
  autoConfigured: boolean;
  autoLocalized: boolean;
  fixedIssuesCount: number;
  bytesFreed: number;
  sqliteSavedBytes: number;
  steps: string[];
}

export interface LocalizationActionResult {
  enabled: boolean;
  asarPatched: boolean;
  needsRestart: boolean;
  steps: string[];
  warning: string | null;
}

export interface RecoverSessionsResult {
  targetProvider: string;
  sqliteFilesUpdated: number;
  sqliteRowsUpdated: number;
  jsonlFilesUpdated: number;
  backupDir: string;
  previousProviders: string[];
  warning: string | null;
}

export interface RelayPayMethod {
  name: string;
  type: string;
  color: string;
  minTopup: number | null;
}

export interface RelayTopupInfo {
  enableOnlineTopup: boolean;
  enableStripeTopup: boolean;
  enableRedemption: boolean;
  payMethods: RelayPayMethod[];
  minTopup: number;
  stripeMinTopup: number;
  amountOptions: number[];
  topupLink: string;
}

export interface RelayPayStartResult {
  mode: "qrcode" | "redirect" | string;
  checkoutUrl: string | null;
  qrCodeUrl: string | null;
  tradeNo: string | null;
  paymentMethod: string;
  amount: number;
  money: string | null;
}

export interface RelayRedeemResult {
  addedQuota: number;
  addedFormatted: string;
  session: RelaySessionSnapshot;
}

export interface QuickLaunchSettings {
  autoLaunchOnOpen: boolean;
  litePetMode: boolean;
  disableTraceDiskWrite: boolean;
  cleanStaleTempOnLaunch: boolean;
  disableGpuRendering: boolean;
  relaunchIfRunning: boolean;
}

export interface QuickLaunchReport {
  appPath: string;
  elapsedMs: number;
  cleanedFiles: number;
  cleanedBytes: number;
  steps: string[];
}

export interface StorageCategoryInfo {
  id: string;
  label: string;
  description: string;
  bytes: number;
  fileCount: number;
}

export interface CodexStorageScan {
  totalCodexBytes: number;
  cleanableBytes: number;
  sqliteTotalBytes: number;
  categories: StorageCategoryInfo[];
}

export interface CleanStorageResult {
  filesRemoved: number;
  bytesFreed: number;
  sqliteSavedBytes: number;
  steps: string[];
}

export interface RelayModelItem {
  id: string;
  ownedBy: string;
}

export interface CodexModelPreferences {
  activeProvider: string;
  activeBaseUrl: string | null;
  currentModel: string | null;
  currentReasoningEffort: string | null;
  currentVerbosity: string | null;
  models: RelayModelItem[];
  fetchError: string | null;
}

export interface DoctorCheckItem {
  id: string;
  title: string;
  status: "ok" | "warning" | "error" | string;
  summary: string;
  detail: string;
  fixable: boolean;
  fixLabel: string | null;
}

export interface ConfigDoctorReport {
  activeProvider: string;
  configPath: string;
  okCount: number;
  warningCount: number;
  errorCount: number;
  fixableCount: number;
  checks: DoctorCheckItem[];
}

export interface ConfigFixResult {
  fixedIds: string[];
  steps: string[];
  backupPath: string | null;
  report: ConfigDoctorReport;
}

export interface McpServerItem {
  name: string;
  transport: "stdio" | "http" | string;
  enabled: boolean;
  command: string | null;
  args: string[];
  url: string | null;
  cwd: string | null;
  envKeys: string[];
  startupTimeoutSec: number | null;
  toolTimeoutSec: number | null;
}

export interface LocalSkillItem {
  id: string;
  name: string;
  description: string;
  source: "codex" | "agents" | string;
  dirPath: string;
  skillMdPath: string;
  enabled: boolean;
  isSystem: boolean;
}

export interface McpAndSkillsSnapshot {
  mcpServers: McpServerItem[];
  skills: LocalSkillItem[];
  configPath: string;
}

export interface DiagnosticsExportResult {
  filePath: string;
}

export function relayGetStatus(baseUrl?: string): Promise<RelaySiteStatus> {
  return invoke<RelaySiteStatus>("relay_get_status", { baseUrl: baseUrl ?? null });
}

export function relaySendVerificationCode(email: string, baseUrl?: string): Promise<string> {
  return invoke<string>("relay_send_verification_code", {
    baseUrl: baseUrl ?? null,
    email,
  });
}

export function relayLogin(params: {
  baseUrl?: string;
  username: string;
  password: string;
}): Promise<RelayLoginOutcome> {
  return invoke<RelayLoginOutcome>("relay_login", { request: params });
}

export function relayVerify2fa(code: string): Promise<RelaySessionSnapshot> {
  return invoke<RelaySessionSnapshot>("relay_verify_2fa", {
    request: { code },
  });
}

export function relayLoginWithToken(params: {
  baseUrl?: string;
  userId: number;
  accessToken: string;
}): Promise<RelaySessionSnapshot> {
  return invoke<RelaySessionSnapshot>("relay_login_with_token", { request: params });
}

export function relayRegister(params: {
  baseUrl?: string;
  username: string;
  password: string;
  email: string;
  verificationCode: string;
  affCode?: string;
}): Promise<RelayLoginOutcome> {
  return invoke<RelayLoginOutcome>("relay_register", { request: params });
}

export function relayGetSession(refresh = true): Promise<RelaySessionSnapshot> {
  return invoke<RelaySessionSnapshot>("relay_get_session", { refresh });
}

export function relayLogout(): Promise<void> {
  return invoke<void>("relay_logout");
}

export function relayListTokens(): Promise<RelayTokenInfo[]> {
  return invoke<RelayTokenInfo[]>("relay_list_tokens");
}

export function relayCreateToken(params: {
  name: string;
  group?: string;
}): Promise<RelayTokenInfo[]> {
  return invoke<RelayTokenInfo[]>("relay_create_token", { request: params });
}

export function relayRevealTokenKey(
  tokenId: number,
  fallbackKey?: string,
): Promise<string> {
  return invoke<string>("relay_reveal_token_key", {
    tokenId,
    fallbackKey: fallbackKey ?? null,
  });
}

export function relayGetTopupInfo(): Promise<RelayTopupInfo> {
  return invoke<RelayTopupInfo>("relay_get_topup_info");
}

export function relayCalcTopupAmount(
  amount: number,
  paymentMethod?: string,
): Promise<string> {
  return invoke<string>("relay_calc_topup_amount", {
    amount,
    paymentMethod: paymentMethod ?? null,
  });
}

export function relayStartOnlinePay(params: {
  amount: number;
  paymentMethod: string;
}): Promise<RelayPayStartResult> {
  return invoke<RelayPayStartResult>("relay_start_online_pay", {
    request: params,
  });
}

export function relayRedeemCode(key: string): Promise<RelayRedeemResult> {
  return invoke<RelayRedeemResult>("relay_redeem_code", { key });
}

export function relayCheckRoutes(baseUrl?: string): Promise<RelayRouteLatency[]> {
  return invoke<RelayRouteLatency[]>("relay_check_routes", {
    baseUrl: baseUrl ?? null,
  });
}

export function codexGetOverview(): Promise<CodexOverview> {
  return invoke<CodexOverview>("codex_get_overview");
}

export function codexGetInstallStatus(): Promise<CodexInstallStatus> {
  return invoke<CodexInstallStatus>("codex_get_install_status");
}

export function codexCheckDesktopUpdate(): Promise<CodexReleaseInfo> {
  return invoke<CodexReleaseInfo>("codex_check_desktop_update");
}

export function codexDownloadAndInstallDesktop(
  forceRedownload = false,
): Promise<string> {
  return invoke<string>("codex_download_and_install_desktop", {
    forceRedownload,
  });
}

export function codexUninstallDesktop(): Promise<string> {
  return invoke<string>("codex_uninstall_desktop");
}

export function codexLaunchDesktop(): Promise<string> {
  return invoke<string>("codex_launch_desktop");
}

export function codexStopDesktop(): Promise<string> {
  return invoke<string>("codex_stop_desktop");
}

export function codexGetQuickLaunchSettings(): Promise<QuickLaunchSettings> {
  return invoke<QuickLaunchSettings>("codex_get_quick_launch_settings");
}

export function codexSaveQuickLaunchSettings(
  settings: QuickLaunchSettings,
): Promise<QuickLaunchSettings> {
  return invoke<QuickLaunchSettings>("codex_save_quick_launch_settings", {
    settings,
  });
}

export function codexQuickLaunchDesktop(
  overrideRelaunch?: boolean,
): Promise<QuickLaunchReport> {
  return invoke<QuickLaunchReport>("codex_quick_launch_desktop", {
    overrideRelaunch: overrideRelaunch ?? null,
  });
}

export function codexApplyRelayConfig(params: {
  tokenId?: number;
  fallbackKey?: string;
  manualApiKey?: string;
  routeUrl: string;
  providerName?: string;
  model?: string;
  reasoningEffort?: string;
  verbosity?: string;
  enableRemoteCompaction?: boolean;
  enableRequestCompression?: boolean;
  skipVerify?: boolean;
  autoRestartCodex?: boolean;
  autoRecoverSessions?: boolean;
}): Promise<ApplyRelayConfigResult> {
  return invoke<ApplyRelayConfigResult>("codex_apply_relay_config", {
    request: params,
  });
}

export function codexOneClickSetup(params?: {
  group?: string;
  model?: string;
  routeUrl?: string;
  manualApiKey?: string;
  skipVerify?: boolean;
}): Promise<OneClickSetupResult> {
  return invoke<OneClickSetupResult>("codex_one_click_setup", {
    request: params ?? {},
  });
}

export function codexOneClickOptimize(): Promise<OneClickOptimizeResult> {
  return invoke<OneClickOptimizeResult>("codex_one_click_optimize");
}

export function codexSmartLaunchDesktop(): Promise<SmartLaunchReport> {
  return invoke<SmartLaunchReport>("codex_smart_launch_desktop");
}

export function codexSetLocalization(enable: boolean): Promise<LocalizationActionResult> {
  return invoke<LocalizationActionResult>("codex_set_localization", { enable });
}

export function codexScanSessions(): Promise<CodexSessionScanResult> {
  return invoke<CodexSessionScanResult>("codex_scan_sessions");
}

export function codexRecoverSessions(params: {
  targetProvider?: string;
  syncJsonl?: boolean;
  closeCodexFirst?: boolean;
}): Promise<RecoverSessionsResult> {
  return invoke<RecoverSessionsResult>("codex_recover_sessions", {
    request: params,
  });
}

export function codexOpenConfigDir(): Promise<string> {
  return invoke<string>("codex_open_config_dir");
}

export function codexExportDiagnostics(): Promise<DiagnosticsExportResult> {
  return invoke<DiagnosticsExportResult>("codex_export_diagnostics");
}

export function codexScanStorage(): Promise<CodexStorageScan> {
  return invoke<CodexStorageScan>("codex_scan_storage");
}

export function codexCleanStorage(params: {
  cleanTemp: boolean;
  cleanLogs: boolean;
  cleanOldBackups: boolean;
  vacuumSqlite: boolean;
}): Promise<CleanStorageResult> {
  return invoke<CleanStorageResult>("codex_clean_storage", {
    request: params,
  });
}

export function codexFetchRelayModels(): Promise<CodexModelPreferences> {
  return invoke<CodexModelPreferences>("codex_fetch_relay_models");
}

export function codexSaveModelPreferences(params: {
  model: string;
  reasoningEffort?: string;
  verbosity?: string;
}): Promise<string> {
  return invoke<string>("codex_save_model_preferences", { request: params });
}

export function codexRunConfigDoctor(): Promise<ConfigDoctorReport> {
  return invoke<ConfigDoctorReport>("codex_run_config_doctor");
}

export function codexFixConfigIssues(issueIds: string[] = []): Promise<ConfigFixResult> {
  return invoke<ConfigFixResult>("codex_fix_config_issues", {
    request: { issueIds },
  });
}

export function codexListMcpAndSkills(): Promise<McpAndSkillsSnapshot> {
  return invoke<McpAndSkillsSnapshot>("codex_list_mcp_and_skills");
}

export function codexToggleMcpServer(name: string, enabled: boolean): Promise<string> {
  return invoke<string>("codex_toggle_mcp_server", { name, enabled });
}

export function codexUpsertMcpServer(params: {
  name: string;
  transport: "stdio" | "http";
  enabled?: boolean;
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  env?: Record<string, string>;
  startupTimeoutSec?: number;
  toolTimeoutSec?: number;
}): Promise<string> {
  return invoke<string>("codex_upsert_mcp_server", { request: params });
}

export function codexDeleteMcpServer(name: string): Promise<string> {
  return invoke<string>("codex_delete_mcp_server", { name });
}

export function codexToggleSkill(skillMdPath: string, enabled: boolean): Promise<string> {
  return invoke<string>("codex_toggle_skill", { skillMdPath, enabled });
}

export function codexOpenSkillDir(dirPath: string): Promise<string> {
  return invoke<string>("codex_open_skill_dir", { dirPath });
}

export function codexDeleteSkill(dirPath: string): Promise<string> {
  return invoke<string>("codex_delete_skill", { dirPath });
}

export function formatError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

export interface DesktopAppDetectionEntry {
  appName: string;
  path: string;
  source: string;
  sourceLabel: string;
}

export interface DesktopAppDetection {
  installed: boolean;
  launchCommand: string;
  entry?: DesktopAppDetectionEntry | null;
}

export interface DesktopAppDetectionFile {
  apps: Record<string, DesktopAppDetection>;
}

export function rescanDesktopAppEntries(): Promise<DesktopAppDetectionFile> {
  return invoke<DesktopAppDetectionFile>("rescan_desktop_app_entries");
}
