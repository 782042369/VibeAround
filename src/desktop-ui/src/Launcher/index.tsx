import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  CheckCircle2,
  CreditCard,
  Gift,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  RefreshCw,
  X,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  codexDownloadAndInstallDesktop,
  codexExportDiagnostics,
  codexGetInstallStatus,
  codexGetOverview,
  codexGetQuickLaunchSettings,
  codexQuickLaunchDesktop,
  codexSmartLaunchDesktop,
  codexOpenConfigDir,
  codexStopDesktop,
  formatError,
  relayGetSession,
  relayGetStatus,
  relayLogout,
  type CodexInstallProgress,
  type CodexOverview,
  type QuickLaunchSettings,
  type RelaySessionSnapshot,
  type RelaySiteStatus,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";
import relayLogoUrl from "../../../../Logo.png";

import { AuthDialog } from "./AuthDialog";
import { CodexManagerDialog } from "./CodexManagerDialog";
import { ConfigDoctorDialog } from "./ConfigDoctorDialog";
import { HomeView } from "./HomeView";
import { LocalizationDialog } from "./LocalizationDialog";
import { McpSkillsDialog } from "./McpSkillsDialog";
import { OneClickOptimizeDialog } from "./OneClickOptimizeDialog";
import { QuickLaunchDialog } from "./QuickLaunchDialog";
import { RouteSpeedDialog } from "./RouteSpeedDialog";
import { SessionRecoveryDialog } from "./SessionRecoveryDialog";
import { StorageCleanupDialog } from "./StorageCleanupDialog";
import { TokenConfigDialog } from "./TokenConfigDialog";
import { ToolboxView } from "./ToolboxView";
import { TopupDialog } from "./TopupDialog";

type NavTab = "home" | "toolbox";

interface ToastMessage {
  kind: "success" | "error" | "info";
  text: string;
}

export function Launcher({
  onOpenCliOnboarding,
}: {
  onOpenCliOnboarding: () => void;
}) {
  const isMacTitlebar =
    typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [siteStatus, setSiteStatus] = useState<RelaySiteStatus | null>(null);
  const [session, setSession] = useState<RelaySessionSnapshot | null>(null);
  const [overview, setOverview] = useState<CodexOverview | null>(null);

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingBalance, setRefreshingBalance] = useState(false);
  const [installingDesktop, setInstallingDesktop] = useState(false);
  const [installProgress, setInstallProgress] =
    useState<CodexInstallProgress | null>(null);
  const [launchingCodex, setLaunchingCodex] = useState(false);
  const [stoppingCodex, setStoppingCodex] = useState(false);
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Dialog states
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<"login" | "register">(
    "login",
  );
  const [tokenConfigOpen, setTokenConfigOpen] = useState(false);
  const [autoRunOneClick, setAutoRunOneClick] = useState(false);
  const [pendingOneClickAfterLogin, setPendingOneClickAfterLogin] = useState(false);
  const [oneClickOptimizeOpen, setOneClickOptimizeOpen] = useState(false);
  const [localizationOpen, setLocalizationOpen] = useState(false);
  const [sessionRecoveryOpen, setSessionRecoveryOpen] = useState(false);
  const [routeSpeedOpen, setRouteSpeedOpen] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupInitialTab, setTopupInitialTab] = useState<"pay" | "redeem">("pay");
  const [codexManagerOpen, setCodexManagerOpen] = useState(false);
  const [quickLaunchOpen, setQuickLaunchOpen] = useState(false);
  const [storageCleanupOpen, setStorageCleanupOpen] = useState(false);
  const [configDoctorOpen, setConfigDoctorOpen] = useState(false);
  const [mcpSkillsOpen, setMcpSkillsOpen] = useState(false);
  const [quickLaunchSettings, setQuickLaunchSettings] =
    useState<QuickLaunchSettings | null>(null);
  const autoLaunchTriggeredRef = useRef(false);

  const showToast = useCallback(
    (kind: ToastMessage["kind"], text: string) => {
      setToast({ kind, text });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshOverview = useCallback(async () => {
    try {
      const next = await codexGetOverview();
      setOverview(next);
    } catch (err) {
      console.warn("failed to refresh codex overview:", err);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    setRefreshingBalance(true);
    try {
      const next = await relayGetSession(true);
      setSession(next);
    } catch (err) {
      showToast("error", formatError(err));
    } finally {
      setRefreshingBalance(false);
    }
  }, [showToast]);

  const refreshAll = useCallback(async () => {
    setRefreshingAll(true);
    try {
      const [statusRes, sessionRes, overviewRes, installRes, qlRes] =
        await Promise.allSettled([
          relayGetStatus(),
          relayGetSession(true),
          codexGetOverview(),
          codexGetInstallStatus(),
          codexGetQuickLaunchSettings(),
        ]);
      if (statusRes.status === "fulfilled") setSiteStatus(statusRes.value);
      if (sessionRes.status === "fulfilled") setSession(sessionRes.value);
      if (overviewRes.status === "fulfilled") setOverview(overviewRes.value);
      if (qlRes.status === "fulfilled") setQuickLaunchSettings(qlRes.value);
      if (installRes.status === "fulfilled") {
        setInstallingDesktop(installRes.value.downloading);
        if (installRes.value.downloading) {
          setInstallProgress({
            stage: installRes.value.stage,
            percent: installRes.value.percent,
            downloadedBytes: installRes.value.downloadedBytes,
            totalBytes: installRes.value.totalBytes,
            message: installRes.value.message,
            filePath: installRes.value.filePath,
          });
        }
      }

      // Codey-style auto-launch on startup when enabled by user.
      if (
        !autoLaunchTriggeredRef.current &&
        qlRes.status === "fulfilled" &&
        qlRes.value.autoLaunchOnOpen &&
        overviewRes.status === "fulfilled" &&
        overviewRes.value.desktopInstalled &&
        !overviewRes.value.desktopRunning
      ) {
        autoLaunchTriggeredRef.current = true;
        void codexQuickLaunchDesktop()
          .then((rep) => {
            showToast(
              "success",
              `已自动快速启动 Codex（耗时 ${rep.elapsedMs}ms）`,
            );
            window.setTimeout(() => void refreshOverview(), 1200);
          })
          .catch((err) => {
            showToast("error", formatError(err));
          });
      }
    } finally {
      setRefreshingAll(false);
    }
  }, [refreshOverview, showToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<CodexInstallProgress>("codex-install-progress", (event) => {
      setInstallProgress(event.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleOpenTopup = (tab: "pay" | "redeem" = "pay") => {
    setTopupInitialTab(tab);
    setTopupOpen(true);
  };

  const handleOpenAuth = (mode: "login" | "register") => {
    setAuthInitialMode(mode);
    setAuthOpen(true);
  };

  const handleLogout = async () => {
    try {
      await relayLogout();
      setSession((prev) =>
        prev
          ? { ...prev, loggedIn: false, user: null }
          : null,
      );
      showToast("info", "已退出中转站账号");
    } catch (err) {
      showToast("error", formatError(err));
    }
  };

  const handleInstallDesktop = async (forceRedownload = false) => {
    if (installingDesktop) {
      setCodexManagerOpen(true);
      showToast("info", "安装包正在下载或安装中，请稍候...");
      return;
    }
    setInstallingDesktop(true);
    setInstallProgress({
      stage: "connecting",
      percent: 2,
      downloadedBytes: 0,
      totalBytes: null,
      message: overview?.cachedInstallerName
        ? `正在校验本地缓存 ${overview.cachedInstallerName}...`
        : "正在连接 Codex App Manager 国内镜像源...",
      filePath: null,
    });
    try {
      const message = await codexDownloadAndInstallDesktop(forceRedownload);
      showToast("success", message);
      await refreshOverview();
    } catch (err) {
      const msg = formatError(err);
      showToast("error", msg);
    } finally {
      setInstallingDesktop(false);
    }
  };

  const handleLaunchCodex = async () => {
    setLaunchingCodex(true);
    try {
      const rep = await codexSmartLaunchDesktop();
      const badges: string[] = [];
      if (rep.autoConfigured) badges.push("中转/令牌/模型已同步");
      if (rep.autoLocalized) badges.push("中文汉化");
      if (rep.fixedIssuesCount > 0) badges.push(`修复 ${rep.fixedIssuesCount} 项`);
      const savedBytes = rep.bytesFreed + rep.sqliteSavedBytes;
      if (savedBytes >= 1024 * 100) {
        badges.push(`清理 ${(savedBytes / (1024 * 1024)).toFixed(1)}MB`);
      }
      const summary = badges.length > 0 ? `（已完成：${badges.join(" · ")}）` : "（已自动执行全部优化）";
      showToast("success", `已启动 Codex${summary}`);
      window.setTimeout(() => void refreshOverview(), 1200);
    } catch (err) {
      showToast("error", formatError(err));
    } finally {
      setLaunchingCodex(false);
    }
  };

  const handleStopCodex = async () => {
    setStoppingCodex(true);
    try {
      const msg = await codexStopDesktop();
      showToast("info", msg);
      window.setTimeout(() => void refreshOverview(), 600);
    } catch (err) {
      showToast("error", formatError(err));
    } finally {
      setStoppingCodex(false);
    }
  };

  const handleRestartCodex = async () => {
    setStoppingCodex(true);
    try {
      const rep = await codexQuickLaunchDesktop(true);
      showToast("success", `已干净重启 Codex（${rep.elapsedMs}ms）`);
      window.setTimeout(() => void refreshOverview(), 1200);
    } catch (err) {
      showToast("error", formatError(err));
    } finally {
      setStoppingCodex(false);
    }
  };

  const handleOpenConfigDir = async () => {
    try {
      const dir = await codexOpenConfigDir();
      showToast("info", `已打开配置目录：${dir}`);
    } catch (err) {
      showToast("error", formatError(err));
    }
  };

  const handleExportDiagnostics = async () => {
    setExportingDiagnostics(true);
    try {
      const res = await codexExportDiagnostics();
      showToast("success", `诊断报告已脱敏导出：${res.filePath}`);
    } catch (err) {
      showToast("error", formatError(err));
    } finally {
      setExportingDiagnostics(false);
    }
  };

  const user = session?.loggedIn ? session.user : null;
  const hiddenThreads = overview?.sessions.hiddenThreads ?? 0;

  return (
    <div className="flex h-full flex-col bg-[#f5f7fa] text-[#0f172a] select-none">
      {/* Top Window Chrome */}
      <header
        className={cn(
          "relative flex h-11 shrink-0 items-center justify-between border-b border-[#e8ecf2] bg-white/90 pr-3.5 backdrop-blur-md",
          isMacTitlebar ? "pl-[82px]" : "pl-4",
        )}
      >
        <div
          data-tauri-drag-region
          aria-hidden="true"
          className="absolute inset-0 z-0"
        />

        <div className="relative z-10 flex items-center gap-2">
          <img
            src={relayLogoUrl}
            alt="知行Ai"
            className="h-5 w-5 rounded-md ring-1 ring-black/8 object-cover"
            draggable={false}
          />
          <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">
            知行Ai
          </span>
          <span className="font-mono text-[10.5px] text-[#94a3b8]">
            v{__APP_VERSION_LABEL__}
          </span>
        </div>

        {/* Right Utility Actions (keep header clean; balance lives in sidebar account dock & Home overview) */}
        <div className="relative z-10 flex items-center gap-1.5">
          {!user && (
            <button
              type="button"
              onClick={() => handleOpenAuth("login")}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#111827] px-3 text-[11.5px] font-medium text-white transition-all hover:bg-[#1f2937] active:scale-[0.98]"
            >
              <LogIn className="h-3 w-3" />
              登录 / 注册
            </button>
          )}

          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={refreshingAll}
            title="刷新状态与余额"
            className="grid h-7 w-7 place-items-center rounded-md text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshingAll && "animate-spin")}
            />
          </button>
        </div>
      </header>

      {/* Main Workspace: Left Sidebar + Right Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Navigation Sidebar (Home + Toolbox ONLY) */}
        <aside className="flex w-[184px] shrink-0 flex-col justify-between border-r border-[#e8ecf2] bg-[#fbfcfe] px-2.5 py-3.5">
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab("home")}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-all duration-150",
                activeTab === "home"
                  ? "bg-white font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-[#e2e8f0]/90"
                  : "font-medium text-[#64748b] hover:bg-[#f1f5f9]/80 hover:text-[#0f172a]",
              )}
            >
              <Home
                className={cn(
                  "h-4 w-4",
                  activeTab === "home" ? "text-[#2563eb]" : "text-[#94a3b8]",
                )}
              />
              <span>首页</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("toolbox")}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-all duration-150",
                activeTab === "toolbox"
                  ? "bg-white font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-[#e2e8f0]/90"
                  : "font-medium text-[#64748b] hover:bg-[#f1f5f9]/80 hover:text-[#0f172a]",
              )}
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid
                  className={cn(
                    "h-4 w-4",
                    activeTab === "toolbox" ? "text-[#2563eb]" : "text-[#94a3b8]",
                  )}
                />
                <span>工具箱</span>
              </span>
              {hiddenThreads > 0 && (
                <span className="rounded-full bg-[#fef3c7] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#b45309]">
                  {hiddenThreads}
                </span>
              )}
            </button>
          </nav>

          {/* Bottom Sidebar Account Card */}
          <div className="border-t border-[#eef2f6] pt-2.5">
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#f1f5f9]"
                  >
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#111827] text-[12px] font-semibold text-white">
                      {(user.displayName || user.username || "U")
                        .slice(0, 1)
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">
                        {user.displayName}
                      </div>
                      <div className="truncate font-mono text-[11px] font-medium tabular-nums text-[#2563eb]">
                        {user.balanceFormatted}
                      </div>
                    </div>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" className="w-48">
                  <DropdownMenuItem onClick={() => void refreshBalance()}>
                    <RefreshCw className="mr-2 h-3.5 w-3.5" />
                    刷新账户余额
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleOpenTopup("redeem")}>
                    <Gift className="mr-2 h-3.5 w-3.5" />
                    兑换激活码
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleOpenTopup("pay")}>
                    <CreditCard className="mr-2 h-3.5 w-3.5" />
                    在线充值支付
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => void handleLogout()}
                    className="text-[#dc2626] focus:text-[#dc2626]"
                  >
                    <LogOut className="mr-2 h-3.5 w-3.5" />
                    退出登录
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenAuth("login")}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#f1f5f9]"
              >
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#eef2f6] text-[#475569]">
                  <LogIn className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-[#0f172a]">
                    登录账号
                  </div>
                  <div className="text-[10.5px] text-[#94a3b8]">
                    同步余额与令牌
                  </div>
                </div>
              </button>
            )}
          </div>
        </aside>

        {/* Scrollable Content Pane */}
        <main className="relative min-h-0 flex-1 overflow-y-auto">
          {toast && (
            <div className="sticky top-3 z-30 mx-auto max-w-[680px] px-6">
              <div
                className={cn(
                  "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[12.5px] shadow-md backdrop-blur-xs",
                  toast.kind === "success"
                    ? "border-[#bbf7d0] bg-[#f0fdf4]/95 text-[#166534]"
                    : toast.kind === "error"
                      ? "border-[#fecaca] bg-[#fef2f2]/95 text-[#b91c1c]"
                      : "border-[#dbeafe] bg-[#eff6ff]/95 text-[#1e40af]",
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  {toast.kind === "success" && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16a34a]" />
                  )}
                  <span className="truncate">{toast.text}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="shrink-0 opacity-70 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeTab === "home" ? (
            <HomeView
              siteStatus={siteStatus}
              session={session}
              overview={overview}
              refreshingBalance={refreshingBalance}
              installingDesktop={installingDesktop}
              installProgress={installProgress}
              launchingCodex={launchingCodex}
              stoppingCodex={stoppingCodex}
              onOpenAuth={handleOpenAuth}
              onRefreshBalance={() => void refreshBalance()}
              onOpenTopup={handleOpenTopup}
              onInstallDesktop={() => setCodexManagerOpen(true)}
              onLaunchCodex={() => void handleLaunchCodex()}
              onStopCodex={() => void handleStopCodex()}
              onOpenTokenConfig={() => {
                setAutoRunOneClick(false);
                setTokenConfigOpen(true);
              }}
              onOpenLocalization={() => setLocalizationOpen(true)}
              onOpenOneClickOptimize={() => setOneClickOptimizeOpen(true)}
              onSwitchToToolbox={() => setActiveTab("toolbox")}
            />
          ) : (
            <ToolboxView
              session={session}
              overview={overview}
              installingDesktop={installingDesktop}
              installProgress={installProgress}
              exportingDiagnostics={exportingDiagnostics}
              launchingCodex={launchingCodex}
              stoppingCodex={stoppingCodex}
              onOpenAuth={handleOpenAuth}
              onOpenTokenConfig={() => {
                setAutoRunOneClick(false);
                setTokenConfigOpen(true);
              }}
              onOpenOneClickOptimize={() => setOneClickOptimizeOpen(true)}
              onInstallDesktop={() => setCodexManagerOpen(true)}
              onOpenLocalization={() => setLocalizationOpen(true)}
              onOpenSessionRecovery={() => setSessionRecoveryOpen(true)}
              onOpenTopup={() => handleOpenTopup("pay")}
              onOpenRouteSpeed={() => setRouteSpeedOpen(true)}
              onOpenConfigDir={() => void handleOpenConfigDir()}
              onExportDiagnostics={() => void handleExportDiagnostics()}
              onOpenCliOnboarding={onOpenCliOnboarding}
              onLaunchCodex={() => void handleLaunchCodex()}
              onRestartCodex={() => void handleRestartCodex()}
              onStopCodex={() => void handleStopCodex()}
              onOpenQuickLaunch={() => setQuickLaunchOpen(true)}
              onOpenStorageCleanup={() => setStorageCleanupOpen(true)}
              onOpenConfigDoctor={() => setConfigDoctorOpen(true)}
              onOpenMcpSkills={() => setMcpSkillsOpen(true)}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <AuthDialog
        open={authOpen}
        initialMode={authInitialMode}
        siteStatus={siteStatus}
        onOpenChange={(nextOpen) => {
          setAuthOpen(nextOpen);
          if (!nextOpen) {
            setPendingOneClickAfterLogin(false);
          }
        }}
        onSuccess={(nextSession) => {
          setSession(nextSession);
          showToast(
            "success",
            `欢迎回来，${nextSession.user?.displayName || "用户"}！当前余额 ${nextSession.user?.balanceFormatted || "$0.00"}`,
          );
          if (pendingOneClickAfterLogin) {
            setPendingOneClickAfterLogin(false);
            setAutoRunOneClick(true);
            setTokenConfigOpen(true);
          }
        }}
      />

      <TokenConfigDialog
        open={tokenConfigOpen}
        autoRunOneClick={autoRunOneClick}
        session={session}
        routes={siteStatus?.routes ?? []}
        currentProvider={overview?.activeProvider ?? "WBZ"}
        currentBaseUrl={overview?.activeBaseUrl ?? null}
        currentModel={overview?.activeModel ?? null}
        onOpenChange={(nextOpen) => {
          setTokenConfigOpen(nextOpen);
          if (!nextOpen) setAutoRunOneClick(false);
        }}
        onApplied={() => {
          void refreshOverview();
        }}
        onModelSaved={() => {
          void refreshOverview();
        }}
        onRequestLoginForOneClick={() => {
          setPendingOneClickAfterLogin(true);
          handleOpenAuth("login");
        }}
        onLaunchCodex={() => void handleLaunchCodex()}
      />

      <OneClickOptimizeDialog
        open={oneClickOptimizeOpen}
        onOpenChange={setOneClickOptimizeOpen}
        onCompleted={() => {
          void refreshOverview();
        }}
      />

      <LocalizationDialog
        open={localizationOpen}
        status={overview?.localization ?? null}
        desktopInstalled={overview?.desktopInstalled ?? false}
        onOpenChange={setLocalizationOpen}
        onCompleted={() => void refreshOverview()}
      />

      <SessionRecoveryDialog
        open={sessionRecoveryOpen}
        initialScan={overview?.sessions ?? null}
        desktopInstalled={overview?.desktopInstalled ?? false}
        onOpenChange={setSessionRecoveryOpen}
        onCompleted={() => void refreshOverview()}
      />

      <RouteSpeedDialog
        open={routeSpeedOpen}
        onOpenChange={setRouteSpeedOpen}
        onSelectRouteForSync={() => setTokenConfigOpen(true)}
      />

      <TopupDialog
        open={topupOpen}
        initialTab={topupInitialTab}
        session={session}
        onOpenChange={setTopupOpen}
        onSessionUpdated={(next) => setSession(next)}
        onRequestLogin={() => handleOpenAuth("login")}
      />

      <CodexManagerDialog
        open={codexManagerOpen}
        installingDesktop={installingDesktop}
        installProgress={installProgress}
        onOpenChange={setCodexManagerOpen}
        onStartInstallOrUpdate={handleInstallDesktop}
        onRefreshOverview={refreshOverview}
      />

      <QuickLaunchDialog
        open={quickLaunchOpen}
        initialSettings={quickLaunchSettings}
        desktopInstalled={overview?.desktopInstalled ?? false}
        onOpenChange={setQuickLaunchOpen}
        onSettingsSaved={(saved) => {
          setQuickLaunchSettings(saved);
          showToast("success", "快速启动策略已保存");
        }}
        onLaunched={(rep) => {
          showToast("success", `已快速启动 Codex（耗时 ${rep.elapsedMs}ms）`);
          window.setTimeout(() => void refreshOverview(), 1200);
        }}
      />

      <StorageCleanupDialog
        open={storageCleanupOpen}
        onOpenChange={setStorageCleanupOpen}
      />

      <ConfigDoctorDialog
        open={configDoctorOpen}
        onOpenChange={setConfigDoctorOpen}
        onFixed={() => {
          void refreshOverview();
          showToast("success", "配置体检修复完成");
        }}
        onOpenTokenConfig={() => setTokenConfigOpen(true)}
      />

      <McpSkillsDialog
        open={mcpSkillsOpen}
        onOpenChange={setMcpSkillsOpen}
      />
    </div>
  );
}
