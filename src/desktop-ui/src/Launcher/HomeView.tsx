import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  Gift,
  History,
  KeyRound,
  Languages,
  Loader2,
  Megaphone,
  Play,
  RefreshCw,
  Square,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { openExternalUrl } from "@/lib/api";
import {
  AI_MODEL_GUIDE_URL,
  CODEX_FAQ_URL,
} from "@/lib/guides";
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
  onOpenQuickLaunch,
  quickLaunchAutoEnabled,
  onOpenTokenConfig,
  onOpenLocalization,
  onOpenSessionRecovery,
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
  onOpenQuickLaunch: () => void;
  quickLaunchAutoEnabled: boolean;
  onOpenTokenConfig: () => void;
  onOpenLocalization: () => void;
  onOpenSessionRecovery: () => void;
  onSwitchToToolbox: () => void;
}) {
  const user = session?.loggedIn ? session.user : null;
  const desktopInstalled = overview?.desktopInstalled ?? false;
  const desktopRunning = overview?.desktopRunning ?? false;
  const hiddenThreads = overview?.sessions.hiddenThreads ?? 0;

  return (
    <div className="mx-auto max-w-[880px] space-y-4 px-6 py-5">
      {/* Section 1: Account & Balance Executive Strip */}
      {user ? (
        <section className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#111827] text-[15px] font-semibold text-white">
                {(user.displayName || user.username || "U")
                  .slice(0, 1)
                  .toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[15.5px] font-semibold tracking-tight text-[#0f172a]">
                    {user.displayName}
                  </h2>
                  <span className="rounded-md bg-[#f1f5f9] px-1.5 py-0.5 text-[10.5px] font-medium text-[#475569]">
                    {user.group || "默认分组"}
                  </span>
                </div>
                <p className="mt-0.5 text-[11.5px] text-[#64748b]">
                  {siteStatus?.systemName || "歪歪中转站"} · ID #{user.id}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={onRefreshBalance}
                disabled={refreshingBalance}
                className="h-8 border-[#e2e8f0] bg-white px-2.5 text-[12px] text-[#475569] hover:bg-[#f8fafc] active:scale-[0.98]"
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
                className="h-8 border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#0f172a] hover:bg-[#f8fafc] active:scale-[0.98]"
              >
                <Gift className="h-3.5 w-3.5 text-[#d97706]" />
                兑换激活码
              </Button>
              <Button
                size="sm"
                onClick={() => onOpenTopup("pay")}
                className="h-8 bg-[#2563eb] px-3 text-[12px] font-medium text-white hover:bg-[#1d4ed8] active:scale-[0.98]"
              >
                <CreditCard className="h-3.5 w-3.5" />
                在线充值
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#eef2f6] border-t border-[#eef2f6] bg-[#fafbfd]">
            <div className="px-5 py-3.5">
              <div className="text-[11px] font-medium text-[#64748b]">
                当前可用余额
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[24px] font-bold tracking-tight tabular-nums text-[#0f172a]">
                  {user.balanceFormatted}
                </span>
                {user.balanceUsd < 1 && (
                  <span className="rounded bg-[#fef2f2] px-1.5 py-0.5 text-[10px] font-medium text-[#dc2626]">
                    偏低
                  </span>
                )}
              </div>
            </div>
            <div className="px-5 py-3.5">
              <div className="text-[11px] font-medium text-[#64748b]">
                累计已用额度
              </div>
              <div className="mt-1 text-[19px] font-semibold tracking-tight tabular-nums text-[#334155]">
                {user.usedFormatted}
              </div>
            </div>
            <div className="px-5 py-3.5">
              <div className="text-[11px] font-medium text-[#64748b]">
                累计调用次数
              </div>
              <div className="mt-1 text-[19px] font-semibold tracking-tight tabular-nums text-[#334155]">
                {user.requestCount.toLocaleString()}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#2563eb]/[0.06] blur-2xl"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src={relayLogoUrl}
                alt="歪歪中转站"
                className="h-11 w-11 shrink-0 rounded-xl ring-1 ring-black/8 object-cover"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-[16.5px] font-semibold tracking-tight text-[#0f172a]">
                    {siteStatus?.systemName || "歪歪中转站"} · 办公启动台
                  </h2>
                </div>
                <p className="mt-0.5 text-[12px] text-[#64748b]">
                  登录后可实时查看账户余额、兑换激活码，并一键将令牌同步到 Codex Desktop。
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => onOpenAuth("register")}
                className="h-9 border-[#dbe2ec] bg-white px-3.5 text-[12.5px] font-medium text-[#334155] hover:bg-[#f8fafc] active:scale-[0.98]"
              >
                注册账号
              </Button>
              <Button
                onClick={() => onOpenAuth("login")}
                className="h-9 bg-[#2563eb] px-4 text-[12.5px] font-medium text-white shadow-xs hover:bg-[#1d4ed8] active:scale-[0.98]"
              >
                登录中转站
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Codex Desktop Workbench */}
      <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h3 className="text-[15px] font-semibold tracking-tight text-[#0f172a]">
                Codex Desktop
              </h3>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
                  desktopRunning
                    ? "bg-[#ecfdf5] text-[#047857]"
                    : desktopInstalled
                      ? "bg-[#f1f5f9] text-[#334155]"
                      : "bg-[#f1f5f9] text-[#64748b]",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    desktopRunning
                      ? "bg-[#10b981]"
                      : desktopInstalled
                        ? "bg-[#2563eb]"
                        : "bg-[#94a3b8]",
                  )}
                />
                {desktopRunning
                  ? "运行中"
                  : desktopInstalled
                    ? overview?.desktopVersion
                      ? `v${overview.desktopVersion}`
                      : "已就绪"
                    : "未安装"}
              </span>
            </div>
            <p className="mt-1 truncate text-[12px] text-[#64748b]">
              {desktopInstalled
                ? `当前端点 ${overview?.activeProvider || "openai"}${
                    overview?.activeBaseUrl
                      ? ` · ${overview.activeBaseUrl.replace(/^https?:\/\//, "")}`
                      : ""
                  }`
                : "尚未检测到本机 Codex Desktop，点击右侧即可自动下载并安装。"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {desktopInstalled ? (
              <>
                <Button
                  variant="outline"
                  onClick={onOpenQuickLaunch}
                  title="配置快速启动优化与自动启动"
                  className="h-9 border-[#dbe2ec] bg-white px-3 text-[12px] font-medium text-[#334155] hover:bg-[#f8fafc] active:scale-[0.98]"
                >
                  <Zap
                    className={cn(
                      "h-3.5 w-3.5",
                      quickLaunchAutoEnabled ? "text-[#2563eb]" : "text-[#64748b]",
                    )}
                  />
                  启动优化
                </Button>
                <Button
                  variant="outline"
                  onClick={onInstallDesktop}
                  className="h-9 border-[#dbe2ec] bg-white px-3 text-[12px] font-medium text-[#334155] hover:bg-[#f8fafc] active:scale-[0.98]"
                >
                  <Download className="h-3.5 w-3.5 text-[#64748b]" />
                  {installingDesktop
                    ? `更新中 ${installProgress?.percent ?? 0}%`
                    : "管理 / 更新"}
                </Button>
                <Button
                  onClick={onLaunchCodex}
                  disabled={launchingCodex}
                  className="h-9 bg-[#111827] px-4 text-[12.5px] font-medium text-white hover:bg-[#1f2937] active:scale-[0.98]"
                >
                  {launchingCodex ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {desktopRunning ? "切回 Codex" : "快速启动 Codex"}
                </Button>
                {desktopRunning && (
                  <Button
                    variant="outline"
                    onClick={onStopCodex}
                    disabled={stoppingCodex}
                    className="h-9 border-[#e2e8f0] px-2.5 text-[12px] text-[#64748b] hover:text-[#dc2626]"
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
                className="h-9 bg-[#2563eb] px-4 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8] active:scale-[0.98]"
              >
                {installingDesktop ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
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

        {/* Download Progress Bar if active */}
        {installingDesktop && installProgress && (
          <div className="mt-3.5 rounded-xl bg-[#f8fafc] px-3.5 py-2.5 ring-1 ring-[#e2e8f0]">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-[#334155]">
                {installProgress.message}
              </span>
              <span className="font-mono font-semibold tabular-nums text-[#2563eb]">
                {installProgress.percent}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
              <div
                className="h-full rounded-full bg-[#2563eb] transition-all duration-300"
                style={{ width: `${Math.max(4, installProgress.percent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Quick 3-Tile Row — unified calm surface hierarchy */}
        <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-[#f1f5f9] pt-4">
          <button
            type="button"
            onClick={onOpenTokenConfig}
            className="group flex items-center gap-3 rounded-xl bg-[#f8fafc] px-3.5 py-3 text-left ring-1 ring-transparent transition-all duration-150 hover:bg-white hover:shadow-xs hover:ring-[#dbe2ec] active:scale-[0.99]"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-[#334155] shadow-2xs ring-1 ring-[#e5eaf2] group-hover:text-[#2563eb]">
              <KeyRound className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0f172a]">
                端点与模型
                {overview?.hasApiKey && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#10b981]" />
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#64748b]">
                {overview?.hasApiKey
                  ? overview.activeModel
                    ? `${overview.activeProvider} · ${overview.activeModel}`
                    : overview.remoteCompactionEnabled
                      ? `${overview.activeProvider} · 远程压缩`
                      : `已绑定 ${overview.activeProvider}`
                  : "一键配好 · 远程压缩"}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenLocalization}
            className="group flex items-center gap-3 rounded-xl bg-[#f8fafc] px-3.5 py-3 text-left ring-1 ring-transparent transition-all duration-150 hover:bg-white hover:shadow-xs hover:ring-[#dbe2ec] active:scale-[0.99]"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-[#334155] shadow-2xs ring-1 ring-[#e5eaf2] group-hover:text-[#2563eb]">
              <Languages className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0f172a]">
                中文界面
                {overview?.localization.enabled && (
                  <span className="rounded bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] font-medium text-[#047857]">
                    已开启
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#64748b]">
                {overview?.localization.enabled
                  ? "支持随时还原英文"
                  : "一键汉化桌面端"}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSessionRecovery}
            className={cn(
              "group flex items-center gap-3 rounded-xl px-3.5 py-3 text-left ring-1 transition-all duration-150 hover:shadow-xs active:scale-[0.99]",
              hiddenThreads > 0
                ? "bg-[#fffbeb]/70 ring-[#fde68a] hover:bg-[#fffbeb]"
                : "bg-[#f8fafc] ring-transparent hover:bg-white hover:ring-[#dbe2ec]",
            )}
          >
            <span
              className={cn(
                "grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white shadow-2xs ring-1",
                hiddenThreads > 0
                  ? "text-[#d97706] ring-[#fde68a]"
                  : "text-[#334155] ring-[#e5eaf2] group-hover:text-[#2563eb]",
              )}
            >
              <History className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0f172a]">
                历史会话
                {hiddenThreads > 0 && (
                  <span className="rounded-full bg-[#d97706] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                    {hiddenThreads}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[#64748b]">
                {hiddenThreads > 0
                  ? `${hiddenThreads} 条隐藏记录待找回`
                  : "切换端点无损恢复"}
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Section 3: Announcements & Office Guides — Clean Editorial Lists (no card-in-card!) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.45fr_1fr]">
        <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
          <div className="flex items-center justify-between pb-2.5">
            <h3 className="flex items-center gap-2 text-[13.5px] font-semibold text-[#0f172a]">
              <Megaphone className="h-3.5 w-3.5 text-[#64748b]" />
              中转站公告
            </h3>
            <span className="text-[11px] text-[#94a3b8]">实时同步</span>
          </div>

          <div className="divide-y divide-[#f1f5f9]">
            {siteStatus?.announcements && siteStatus.announcements.length > 0 ? (
              siteStatus.announcements.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 text-[12px] leading-relaxed text-[#334155] first:pt-1 last:pb-0"
                >
                  <div className="line-clamp-2 whitespace-pre-line">
                    {item.content}
                  </div>
                </div>
              ))
            ) : (
              <div className="py-6 text-center text-[12px] text-[#94a3b8]">
                暂无站点公告
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
          <div>
            <h3 className="flex items-center gap-2 pb-2 text-[13.5px] font-semibold text-[#0f172a]">
              <BookOpen className="h-3.5 w-3.5 text-[#64748b]" />
              快捷文档与入口
            </h3>

            <div className="divide-y divide-[#f1f5f9]">
              <button
                type="button"
                onClick={() => void openExternalUrl(AI_MODEL_GUIDE_URL)}
                className="group flex w-full items-center justify-between py-2.5 text-left text-[12.5px] font-medium text-[#334155] transition-colors hover:text-[#2563eb]"
              >
                <span>Codex 接入与配置教程</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#2563eb]" />
              </button>
              <button
                type="button"
                onClick={() => void openExternalUrl(CODEX_FAQ_URL)}
                className="group flex w-full items-center justify-between py-2.5 text-left text-[12.5px] font-medium text-[#334155] transition-colors hover:text-[#2563eb]"
              >
                <span>常见问题与报错排查</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#2563eb]" />
              </button>
              <button
                type="button"
                onClick={() => onOpenTopup("pay")}
                className="group flex w-full items-center justify-between py-2.5 text-left text-[12.5px] font-medium text-[#334155] transition-colors hover:text-[#2563eb]"
              >
                <span>在线充值与兑换激活码</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#94a3b8] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#2563eb]" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onSwitchToToolbox}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#f8fafc] py-2 text-[12px] font-medium text-[#334155] ring-1 ring-[#e5eaf2] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            打开完整工具箱
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </section>
      </div>
    </div>
  );
}
