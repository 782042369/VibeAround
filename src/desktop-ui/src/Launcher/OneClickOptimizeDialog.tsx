import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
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
  codexOneClickOptimize,
  formatError,
  type OneClickOptimizeResult,
} from "@/lib/launcherApi";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OneClickOptimizeDialog({
  open,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<OneClickOptimizeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runOptimize = useCallback(async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await codexOneClickOptimize();
      setResult(res);
      onCompleted();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRunning(false);
    }
  }, [onCompleted]);

  useEffect(() => {
    if (open) {
      void runOptimize();
    }
  }, [open, runOptimize]);

  const totalSaved = (result?.bytesFreed ?? 0) + (result?.sqliteSavedBytes ?? 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Sparkles className="h-4.5 w-4.5 text-[#2563eb]" />
              一键优化与修复
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              自动排查修复配置冲突、找回隐藏聊天记录、清理冗余缓存、数据库瘦身并开启启动加速。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          {running ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#dbeafe] bg-[#f8fbff] px-4 py-8 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#2563eb]" />
              <p className="mt-3 text-[13.5px] font-semibold text-[#0f172a]">
                正在一键体检并优化 Codex...
              </p>
              <p className="mt-1 text-[11.5px] text-[#64748b]">
                自动完成配置修复、旧认证清理、启动加速、缓存清理与数据库压缩
              </p>
            </div>
          ) : error ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-3 text-[12px] text-[#b91c1c]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : result ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3 py-2.5 text-center">
                  <div className="text-[11px] text-[#64748b]">修复项</div>
                  <div className="mt-0.5 font-mono text-[15px] font-bold text-[#0f172a]">
                    {result.fixedIssuesCount + (result.backedUpAuthJson ? 1 : 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3 py-2.5 text-center">
                  <div className="text-[11px] text-[#64748b]">释放空间</div>
                  <div className="mt-0.5 font-mono text-[15px] font-bold text-[#2563eb]">
                    {formatBytes(totalSaved)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3 py-2.5 text-center">
                  <div className="text-[11px] text-[#64748b]">启动提速</div>
                  <div className="mt-0.5 text-[14px] font-bold text-[#059669]">
                    {result.launchOptimized ? "已开启" : "保持现状"}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                  优化全部完成
                </div>
                <ul className="space-y-1 pt-0.5 text-[11.5px] text-[#15803d]">
                  {result.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="mt-0.5 text-[#16a34a]">✓</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runOptimize()}
              disabled={running}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新执行
            </Button>
            <Button
              size="sm"
              onClick={() => onOpenChange(false)}
              className="bg-[#111827] text-white hover:bg-[#1f2937]"
            >
              完成
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
