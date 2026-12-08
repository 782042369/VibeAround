import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Wrench,
  XCircle,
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
  codexFixConfigIssues,
  codexRunConfigDoctor,
  formatError,
  type ConfigDoctorReport,
  type ConfigFixResult,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

export function ConfigDoctorDialog({
  open,
  onOpenChange,
  onFixed,
  onOpenTokenConfig,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFixed: () => void;
  onOpenTokenConfig: () => void;
}) {
  const [report, setReport] = useState<ConfigDoctorReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [fixResult, setFixResult] = useState<ConfigFixResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await codexRunConfigDoctor();
      setReport(data);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFixResult(null);
    void runScan();
  }, [open, runScan]);

  const handleFix = async (issueIds: string[], labelKey: string) => {
    setFixingId(labelKey);
    setError(null);
    try {
      const res = await codexFixConfigIssues(issueIds);
      setFixResult(res);
      setReport(res.report);
      onFixed();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setFixingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Stethoscope className="h-4 w-4 text-[#2563eb]" />
              Codex 配置体检与一键修复
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              自动排查 TOML 语法、401 鉴权冲突、远程压缩配置、SQLite 数据库健康度与跨端点隐藏会话。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="flex h-36 items-center justify-center text-[12.5px] text-[#64748b]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
              正在全面体检本机 Codex 配置与数据...
            </div>
          ) : report ? (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3.5 py-2.5">
                  <div className="text-[11px] text-[#64748b]">通过项</div>
                  <div className="mt-0.5 font-mono text-[18px] font-bold tabular-nums text-[#059669]">
                    {report.okCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3.5 py-2.5">
                  <div className="text-[11px] text-[#64748b]">建议优化</div>
                  <div className="mt-0.5 font-mono text-[18px] font-bold tabular-nums text-[#d97706]">
                    {report.warningCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e5eaf2] bg-[#f8fafc] px-3.5 py-2.5">
                  <div className="text-[11px] text-[#64748b]">异常项</div>
                  <div className="mt-0.5 font-mono text-[18px] font-bold tabular-nums text-[#dc2626]">
                    {report.errorCount}
                  </div>
                </div>
              </div>

              {/* Check Items */}
              <div className="space-y-2">
                {report.checks.map((item) => {
                  const isOk = item.status === "ok";
                  const isErr = item.status === "error";
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        "rounded-xl border px-3.5 py-3 transition-colors",
                        isOk
                          ? "border-[#e5eaf2] bg-white"
                          : isErr
                            ? "border-[#fecaca] bg-[#fffafa]"
                            : "border-[#fde68a] bg-[#fffdf5]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 shrink-0">
                            {isOk ? (
                              <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                            ) : isErr ? (
                              <XCircle className="h-4 w-4 text-[#dc2626]" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 text-[#d97706]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-[#0f172a]">
                              {item.title}
                            </div>
                            <div className="mt-0.5 text-[12px] text-[#334155]">
                              {item.summary}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#64748b]">
                              {item.detail}
                            </div>
                          </div>
                        </div>

                        {item.fixable ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={fixingId !== null}
                            onClick={() => void handleFix([item.id], item.id)}
                            className="h-7 shrink-0 border-[#2563eb]/40 bg-white px-2.5 text-[11.5px] text-[#2563eb] hover:bg-[#eff6ff]"
                          >
                            {fixingId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Wrench className="h-3 w-3" />
                            )}
                            {item.fixLabel || "修复"}
                          </Button>
                        ) : item.id === "provider_endpoint" && !isOk ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onOpenChange(false);
                              onOpenTokenConfig();
                            }}
                            className="h-7 shrink-0 text-[11.5px]"
                          >
                            去配置
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#047857]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                所有自动修复都会先在 ~/.codex/backups/ 生成时间戳完整备份，随时可恢复
              </div>
            </>
          ) : null}

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {fixResult && fixResult.steps.length > 0 && (
            <div className="space-y-1 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3 text-[12px] text-[#166534]">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                已完成 {fixResult.fixedIds.length} 项自动修复
              </div>
              {fixResult.steps.map((s) => (
                <div key={s} className="text-[11.5px] text-[#15803d]">
                  • {s}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={loading || fixingId !== null}
              onClick={() => void runScan()}
              className="text-[12px] text-[#64748b] hover:text-[#0f172a]"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              重新体检
            </Button>

            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              {report && report.fixableCount > 0 && (
                <Button
                  disabled={fixingId !== null}
                  onClick={() => void handleFix([], "__all__")}
                  className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                >
                  {fixingId === "__all__" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {fixingId === "__all__"
                    ? "正在修复..."
                    : `一键修复全部 ${report.fixableCount} 项`}
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
