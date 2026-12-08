import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Languages,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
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
  codexLaunchDesktop,
  codexSetLocalization,
  formatError,
  type CodexLocalizationStatus,
  type LocalizationActionResult,
} from "@/lib/launcherApi";

export function LocalizationDialog({
  open,
  status,
  desktopInstalled,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  status: CodexLocalizationStatus | null;
  desktopInstalled: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [result, setResult] = useState<LocalizationActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAction = async (enable: boolean) => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await codexSetLocalization(enable);
      setResult(res);
      onCompleted();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRunning(false);
    }
  };

  const handleRestartCodex = async () => {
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

  const enabled = result ? result.enabled : (status?.enabled ?? false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[490px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Languages className="h-4 w-4 text-[#2563eb]" />
              Codex Desktop 一键汉化
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              参考 Codey 汉化机制，自动配置简体中文语言偏好并解锁桌面端内置中文开关，支持随时无损还原原版。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Status Summary Card */}
          <div className="flex items-center justify-between rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3">
            <div>
              <div className="text-[12px] text-[#64748b]">当前界面语言状态</div>
              <div className="mt-0.5 flex items-center gap-2 text-[14px] font-semibold text-[#0f172a]">
                <span
                  className={
                    enabled
                      ? "h-2 w-2 rounded-full bg-[#10b981]"
                      : "h-2 w-2 rounded-full bg-[#94a3b8]"
                  }
                />
                {enabled ? "已开启简体中文（zh-CN）" : "官方原版英文"}
              </div>
            </div>
            <span
              className={
                enabled
                  ? "rounded-full bg-[#ecfdf5] px-2.5 py-1 text-[11px] font-medium text-[#047857]"
                  : "rounded-full bg-[#f1f5f9] px-2.5 py-1 text-[11px] font-medium text-[#475569]"
              }
            >
              {status?.asarPatched ? "已解锁内置语言包" : desktopInstalled ? "已检测到桌面端" : "仅配置偏好"}
            </span>
          </div>

          <div className="space-y-2 rounded-xl border border-[#edf1f7] bg-white p-3.5 text-[12px] leading-relaxed text-[#475569]">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" />
              <div>
                <span className="font-medium text-[#0f172a]">安全等长补丁 + 自动备份：</span>
                写入 <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[11px]">localeOverride = &quot;zh-CN&quot;</code>，并对 <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[11px]">app.asar</code> 中的英文门控开关执行无损等长替换（首次自动留存 <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[11px]">.vibewbz.bak</code> 原版备份）。
              </div>
            </div>
            {status?.asarPath && (
              <div className="truncate font-mono text-[11px] text-[#64748b]">
                目标文件：{status.asarPath}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px]">
              <div className="flex items-center gap-1.5 font-semibold text-[#166534]">
                <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                {result.enabled ? "一键汉化已完成" : "已还原为官方原版"}
              </div>
              <ul className="space-y-1 pl-5 text-[11.5px] text-[#15803d] list-disc">
                {result.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
              {result.warning && (
                <div className="flex items-start gap-1.5 rounded-lg bg-[#fffbeb] px-2.5 py-2 text-[11.5px] text-[#b45309]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{result.warning}</span>
                </div>
              )}
              {result.needsRestart && desktopInstalled && (
                <div className="pt-1">
                  <Button
                    size="sm"
                    onClick={() => void handleRestartCodex()}
                    disabled={launching}
                    className="h-8 bg-[#059669] text-[12px] text-white hover:bg-[#047857]"
                  >
                    {launching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    立即启动 Codex 查看效果
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              variant="outline"
              disabled={running || (!enabled && !status?.backupExists)}
              onClick={() => void handleAction(false)}
              className="border-[#cbd5e1] text-[#475569] hover:bg-[#f8fafc]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              还原原版英文
            </Button>

            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              <Button
                disabled={running}
                onClick={() => void handleAction(true)}
                className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                {running && <Loader2 className="h-4 w-4 animate-spin" />}
                {running ? "正在处理..." : enabled ? "重新应用汉化" : "一键开启中文界面"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
