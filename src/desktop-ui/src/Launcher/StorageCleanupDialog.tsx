import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
  codexCleanStorage,
  codexScanStorage,
  formatError,
  type CleanStorageResult,
  type CodexStorageScan,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

function formatSize(bytes: number): string {
  if (bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StorageCleanupDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [scan, setScan] = useState<CodexStorageScan | null>(null);
  const [loading, setLoading] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanTemp, setCleanTemp] = useState(true);
  const [cleanLogs, setCleanLogs] = useState(true);
  const [cleanOldBackups, setCleanOldBackups] = useState(false);
  const [vacuumSqlite, setVacuumSqlite] = useState(true);
  const [result, setResult] = useState<CleanStorageResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await codexScanStorage();
      setScan(data);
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
      void runScan();
    }
  }, [open, runScan]);

  const handleClean = async () => {
    setCleaning(true);
    setError(null);
    setResult(null);
    try {
      const res = await codexCleanStorage({
        cleanTemp,
        cleanLogs,
        cleanOldBackups,
        vacuumSqlite,
      });
      setResult(res);
      await runScan();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setCleaning(false);
    }
  };

  const checkedMap: Record<string, [boolean, (v: boolean) => void]> = {
    temp: [cleanTemp, setCleanTemp],
    logs: [cleanLogs, setCleanLogs],
    backups: [cleanOldBackups, setCleanOldBackups],
    sqlite: [vacuumSqlite, setVacuumSqlite],
  };

  const anythingSelected =
    cleanTemp || cleanLogs || cleanOldBackups || vacuumSqlite;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <HardDrive className="h-4 w-4 text-[#2563eb]" />
              空间清理与数据库压缩
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              扫描 ~/.codex 临时缓存、日志与 SQLite 空闲页，释放磁盘空间并提升加载流畅度，绝不删除聊天记录与配置。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Metrics Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <div className="text-[11px] text-[#64748b]">.codex 总占用</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#0f172a]">
                {scan ? formatSize(scan.totalCodexBytes) : "--"}
              </div>
            </div>
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <div className="text-[11px] text-[#64748b]">SQLite 数据体积</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#334155]">
                {scan ? formatSize(scan.sqliteTotalBytes) : "--"}
              </div>
            </div>
            <div className="rounded-xl border border-[#dbeafe] bg-[#f8fbff] px-3.5 py-2.5">
              <div className="text-[11px] text-[#1d4ed8]">可直接清理</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#2563eb]">
                {scan ? formatSize(scan.cleanableBytes) : "--"}
              </div>
            </div>
          </div>

          {/* Categories Checklist */}
          {loading && !scan ? (
            <div className="flex h-28 items-center justify-center text-[12px] text-[#64748b]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
              正在扫描本机 Codex 数据占用...
            </div>
          ) : (
            <div className="divide-y divide-[#f1f5f9] overflow-hidden rounded-xl border border-[#e5eaf2]">
              {scan?.categories.map((cat) => {
                const pair = checkedMap[cat.id];
                const checked = pair?.[0] ?? false;
                const setChecked = pair?.[1] ?? (() => {});
                return (
                  <label
                    key={cat.id}
                    className="flex cursor-pointer items-start justify-between gap-3 bg-white px-4 py-3 transition-colors hover:bg-[#fafbfd]"
                  >
                    <div className="flex items-start gap-2.5">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) => setChecked(Boolean(v))}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-[13px] font-medium text-[#0f172a]">
                          {cat.label}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#64748b]">
                          {cat.description}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-[12px] font-semibold tabular-nums text-[#334155]">
                        {formatSize(cat.bytes)}
                      </div>
                      <div className="text-[10.5px] text-[#94a3b8]">
                        {cat.fileCount} 项
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-1.5 text-[11.5px] text-[#059669]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>
              安全保护：保留全部 sessions 聊天记录、memories 记忆、config.toml 与最近 2 份备份。
            </span>
          </div>

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-1.5 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                清理完成，共释放 {formatSize(result.bytesFreed)}
              </div>
              <ul className="list-disc space-y-0.5 pl-5 text-[11.5px] text-[#15803d]">
                {result.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runScan()}
              disabled={loading || cleaning}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              重新扫描
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              <Button
                onClick={() => void handleClean()}
                disabled={cleaning || !anythingSelected}
                className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                {cleaning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {cleaning ? "正在清理与压缩..." : "立即清理瘦身"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
