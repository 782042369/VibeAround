import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Download,
  Gift,
  Languages,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Wand2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { openExternalUrl } from "@/lib/api";
import { CODEX_FAQ_URL } from "@/lib/guides";
import type {
  CodexInstallProgress,
  CodexOverview,
  RelaySessionSnapshot,
  RelaySiteStatus,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";
import relayLogoUrl from "../../../../Logo.png";

export function HomeView({
  siteStatus,
  session,
  overview,
  refreshingBalance,
  installingDesktop,
  installProgress,
  launchingCodex,
  stoppingCodex,
  onOpenAuth,
  onRefreshBalance,
  onOpenTopup,
  onInstallDesktop,
  onLaunchCodex,
  onStopCodex,
  onOpenTokenConfig,
  onOpenLocalization,
  onOpenOneClickOptimize,
  onSwitchToToolbox,
}: {
  siteStatus: RelaySiteStatus | null;
  session: RelaySessionSnapshot | null;
  overview: CodexOverview | null;
  refreshingBalance: boolean;
  installingDesktop: boolean;
  installProgress: CodexInstallProgress | null;
  launchingCodex: boolean;
  stoppingCodex: boolean;
  onOpenAuth: (mode: "login" | "register") => void;
  onRefreshBalance: () => void;
  onOpenTopup: (tab?: "pay" | "redeem") => void;
  onInstallDesktop: () => void;
  onLaunchCodex: () => void;
  onStopCodex: () => void;
  onOpenTokenConfig: () => void;
  onOpenLocalization: () => void;
  onOpenOneClickOptimize: () => void;
  onSwitchToToolbox: () => void;
}) {
  const user = session?.loggedIn ? session.user : null;
  const desktopInstalled = overview?.desktopInstalled ?? false;
  const desktopRunning = overview?.desktopRunning ?? false;
  const hiddenThreads = overview?.sessions.hiddenThreads ?? 0;
  const hasApiKey = overview?.hasApiKey ?? false;
  const activeModel = overview?.activeModel || "gpt-6.3-astra";
  const hasLegacyRelayConfig =
    !hasApiKey &&
    Boolean(
      overview?.activeBaseUrl &&
        /\/\/(cdn-)?ai\.939593\.xyz/i.test(overview.activeBaseUrl),
    );

  return (
    <div className="mx-auto flex min-h-full max-w-[860px] flex-col justify-between gap-5 px-7 py-6">
      <div className="space-y-5">
        {/* Section 1: Primary Codex Launch & 1-Click Workbench */}
        <section className="relative overflow-hidden rounded-3xl bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_30px_rgba(15,23,42,0.035)] ring-1 ring-[#e5eaf2]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-gradient-to-br from-[#2563eb]/[0.07] to-[#38bdf8]/[0.03] blur-3xl"
          />

          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <img
                src={relayLogoUrl}
                alt="知行Ai"
                className="h-12 w-12 shrink-0 rounded-2xl object-cover shadow-xs ring-1 ring-black/[0.06]"
                draggable={false}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[18px] font-semibold tracking-tight text-[#0f172a]">
                    Codex Desktop
                  </h2>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                      desktopRunning
                        ? "bg-[#ecfdf5] text-[#047857]"
                        : desktopInstalled
                          ? "bg-[#f1f5f9] text-[#334155]"
                          : "bg-[#fef3c7] text-[#b45309]",
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        desktopRunning
                          ? "animate-pulse bg-[#10b981]"
                          : desktopInstalled
                            ? "bg-[#2563eb]"
                            : "bg-[#f59e0b]",
                      )}
                    />
                    {desktopRunning
                      ? "运行中"
                      : desktopInstalled
                        ? overview?.desktopVersion
                          ? `v${overview.desktopVersion}`
                          : "已安装"
                        : "未安装"}
                  </span>
                </div>
                <p className="mt-1 truncate text-[12.5px] text-[#64748b]">
                  {!desktopInstalled
                    ? "尚未检测到 Codex Desktop，点击右侧一键下载安装"
                    : hasApiKey
                      ? `默认模型 ${activeModel} · 加速线路与远程压缩已就绪`
                      : hasLegacyRelayConfig
                        ? `检测到旧中转配置，点下方「一键配置」切换至 ai.doysin.com（默认 ${activeModel}）`
                        : `已安装桌面端，点下方「一键配置」即可开始使用（默认 ${activeModel}）`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {desktopInstalled ? (
                <>
                  <Button
                    variant="outline"
                    onClick={onInstallDesktop}
                    className="h-9.5 rounded-xl border-[#e2e8f0] bg-white px-3.5 text-[12.5px] font-medium text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a] active:scale-[0.98]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#64748b]" />
                    {installingDesktop
                      ? `更新中 ${installProgress?.percent ?? 0}%`
                      : "更新"}
                  </Button>
                  <Button
                    onClick={onLaunchCodex}
                    disabled={launchingCodex}
                    title="启动前自动完成配置补齐、汉化、冲突修复与缓存提速"
                    className="h-9.5 rounded-xl bg-[#0f172a] px-5 text-[13px] font-medium text-white shadow-xs hover:bg-[#1e293b] active:scale-[0.98]"
                  >
                    {launchingCodex ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                    {launchingCodex
                      ? "优化并启动中..."
                      : desktopRunning
                        ? "优化并切回 Codex"
                        : "启动 Codex"}
                  </Button>
                  {desktopRunning && (
                    <Button
                      variant="outline"
                      onClick={onStopCodex}
                      disabled={stoppingCodex}
                      title="退出 Codex"
                      className="h-9.5 rounded-xl border-[#e2e8f0] px-3 text-[12px] text-[#64748b] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#dc2626]"
                    >
                      {stoppingCodex ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  onClick={onInstallDesktop}
                  disabled={installingDesktop}
                  className="h-9.5 rounded-xl bg-[#2563eb] px-5 text-[13px] font-medium text-white shadow-xs hover:bg-[#1d4ed8] active:scale-[0.98]"
                >
                  {installingDesktop ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {installingDesktop
                    ? `下载中 ${installProgress?.percent ?? 0}%`
                    : overview?.cachedInstallerName
                      ? "使用缓存安装 Codex"
                      : "一键安装 Codex"}
                </Button>
              )}
            </div>
          </div>

          {/* Live Download / Install Progress */}
          {installingDesktop && installProgress && (
            <div className="mt-4 rounded-2xl bg-[#f8fafc] px-4 py-3 ring-1 ring-[#e2e8f0]">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#334155]">
                  {installProgress.message}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#2563eb]">
                  {installProgress.percent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                <div
                  className="h-full rounded-full bg-[#2563eb] transition-all duration-300"
                  style={{ width: `${Math.max(4, installProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* 3 Clean One-Click Actions */}
          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[#f1f5f9] pt-5">
            <button
              type="button"
              onClick={onOpenTokenConfig}
              className={cn(
                "group flex items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left transition-all duration-150 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]",
                !hasApiKey
                  ? "bg-[#eff6ff]/80 ring-1.5 ring-[#2563eb]/40 hover:bg-[#eff6ff] hover:ring-[#2563eb]"
                  : "bg-[#f8fafc] ring-1 ring-[#edf1f7] hover:bg-white hover:shadow-xs hover:ring-[#dbe2ec]",
              )}
            >
              <span
                className={cn(
                  "grid h-9.5 w-9.5 shrink-0 place-items-center rounded-xl transition-colors",
                  !hasApiKey
                    ? "bg-[#2563eb] text-white shadow-xs"
                    : "bg-white text-[#2563eb] shadow-2xs ring-1 ring-[#e5eaf2]",
                )}
              >
                <Wand2 className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0f172a]">
                  一键配置
                  {hasApiKey && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10b981]" />
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-[#64748b]">
                  {hasApiKey ? `${activeModel} · 已就绪` : "自动建令牌 · 设默认模型"}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenLocalization}
              className="group flex items-center gap-3.5 rounded-2xl bg-[#f8fafc] px-4 py-3.5 text-left ring-1 ring-[#edf1f7] transition-all duration-150 hover:-translate-y-[1px] hover:bg-white hover:shadow-xs hover:ring-[#dbe2ec] active:translate-y-0 active:scale-[0.99]"
            >
              <span className="grid h-9.5 w-9.5 shrink-0 place-items-center rounded-xl bg-white text-[#334155] shadow-2xs ring-1 ring-[#e5eaf2] transition-colors group-hover:text-[#2563eb]">
                <Languages className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0f172a]">
                  一键汉化
                  {overview?.localization.enabled && (
                    <span className="rounded-md bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] font-medium text-[#047857]">
                      已开启
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-[#64748b]">
                  {overview?.localization.enabled
                    ? "支持随时无损还原"
                    : "切换简体中文界面"}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenOneClickOptimize}
              className={cn(
                "group flex items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left transition-all duration-150 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]",
                hiddenThreads > 0
                  ? "bg-[#fffbeb]/80 ring-1 ring-[#fde68a] hover:bg-[#fffbeb]"
                  : "bg-[#f8fafc] ring-1 ring-[#edf1f7] hover:bg-white hover:shadow-xs hover:ring-[#dbe2ec]",
              )}
            >
              <span
                className={cn(
                  "grid h-9.5 w-9.5 shrink-0 place-items-center rounded-xl bg-white shadow-2xs ring-1 transition-colors",
                  hiddenThreads > 0
                    ? "text-[#d97706] ring-[#fde68a]"
                    : "text-[#334155] ring-[#e5eaf2] group-hover:text-[#2563eb]",
                )}
              >
                <Sparkles className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0f172a]">
                  一键优化
                  {hiddenThreads > 0 && (
                    <span className="rounded-full bg-[#d97706] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                      {hiddenThreads}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-[#64748b]">
                  {hiddenThreads > 0
                    ? `自动修复并找回 ${hiddenThreads} 条会话`
                    : "修复冲突 · 清理提速"}
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* Section 2: Clean Account & Balance Strip */}
        {user ? (
          <section className="overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
            <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4.5">
              <div className="flex items-center gap-3.5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#0f172a] text-[15px] font-semibold text-white">
                  {(user.displayName || user.username || "U")
                    .slice(0, 1)
                    .toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[15.5px] font-semibold tracking-tight text-[#0f172a]">
                      {user.displayName}
                    </h3>
                    <span className="rounded-md bg-[#f1f5f9] px-2 py-0.5 text-[10.5px] font-medium text-[#475569]">
                      {user.group || "默认分组"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-[#64748b]">
                    {siteStatus?.systemName || "知行Ai 中转站"} · ID #{user.id}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onRefreshBalance}
                  disabled={refreshingBalance}
                  className="h-8.5 rounded-xl border-[#e2e8f0] bg-white px-3 text-[12px] text-[#475569] hover:bg-[#f8fafc] active:scale-[0.98]"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", refreshingBalance && "animate-spin")}
                  />
                  刷新
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenTopup("redeem")}
                  className="h-8.5 rounded-xl border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#0f172a] hover:bg-[#f8fafc] active:scale-[0.98]"
                >
                  <Gift className="h-3.5 w-3.5 text-[#d97706]" />
                  兑换激活码
                </Button>
                <Button
                  size="sm"
                  onClick={() => onOpenTopup("pay")}
                  className="h-8.5 rounded-xl bg-[#2563eb] px-3.5 text-[12px] font-medium text-white shadow-2xs hover:bg-[#1d4ed8] active:scale-[0.98]"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  在线充值
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 divide-x divide-[#eef2f6] border-t border-[#eef2f6] bg-[#fafbfd]">
              <div className="px-6 py-4">
                <div className="text-[11.5px] font-medium text-[#64748b]">
                  当前可用余额
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[26px] font-bold tracking-tight tabular-nums text-[#0f172a]">
                    {user.balanceFormatted}
                  </span>
                  {user.balanceUsd < 1 && (
                    <span className="rounded bg-[#fef2f2] px-1.5 py-0.5 text-[10px] font-medium text-[#dc2626]">
                      余额偏低
                    </span>
                  )}
                </div>
              </div>
              <div className="px-6 py-4">
                <div className="text-[11.5px] font-medium text-[#64748b]">
                  累计已用额度
                </div>
                <div className="mt-1.5 text-[20px] font-semibold tracking-tight tabular-nums text-[#334155]">
                  {user.usedFormatted}
                </div>
              </div>
              <div className="px-6 py-4">
                <div className="text-[11.5px] font-medium text-[#64748b]">
                  累计调用次数
                </div>
                <div className="mt-1.5 text-[20px] font-semibold tracking-tight tabular-nums text-[#334155]">
                  {user.requestCount.toLocaleString()}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-white px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-semibold tracking-tight text-[#0f172a]">
                登录知行Ai 账号
              </h3>
              <p className="mt-1 text-[12.5px] text-[#64748b]">
                登录后即可查看实时余额、兑换激活码，并自动创建专属稳定令牌一键配好 Codex。
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => onOpenAuth("register")}
                className="h-9 rounded-xl border-[#dbe2ec] bg-white px-4 text-[12.5px] font-medium text-[#334155] hover:bg-[#f8fafc] active:scale-[0.98]"
              >
                注册账号
              </Button>
              <Button
                onClick={() => onOpenAuth("login")}
                className="h-9 rounded-xl bg-[#2563eb] px-4.5 text-[12.5px] font-medium text-white shadow-xs hover:bg-[#1d4ed8] active:scale-[0.98]"
              >
                立即登录
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </section>
        )}
      </div>

      {/* Subtle Minimal Footer — Zero Clutter */}
      <div className="flex items-center justify-between px-1 pt-1 text-[11.5px] text-[#94a3b8]">
        <button
          type="button"
          onClick={() => void openExternalUrl(CODEX_FAQ_URL)}
          className="inline-flex items-center gap-1 transition-colors hover:text-[#475569]"
        >
          <span>常见问题与帮助</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onSwitchToToolbox}
          className="inline-flex items-center gap-1 font-medium text-[#64748b] transition-colors hover:text-[#2563eb]"
        >
          <span>更多工具</span>
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
