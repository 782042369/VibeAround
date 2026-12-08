import type { ReactNode } from "react";
import {
  Activity,
  Blocks,
  ChevronRight,
  Cpu,
  CreditCard,
  Download,
  FileDown,
  FolderOpen,
  HardDrive,
  History,
  KeyRound,
  Languages,
  Link2,
  Loader2,
  Play,
  RotateCw,
  Square,
  Stethoscope,
  Terminal,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type {
  CodexInstallProgress,
  CodexOverview,
  RelaySessionSnapshot,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

export function ToolboxView({
  session,
  overview,
  installingDesktop,
  installProgress,
  exportingDiagnostics,
  launchingCodex,
  stoppingCodex,
  onOpenAuth,
  onOpenTokenConfig,
  onInstallDesktop,
  onOpenLocalization,
  onOpenSessionRecovery,
  onOpenTopup,
  onOpenRouteSpeed,
  onOpenConfigDir,
  onExportDiagnostics,
  onOpenCliOnboarding,
  onLaunchCodex,
  onRestartCodex,
  onStopCodex,
  onOpenQuickLaunch,
  onOpenModelSync,
  onOpenStorageCleanup,
  onOpenConfigDoctor,
  onOpenMcpSkills,
}: {
  session: RelaySessionSnapshot | null;
  overview: CodexOverview | null;
  installingDesktop: boolean;
  installProgress: CodexInstallProgress | null;
  exportingDiagnostics: boolean;
  launchingCodex: boolean;
  stoppingCodex: boolean;
  onOpenAuth: (mode: "login" | "register") => void;
  onOpenTokenConfig: () => void;
  onInstallDesktop: () => void;
  onOpenLocalization: () => void;
  onOpenSessionRecovery: () => void;
  onOpenTopup: () => void;
  onOpenRouteSpeed: () => void;
  onOpenConfigDir: () => void;
  onExportDiagnostics: () => void;
  onOpenCliOnboarding: () => void;
  onLaunchCodex: () => void;
  onRestartCodex: () => void;
  onStopCodex: () => void;
  onOpenQuickLaunch: () => void;
  onOpenModelSync: () => void;
  onOpenStorageCleanup: () => void;
  onOpenConfigDoctor: () => void;
  onOpenMcpSkills: () => void;
}) {
  const user = session?.loggedIn ? session.user : null;
  const desktopInstalled = overview?.desktopInstalled ?? false;
  const desktopRunning = overview?.desktopRunning ?? false;
  const hiddenThreads = overview?.sessions.hiddenThreads ?? 0;

  return (
    <div className="mx-auto max-w-[880px] space-y-4 px-6 py-5">
      {/* Top Account & Endpoint Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2]">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f1f5f9] text-[#334155]">
            <Link2 className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-[#0f172a]">
              Codex 绑定账号与端点
              {overview?.hasApiKey && (
                <span className="rounded bg-[#ecfdf5] px-1.5 py-0.5 text-[10px] font-medium text-[#047857]">
                  已配置密钥
                </span>
              )}
              {overview?.remoteCompactionEnabled && (
                <span className="rounded bg-[#eff6ff] px-1.5 py-0.5 text-[10px] font-medium text-[#1d4ed8]">
                  远程压缩已开
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11.5px] text-[#64748b]">
              {user
                ? `中转账号：${user.displayName} · 当前端点 ${overview?.activeProvider || "WBZ"}`
                : `未登录中转站 · 本地端点 ${overview?.activeProvider || "openai"}`}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => (user ? onOpenTokenConfig() : onOpenAuth("login"))}
          className="inline-flex items-center gap-1 rounded-lg bg-[#f8fafc] px-3 py-1.5 text-[12px] font-medium text-[#0f172a] ring-1 ring-[#e2e8f0] transition-all hover:bg-[#eff6ff] hover:text-[#2563eb] hover:ring-[#bfdbfe] active:scale-[0.98]"
        >
          {user ? "切换令牌 / 端点" : "登录并绑定"}
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Live progress bar when updating/downloading */}
      {installingDesktop && installProgress && (
        <div className="rounded-xl bg-white px-4 py-3 shadow-xs ring-1 ring-[#bfdbfe]">
          <div className="flex items-center justify-between text-[12px]">
            <span className="flex items-center gap-2 font-medium text-[#1e40af]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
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

      {/* Group 1: Core Codex Tools (2x2 Primary Cards) */}
      <div>
        <div className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-[#94a3b8]">
          核心功能
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PrimaryToolCard
            icon={<Download className="h-4.5 w-4.5" />}
            title="安装与更新 Codex App"
            description={
              installingDesktop
                ? `正在处理（${installProgress?.percent ?? 0}%），点击查看进度`
                : "检查官方最新版本，一键校验并自动覆盖更新"
            }
            badge={
              installingDesktop
                ? `${installProgress?.percent ?? 0}%`
                : desktopInstalled
                  ? overview?.desktopVersion
                    ? `v${overview.desktopVersion}`
                    : "已安装"
                  : overview?.cachedInstallerName
                    ? "已缓存"
                    : "未安装"
            }
            badgeTone={
              installingDesktop
                ? "blue"
                : desktopInstalled
                  ? "green"
                  : "neutral"
            }
            onClick={onInstallDesktop}
          />

          <PrimaryToolCard
            icon={<Languages className="h-4.5 w-4.5" />}
            title="一键汉化"
            description="开启 Codex Desktop 简体中文界面，支持随时无损还原"
            badge={overview?.localization.enabled ? "已开启中文" : "英文原版"}
            badgeTone={overview?.localization.enabled ? "green" : "neutral"}
            onClick={onOpenLocalization}
          />

          <PrimaryToolCard
            icon={<History className="h-4.5 w-4.5" />}
            title="找回历史会话"
            description={
              hiddenThreads > 0
                ? `检测到 ${hiddenThreads} 条切换端点后隐藏的聊天记录`
                : "切换中转站端点后聊天不见？一键统一端点找回"
            }
            badge={
              hiddenThreads > 0
                ? `${hiddenThreads} 条待找回`
                : `${overview?.sessions.totalThreads ?? 0} 条记录`
            }
            badgeTone={hiddenThreads > 0 ? "amber" : "neutral"}
            onClick={onOpenSessionRecovery}
          />

          <PrimaryToolCard
            icon={<KeyRound className="h-4.5 w-4.5" />}
            title="配置 Codex 中转端点"
            description="一键自动写入令牌与加速线路，默认开启远程压缩与防 401 优化"
            badge={
              overview?.hasApiKey
                ? overview.remoteCompactionEnabled
                  ? `${overview.activeProvider} · 远程压缩`
                  : overview.activeProvider
                : "待配置"
            }
            badgeTone={overview?.hasApiKey ? "green" : "neutral"}
            onClick={onOpenTokenConfig}
          />
        </div>
      </div>

      {/* Group 2: Efficiency, Account & Maintenance — Clean 2x4 Grouped Surface */}
      <div>
        <div className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-[#94a3b8]">
          效率工具与系统维护
        </div>
        <div className="grid grid-cols-1 divide-y divide-[#f1f5f9] overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.03)] ring-1 ring-[#e5eaf2] sm:grid-cols-2 sm:divide-y-0">
          <UtilityRow
            icon={<Stethoscope className="h-4 w-4" />}
            title="配置体检与一键修复"
            description="排查 TOML 语法、401 冲突、远程压缩与数据库健康度"
            onClick={onOpenConfigDoctor}
            className="border-b border-[#f1f5f9] sm:border-r"
          />
          <UtilityRow
            icon={<Blocks className="h-4 w-4" />}
            title="MCP 与 Skills 图形化管理"
            description="可视化启停/新增 MCP 服务与管理本地技能包"
            onClick={onOpenMcpSkills}
            className="border-b border-[#f1f5f9]"
          />
          <UtilityRow
            icon={<Cpu className="h-4 w-4" />}
            title="同步模型与默认档位"
            description="拉取中转站模型目录，切换默认模型与思考深度"
            meta={overview?.activeModel || undefined}
            onClick={onOpenModelSync}
            className="border-b border-[#f1f5f9] sm:border-r"
          />
          <UtilityRow
            icon={<HardDrive className="h-4 w-4" />}
            title="空间清理与数据库压缩"
            description="安全清理缓存日志并对 SQLite 无损瘦身"
            onClick={onOpenStorageCleanup}
            className="border-b border-[#f1f5f9]"
          />
          <UtilityRow
            icon={<CreditCard className="h-4 w-4" />}
            title="充值与兑换激活码"
            description="微信扫码直充或核销卡密即时到账"
            onClick={onOpenTopup}
            className="border-b border-[#f1f5f9] sm:border-r"
          />
          <UtilityRow
            icon={<Activity className="h-4 w-4" />}
            title="线路测速"
            description="检测主站与阿里云 CDN 节点延迟"
            onClick={onOpenRouteSpeed}
            className="border-b border-[#f1f5f9]"
          />
          <UtilityRow
            icon={<FolderOpen className="h-4 w-4" />}
            title="配置文件目录"
            description="打开本机 ~/.codex 配置与数据目录"
            onClick={onOpenConfigDir}
            className="border-b border-[#f1f5f9] sm:border-b-0 sm:border-r"
          />
          <UtilityRow
            icon={<FileDown className="h-4 w-4" />}
            title="导出脱敏诊断包"
            description="隐藏密钥后导出环境与网络排错报告"
            loading={exportingDiagnostics}
            onClick={onExportDiagnostics}
          />
        </div>
      </div>

      {/* Bottom Unified Dock: Manage Codex + CLI Environment Shortcut */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-[#e5eaf2]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-[#0f172a]">
              管理 Codex
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
                desktopRunning
                  ? "bg-[#ecfdf5] text-[#047857]"
                  : desktopInstalled
                    ? "bg-[#f1f5f9] text-[#475569]"
                    : "bg-[#fef2f2] text-[#b91c1c]",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  desktopRunning
                    ? "bg-[#10b981]"
                    : desktopInstalled
                      ? "bg-[#94a3b8]"
                      : "bg-[#dc2626]",
                )}
              />
              {desktopRunning
                ? "运行中"
                : desktopInstalled
                  ? "未运行"
                  : "未安装"}
            </span>
          </div>

          <span className="hidden h-3.5 w-px bg-[#e2e8f0] sm:inline-block" />

          <button
            type="button"
            onClick={onOpenQuickLaunch}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#64748b] transition-colors hover:text-[#2563eb]"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>快速启动优化</span>
            <ChevronRight className="h-3 w-3" />
          </button>

          <span className="hidden h-3.5 w-px bg-[#e2e8f0] sm:inline-block" />

          <button
            type="button"
            onClick={onOpenCliOnboarding}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#64748b] transition-colors hover:text-[#2563eb]"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>
              CLI 环境：{overview?.cliInstalled ? "已安装" : "检测与安装"}
            </span>
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {desktopInstalled ? (
            <>
              <Button
                size="sm"
                onClick={onLaunchCodex}
                disabled={launchingCodex}
                className="h-8 bg-[#111827] px-3.5 text-[12px] font-medium text-white hover:bg-[#1f2937] active:scale-[0.98]"
              >
                {launchingCodex ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {desktopRunning ? "切回窗口" : "快速启动"}
              </Button>
              {desktopRunning && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onRestartCodex}
                    disabled={stoppingCodex || launchingCodex}
                    className="h-8 border-[#dbe2ec] bg-white px-2.5 text-[12px] text-[#334155]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    重启
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onStopCodex}
                    disabled={stoppingCodex}
                    className="h-8 border-[#fecaca] bg-white px-2.5 text-[12px] text-[#dc2626] hover:bg-[#fef2f2]"
                  >
                    <Square className="h-3.5 w-3.5" />
                    退出
                  </Button>
                </>
              )}
            </>
          ) : (
            <Button
              size="sm"
              onClick={onInstallDesktop}
              disabled={installingDesktop}
              className="h-8 bg-[#2563eb] px-3.5 text-[12px] font-medium text-white hover:bg-[#1d4ed8]"
            >
              {installingDesktop ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {installingDesktop
                ? `下载中 ${installProgress?.percent ?? 0}%`
                : "立即安装"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function PrimaryToolCard({
  icon,
  title,
  description,
  badge,
  badgeTone = "neutral",
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  badge?: string;
  badgeTone?: "blue" | "green" | "amber" | "neutral";
  onClick: () => void;
}) {
  const badgeStyles = {
    blue: "bg-[#eff6ff] text-[#1d4ed8]",
    green: "bg-[#ecfdf5] text-[#047857]",
    amber: "bg-[#fef3c7] text-[#b45309]",
    neutral: "bg-[#f1f5f9] text-[#64748b]",
  }[badgeTone];

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-start gap-3.5 rounded-2xl bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_rgba(15,23,42,0.025)] ring-1 ring-[#e5eaf2] transition-all duration-150 hover:-translate-y-[1px] hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] hover:ring-[#cbd5e1] active:translate-y-0 active:scale-[0.99]"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4f6fa] text-[#334155] transition-colors group-hover:bg-[#eff6ff] group-hover:text-[#2563eb]">
        {icon}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13.5px] font-semibold text-[#0f172a]">
            {title}
          </span>
          {badge && (
            <span
              className={cn(
                "shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums",
                badgeStyles,
              )}
            >
              {badge}
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-1 text-[12px] text-[#64748b]">
          {description}
        </p>
      </div>
    </button>
  );
}

function UtilityRow({
  icon,
  title,
  description,
  meta,
  loading = false,
  onClick,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  meta?: string;
  loading?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={cn(
        "group flex items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#f8fafc] active:bg-[#f1f5f9] disabled:opacity-60",
        className,
      )}
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f4f6fa] text-[#475569] transition-colors group-hover:bg-white group-hover:text-[#2563eb] group-hover:ring-1 group-hover:ring-[#e2e8f0]">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-medium text-[#0f172a]">
            {title}
          </span>
          {meta ? (
            <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#64748b]">
              {meta}
            </span>
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#cbd5e1] transition-transform group-hover:translate-x-0.5 group-hover:text-[#64748b]" />
          )}
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-[#64748b]">
          {description}
        </p>
      </div>
    </button>
  );
}
