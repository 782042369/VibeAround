import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, Loader2, RefreshCw, WifiOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatError,
  relayCheckRoutes,
  type RelayRouteLatency,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

export function RouteSpeedDialog({
  open,
  onOpenChange,
  onSelectRouteForSync,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectRouteForSync: () => void;
}) {
  const [routes, setRoutes] = useState<RelayRouteLatency[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runProbe = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const results = await relayCheckRoutes();
      setRoutes(results);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void runProbe();
    }
  }, [open, runProbe]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Activity className="h-4 w-4 text-[#2563eb]" />
              中转站线路测速
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              实时检测各办公加速节点连通性与响应延迟，推荐优先使用延迟最低的线路。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          {loading && routes.length === 0 ? (
            <div className="flex h-28 items-center justify-center text-[12.5px] text-[#64748b]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
              正在测试中转站各节点延迟...
            </div>
          ) : (
            <div className="space-y-2.5">
              {routes.map((item, idx) => (
                <div
                  key={item.url}
                  className={cn(
                    "flex items-center justify-between rounded-xl border px-4 py-3",
                    idx === 0 && item.ok
                      ? "border-[#bbf7d0] bg-[#f0fdf4]/70"
                      : "border-[#e2e8f0] bg-white",
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {item.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-[#10b981]" />
                      ) : (
                        <WifiOff className="h-4 w-4 text-[#ef4444]" />
                      )}
                      <span className="text-[13px] font-semibold text-[#0f172a]">
                        {item.route}
                      </span>
                      {idx === 0 && item.ok && (
                        <span className="rounded-full bg-[#10b981] px-2 py-0.5 text-[10px] font-medium text-white">
                          推荐
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-[#64748b]">
                      {item.url}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {item.ok && item.latencyMs != null ? (
                      <span
                        className={cn(
                          "font-mono text-[13px] font-bold tabular-nums",
                          item.latencyMs < 200
                            ? "text-[#059669]"
                            : item.latencyMs < 500
                              ? "text-[#d97706]"
                              : "text-[#dc2626]",
                        )}
                      >
                        {item.latencyMs} ms
                      </span>
                    ) : (
                      <span className="text-[11.5px] font-medium text-[#dc2626]">
                        不可达
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runProbe()}
              disabled={loading}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              重新测速
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
              <Button
                onClick={() => {
                  onOpenChange(false);
                  onSelectRouteForSync();
                }}
                className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                去切换 Codex 线路
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
