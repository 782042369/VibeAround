import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  KeyRound,
  Loader2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
  Zap,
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
  codexSaveModelPreferences,
  formatError,
  relayCreateToken,
  relayListTokens,
  type ApplyRelayConfigResult,
  type CodexModelPreferences,
  type RelayRouteInfo,
  type RelaySessionSnapshot,
  type RelayTokenInfo,
} from "@/lib/launcherApi";
import { RELAY_BASE_URL } from "@/lib/guides";
import { cn } from "@/lib/utils";

const RECOMMENDED_CDN_URL = "https://cdn-ai.939593.xyz";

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

type ConfigTab = "endpoint" | "model";

export function TokenConfigDialog({
  open,
  session,
  routes,
  currentProvider,
  currentBaseUrl,
  currentModel,
  onOpenChange,
  onApplied,
  onModelSaved,
  onRequestLogin,
  onOpenSessionRecovery,
}: {
  open: boolean;
  session: RelaySessionSnapshot | null;
  routes: RelayRouteInfo[];
  currentProvider: string;
  currentBaseUrl: string | null;
  currentModel?: string | null;
  onOpenChange: (open: boolean) => void;
  onApplied: (result: ApplyRelayConfigResult) => void;
  onModelSaved: () => void;
  onRequestLogin: () => void;
  onOpenSessionRecovery: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ConfigTab>("endpoint");

  // --- Endpoint & Token states ---
  const [tokens, setTokens] = useState<RelayTokenInfo[]>([]);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [creatingToken, setCreatingToken] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useState<number | null>(null);
  const [manualApiKey, setManualApiKey] = useState("");
  const [useManualKey, setUseManualKey] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState(
    routes.find((r) => r.url.includes("cdn"))?.url ||
      routes[1]?.url ||
      routes[0]?.url ||
      RECOMMENDED_CDN_URL,
  );
  const [providerName, setProviderName] = useState(
    currentProvider && currentProvider !== "openai" ? currentProvider : "WBZ",
  );
  const [enableRemoteCompaction, setEnableRemoteCompaction] = useState(true);
  const [enableRequestCompression, setEnableRequestCompression] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [applying, setApplying] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplyRelayConfigResult | null>(null);

  // --- Model & Reasoning states ---
  const [modelPrefs, setModelPrefs] = useState<CodexModelPreferences | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [selectedModel, setSelectedModel] = useState(currentModel || "");
  const [reasoningEffort, setReasoningEffort] = useState("high");
  const [verbosity, setVerbosity] = useState("low");
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    if (!session?.loggedIn) return;
    setLoadingTokens(true);
    setError(null);
    try {
      const list = await relayListTokens();
      setTokens(list);
      const firstActive = list.find((t) => t.status === 1) ?? list[0];
      if (firstActive) {
        setSelectedTokenId((prev) =>
          prev && list.some((t) => t.id === prev) ? prev : firstActive.id,
        );
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoadingTokens(false);
    }
  }, [session?.loggedIn]);

  const loadModels = useCallback(async () => {
    setLoadingModels(true);
    setModelError(null);
    try {
      const data = await codexFetchRelayModels();
      setModelPrefs(data);
      setSelectedModel(data.currentModel || data.models[0]?.id || "");
      setReasoningEffort(data.currentReasoningEffort || "high");
      setVerbosity(data.currentVerbosity || "low");
      if (data.fetchError) setModelError(data.fetchError);
    } catch (err) {
      setModelError(formatError(err));
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveTab("endpoint");
    setResult(null);
    setError(null);
    setStatusHint(null);
    setModelQuery("");
    setModelNotice(null);
    setModelError(null);
    setEnableRemoteCompaction(true);
    setEnableRequestCompression(true);
    setProviderName(
      currentProvider && currentProvider !== "openai" ? currentProvider : "WBZ",
    );
    if (currentBaseUrl) {
      const matched = routes.find((r) =>
        currentBaseUrl.startsWith(r.url.replace(/\/$/, "")),
      );
      if (matched) setSelectedRoute(matched.url);
    } else if (routes.length > 0) {
      setSelectedRoute(
        routes.find((r) => r.url.includes("cdn"))?.url ||
          routes[1]?.url ||
          routes[0].url,
      );
    } else {
      setSelectedRoute(RECOMMENDED_CDN_URL);
    }
    if (session?.loggedIn) {
      void loadTokens();
    }
    void loadModels();
  }, [
    open,
    session?.loggedIn,
    currentProvider,
    currentBaseUrl,
    routes,
    loadTokens,
    loadModels,
  ]);

  const filteredModels = useMemo(() => {
    const list = modelPrefs?.models ?? [];
    const q = modelQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.id.toLowerCase().includes(q));
  }, [modelPrefs?.models, modelQuery]);

  const handleCreateCodexToken = async (): Promise<RelayTokenInfo | null> => {
    setCreatingToken(true);
    setError(null);
    try {
      const updated = await relayCreateToken({
        name: `ZhixingAi-Codex-${new Date().toISOString().slice(5, 10)}`,
        group: session?.user?.group || "",
      });
      setTokens(updated);
      const created = updated.find((t) => t.status === 1) ?? updated[0] ?? null;
      if (created) {
        setSelectedTokenId(created.id);
        setUseManualKey(false);
      }
      return created;
    } catch (err) {
      setError(formatError(err));
      return null;
    } finally {
      setCreatingToken(false);
    }
  };

  const handleApply = async (autoCreateIfMissing = false) => {
    setApplying(true);
    setError(null);
    setStatusHint(null);
    try {
      let targetToken = tokens.find((t) => t.id === selectedTokenId) ?? null;

      if (!useManualKey && !targetToken && session?.loggedIn && autoCreateIfMissing) {
        setStatusHint("正在为你自动创建 Codex 专用令牌...");
        targetToken = await handleCreateCodexToken();
        if (!targetToken) {
          return;
        }
      }

      if (!useManualKey && !targetToken) {
        setError("请选择一个中转站令牌，或点击「一键配好」自动创建");
        return;
      }

      setStatusHint("正在备份并写入 ~/.codex/config.toml...");
      const res = await codexApplyRelayConfig({
        tokenId: useManualKey ? undefined : targetToken?.id,
        fallbackKey: useManualKey ? undefined : targetToken?.key,
        manualApiKey: useManualKey ? manualApiKey.trim() : undefined,
        routeUrl: selectedRoute || RECOMMENDED_CDN_URL,
        providerName: providerName.trim() || "WBZ",
        enableRemoteCompaction,
        enableRequestCompression,
      });
      setResult(res);
      onApplied(res);
      void loadModels();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setApplying(false);
      setStatusHint(null);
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
            route: "大陆优化-CDN",
            description: "默认主线",
            url: RELAY_BASE_URL,
            color: "blue",
          },
          {
            id: 2,
            route: "阿里云 CDN 优化",
            description: "推荐办公线路",
            url: RECOMMENDED_CDN_URL,
            color: "green",
          },
        ];

  const activeToken = tokens.find((t) => t.id === selectedTokenId) ?? tokens[0] ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4 pr-11">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <KeyRound className="h-4 w-4 text-[#2563eb]" />
              配置 Codex 端点与模型
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              统一配置中转令牌、加速线路、远程压缩与默认模型档位，自动备份原有配置并防止 401 冲突。
            </DialogDescription>
          </DialogHeader>

          {/* Segmented Tabs */}
          <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-[#edf1f7] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("endpoint")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12.5px] font-medium transition-all",
                activeTab === "endpoint"
                  ? "bg-white text-[#0f172a] shadow-2xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <KeyRound className="h-3.5 w-3.5" />
              中转端点与令牌
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("model")}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12.5px] font-medium transition-all",
                activeTab === "model"
                  ? "bg-white text-[#0f172a] shadow-2xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <Cpu className="h-3.5 w-3.5" />
              默认模型与档位
              {(selectedModel || currentModel) && (
                <span className="max-w-[110px] truncate rounded bg-[#eff6ff] px-1.5 py-0.5 font-mono text-[10px] text-[#1d4ed8]">
                  {selectedModel || currentModel}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {activeTab === "endpoint" ? (
            <>
              {!session?.loggedIn && !useManualKey ? (
                <div className="rounded-xl border border-[#dbeafe] bg-[#f8fbff] p-4 text-center">
                  <p className="text-[13px] font-medium text-[#0f172a]">
                    登录中转站后，可全自动创建令牌并一键完成端点配置
                  </p>
                  <p className="mt-1 text-[12px] text-[#64748b]">
                    免手动复制粘贴，默认自动开启远程压缩与阿里云 CDN 办公线路。
                  </p>
                  <div className="mt-3 flex items-center justify-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        onOpenChange(false);
                        onRequestLogin();
                      }}
                      className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                    >
                      立即登录账号
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setUseManualKey(true)}
                    >
                      手动粘贴 sk- 令牌
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {/* One-Click Auto Setup Banner (when logged in & not manual) */}
                  {session?.loggedIn && !useManualKey && (
                    <div className="rounded-xl border border-[#dbeafe] bg-gradient-to-br from-[#f8fbff] to-[#eff6ff]/70 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0f172a]">
                            <Wand2 className="h-4 w-4 text-[#2563eb]" />
                            推荐：一键全自动配置好
                          </div>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-[#475569]">
                            自动绑定{" "}
                            <span className="font-medium text-[#0f172a]">
                              {activeToken ? `令牌「${activeToken.name}」` : "新建 Codex 专用令牌"}
                            </span>{" "}
                            与{" "}
                            <span className="font-mono text-[#1d4ed8]">
                              {selectedRoute.replace(/^https?:\/\//, "")}
                            </span>
                            ，默认开启远程压缩（v2）并自动清理认证冲突。
                          </p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => void handleApply(true)}
                          disabled={applying || loadingTokens}
                          className="shrink-0 bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                        >
                          {applying ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {applying ? "配置中..." : "一键配好"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Route Selection */}
                  <div className="space-y-2">
                    <label className="text-[12px] font-medium text-[#334155]">
                      加速线路
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {routeOptions.map((route) => {
                        const active = selectedRoute === route.url;
                        const isCdn = route.url.includes("cdn");
                        return (
                          <button
                            key={route.url}
                            type="button"
                            onClick={() => setSelectedRoute(route.url)}
                            className={cn(
                              "flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-all",
                              active
                                ? "border-[#2563eb] bg-[#eff6ff] ring-1 ring-[#2563eb]/20"
                                : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]",
                            )}
                          >
                            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0f172a]">
                              <Zap
                                className={cn(
                                  "h-3.5 w-3.5",
                                  active ? "text-[#2563eb]" : "text-[#94a3b8]",
                                )}
                              />
                              {route.route}
                              {isCdn && (
                                <span className="rounded bg-[#ecfdf5] px-1 py-0.5 text-[9.5px] font-medium text-[#047857]">
                                  推荐
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 truncate font-mono text-[11px] text-[#64748b]">
                              {route.url.replace(/^https?:\/\//, "")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Token Selection */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium text-[#334155]">
                        API 令牌
                      </label>
                      <div className="flex items-center gap-2">
                        {session?.loggedIn && !useManualKey && (
                          <>
                            <button
                              type="button"
                              onClick={() => void loadTokens()}
                              disabled={loadingTokens}
                              className="inline-flex items-center gap-1 text-[11.5px] text-[#64748b] hover:text-[#0f172a]"
                            >
                              <RefreshCw
                                className={cn(
                                  "h-3 w-3",
                                  loadingTokens && "animate-spin",
                                )}
                              />
                              刷新
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCreateCodexToken()}
                              disabled={creatingToken}
                              className="inline-flex items-center gap-1 rounded-md bg-[#eff6ff] px-2 py-0.5 text-[11.5px] font-medium text-[#2563eb] hover:bg-[#dbeafe]"
                            >
                              {creatingToken ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Plus className="h-3 w-3" />
                              )}
                              新建令牌
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setUseManualKey((v) => !v)}
                          className="text-[11.5px] text-[#2563eb] hover:underline"
                        >
                          {useManualKey ? "从账号列表选择" : "手动粘贴 Key"}
                        </button>
                      </div>
                    </div>

                    {useManualKey ? (
                      <Input
                        value={manualApiKey}
                        onChange={(e) => setManualApiKey(e.target.value)}
                        placeholder="sk-xxxxxxxxxxxxxxxx"
                        className="h-9 font-mono text-[12.5px]"
                      />
                    ) : loadingTokens ? (
                      <div className="flex h-16 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] text-[12px] text-[#64748b]">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
                        正在加载账号令牌...
                      </div>
                    ) : tokens.length === 0 ? (
                      <div className="flex items-center justify-between rounded-lg border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-3.5 py-3">
                        <span className="text-[12px] text-[#475569]">
                          当前账号暂无令牌，点击上方「一键配好」会自动创建
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleCreateCodexToken()}
                          disabled={creatingToken}
                          className="h-7 shrink-0 text-[11.5px]"
                        >
                          {creatingToken ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Plus className="h-3 w-3" />
                          )}
                          立即创建
                        </Button>
                      </div>
                    ) : (
                      <div className="max-h-[140px] space-y-1.5 overflow-y-auto pr-1">
                        {tokens.map((token) => {
                          const active = token.id === selectedTokenId;
                          return (
                            <button
                              key={token.id}
                              type="button"
                              onClick={() => setSelectedTokenId(token.id)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-all",
                                active
                                  ? "border-[#2563eb] bg-[#eff6ff]"
                                  : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]",
                              )}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-[12.5px] font-medium text-[#0f172a]">
                                    {token.name}
                                  </span>
                                  {token.group && (
                                    <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 text-[10px] text-[#475569]">
                                      {token.group}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-[#64748b]">
                                  {token.maskedKey}
                                </div>
                              </div>
                              <span className="shrink-0 text-[11px] font-medium text-[#059669]">
                                {token.unlimitedQuota ? "无限额" : "限额"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Default Remote Compression & Network Optimization */}
                  <div className="space-y-2 rounded-xl border border-[#e5eaf2] bg-[#f8fafc] p-3.5">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0f172a]">
                      <Minimize2 className="h-3.5 w-3.5 text-[#2563eb]" />
                      远程压缩与稳定连接优化（默认开启）
                    </div>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white px-3 py-2 ring-1 ring-[#e2e8f0]">
                      <input
                        type="checkbox"
                        checked={enableRemoteCompaction}
                        onChange={(e) => setEnableRemoteCompaction(e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-[#cbd5e1] accent-[#2563eb]"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#0f172a]">
                          开启远程上下文压缩
                          <span className="rounded bg-[#eff6ff] px-1.5 py-0.5 font-mono text-[10px] text-[#1d4ed8]">
                            remote_compaction = &quot;v2&quot;
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#64748b]">
                          长会话优先调用远端 Compact 接口压缩历史上下文，显著省额度且不易断联
                        </div>
                      </div>
                    </label>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white px-3 py-2 ring-1 ring-[#e2e8f0]">
                      <input
                        type="checkbox"
                        checked={enableRequestCompression}
                        onChange={(e) => setEnableRequestCompression(e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-[#cbd5e1] accent-[#2563eb]"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#0f172a]">
                          开启请求体流压缩
                          <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] text-[#475569]">
                            enable_request_compression
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#64748b]">
                          压缩大代码上下文上传体积，降低中转链路延迟
                        </div>
                      </div>
                    </label>

                    <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#047857]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      写入时自动移除冲突的 requires_openai_auth 字段，防止 401 鉴权报错
                    </div>
                  </div>

                  {/* Advanced Provider ID (collapsed by default) */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#64748b] hover:text-[#0f172a]"
                    >
                      {showAdvanced ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      高级选项（端点标识：{providerName || "WBZ"}）
                    </button>
                    {showAdvanced && (
                      <div className="mt-2 space-y-1.5 rounded-lg border border-[#e2e8f0] bg-white p-3">
                        <label className="text-[11.5px] font-medium text-[#334155]">
                          Codex 端点名称（model_provider）
                        </label>
                        <Input
                          value={providerName}
                          onChange={(e) => setProviderName(e.target.value)}
                          placeholder="默认 WBZ"
                          className="h-8.5 font-mono text-[12px]"
                        />
                        <p className="text-[11px] text-[#64748b]">
                          保持默认值 WBZ 即可与历史会话无缝兼容，一般无需修改。
                        </p>
                      </div>
                    )}
                  </div>
                </>
              )}

              {statusHint && (
                <div className="flex items-center gap-2 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-[12px] text-[#1d4ed8]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {statusHint}
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
                  {error}
                </div>
              )}

              {result && (
                <div className="space-y-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                      Codex 端点已全部配置完成（{result.providerName}）
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("model")}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#2563eb] hover:underline"
                    >
                      调整默认模型
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-white/80 px-2 py-0.5 font-mono text-[#15803d]">
                      {result.baseUrl}
                    </span>
                    <span className="rounded bg-white/80 px-2 py-0.5 text-[#15803d]">
                      远程压缩：{result.remoteCompactionEnabled ? "已开启 (v2)" : "已关闭"}
                    </span>
                    <span className="rounded bg-white/80 px-2 py-0.5 text-[#15803d]">
                      请求压缩：{result.requestCompressionEnabled ? "已开启" : "已关闭"}
                    </span>
                    {result.cleanedAuthConflict && (
                      <span className="rounded bg-white/80 px-2 py-0.5 text-[#047857]">
                        已自动消除 401 认证冲突
                      </span>
                    )}
                  </div>
                  {result.hiddenThreads > 0 && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-white/90 px-3 py-2 text-[#0f172a]">
                      <span className="text-[11.5px]">
                        检测到 <strong>{result.hiddenThreads}</strong> 条旧端点历史会话未显示
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenSessionRecovery();
                        }}
                        className="h-7 border-[#2563eb]/40 text-[11.5px] text-[#2563eb] hover:bg-[#eff6ff]"
                      >
                        <Sparkles className="h-3 w-3" />
                        一键找回
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {(session?.loggedIn || useManualKey) && (
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="outline" onClick={() => onOpenChange(false)}>
                    关闭
                  </Button>
                  <Button
                    onClick={() => void handleApply(true)}
                    disabled={
                      applying ||
                      (useManualKey ? !manualApiKey.trim() : false)
                    }
                    className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                  >
                    {applying && <Loader2 className="h-4 w-4 animate-spin" />}
                    {applying ? "正在配置..." : "保存并写入端点配置"}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Model Search + Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-medium text-[#334155]">
                    默认模型（已从 {modelPrefs?.activeProvider || providerName || "WBZ"} 同步{" "}
                    {modelPrefs?.models.length ?? 0} 个可用模型）
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadModels()}
                    disabled={loadingModels}
                    className="inline-flex items-center gap-1 text-[11.5px] text-[#64748b] hover:text-[#0f172a]"
                  >
                    <RefreshCw className={cn("h-3 w-3", loadingModels && "animate-spin")} />
                    重新同步
                  </button>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                  <Input
                    value={modelQuery}
                    onChange={(e) => setModelQuery(e.target.value)}
                    placeholder="搜索模型名称，例如 gpt-5.6 / gpt-6 / claude..."
                    className="h-9 border-[#dbe2ec] pl-8 text-[12.5px]"
                  />
                </div>

                {loadingModels && !modelPrefs ? (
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

              {modelError && (
                <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
                  {modelError}
                </div>
              )}

              {modelNotice && (
                <div className="flex items-center gap-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-[12px] text-[#166534]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16a34a]" />
                  <span>{modelNotice}（重启或新建对话后生效）</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  关闭
                </Button>
                <Button
                  onClick={() => void handleSaveModel()}
                  disabled={savingModel || !selectedModel.trim()}
                  className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                >
                  {savingModel && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  保存默认模型配置
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
