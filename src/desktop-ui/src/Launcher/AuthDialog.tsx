import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  UserPlus,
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
  formatError,
  relayLogin,
  relayLoginWithToken,
  relayRegister,
  relaySendVerificationCode,
  relayVerify2fa,
  type RelaySessionSnapshot,
  type RelaySiteStatus,
} from "@/lib/launcherApi";
import { RELAY_BASE_URL } from "@/lib/guides";
import { cn } from "@/lib/utils";
import relayLogoUrl from "../../../../Logo.png";

type AuthMode = "login" | "register";

export function AuthDialog({
  open,
  initialMode = "login",
  siteStatus,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  initialMode?: AuthMode;
  siteStatus: RelaySiteStatus | null;
  onOpenChange: (open: boolean) => void;
  onSuccess: (session: RelaySessionSnapshot) => void;
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [useTokenLogin, setUseTokenLogin] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [email, setEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [affCode, setAffCode] = useState("");
  const [tokenUserId, setTokenUserId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [awaiting2fa, setAwaiting2fa] = useState(false);
  const [twoFaCode, setTwoFaCode] = useState("");
  const [twoFaPrompt, setTwoFaPrompt] = useState<string | null>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const emailVerificationRequired = siteStatus?.emailVerification ?? false;
  const siteName = siteStatus?.systemName || "知行Ai 中转站";
  const baseUrl = siteStatus?.baseUrl || RELAY_BASE_URL;

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setAwaiting2fa(false);
      setTwoFaCode("");
      setTwoFaPrompt(null);
      setError(null);
      setNotice(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const handleSendCode = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim() || !email.includes("@")) {
      setError("请先填写有效的电子邮箱");
      return;
    }
    setSendingCode(true);
    try {
      const msg = await relaySendVerificationCode(email.trim(), baseUrl);
      setNotice(msg);
      setCountdown(60);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      let snapshot: RelaySessionSnapshot | null = null;
      if (awaiting2fa) {
        if (!twoFaCode.trim()) {
          throw new Error("请输入 6 位两步验证码");
        }
        snapshot = await relayVerify2fa(twoFaCode.trim());
      } else if (mode === "login") {
        if (useTokenLogin) {
          const parsedId = Number.parseInt(tokenUserId.trim(), 10);
          if (!Number.isFinite(parsedId) || parsedId <= 0) {
            throw new Error("请输入有效的数字用户 ID");
          }
          snapshot = await relayLoginWithToken({
            baseUrl,
            userId: parsedId,
            accessToken: accessToken.trim(),
          });
        } else {
          const outcome = await relayLogin({
            baseUrl,
            username: username.trim(),
            password,
          });
          if (outcome.require2fa) {
            setAwaiting2fa(true);
            setTwoFaPrompt(
              outcome.message || "该账号已开启两步验证，请输入验证器中的 6 位动态码",
            );
            setTwoFaCode("");
            return;
          }
          snapshot = outcome.session;
        }
      } else {
        if (password.length < 8) {
          throw new Error("密码长度不能少于 8 位");
        }
        if (password !== confirmPassword) {
          throw new Error("两次输入的密码不一致");
        }
        if (emailVerificationRequired && !verificationCode.trim()) {
          throw new Error("请输入邮箱收到的验证码");
        }
        const outcome = await relayRegister({
          baseUrl,
          username: username.trim(),
          password,
          email: email.trim(),
          verificationCode: verificationCode.trim(),
          affCode: affCode.trim() || undefined,
        });
        if (outcome.require2fa) {
          setAwaiting2fa(true);
          setTwoFaPrompt(outcome.message || "请输入两步验证码完成登录");
          return;
        }
        snapshot = outcome.session;
      }

      if (!snapshot) {
        throw new Error("登录未返回有效会话，请重试");
      }
      onSuccess(snapshot);
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[430px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-gradient-to-b from-[#f8fafd] to-white px-6 pb-4 pt-6">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <img
                src={relayLogoUrl}
                alt=""
                className="h-10 w-10 rounded-xl border border-[#e2e8f0] object-cover shadow-xs"
              />
              <div>
                <DialogTitle className="text-[16px] font-semibold text-[#0f172a]">
                  {mode === "login" ? "登录中转站账号" : "注册中转站账号"}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-[12px] text-[#64748b]">
                  {siteName} · {baseUrl.replace(/^https?:\/\//, "")}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="mt-4 grid grid-cols-2 rounded-lg bg-[#f1f5f9] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setNotice(null);
              }}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium transition-all",
                mode === "login"
                  ? "bg-white text-[#0f172a] shadow-xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <KeyRound className="h-3.5 w-3.5" />
              账号登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setUseTokenLogin(false);
                setError(null);
                setNotice(null);
              }}
              className={cn(
                "flex h-8 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium transition-all",
                mode === "register"
                  ? "bg-white text-[#0f172a] shadow-xs"
                  : "text-[#64748b] hover:text-[#0f172a]",
              )}
            >
              <UserPlus className="h-3.5 w-3.5" />
              新用户注册
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-3.5 overflow-y-auto px-6 pb-6 pt-4">
          {awaiting2fa ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-[#dbeafe] bg-[#eff6ff] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#1e40af]">
                {twoFaPrompt || "请输入两步验证器中的 6 位动态码或备用恢复码。"}
              </div>
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  两步验证码（2FA）
                </label>
                <Input
                  value={twoFaCode}
                  onChange={(e) => setTwoFaCode(e.target.value)}
                  placeholder="请输入 6 位数字验证码"
                  autoFocus
                  required
                  className="h-10 border-[#dbe2ec] bg-white text-center font-mono text-[16px] tracking-[0.25em]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setAwaiting2fa(false);
                  setTwoFaCode("");
                  setError(null);
                }}
                className="text-[12px] font-medium text-[#64748b] hover:text-[#0f172a]"
              >
                ← 返回修改账号密码
              </button>
            </div>
          ) : mode === "login" && !useTokenLogin ? (
            <>
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  用户名 / 邮箱
                </label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入中转站用户名"
                  autoFocus
                  required
                  className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  密码
                </label>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入登录密码"
                    required
                    className="h-9 border-[#dbe2ec] bg-white pr-9 text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#475569]"
                    tabIndex={-1}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {!awaiting2fa && mode === "login" && useTokenLogin && (
            <>
              <div className="rounded-lg border border-[#dbeafe] bg-[#eff6ff] px-3 py-2 text-[11.5px] leading-relaxed text-[#1e40af]">
                可在中转站「个人设置 → 安全设置」中查看用户 ID 与系统访问令牌。
              </div>
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  用户 ID（数字）
                </label>
                <Input
                  value={tokenUserId}
                  onChange={(e) => setTokenUserId(e.target.value)}
                  placeholder="例如：1234"
                  required
                  className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  个人访问令牌（Access Token）
                </label>
                <Input
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="粘贴个人访问令牌"
                  required
                  className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                />
              </div>
            </>
          )}

          {!awaiting2fa && mode === "register" && (
            <>
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  用户名
                </label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="设置登录用户名"
                  autoFocus
                  required
                  className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#334155]">
                  {emailVerificationRequired ? "电子邮箱" : "电子邮箱（选填）"}
                </label>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    required={emailVerificationRequired}
                    className="h-9 flex-1 border-[#dbe2ec] bg-white text-[13px]"
                  />
                  {emailVerificationRequired && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={sendingCode || countdown > 0 || !email.trim()}
                      onClick={() => void handleSendCode()}
                      className="h-9 shrink-0 border-[#cbd5e1] bg-[#f8fafc] px-3 text-[12px] font-medium text-[#334155] hover:bg-[#f1f5f9]"
                    >
                      {sendingCode ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="h-3.5 w-3.5" />
                      )}
                      {countdown > 0 ? `${countdown}s 后重发` : "发送验证码"}
                    </Button>
                  )}
                </div>
              </div>

              {emailVerificationRequired && (
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#334155]">
                    邮箱验证码
                  </label>
                  <Input
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value)}
                    placeholder="请输入邮箱收到的 6 位验证码"
                    required
                    className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#334155]">
                    登录密码
                  </label>
                  <Input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 8 位"
                    required
                    className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium text-[#334155]">
                    确认密码
                  </label>
                  <Input
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="再次输入密码"
                    required
                    className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[#64748b]">
                  邀请码（选填）
                </label>
                <Input
                  value={affCode}
                  onChange={(e) => setAffCode(e.target.value)}
                  placeholder="如有好友邀请码可填写"
                  className="h-9 border-[#dbe2ec] bg-white text-[13px]"
                />
              </div>
            </>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3 py-2 text-[12px] text-[#166534]">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting}
            className="h-10 w-full rounded-lg bg-[#2563eb] text-[13px] font-medium text-white shadow-xs hover:bg-[#1d4ed8]"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {awaiting2fa
              ? submitting
                ? "正在验证..."
                : "验证并登录"
              : mode === "login"
                ? submitting
                  ? "正在登录..."
                  : "登录并同步余额"
                : submitting
                  ? "正在注册并登录..."
                  : "完成注册并登录"}
          </Button>

          <div className="flex items-center justify-between pt-1 text-[11.5px] text-[#64748b]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-[#10b981]" />
              凭证仅加密存于本机
            </span>
            {mode === "login" && (
              <button
                type="button"
                onClick={() => {
                  setUseTokenLogin((v) => !v);
                  setError(null);
                }}
                className="font-medium text-[#2563eb] hover:underline"
              >
                {useTokenLogin ? "切换回账号密码登录" : "使用 Access Token 登录"}
              </button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
