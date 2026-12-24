import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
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
  codexApplyRelayConfig,
  codexFetchRelayModels,
  codexOneClickSetup,
  codexSaveModelPreferences,
  formatError,
  type ApplyRelayConfigResult,
  type CodexModelPreferences,
  type OneClickSetupResult,
  type RelayRouteInfo,
  type RelaySessionSnapshot,
} from "@/lib/launcherApi";
import { RELAY_BASE_URL } from "@/lib/guides";
import { cn } from "@/lib/utils";

const RECOMMENDED_RELAY_URL = RELAY_BASE_URL;
const DEFAULT_CODEX_GROUP = "default";
const DEFAULT_CODEX_MODEL = "gpt-6.3-astra";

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

type AdvancedTab = "manual" | "model";

export function TokenConfigDialog({
  open,
  autoRunOneClick = false,
  session,
  routes,
  currentProvider,
  currentBaseUrl,
  currentModel,
  onOpenChange,
  onApplied,
  onModelSaved,
  onRequestLoginForOneClick,
  onLaunchCodex,
}: {
  open: boolean;
  autoRunOneClick?: boolean;
  session: RelaySessionSnapshot | null;
  routes: RelayRouteInfo[];
  currentProvider: string;
  currentBaseUrl: string | null;
  currentModel?: string | null;
  onOpenChange: (open: boolean) => void;
  onApplied: (result: OneClickSetupResult | ApplyRelayConfigResult) => void;
  onModelSaved: () => void;
  onRequestLoginForOneClick: () => void;
  onLaunchCodex: () => void;
}) {
  // Primary 1-click flow state
  const [runningOneClick, setRunningOneClick] = useState(false);
  const [oneClickResult, setOneClickResult] = useState<OneClickSetupResult | null>(null);
  const [oneClickError, setOneClickError] = useState<string | null>(null);
  const autoRunTriggeredRef = useRef(false);

  // Collapsed Advanced section (for manual Key / custom endpoint / model picker)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advancedTab, setAdvancedTab] = useState<AdvancedTab>("manual");

  // Manual Key / custom URL state
  const [manualApiKey, setManualApiKey] = useState("");
  const [selectedRoute, setSelectedRoute] = useState(RECOMMENDED_RELAY_URL);
  const [customUrl, setCustomUrl] = useState("");
  const [useCustomUrl, setUseCustomUrl] = useState(false);
  const [manualModel, setManualModel] = useState(DEFAULT_CODEX_MODEL);
  const [savingManual, setSavingManual] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualResult, setManualResult] = useState<ApplyRelayConfigResult | null>(null);

  // Model & Reasoning picker state (lazy loaded when opening model tab)
  const [modelPrefs, setModelPrefs] = useState<CodexModelPreferences | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [selectedModel, setSelectedModel] = useState(currentModel || DEFAULT_CODEX_MODEL);
  const [reasoningEffort, setReasoningEffort] = useState("high");
  const [verbosity, setVerbosity] = useState("low");
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoadingModels(true);
    setModelError(null);
    try {
      const data = await codexFetchRelayModels();
      setModelPrefs(data);
      setSelectedModel(data.currentModel || DEFAULT_CODEX_MODEL);
      setReasoningEffort(data.currentReasoningEffort || "high");
      setVerbosity(data.currentVerbosity || "low");
      if (data.fetchError) setModelError(data.fetchError);
    } catch (err) {
      setModelError(formatError(err));
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const handleOneClickSetup = useCallback(async () => {
    if (!session?.loggedIn) {
      onOpenChange(false);
      onRequestLoginForOneClick();
      return;
    }
    setRunningOneClick(true);
    setOneClickError(null);
    setOneClickResult(null);
    try {
      const res = await codexOneClickSetup({
        group: DEFAULT_CODEX_GROUP,
        model: DEFAULT_CODEX_MODEL,
        routeUrl: RECOMMENDED_RELAY_URL,
      });
      setOneClickResult(res);
      setSelectedModel(res.model);
      onApplied(res);
    } catch (err) {
      setOneClickError(formatError(err));
    } finally {
      setRunningOneClick(false);
    }
  }, [session?.loggedIn, onOpenChange, onRequestLoginForOneClick, onApplied]);

  useEffect(() => {
    if (!open) {
      autoRunTriggeredRef.current = false;
      return;
    }
    setOneClickError(null);
    setOneClickResult(null);
    setManualError(null);
    setManualResult(null);
    setModelNotice(null);
    setModelError(null);
    setShowAdvanced(false);
    setManualModel(currentModel || DEFAULT_CODEX_MODEL);
    setSelectedModel(currentModel || DEFAULT_CODEX_MODEL);
    if (currentBaseUrl) {
      const matched = routes.find((r) =>
        currentBaseUrl.startsWith(r.url.replace(/\/$/, "")),
      );
      if (matched) {
        setSelectedRoute(matched.url);
        setUseCustomUrl(false);
      } else {
        setSelectedRoute(RECOMMENDED_RELAY_URL);
      }
    } else {
      setSelectedRoute(RECOMMENDED_RELAY_URL);
    }
  }, [open, currentBaseUrl, currentModel, routes]);

  // If user clicked "登录并一键配置", automatically run one-click setup once logged in & dialog reopens.
  useEffect(() => {
    if (open && autoRunOneClick && session?.loggedIn && !autoRunTriggeredRef.current) {
      autoRunTriggeredRef.current = true;
      void handleOneClickSetup();
    }
  }, [open, autoRunOneClick, session?.loggedIn, handleOneClickSetup]);

  useEffect(() => {
    if (open && showAdvanced && advancedTab === "model" && !modelPrefs && !loadingModels) {
      void loadModels();
    }
  }, [open, showAdvanced, advancedTab, modelPrefs, loadingModels, loadModels]);

  const filteredModels = useMemo(() => {
    const list = modelPrefs?.models ?? [];
    const q = modelQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.id.toLowerCase().includes(q));
  }, [modelPrefs?.models, modelQuery]);

  const handleSaveManual = async (skipVerify = false) => {
    const key = manualApiKey.trim();
    if (!key) {
      setManualError("请先粘贴以 sk- 开头的 API Key");
      return;
    }
    const targetUrl = useCustomUrl ? customUrl.trim() : selectedRoute;
    if (!targetUrl) {
      setManualError("请填写接口地址（例如 https://ai.doysin.com）");
      return;
    }

    setSavingManual(true);
    setManualError(null);
    setManualResult(null);
    try {
      const res = await codexApplyRelayConfig({
        manualApiKey: key,
        routeUrl: targetUrl,
        providerName:
          currentProvider && currentProvider !== "openai" ? currentProvider : "WBZ",
        model: manualModel.trim() || DEFAULT_CODEX_MODEL,
        reasoningEffort: "high",
        verbosity: "low",
        enableRemoteCompaction: true,
        enableRequestCompression: true,
        skipVerify,
        autoRestartCodex: true,
        autoRecoverSessions: true,
      });
      setManualResult(res);
      onApplied(res);
    } catch (err) {
      setManualError(formatError(err));
    } finally {
      setSavingManual(false);
    }
  };

  const handleSaveModel = async () => {
    if (!selectedModel.trim()) {
      setModelError("请选择或输入默认模型名称");
      return;
    }
    setSavingModel(true);
    setModelError(null);
    setModelNotice(null);
    try {
      const msg = await codexSaveModelPreferences({
        model: selectedModel.trim(),
        reasoningEffort,
        verbosity,
      });
      setModelNotice(msg);
      onModelSaved();
    } catch (err) {
      setModelError(formatError(err));
    } finally {
      setSavingModel(false);
    }
  };

  const routeOptions: RelayRouteInfo[] =
    routes.length > 0
      ? routes
      : [
          {
            id: 1,
            route: "默认主线",
            description: "中转站默认入口",
            url: RELAY_BASE_URL,
            color: "blue",
          },
        ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[500px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        {/* Clean Header */}
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold text-[#0f172a]">
              <Wand2 className="h-4.5 w-4.5 text-[#2563eb]" />
              一键配置 Codex
            </DialogTitle>
            <DialogDescription className="text-[12.5px] text-[#64748b]">
              点一下自动完成令牌创建、线路绑定、默认模型与防冲突优化，无需任何手动设置。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Primary Beginner-Friendly 1-Click Card */}
          <div className="rounded-2xl border border-[#dbeafe] bg-gradient-to-br from-[#f8fbff] to-[#eff6ff]/70 p-4.5">
            <div className="space-y-2.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">默认令牌分组</span>
                <span className="rounded-md bg-white px-2 py-0.5 font-medium text-[#0f172a] ring-1 ring-[#dbeafe]">
                  {DEFAULT_CODEX_GROUP}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">默认对话模型</span>
                <span className="rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-[#1d4ed8] ring-1 ring-[#dbeafe]">
                  {DEFAULT_CODEX_MODEL}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#64748b]">自动生效保障</span>
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#047857]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  自动测通 · 清理旧冲突 · 重启生效
                </span>
              </div>
            </div>

            <Button
              onClick={() => void handleOneClickSetup()}
              disabled={runningOneClick}
              className="mt-4 h-10.5 w-full rounded-xl bg-[#2563eb] text-[13.5px] font-semibold text-white shadow-xs hover:bg-[#1d4ed8] active:scale-[0.99]"
            >
              {runningOneClick ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在自动创建令牌、验证线路并生效...
                </>
              ) : session?.loggedIn ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  一键配置并立即生效
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  登录账号并一键配置
                </>
              )}
            </Button>

            {!session?.loggedIn && (
              <p className="mt-2 text-center text-[11.5px] text-[#64748b]">
                登录中转站账号后会自动继续完成配置，全程只需几秒钟。
              </p>
            )}
          </div>

          {/* 1-Click Error Feedback */}
          {oneClickError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#b91c1c]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{oneClickError}</span>
            </div>
          )}

          {/* 1-Click Success Feedback */}
          {oneClickResult && (
            <div className="space-y-2.5 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-4 text-[12px] text-[#166534]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                  已全部配置好并生效
                </div>
                <span className="rounded bg-white/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#15803d]">
                  {oneClickResult.model}
                </span>
              </div>

              <ul className="space-y-1 text-[11.5px] text-[#15803d]">
                {oneClickResult.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-0.5 text-[#16a34a]">✓</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ul>

              {oneClickResult.verifyWarning && (
                <div className="rounded-lg bg-[#fffbeb] px-2.5 py-1.5 text-[11px] text-[#b45309]">
                  提示：{oneClickResult.verifyWarning}
                </div>
              )}

              {oneClickResult.codexInstalled && !oneClickResult.restartedCodex && (
                <div className="pt-1">
                  <Button
                    size="sm"
                    onClick={() => {
                      onOpenChange(false);
                      onLaunchCodex();
                    }}
                    className="h-8 bg-[#111827] text-[12px] text-white hover:bg-[#1f2937]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    立即打开 Codex
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Collapsible Advanced Options (Hidden by default so beginners aren't overwhelmed) */}
          <div className="border-t border-[#f1f5f9] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-[12px] font-medium text-[#64748b] transition-colors hover:text-[#0f172a]"
            >
              <span>高级选项（手动粘贴 Key / 自选模型 / 切换线路）</span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-3.5 rounded-xl border border-[#e5eaf2] bg-[#fafbfd] p-3.5">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#edf1f7] p-1">
                  <button
                    type="button"
                    onClick={() => setAdvancedTab("manual")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium transition-all",
                      advancedTab === "manual"
                        ? "bg-white text-[#0f172a] shadow-2xs"
                        : "text-[#64748b] hover:text-[#0f172a]",
                    )}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    手动粘贴 Key
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdvancedTab("model")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium transition-all",
                      advancedTab === "model"
                        ? "bg-white text-[#0f172a] shadow-2xs"
                        : "text-[#64748b] hover:text-[#0f172a]",
                    )}
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    切换模型与档位
                  </button>
                </div>

                {advancedTab === "manual" ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[#334155]">
                        API Key（sk- 开头）
                      </label>
                      <Input
                        value={manualApiKey}
                        onChange={(e) => setManualApiKey(e.target.value)}
                        placeholder="sk-xxxxxxxxxxxxxxxx"
                        className="h-9 bg-white font-mono text-[12px]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11.5px] font-medium text-[#334155]">
                          接口地址
                        </label>
                        <button
                          type="button"
                          onClick={() => setUseCustomUrl((v) => !v)}
                          className="text-[11px] text-[#2563eb] hover:underline"
                        >
                          {useCustomUrl ? "选内置加速线路" : "填其他中转站地址"}
                        </button>
                      </div>
                      {useCustomUrl ? (
                        <Input
                          value={customUrl}
                          onChange={(e) => setCustomUrl(e.target.value)}
                          placeholder="https://your-relay-domain.com"
                          className="h-9 bg-white font-mono text-[12px]"
                        />
                      ) : (
                        <div
                          className={cn(
                            "grid gap-2",
                            routeOptions.length > 1 ? "grid-cols-2" : "grid-cols-1",
                          )}
                        >
                          {routeOptions.map((route) => {
                            const active = selectedRoute === route.url;
                            return (
                              <button
                                key={route.url}
                                type="button"
                                onClick={() => setSelectedRoute(route.url)}
                                className={cn(
                                  "rounded-lg border px-2.5 py-2 text-left transition-all",
                                  active
                                    ? "border-[#2563eb] bg-[#eff6ff]"
                                    : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]",
                                )}
                              >
                                <div className="truncate text-[12px] font-medium text-[#0f172a]">
                                  {route.route}
                                </div>
                                <div className="truncate font-mono text-[10.5px] text-[#64748b]">
                                  {route.url.replace(/^https?:\/\//, "")}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[#334155]">
                        默认模型
                      </label>
                      <Input
                        value={manualModel}
                        onChange={(e) => setManualModel(e.target.value)}
                        placeholder={DEFAULT_CODEX_MODEL}
                        className="h-8.5 bg-white font-mono text-[12px]"
                      />
                    </div>

                    {manualError && (
                      <div className="space-y-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[11.5px] text-[#b91c1c]">
                        <p>{manualError}</p>
                        <button
                          type="button"
                          onClick={() => void handleSaveManual(true)}
                          disabled={savingManual}
                          className="text-[11px] font-medium text-[#991b1b] underline"
                        >
                          跳过在线检测，强制写入配置
                        </button>
                      </div>
                    )}

                    {manualResult && (
                      <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3 py-2 text-[11.5px] text-[#166534]">
                        <div className="font-semibold">
                          ✓ 已验证并生效（模型：{manualResult.configuredModel || DEFAULT_CODEX_MODEL}）
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#15803d]">
                          {manualResult.restartedCodex
                            ? "已自动重启 Codex Desktop 使新 Key 立刻生效。"
                            : "已写入并清理旧认证冲突，打开 Codex 即可使用。"}
                        </div>
                      </div>
                    )}

                    <Button
                      size="sm"
                      onClick={() => void handleSaveManual(false)}
                      disabled={savingManual || !manualApiKey.trim()}
                      className="h-9 w-full bg-[#111827] text-[12px] text-white hover:bg-[#1f2937]"
                    >
                      {savingManual && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {savingManual ? "正在验证 Key 并生效..." : "验证 Key 并立即生效"}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-medium text-[#334155]">
                        可用模型（{modelPrefs?.models.length ?? 0} 个）
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadModels()}
                        disabled={loadingModels}
                        className="inline-flex items-center gap-1 text-[11px] text-[#64748b] hover:text-[#0f172a]"
                      >
                        <RefreshCw
                          className={cn("h-3 w-3", loadingModels && "animate-spin")}
                        />
                        刷新目录
                      </button>
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                      <Input
                        value={modelQuery}
                        onChange={(e) => setModelQuery(e.target.value)}
                        placeholder="搜索模型名称..."
                        className="h-8.5 bg-white pl-8 text-[12px]"
                      />
                    </div>

                    {loadingModels && !modelPrefs ? (
                      <div className="flex h-20 items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[11.5px] text-[#64748b]">
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                        正在拉取模型列表...
                      </div>
                    ) : filteredModels.length > 0 ? (
                      <div className="max-h-[135px] space-y-1 overflow-y-auto rounded-lg border border-[#e5eaf2] bg-white p-1">
                        {filteredModels.map((item) => {
                          const active = item.id === selectedModel;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setSelectedModel(item.id)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] transition-colors",
                                active
                                  ? "bg-[#eff6ff] font-semibold text-[#1d4ed8]"
                                  : "text-[#334155] hover:bg-[#f8fafc]",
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
                      placeholder="或直接输入模型 ID"
                      className="h-8.5 bg-white font-mono text-[12px]"
                    />

                    <div className="grid grid-cols-4 gap-1.5">
                      {REASONING_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setReasoningEffort(opt.value)}
                          className={cn(
                            "h-8 rounded-md border text-[11.5px] font-medium transition-all",
                            reasoningEffort === opt.value
                              ? "border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]"
                              : "border-[#e2e8f0] bg-white text-[#475569]",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {VERBOSITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setVerbosity(opt.value)}
                          className={cn(
                            "h-8 rounded-md border text-[11.5px] font-medium transition-all",
                            verbosity === opt.value
                              ? "border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]"
                              : "border-[#e2e8f0] bg-white text-[#475569]",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {modelError && (
                      <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[11.5px] text-[#b91c1c]">
                        {modelError}
                      </div>
                    )}

                    {modelNotice && (
                      <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3 py-2 text-[11.5px] text-[#166534]">
                        ✓ {modelNotice}
                      </div>
                    )}

                    <Button
                      size="sm"
                      onClick={() => void handleSaveModel()}
                      disabled={savingModel || !selectedModel.trim()}
                      className="h-9 w-full bg-[#111827] text-[12px] text-white hover:bg-[#1f2937]"
                    >
                      {savingModel && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      保存模型与档位
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
