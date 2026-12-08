import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Play, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  codexQuickLaunchDesktop,
  codexSaveQuickLaunchSettings,
  formatError,
  type QuickLaunchReport,
  type QuickLaunchSettings,
} from "@/lib/launcherApi";

const DEFAULT_SETTINGS: QuickLaunchSettings = {
  autoLaunchOnOpen: false,
  litePetMode: true,
  disableTraceDiskWrite: true,
  cleanStaleTempOnLaunch: true,
  disableGpuRendering: false,
  relaunchIfRunning: false,
};

export function QuickLaunchDialog({
  open,
  initialSettings,
  desktopInstalled,
  onOpenChange,
  onSettingsSaved,
  onLaunched,
}: {
  open: boolean;
  initialSettings: QuickLaunchSettings | null;
  desktopInstalled: boolean;
  onOpenChange: (open: boolean) => void;
  onSettingsSaved: (settings: QuickLaunchSettings) => void;
  onLaunched: (report: QuickLaunchReport) => void;
}) {
  const [form, setForm] = useState<QuickLaunchSettings>(
    initialSettings ?? DEFAULT_SETTINGS,
  );
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [report, setReport] = useState<QuickLaunchReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(initialSettings ?? DEFAULT_SETTINGS);
      setReport(null);
      setError(null);
    }
  }, [open, initialSettings]);

  const updateField = <K extends keyof QuickLaunchSettings>(
    key: K,
    value: QuickLaunchSettings[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await codexSaveQuickLaunchSettings(form);
      onSettingsSaved(saved);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndLaunch = async () => {
    setLaunching(true);
    setError(null);
    setReport(null);
    try {
      const saved = await codexSaveQuickLaunchSettings(form);
      onSettingsSaved(saved);
      const res = await codexQuickLaunchDesktop();
      setReport(res);
      onLaunched(res);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLaunching(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[510px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Zap className="h-4 w-4 text-[#2563eb]" />
              快速启动与启动优化
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              移植自 Codey 启动优化策略：精简宠物预加载、阻止诊断日志写盘、清理残留临时文件，减少卡在启动页的情况。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          <div className="divide-y divide-[#f1f5f9] overflow-hidden rounded-xl border border-[#e5eaf2] bg-white">
            <ToggleRow
              title="打开 VibeWbz 时自动启动 Codex"
              description="开启后，打开本启动器将自动执行优化并直接拉起 Codex Desktop"
              checked={form.autoLaunchOnOpen}
              onChange={(v) => updateField("autoLaunchOnOpen", v)}
            />
            <ToggleRow
              title="精简宠物功能预加载"
              description="默认收起桌面宠物浮窗，减少启动时额外窗口创建与内存占用"
              checked={form.litePetMode}
              onChange={(v) => updateField("litePetMode", v)}
            />
            <ToggleRow
              title="阻止 Trace 写盘与内部更新 CDN 阻塞"
              description="关闭持续采样日志写盘与启动期阻塞等待，加快冷启动进入工作区"
              checked={form.disableTraceDiskWrite}
              onChange={(v) => updateField("disableTraceDiskWrite", v)}
            />
            <ToggleRow
              title="启动前自动清理冗余临时文件与崩溃日志"
              description="仅清理过期的 .tmp / Crashpad 残留，绝不触碰配置与聊天记录"
              checked={form.cleanStaleTempOnLaunch}
              onChange={(v) => updateField("cleanStaleTempOnLaunch", v)}
            />
            <ToggleRow
              title="已运行时先关闭再干净重启"
              description="与 Codey 启动逻辑一致，避免多实例或旧锁冲突导致界面无响应"
              checked={form.relaunchIfRunning}
              onChange={(v) => updateField("relaunchIfRunning", v)}
            />
            <ToggleRow
              title="兼容渲染模式（禁用 GPU 加速）"
              description="仅在遇到启动白屏、黑屏或窗口花屏时开启排查"
              checked={form.disableGpuRendering}
              onChange={(v) => updateField("disableGpuRendering", v)}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {report && (
            <div className="space-y-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                  快速启动完成
                </span>
                <span className="font-mono text-[11px] font-normal text-[#15803d]">
                  耗时 {report.elapsedMs} ms
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-[11.5px] text-[#15803d]">
                {report.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              variant="outline"
              onClick={() => void handleSave()}
              disabled={saving || launching}
              className="border-[#dbe2ec] text-[12.5px] text-[#334155]"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              仅保存设置
            </Button>

            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              <Button
                onClick={() => void handleSaveAndLaunch()}
                disabled={launching || !desktopInstalled}
                className="bg-[#111827] text-[12.5px] text-white hover:bg-[#1f2937]"
              >
                {launching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {launching ? "正在快速启动..." : "保存并快速启动"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[#0f172a]">{title}</div>
        <div className="mt-0.5 text-[11.5px] text-[#64748b]">{description}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
