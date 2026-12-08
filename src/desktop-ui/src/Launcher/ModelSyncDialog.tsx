import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  codexFetchRelayModels,
  codexSaveModelPreferences,
  formatError,
  type CodexModelPreferences,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

const REASONING_OPTIONS = [
  { value: "low", label: "低（快速）" },
  { value: "medium", label: "中（均衡）" },
  { value: "high", label: "高（深度）" },
  { value: "ultra", label: "极高（Ultra）" },
];

const VERBOSITY_OPTIONS = [
  { value: "low", label: "精简" },
  { value: "medium", label: "适中" },
  { value: "high", label: "详尽" },
];

export function ModelSyncDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [prefs, setPrefs] = useState<CodexModelPreferences | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const [reasoningEffort, setReasoningEffort] = useState("high");
  const [verbosity, setVerbosity] = useState("low");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await codexFetchRelayModels();
      setPrefs(data);
      setSelectedModel(data.currentModel || data.models[0]?.id || "");
      setReasoningEffort(data.currentReasoningEffort || "high");
      setVerbosity(data.currentVerbosity || "low");
      if (data.fetchError) setError(data.fetchError);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setNotice(null);
      setError(null);
      void loadModels();
    }
  }, [open, loadModels]);

  const filteredModels = useMemo(() => {
    const list = prefs?.models ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.id.toLowerCase().includes(q));
  }, [prefs?.models, query]);

  const handleSave = async () => {
    if (!selectedModel.trim()) {
      setError("请选择或输入默认模型名称");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexSaveModelPreferences({
        model: selectedModel.trim(),
        reasoningEffort,
        verbosity,
      });
      setNotice(msg);
      onSaved();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Cpu className="h-4 w-4 text-[#2563eb]" />
              同步中转模型与默认档位
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              实时拉取当前中转站端点（{prefs?.activeProvider || "WBZ"}）可用模型，一键设置默认模型、思考深度与输出风格。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Model Search + Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-medium text-[#334155]">
                默认模型（已同步 {prefs?.models.length ?? 0} 个可用模型）
              </label>
              <button
                type="button"
                onClick={() => void loadModels()}
                disabled={loading}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#64748b] hover:text-[#0f172a]"
              >
                <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
                重新同步
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索模型名称，例如 gpt-5.6 / gpt-6 / claude..."
                className="h-9 border-[#dbe2ec] pl-8 text-[12.5px]"
              />
            </div>

            {loading && !prefs ? (
              <div className="flex h-28 items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-[12px] text-[#64748b]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
                正在从当前中转站拉取模型目录...
              </div>
            ) : filteredModels.length > 0 ? (
              <div className="max-h-[175px] space-y-1 overflow-y-auto rounded-xl border border-[#e5eaf2] bg-[#fafbfd] p-1.5">
                {filteredModels.map((item) => {
                  const active = item.id === selectedModel;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedModel(item.id)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-[12.5px] transition-colors",
                        active
                          ? "bg-[#eff6ff] font-semibold text-[#1d4ed8]"
                          : "text-[#334155] hover:bg-white",
                      )}
                    >
                      <span className="truncate font-mono">{item.id}</span>
                      {active && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <Input
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              placeholder="或直接输入自定义模型 ID"
              className="h-9 border-[#dbe2ec] font-mono text-[12.5px]"
            />
          </div>

          {/* Reasoning Effort */}
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#334155]">
              默认思考深度（model_reasoning_effort）
            </label>
            <div className="grid grid-cols-4 gap-2">
              {REASONING_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setReasoningEffort(opt.value)}
                  className={cn(
                    "h-8.5 rounded-lg border text-[12px] font-medium transition-all",
                    reasoningEffort === opt.value
                      ? "border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]"
                      : "border-[#e2e8f0] bg-white text-[#475569] hover:border-[#cbd5e1]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Output Verbosity */}
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-[#334155]">
              回复详略程度（model_verbosity）
            </label>
            <div className="grid grid-cols-3 gap-2">
              {VERBOSITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setVerbosity(opt.value)}
                  className={cn(
                    "h-8.5 rounded-lg border text-[12px] font-medium transition-all",
                    verbosity === opt.value
                      ? "border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]"
                      : "border-[#e2e8f0] bg-white text-[#475569] hover:border-[#cbd5e1]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-[12px] text-[#166534]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16a34a]" />
              <span>{notice}（重启或新建对话后生效）</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={saving || !selectedModel.trim()}
              className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存默认模型配置
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
