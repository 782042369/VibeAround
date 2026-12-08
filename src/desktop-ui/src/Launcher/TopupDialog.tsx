import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Gift,
  Loader2,
  QrCode,
  RefreshCw,
  Sparkles,
  Wallet,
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
import { openExternalUrl } from "@/lib/api";
import { GATEWAY_TOPUP_URL } from "@/lib/guides";
import {
  formatError,
  relayCalcTopupAmount,
  relayGetSession,
  relayGetTopupInfo,
  relayRedeemCode,
  relayStartOnlinePay,
  type RelayPayStartResult,
  type RelayRedeemResult,
  type RelaySessionSnapshot,
  type RelayTopupInfo,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

type TopupTab = "pay" | "redeem";

export function TopupDialog({
  open,
  initialTab = "pay",
  session,
  onOpenChange,
  onSessionUpdated,
  onRequestLogin,
}: {
  open: boolean;
  initialTab?: TopupTab;
  session: RelaySessionSnapshot | null;
  onOpenChange: (open: boolean) => void;
  onSessionUpdated: (session: RelaySessionSnapshot) => void;
  onRequestLogin: () => void;
}) {
  const [tab, setTab] = useState<TopupTab>(initialTab);
  const [info, setInfo] = useState<RelayTopupInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);

  // Online pay state
  const [amountInput, setAmountInput] = useState("10");
  const [selectedMethod, setSelectedMethod] = useState("");
  const [payableMoney, setPayableMoney] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payResult, setPayResult] = useState<RelayPayStartResult | null>(null);
  const [paidConfirmed, setPaidConfirmed] = useState(false);
  const [refreshingAfterPay, setRefreshingAfterPay] = useState(false);
  const quotaBeforePayRef = useRef<number | null>(null);

  // Redemption code state
  const [code, setCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemResult, setRedeemResult] = useState<RelayRedeemResult | null>(
    null,
  );

  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const loadTopupInfo = useCallback(async () => {
    if (!session?.loggedIn) return;
    setLoadingInfo(true);
    setError(null);
    setAuthExpired(false);
    try {
      const data = await relayGetTopupInfo();
      setInfo(data);
      if (data.payMethods.length > 0) {
        setSelectedMethod((prev) =>
          prev && data.payMethods.some((m) => m.type === prev)
            ? prev
            : data.payMethods[0].type,
        );
      }
      if (data.amountOptions.length > 0) {
        setAmountInput((prev) => {
          const parsed = Number.parseInt(prev, 10);
          return Number.isFinite(parsed) && parsed >= data.minTopup
            ? prev
            : String(data.amountOptions[0]);
        });
      }
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      if (
        msg.toLowerCase().includes("unauthorized") ||
        msg.includes("过期") ||
        msg.includes("重新登录")
      ) {
        setAuthExpired(true);
      }
    } finally {
      setLoadingInfo(false);
    }
  }, [session?.loggedIn]);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setAuthExpired(false);
      setPayResult(null);
      setPaidConfirmed(false);
      setRedeemResult(null);
      if (session?.loggedIn) {
        void loadTopupInfo();
      }
    }
  }, [open, initialTab, session?.loggedIn, loadTopupInfo]);

  // Debounced payable amount preview
  useEffect(() => {
    if (!open || !session?.loggedIn || tab !== "pay" || !selectedMethod) return;
    const parsed = Number.parseInt(amountInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setPayableMoney(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCalculating(true);
      void relayCalcTopupAmount(parsed, selectedMethod)
        .then((money) => {
          if (!cancelled) setPayableMoney(money);
        })
        .catch(() => {
          if (!cancelled) setPayableMoney(null);
        })
        .finally(() => {
          if (!cancelled) setCalculating(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, session?.loggedIn, tab, amountInput, selectedMethod]);

  // Auto-poll balance every 3 seconds while waiting for QR scan completion!
  useEffect(() => {
    if (!open || !payResult || paidConfirmed) return;
    const baseline = quotaBeforePayRef.current;
    if (baseline == null) return;

    const interval = window.setInterval(() => {
      void relayGetSession(true)
        .then((fresh) => {
          if (fresh.loggedIn && fresh.user) {
            onSessionUpdated(fresh);
            if (fresh.user.quota > baseline) {
              setPaidConfirmed(true);
            }
          }
        })
        .catch(() => {});
    }, 3000);

    return () => window.clearInterval(interval);
  }, [open, payResult, paidConfirmed, onSessionUpdated]);

  const handleStartPay = async () => {
    const parsed = Number.parseInt(amountInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("请输入有效的整数充值额度");
      return;
    }
    if (!selectedMethod) {
      setError("请选择一种支付方式");
      return;
    }
    setPaying(true);
    setError(null);
    setPayResult(null);
    setPaidConfirmed(false);
    quotaBeforePayRef.current = session?.user?.quota ?? null;
    try {
      const res = await relayStartOnlinePay({
        amount: parsed,
        paymentMethod: selectedMethod,
      });
      setPayResult(res);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setPaying(false);
    }
  };

  const handleRefreshBalanceAfterPay = async () => {
    setRefreshingAfterPay(true);
    try {
      const fresh = await relayGetSession(true);
      onSessionUpdated(fresh);
      if (
        quotaBeforePayRef.current != null &&
        fresh.user &&
        fresh.user.quota > quotaBeforePayRef.current
      ) {
        setPaidConfirmed(true);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRefreshingAfterPay(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setRedeeming(true);
    setError(null);
    setRedeemResult(null);
    try {
      const res = await relayRedeemCode(code.trim());
      setRedeemResult(res);
      setCode("");
      onSessionUpdated(res.session);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setRedeeming(false);
    }
  };

  const presets = info?.amountOptions ?? [10, 20, 50, 100];
  const hasPayMethods = (info?.payMethods.length ?? 0) > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[470px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="shrink-0 border-b border-[#edf1f7] bg-[#f8fafd] px-6 pb-4 pt-5">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <div>
                <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
                  <Wallet className="h-4 w-4 text-[#2563eb]" />
                  在线充值与激活码兑换
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-[12px] text-[#64748b]">
                  {session?.loggedIn && session.user
                    ? `当前余额 ${session.user.balanceFormatted}（${session.user.displayName}）`
                    : "登录后可直接扫码支付或兑换卡密"}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="mt-3.5 grid grid-cols-2 rounded-lg bg-[#eef2f6] p-1">
            <button
              type="button"
              onClick={() => {
                setTab("pay");
                setError(null);
              }}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium transition-all",
                tab === "pay"
                  ? "bg-white text-[#0f172a] shadow-xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <CreditCard className="h-3.5 w-3.5" />
              在线充值
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("redeem");
                setError(null);
              }}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium transition-all",
                tab === "redeem"
                  ? "bg-white text-[#0f172a] shadow-xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <Gift className="h-3.5 w-3.5" />
              兑换激活码
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {!session?.loggedIn || authExpired ? (
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-5 text-center">
              <p className="text-[13px] font-medium text-[#0f172a]">
                {authExpired ? "当前登录凭证已过期，请重新登录" : "请先登录中转站账号"}
              </p>
              <p className="mt-1 text-[12px] text-[#64748b]">
                登录后即可直接生成微信官方收款码扫码支付，并自动同步余额。
              </p>
              <Button
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onRequestLogin();
                }}
                className="mt-3 bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                {authExpired ? "重新登录账号" : "去登录账号"}
              </Button>
            </div>
          ) : tab === "pay" ? (
            <>
              {loadingInfo && !info ? (
                <div className="flex h-36 items-center justify-center text-[12.5px] text-[#64748b]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
                  正在获取中转站支付通道...
                </div>
              ) : !hasPayMethods ? (
                <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-5 text-center">
                  <p className="text-[13px] font-medium text-[#0f172a]">
                    当前站点暂未开放直连在线支付通道
                  </p>
                  <p className="mt-1 text-[12px] text-[#64748b]">
                    你可以切换至「兑换激活码」核销卡密，或前往中转站网页钱包页操作。
                  </p>
                  <div className="mt-3.5 flex items-center justify-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTab("redeem")}
                    >
                      去兑换激活码
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        void openExternalUrl(
                          info?.topupLink || GATEWAY_TOPUP_URL,
                        )
                      }
                      className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                    >
                      打开网页钱包
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ) : payResult?.mode === "qrcode" && payResult.qrCodeUrl ? (
                /* In-App Native WeChat Pay QR Code Panel */
                <div className="flex flex-col items-center space-y-3.5 rounded-2xl border border-[#e2e8f0] bg-[#fafbfd] p-5 text-center">
                  {paidConfirmed ? (
                    <div className="space-y-2 py-4">
                      <CheckCircle2 className="mx-auto h-12 w-12 text-[#10b981]" />
                      <div className="text-[15px] font-bold text-[#0f172a]">
                        支付成功，余额已自动到账
                      </div>
                      <div className="text-[12.5px] text-[#64748b]">
                        当前最新余额：
                        <strong className="font-mono text-[#0f172a]">
                          {session.user?.balanceFormatted}
                        </strong>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => {
                          setPayResult(null);
                          setPaidConfirmed(false);
                        }}
                        className="mt-2 bg-[#111827] text-white hover:bg-[#1f2937]"
                      >
                        继续充值
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0f172a]">
                        <QrCode className="h-4 w-4 text-[#07C160]" />
                        请使用微信扫码完成支付
                      </div>
                      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-3.5 shadow-xs">
                        <QRCodeSVG
                          value={payResult.qrCodeUrl}
                          size={188}
                          level="M"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-[13px] font-semibold text-[#0f172a]">
                          充值额度 ${payResult.amount}
                          {payResult.money || payableMoney
                            ? ` · 实付 ¥${payResult.money || payableMoney}`
                            : ""}
                        </div>
                        {payResult.tradeNo && (
                          <div className="font-mono text-[10.5px] text-[#94a3b8]">
                            订单号：{payResult.tradeNo}
                          </div>
                        )}
                        <div className="text-[11.5px] text-[#059669]">
                          支付完成后将自动检测并刷新余额
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPayResult(null)}
                          className="h-8 border-[#dbe2ec] bg-white text-[12px]"
                        >
                          修改金额
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void handleRefreshBalanceAfterPay()}
                          disabled={refreshingAfterPay}
                          className="h-8 bg-[#07C160] text-[12px] text-white hover:bg-[#06ad56]"
                        >
                          <RefreshCw
                            className={cn(
                              "h-3.5 w-3.5",
                              refreshingAfterPay && "animate-spin",
                            )}
                          />
                          我已支付，刷新余额
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <>
                  {/* Preset Amount Buttons */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium text-[#334155]">
                        选择充值额度（最低 {info?.minTopup ?? 1}）
                      </label>
                      {payableMoney && (
                        <span className="text-[12px] text-[#64748b]">
                          预计实付{" "}
                          <strong className="font-mono text-[14px] font-bold text-[#0f172a]">
                            {selectedMethod === "stripe" ? "$" : "¥"}
                            {payableMoney}
                          </strong>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {presets.slice(0, 8).map((val) => {
                        const active = amountInput === String(val);
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setAmountInput(String(val))}
                            className={cn(
                              "h-9 rounded-lg border font-mono text-[13px] font-semibold tabular-nums transition-all active:scale-[0.98]",
                              active
                                ? "border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8] ring-1 ring-[#2563eb]/20"
                                : "border-[#e2e8f0] bg-white text-[#334155] hover:border-[#cbd5e1]",
                            )}
                          >
                            ${val}
                          </button>
                        );
                      })}
                    </div>

                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[12.5px] text-[#94a3b8]">
                        $
                      </span>
                      <Input
                        type="number"
                        min={info?.minTopup ?? 1}
                        step={1}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="或输入自定义整数额度"
                        className="h-9 border-[#dbe2ec] pl-7 font-mono text-[13px]"
                      />
                      {calculating && (
                        <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#94a3b8]" />
                      )}
                    </div>
                  </div>

                  {/* Payment Channels */}
                  <div className="space-y-2">
                    <label className="text-[12px] font-medium text-[#334155]">
                      支付方式
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {info?.payMethods.map((method) => {
                        const active = selectedMethod === method.type;
                        return (
                          <button
                            key={method.type}
                            type="button"
                            onClick={() => setSelectedMethod(method.type)}
                            className={cn(
                              "flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-all active:scale-[0.99]",
                              active
                                ? "border-[#2563eb] bg-[#eff6ff] ring-1 ring-[#2563eb]/15"
                                : "border-[#e2e8f0] bg-white hover:border-[#cbd5e1]",
                            )}
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: method.color || "#2563eb",
                              }}
                            />
                            <span className="truncate text-[13px] font-medium text-[#0f172a]">
                              {method.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {payResult?.mode === "redirect" && (
                    <div className="space-y-2.5 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[12px] text-[#166534]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="h-4 w-4 text-[#16a34a]" />
                        已拉起支付页面（额度 ${payResult.amount}
                        {payResult.money ? ` · ¥${payResult.money}` : ""}）
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[#15803d]">
                          完成支付后点击右侧立即同步最新余额
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleRefreshBalanceAfterPay()}
                          disabled={refreshingAfterPay}
                          className="h-7.5 border-[#86efac] bg-white text-[11.5px] text-[#15803d] hover:bg-[#f0fdf4]"
                        >
                          <RefreshCw
                            className={cn(
                              "h-3 w-3",
                              refreshingAfterPay && "animate-spin",
                            )}
                          />
                          我已支付，刷新余额
                        </Button>
                      </div>
                    </div>
                  )}

                  <Button
                    type="button"
                    onClick={() => void handleStartPay()}
                    disabled={paying || !selectedMethod}
                    className={cn(
                      "h-10 w-full text-[13px] font-medium text-white shadow-xs active:scale-[0.99]",
                      selectedMethod === "wechat_direct"
                        ? "bg-[#07C160] hover:bg-[#06ad56]"
                        : "bg-[#2563eb] hover:bg-[#1d4ed8]",
                    )}
                  >
                    {paying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : selectedMethod === "wechat_direct" ? (
                      <QrCode className="h-4 w-4" />
                    ) : (
                      <CreditCard className="h-4 w-4" />
                    )}
                    {paying
                      ? "正在生成支付订单..."
                      : selectedMethod === "wechat_direct"
                        ? payableMoney
                          ? `生成微信收款码（¥${payableMoney}）`
                          : "生成微信收款码"
                        : payableMoney
                          ? `立即拉起支付（${selectedMethod === "stripe" ? "$" : "¥"}${payableMoney}）`
                          : "立即拉起支付"}
                  </Button>
                </>
              )}
            </>
          ) : (
            <form onSubmit={handleRedeem} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  输入兑换码 / 卡密
                </label>
                <div className="flex gap-2">
                  <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="粘贴激活码，立即充入当前账号"
                    disabled={redeeming}
                    className="h-9 flex-1 border-[#dbe2ec] font-mono text-[12.5px]"
                  />
                  <Button
                    type="submit"
                    disabled={redeeming || !code.trim()}
                    className="h-9 shrink-0 bg-[#111827] px-4 text-[12.5px] text-white hover:bg-[#1f2937]"
                  >
                    {redeeming ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    立即兑换
                  </Button>
                </div>
              </div>

              {redeemResult && (
                <div className="flex items-start gap-2 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-3 text-[12.5px] text-[#166534]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" />
                  <div>
                    <div className="font-semibold">
                      兑换成功，已到账 {redeemResult.addedFormatted}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[#15803d]">
                      当前最新余额：{redeemResult.session.user?.balanceFormatted}
                    </div>
                  </div>
                </div>
              )}

              {info?.topupLink && (
                <div className="rounded-lg bg-[#f8fafc] px-3.5 py-2.5 text-[12px] text-[#475569]">
                  需要购买兑换卡密？
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(info.topupLink)}
                    className="ml-1.5 inline-flex items-center gap-0.5 font-medium text-[#2563eb] hover:underline"
                  >
                    前往卡密商城
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              )}
            </form>
          )}

          {error && !authExpired && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-[#f1f5f9] pt-3 text-[11.5px] text-[#64748b]">
            <span>需要企业开票或查看历史订单？</span>
            <button
              type="button"
              onClick={() => void openExternalUrl(GATEWAY_TOPUP_URL)}
              className="inline-flex items-center gap-1 font-medium text-[#2563eb] hover:underline"
            >
              前往中转站网页端
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
