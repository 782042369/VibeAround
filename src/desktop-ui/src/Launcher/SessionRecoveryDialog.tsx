import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  codexLaunchDesktop,
  codexRecoverSessions,
  codexScanSessions,
  formatError,
  type CodexSessionScanResult,
  type RecoverSessionsResult,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

export function SessionRecoveryDialog({
  open,
  initialScan,
  desktopInstalled,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  initialScan: CodexSessionScanResult | null;
  desktopInstalled: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const [scan, setScan] = useState<CodexSessionScanResult | null>(initialScan);
  const [loading, setLoading] = useState(false);
  const [targetProvider, setTargetProvider] = useState(
    initialScan?.activeProvider || "WBZ",
  );
  const [syncJsonl, setSyncJsonl] = useState(true);
  const [closeCodexFirst, setCloseCodexFirst] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [result, setResult] = useState<RecoverSessionsResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await codexScanSessions();
      setScan(fresh);
      setTargetProvider(fresh.activeProvider || "WBZ");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
      void refreshScan();
    }
  }, [open, refreshScan]);

  const handleRecover = async () => {
    setRecovering(true);
    setError(null);
    setResult(null);
    try {
      const res = await codexRecoverSessions({
        targetProvider: targetProvider.trim() || undefined,
        syncJsonl,
        closeCodexFirst,
      });
      setResult(res);
      await refreshScan();
      onCompleted();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRecovering(false);
    }
  };

  const handleRelaunch = async () => {
    setLaunching(true);
    try {
      await codexLaunchDesktop();
      onCompleted();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLaunching(false);
    }
  };

  const hiddenCount = scan
    ? scan.providers
        .filter((p) => p.provider !== targetProvider)
        .reduce((acc, p) => acc + p.count, 0)
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[540px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <History className="h-4 w-4 text-[#2563eb]" />
              找回切换端点后丢失的历史会话
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              切换中转站或官方端点后，Codex 会按 <code className="font-mono">model_provider</code> 隔离左侧聊天记录。一键统一端点标签即可无损找回所有历史对话。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Summary Bar */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <div className="text-[11px] text-[#64748b]">总历史会话</div>
              <div className="mt-0.5 text-[18px] font-bold tabular-nums text-[#0f172a]">
                {scan?.totalThreads ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <div className="text-[11px] text-[#64748b]">当前端点可见</div>
              <div className="mt-0.5 text-[18px] font-bold tabular-nums text-[#059669]">
                {scan?.visibleThreads ?? 0}
              </div>
            </div>
            <div
              className={cn(
                "rounded-xl border px-3.5 py-2.5",
                hiddenCount > 0
                  ? "border-[#fed7aa] bg-[#fff7ed]"
                  : "border-[#e2e8f0] bg-[#f8fafc]",
              )}
            >
              <div
                className={cn(
                  "text-[11px]",
                  hiddenCount > 0 ? "text-[#c2410c]" : "text-[#64748b]",
                )}
              >
                待找回隐藏会话
              </div>
              <div
                className={cn(
                  "mt-0.5 text-[18px] font-bold tabular-nums",
                  hiddenCount > 0 ? "text-[#ea580c]" : "text-[#475569]",
                )}
              >
                {hiddenCount}
              </div>
            </div>
          </div>

          {/* Providers Breakdown */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-[#334155]">
                本地数据库端点分布（选择要统一到的目标端点）
              </span>
              <button
                type="button"
                onClick={() => void refreshScan()}
                disabled={loading}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#64748b] hover:text-[#0f172a]"
              >
                <RefreshCw
                  className={cn("h-3 w-3", loading && "animate-spin")}
                />
                重新扫描
              </button>
            </div>

            {loading && !scan ? (
              <div className="flex h-24 items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-[12px] text-[#64748b]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
                正在扫描 state_5.sqlite 会话索引...
              </div>
            ) : !scan || scan.providers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-4 py-6 text-center text-[12.5px] text-[#64748b]">
                未在本机 <code className="font-mono">~/.codex/state_5.sqlite</code> 中发现会话记录。
              </div>
            ) : (
              <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
                {scan.providers.map((group) => {
                  const selected = group.provider === targetProvider;
                  return (
                    <button
                      key={group.provider}
                      type="button"
                      onClick={() => setTargetProvider(group.provider)}
                      className={cn(
                        "flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all",
                        selected
                          ? "border-[#2563eb] bg-[#eff6ff] ring-1 ring-[#2563eb]/15"
                          : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Database className="h-3.5 w-3.5 text-[#2563eb]" />
                          <span className="font-mono text-[12.5px] font-semibold text-[#0f172a]">
                            {group.provider}
                          </span>
                          {group.isActive && (
                            <span className="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-medium text-[#047857]">
                              当前配置端点
                            </span>
                          )}
                        </div>
                        {group.sampleTitles.length > 0 && (
                          <div className="mt-1 max-w-full truncate text-[11px] text-[#64748b]">
                            最近：{group.sampleTitles.join(" · ")}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[#334155] border border-[#e2e8f0]">
                        {group.count} 条
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Options */}
          <div className="space-y-2.5 rounded-xl border border-[#edf1f7] bg-[#f8fafc] p-3.5">
            <label className="flex cursor-pointer items-start gap-2.5 text-[12px] text-[#334155]">
              <Checkbox
                checked={syncJsonl}
                onCheckedChange={(v) => setSyncJsonl(Boolean(v))}
                className="mt-0.5"
              />
              <span>
                <strong className="font-medium text-[#0f172a]">
                  同时同步 JSONL 原始会话元数据
                </strong>
                （共检测到 {scan?.jsonlCount ?? 0} 个会话文件，避免后续重建索引时再次消失）
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 text-[12px] text-[#334155]">
              <Checkbox
                checked={closeCodexFirst}
                onCheckedChange={(v) => setCloseCodexFirst(Boolean(v))}
                className="mt-0.5"
              />
              <span>
                修复前先安全退出正在运行的 Codex Desktop（防止 SQLite 数据库占用锁冲突）
              </span>
            </label>
            <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-[#059669]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              执行前自动备份完整 state_5.sqlite 至 ~/.codex/backups/
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                历史会话已统一至端点「{result.targetProvider}」
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px] text-[#15803d]">
                <div>数据库找回：{result.sqliteRowsUpdated} 条会话</div>
                <div>JSONL 同步：{result.jsonlFilesUpdated} 个文件</div>
              </div>
              <div className="truncate font-mono text-[10.5px] text-[#15803d]/80">
                自动备份：{result.backupDir}
              </div>
              {result.warning && (
                <div className="flex items-start gap-1.5 rounded-lg bg-[#fffbeb] px-2.5 py-2 text-[11.5px] text-[#b45309]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{result.warning}</span>
                </div>
              )}
              {desktopInstalled && (
                <div className="pt-1">
                  <Button
                    size="sm"
                    onClick={() => void handleRelaunch()}
                    disabled={launching}
                    className="h-8 bg-[#059669] text-[12px] text-white hover:bg-[#047857]"
                  >
                    {launching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    启动 Codex 查看全部聊天记录
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
            <Button
              disabled={recovering || !scan || scan.totalThreads === 0}
              onClick={() => void handleRecover()}
              className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
            >
              {recovering && <Loader2 className="h-4 w-4 animate-spin" />}
              {recovering
                ? "正在备份并找回..."
                : hiddenCount > 0
                  ? `一键找回 ${hiddenCount} 条隐藏会话`
                  : "一键校验并统一端点"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
