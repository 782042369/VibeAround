import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  HardDriveDownload,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  codexCheckDesktopUpdate,
  codexLaunchDesktop,
  codexUninstallDesktop,
  formatError,
  type CodexInstallProgress,
  type CodexReleaseInfo,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function CodexManagerDialog({
  open,
  installingDesktop,
  installProgress,
  onOpenChange,
  onStartInstallOrUpdate,
  onRefreshOverview,
}: {
  open: boolean;
  installingDesktop: boolean;
  installProgress: CodexInstallProgress | null;
  onOpenChange: (open: boolean) => void;
  onStartInstallOrUpdate: (forceRedownload?: boolean) => Promise<void>;
  onRefreshOverview: () => Promise<void>;
}) {
  const [release, setRelease] = useState<CodexReleaseInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkUpdate = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const info = await codexCheckDesktopUpdate();
      setRelease(info);
      if (info.error) setError(info.error);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConfirmUninstall(false);
      setNotice(null);
      setError(null);
      void checkUpdate();
    }
  }, [open, checkUpdate]);

  const handleInstall = async (force = false) => {
    setError(null);
    setNotice(null);
    await onStartInstallOrUpdate(force);
    await checkUpdate();
    await onRefreshOverview();
  };

  const handleUninstall = async () => {
    if (!confirmUninstall) {
      setConfirmUninstall(true);
      return;
    }
    setUninstalling(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexUninstallDesktop();
      setNotice(msg);
      setConfirmUninstall(false);
      await checkUpdate();
      await onRefreshOverview();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setUninstalling(false);
    }
  };

  const handleLaunch = async () => {
    setLaunching(true);
    setError(null);
    try {
      const msg = await codexLaunchDesktop();
      setNotice(msg);
      await onRefreshOverview();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLaunching(false);
    }
  };

  const primaryLabel = installingDesktop
    ? `正在处理 (${installProgress?.percent ?? 0}%)...`
    : !release?.installed
      ? release?.cachedInstallerName
        ? "使用缓存一键安装"
        : "一键下载并自动安装"
      : release.updateAvailable
        ? `一键更新至 v${release.latestVersion}`
        : "重新覆盖安装最新版";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <HardDriveDownload className="h-4 w-4 text-[#2563eb]" />
              Codex App 安装与版本管理
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              对接 Codex App Manager 国内镜像源（codexapp.agentsmirror.com），支持版本检测、SHA-256 校验、自动覆盖更新与干净卸载。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Installed vs Latest Version Comparison */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
              <div className="text-[11px] text-[#64748b]">本机已安装版本</div>
              {checking && !release ? (
                <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[#64748b]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  检测中...
                </div>
              ) : release?.installed ? (
                <>
                  <div className="mt-1 font-mono text-[15px] font-bold text-[#0f172a]">
                    v{release.installedVersion || "已安装"}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#64748b]">
                    {release.installedPath}
                  </div>
                </>
              ) : (
                <div className="mt-1 text-[14px] font-semibold text-[#94a3b8]">
                  尚未安装
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#dbeafe] bg-[#f8fbff] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-[#64748b]">
                <span>官方镜像最新版</span>
                {release?.contentLength ? (
                  <span className="font-mono text-[10.5px]">
                    {formatBytes(release.contentLength)}
                  </span>
                ) : null}
              </div>
              {checking && !release ? (
                <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[#64748b]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  查询中...
                </div>
              ) : release?.latestVersion ? (
                <>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[15px] font-bold text-[#1d4ed8]">
                    v{release.latestVersion}
                    {release.updateAvailable && (
                      <span className="rounded-full bg-[#2563eb] px-2 py-0.5 font-sans text-[10px] font-medium text-white">
                        可更新
                      </span>
                    )}
                    {release.installed && !release.updateAvailable && (
                      <span className="rounded-full bg-[#ecfdf5] px-2 py-0.5 font-sans text-[10px] font-medium text-[#047857]">
                        最新
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-[#64748b]">
                    {release.latestBuild
                      ? `Build ${release.latestBuild} · SHA-256 校验`
                      : "官方原样镜像"}
                  </div>
                </>
              ) : (
                <div className="mt-1 text-[13px] text-[#94a3b8]">暂未获取到版本</div>
              )}
            </div>
          </div>

          {/* Local Cache Indicator */}
          {release?.cachedInstallerName && !installingDesktop && (
            <div className="flex items-center justify-between rounded-xl border border-[#e2e8f0] bg-[#fafbfd] px-3.5 py-2.5 text-[12px]">
              <span className="flex items-center gap-2 text-[#334155]">
                <ShieldCheck className="h-4 w-4 text-[#059669]" />
                <span>
                  本地已缓存：<strong className="font-mono">{release.cachedInstallerName}</strong>（校验通过后自动复用，免重复下载）
                </span>
              </span>
            </div>
          )}

          {/* Live Download / Auto-Install Progress */}
          {installingDesktop && installProgress && (
            <div className="rounded-xl border border-[#bfdbfe] bg-[#eff6ff] p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="flex items-center gap-2 font-medium text-[#1e40af]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {installProgress.message}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#2563eb]">
                  {installProgress.percent}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/80">
                <div
                  className="h-full rounded-full bg-[#2563eb] transition-all duration-300"
                  style={{ width: `${Math.max(4, installProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-[12px] text-[#166534]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9] pt-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void checkUpdate()}
                disabled={checking || installingDesktop}
                className="h-8.5 border-[#cbd5e1] text-[12px]"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", checking && "animate-spin")}
                />
                检查更新
              </Button>
              {release?.installed && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleUninstall()}
                  disabled={uninstalling || installingDesktop}
                  className={cn(
                    "h-8.5 text-[12px]",
                    confirmUninstall
                      ? "border-[#dc2626] bg-[#fef2f2] text-[#dc2626] hover:bg-[#fee2e2]"
                      : "border-[#fecaca] text-[#dc2626] hover:bg-[#fef2f2]",
                  )}
                >
                  {uninstalling ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {confirmUninstall ? "确认卸载（保留聊天记录）" : "卸载"}
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {release?.installed && !installingDesktop && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleLaunch()}
                  disabled={launching}
                  className="h-9 border-[#cbd5e1] text-[12.5px] text-[#0f172a]"
                >
                  {launching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  启动
                </Button>
              )}
              <Button
                onClick={() => void handleInstall(false)}
                disabled={installingDesktop}
                className="h-9 bg-[#2563eb] px-4 text-[12.5px] font-medium text-white hover:bg-[#1d4ed8]"
              >
                {installingDesktop ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {primaryLabel}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
