import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  AppleLogo,
  ArrowDown,
  ArrowUpRight,
  CheckCircle,
  ClockCounterClockwise,
  Cpu,
  CreditCard,
  Desktop,
  DownloadSimple,
  HardDrives,
  Lightning,
  Pulse,
  ShieldCheck,
  SlidersHorizontal,
  Sparkle,
  Translate,
  WindowsLogo,
  Wrench,
} from "@phosphor-icons/react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";

import { HeroWebGLCanvas } from "./components/HeroWebGLCanvas";
import { MagneticButton } from "./components/MagneticButton";

const CompressionWebGL = lazy(() =>
  import("./components/CompressionWebGL").then((m) => ({
    default: m.CompressionWebGL,
  })),
);
import {
  RELEASE_INFO,
  detectInitialPlatform,
  refineDetectedPlatform,
  type DetectedPlatform,
} from "./lib/platform";

interface WorkflowStage {
  id: string;
  index: string;
  title: string;
  headline: string;
  summary: string;
  highlights: string[];
  metricLabel: string;
  metricValue: string;
}

const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    id: "install",
    index: "01",
    title: "安装与更新",
    headline: "国内直连更新，不用到处找安装包",
    summary:
      "打开就能自动检查最新版本，下载完自动校验并原地升级。手快点重了也不会重复下载，原有记录和设置都完好留着。",
    highlights: [
      "自动复用缓存，不重复下载",
      "新版本一键原地升级",
      "升级完整保留聊天记录",
    ],
    metricLabel: "更新体验",
    metricValue: "一键完成",
  },
  {
    id: "i18n",
    index: "02",
    title: "中文界面",
    headline: "一键切简体中文，随时恢复原版",
    summary:
      "全界面切为简体中文，菜单、设置和提示都更顺眼。如果不习惯，随时点一下就能恢复英文原版。",
    highlights: [
      "全界面原生简体中文",
      "修改前自动备份原程序",
      "重启软件立即生效",
    ],
    metricLabel: "语言切换",
    metricValue: "随时可逆",
  },
  {
    id: "endpoint",
    index: "03",
    title: "中转与加速",
    headline: "登录账号就配好，不用复制密钥",
    summary:
      "登录中转账号后自动连好高速线路、配好访问权限，顺手把远程压缩也一并打开，省心又稳定。",
    highlights: [
      "免手动填复杂密钥",
      "默认选好高速办公线路",
      "每次修改自动留备份",
    ],
    metricLabel: "推荐线路",
    metricValue: "高速直连",
  },
  {
    id: "sessions",
    index: "04",
    title: "找回旧聊天",
    headline: "换完线路或账号，旧对话全找回来",
    summary:
      "切换线路后发现左侧历史聊天不见了？点一下自动把之前的项目和所有对话完整合并回来。",
    highlights: [
      "历史聊天记录一条不丢",
      "修复前自动完整备份",
      "全程可视化无需手动搬运",
    ],
    metricLabel: "恢复方式",
    metricValue: "无损合并",
  },
];

const DEMO_EXTENSIONS = [
  { name: "网页浏览与检索", tag: "常用扩展", defaultOn: true },
  { name: "文档与知识库读取", tag: "办公技能", defaultOn: true },
  { name: "数据分析与图表", tag: "办公技能", defaultOn: true },
  { name: "桌面自动化操作", tag: "进阶能力", defaultOn: false },
];

const REASONING_TIERS = [
  { id: "fast", label: "轻量极速" },
  { id: "balanced", label: "均衡日常" },
  { id: "deep", label: "深度分析" },
  { id: "max", label: "复杂难题" },
] as const;

export function App() {
  const reduce = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const workflowRef = useRef<HTMLElement>(null);
  const compressionRef = useRef<HTMLElement>(null);
  const toolsRef = useRef<HTMLElement>(null);
  const downloadRef = useRef<HTMLElement>(null);

  const scrollProgressRef = useRef(0);
  const compressionScrollRef = useRef(0.5);

  // Page-wide optical scroll progress hairline
  const { scrollYProgress: pageProgress } = useScroll();
  const smoothPageProgress = useSpring(pageProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  // Hero multi-layer scroll parallax
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const smoothHeroScroll = useSpring(heroScroll, {
    stiffness: 140,
    damping: 26,
    mass: 0.35,
  });
  const heroTextY = useTransform(smoothHeroScroll, [0, 1], [0, -92]);
  const heroTextOpacity = useTransform(smoothHeroScroll, [0, 0.78], [1, 0.15]);
  const heroTextScale = useTransform(smoothHeroScroll, [0, 1], [1, 0.965]);

  useMotionValueEvent(heroScroll, "change", (latest) => {
    scrollProgressRef.current = latest;
  });

  // Workflow section parallax (opposing column speeds + internal studio photo glide)
  const { scrollYProgress: workflowScroll } = useScroll({
    target: workflowRef,
    offset: ["start end", "end start"],
  });
  const smoothWorkflowScroll = useSpring(workflowScroll, {
    stiffness: 120,
    damping: 24,
  });
  const workflowLeftY = useTransform(smoothWorkflowScroll, [0, 1], [28, -28]);
  const workflowRightY = useTransform(smoothWorkflowScroll, [0, 1], [-22, 22]);
  const chipImgY = useTransform(smoothWorkflowScroll, [0, 1], [-40, 40]);
  const chipImgScale = useTransform(smoothWorkflowScroll, [0, 1], [1.14, 1.02]);

  // Optical compression section parallax
  const { scrollYProgress: compressionScroll } = useScroll({
    target: compressionRef,
    offset: ["start end", "end start"],
  });
  const smoothCompressionScroll = useSpring(compressionScroll, {
    stiffness: 120,
    damping: 24,
  });
  const compressionTextY = useTransform(smoothCompressionScroll, [0, 1], [32, -32]);
  const compressionStageY = useTransform(smoothCompressionScroll, [0, 1], [-24, 24]);

  useMotionValueEvent(compressionScroll, "change", (latest) => {
    compressionScrollRef.current = latest;
  });

  // Bento Grid parallax (internal optical glass glide + subtle staggered column drift)
  const { scrollYProgress: toolsScroll } = useScroll({
    target: toolsRef,
    offset: ["start end", "end start"],
  });
  const smoothToolsScroll = useSpring(toolsScroll, {
    stiffness: 120,
    damping: 24,
  });
  const glassImgY = useTransform(smoothToolsScroll, [0, 1], [-36, 36]);
  const glassImgScale = useTransform(smoothToolsScroll, [0, 1], [1.14, 1.02]);
  const bentoAccentY = useTransform(smoothToolsScroll, [0, 1], [26, -26]);
  const bentoMidY = useTransform(smoothToolsScroll, [0, 1], [38, -24]);

  // Download Hub ambient glow parallax
  const { scrollYProgress: downloadScroll } = useScroll({
    target: downloadRef,
    offset: ["start end", "end end"],
  });
  const downloadCardsY = useTransform(downloadScroll, [0, 1], [34, 0]);

  const [platform, setPlatform] = useState<DetectedPlatform>(() =>
    detectInitialPlatform(),
  );
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [pulseCount, setPulseCount] = useState(0);
  const [mcpToggles, setMcpToggles] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(DEMO_EXTENSIONS.map((s) => [s.name, s.defaultOn])),
  );
  const [selectedTier, setSelectedTier] =
    useState<(typeof REASONING_TIERS)[number]["id"]>("deep");
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    void refineDetectedPlatform(detectInitialPlatform()).then((refined) => {
      if (active) setPlatform(refined);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCopyPageLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePrimaryHeroAction = () => {
    if (platform.kind === "mobile") {
      void handleCopyPageLink();
    }
  };

  const activeStage = WORKFLOW_STAGES[activeStageIdx];
  const isMac =
    platform.kind === "macos-arm64" || platform.kind === "macos-x64";
  const isWin = platform.kind === "windows";

  return (
    <div className="min-h-[100dvh] bg-[#06070a] text-[#f5f6f8]">
      {/* 1. Sticky Apple Optical-Glass Navigation (64px height cap, single line) */}
      <header className="fixed top-0 right-0 left-0 z-40 h-16 border-b border-white/[0.08] bg-[#06070a]/72 backdrop-blur-2xl">
        {/* Razor-thin cobalt scroll progress hairline */}
        {!reduce && (
          <motion.div
            aria-hidden="true"
            style={{ scaleX: smoothPageProgress }}
            className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px] origin-left bg-gradient-to-r from-[#2997ff]/40 via-[#2997ff] to-[#8cd0ff]"
          />
        )}
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between px-6">
          <a href="#" className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="VibeWbz"
              className="h-7 w-7 rounded-lg ring-1 ring-white/15"
            />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#f5f6f8]">
              VibeWbz
            </span>
          </a>

          <nav
            aria-label="主导航"
            className="hidden items-center gap-8 text-[13.5px] font-medium text-[#98a3b8] md:flex"
          >
            <a
              href="#workflow"
              className="transition-colors hover:text-[#f5f6f8]"
            >
              核心功能
            </a>
            <a
              href="#compression"
              className="transition-colors hover:text-[#f5f6f8]"
            >
              远程压缩
            </a>
            <a href="#tools" className="transition-colors hover:text-[#f5f6f8]">
              工具箱
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <a
              href={RELEASE_INFO.relayPortalUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1 text-[13px] font-medium text-[#98a3b8] transition-colors hover:text-[#f5f6f8] sm:inline-flex"
            >
              中转站
              <ArrowUpRight className="h-3.5 w-3.5" weight="bold" />
            </a>
            <a
              href={platform.canDirectDownload ? platform.downloadUrl : "#download"}
              download={platform.canDirectDownload ? platform.fileName : undefined}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#2997ff] px-4 text-[13px] font-semibold text-[#04070d] transition-all hover:bg-[#4dabff] active:scale-[0.98]"
            >
              <DownloadSimple className="h-4 w-4" weight="bold" />
              {isMac ? "下载 macOS 版" : isWin ? "下载 Windows 版" : "获取客户端"}
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* 2. Full-Viewport WebGL2 Keynote Hero */}
        <section
          ref={heroRef}
          className="relative flex min-h-[100dvh] items-center overflow-hidden pt-20 pb-14"
        >
          {/* Live Interactive 3D Liquid-Titanium Core & 5,200 GPU Particles */}
          <HeroWebGLCanvas scrollProgressRef={scrollProgressRef} />

          {/* Subtle vignette so left typography maintains WCAG AAA contrast */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_48%,transparent_12%,rgba(6,7,10,0.68)_66%,rgba(6,7,10,0.94)_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#06070a] to-transparent"
          />

          <div className="relative z-10 mx-auto w-full max-w-[1280px] px-6">
            <motion.div
              style={
                reduce
                  ? undefined
                  : {
                      y: heroTextY,
                      opacity: heroTextOpacity,
                      scale: heroTextScale,
                    }
              }
              className="max-w-[660px] will-change-transform"
            >
              {/* Eyebrow #1: Live Detected Machine Status */}
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="optical-glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[#d7e3f4]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#2997ff]" />
                <span>{platform.badgeText}</span>
                <span className="text-white/25">/</span>
                <span className="font-mono text-[11.5px] text-[#98a3b8]">
                  v{RELEASE_INFO.version}
                </span>
              </motion.div>

              {/* Headline (strictly 2 crisp lines on desktop, natural human copy) */}
              <motion.h1
                initial={reduce ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.72,
                  delay: 0.08,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="mt-6 text-[40px] font-semibold leading-[1.08] tracking-[-0.036em] text-[#f5f6f8] sm:text-[56px] lg:text-[64px]"
              >
                打开 Codex，
                <br />
                <span className="sm:whitespace-nowrap">直接开始干活。</span>
              </motion.h1>

              {/* Concise Subtext (plain, grounded Chinese) */}
              <motion.p
                initial={reduce ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.72,
                  delay: 0.16,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="mt-5 max-w-[44ch] text-[16px] leading-[1.68] text-[#98a3b8] sm:text-[18px]"
              >
                安装更新、中文界面、中转配置、找回聊天记录，都在一个桌面工具里点一下搞定。
              </motion.p>

              {/* Smart UA-Aware CTAs */}
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.72,
                  delay: 0.24,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="mt-8 flex flex-wrap items-center gap-3.5"
              >
                <MagneticButton
                  href={
                    platform.canDirectDownload
                      ? platform.downloadUrl
                      : platform.kind === "mobile"
                        ? undefined
                        : "#download"
                  }
                  download={
                    platform.canDirectDownload ? platform.fileName : undefined
                  }
                  onClick={handlePrimaryHeroAction}
                  className="inline-flex h-12 items-center gap-2.5 whitespace-nowrap rounded-full bg-[#2997ff] px-7 text-[15px] font-semibold text-[#04070d] shadow-[0_12px_36px_-10px_rgba(41,151,255,0.65)] transition-all hover:bg-[#4dabff] active:scale-[0.98]"
                >
                  {isMac ? (
                    <AppleLogo className="h-5 w-5" weight="fill" />
                  ) : platform.kind === "windows" ? (
                    <WindowsLogo className="h-5 w-5" weight="fill" />
                  ) : (
                    <DownloadSimple className="h-5 w-5" weight="bold" />
                  )}
                  <span>
                    {platform.kind === "mobile" && copiedLink
                      ? "已复制下载页链接"
                      : platform.primaryButtonLabel}
                  </span>
                  {platform.canDirectDownload && platform.sizeLabel && (
                    <span className="rounded-full bg-[#04070d]/15 px-2 py-0.5 font-mono text-[11.5px] font-semibold">
                      {platform.sizeLabel}
                    </span>
                  )}
                </MagneticButton>

                <a
                  href="#download"
                  className="optical-glass inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-full px-6 text-[14.5px] font-medium text-[#f5f6f8] transition-all hover:border-white/25 hover:bg-white/[0.08] active:scale-[0.98]"
                >
                  查看全部平台
                  <ArrowDown className="h-4 w-4 text-[#98a3b8]" weight="bold" />
                </a>
              </motion.div>
            </motion.div>
          </div>
        </section>

        {/* 3. Asymmetric Keynote Workflow Stage (Interactive 4-Stage Selector + Studio Hardware Render) */}
        <section ref={workflowRef} id="workflow" className="relative py-24 sm:py-32">
          <div className="mx-auto max-w-[1280px] px-6">
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.35 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-[680px]"
            >
              <h2 className="text-[32px] font-semibold leading-[1.14] tracking-[-0.032em] text-[#f5f6f8] sm:text-[44px]">
                用 Codex 最烦的四件事，
                <br />
                现在点一下就好。
              </h2>
              <p className="mt-4 text-[16px] leading-relaxed text-[#98a3b8]">
                不用背命令，也不用翻配置文件。装上 VibeWbz，每天打开直接写代码、处理文档。
              </p>
            </motion.div>

            <div className="mt-14 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
              {/* Left: 4 Interactive Stage Triggers with opposing vertical parallax */}
              <motion.div
                style={reduce ? undefined : { y: workflowLeftY }}
                className="flex flex-col gap-3 will-change-transform lg:col-span-5"
              >
                {WORKFLOW_STAGES.map((stage, idx) => {
                  const selected = idx === activeStageIdx;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => setActiveStageIdx(idx)}
                      className={`group relative rounded-[20px] px-5 py-4 text-left transition-all duration-300 ${
                        selected
                          ? "border border-[#2997ff]/45 bg-[#111827]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                          : "border border-white/[0.07] bg-[#0c0f16]/70 hover:border-white/15 hover:bg-[#10141f]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span
                            className={`font-mono text-[12px] font-semibold ${
                              selected ? "text-[#2997ff]" : "text-[#64748b]"
                            }`}
                          >
                            {stage.index}
                          </span>
                          <span className="text-[16px] font-semibold text-[#f5f6f8]">
                            {stage.title}
                          </span>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                            selected
                              ? "bg-[#2997ff]/15 text-[#7cc2ff]"
                              : "bg-white/[0.04] text-[#8391a8]"
                          }`}
                        >
                          {stage.metricValue}
                        </span>
                      </div>
                      <p className="mt-2 pl-7 text-[13.5px] leading-relaxed text-[#98a3b8]">
                        {stage.headline}
                      </p>
                    </button>
                  );
                })}
              </motion.div>

              {/* Right: Apple Studio Titanium Render + Live Stage Detail Overlay */}
              <motion.div
                style={reduce ? undefined : { y: workflowRightY }}
                className="titanium-card relative flex min-h-[420px] flex-col justify-between overflow-hidden rounded-[28px] will-change-transform lg:col-span-7"
              >
                <motion.img
                  src="/studio-chip.jpg"
                  alt="VibeWbz 精密桌面引擎硬件渲染图"
                  style={
                    reduce
                      ? undefined
                      : { y: chipImgY, scale: chipImgScale }
                  }
                  className="absolute inset-0 h-full w-full object-cover opacity-85 will-change-transform"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#06070a] via-[#06070a]/55 to-[#06070a]/20"
                />

                <div className="relative z-10 flex items-center justify-between p-6 sm:p-8">
                  <span className="optical-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] font-medium text-[#d7e3f4]">
                    {activeStage.id === "install" && (
                      <DownloadSimple className="h-3.5 w-3.5 text-[#2997ff]" weight="bold" />
                    )}
                    {activeStage.id === "i18n" && (
                      <Translate className="h-3.5 w-3.5 text-[#2997ff]" weight="bold" />
                    )}
                    {activeStage.id === "endpoint" && (
                      <Lightning className="h-3.5 w-3.5 text-[#2997ff]" weight="fill" />
                    )}
                    {activeStage.id === "sessions" && (
                      <ClockCounterClockwise
                        className="h-3.5 w-3.5 text-[#2997ff]"
                        weight="bold"
                      />
                    )}
                    {activeStage.title}
                  </span>

                  <div className="text-right">
                    <div className="text-[11px] text-[#98a3b8]">
                      {activeStage.metricLabel}
                    </div>
                    <div className="font-mono text-[15px] font-semibold text-[#f5f6f8]">
                      {activeStage.metricValue}
                    </div>
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeStage.id}
                    initial={reduce ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? undefined : { opacity: 0, y: -10 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="relative z-10 p-6 pt-24 sm:p-8"
                  >
                    <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-[#f5f6f8] sm:text-[28px]">
                      {activeStage.headline}
                    </h3>
                    <p className="mt-2.5 max-w-[54ch] text-[14.5px] leading-relaxed text-[#b9c4d6]">
                      {activeStage.summary}
                    </p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      {activeStage.highlights.map((item) => (
                        <span
                          key={item}
                          className="optical-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] text-[#e2eaf7]"
                        >
                          <CheckCircle
                            className="h-3.5 w-3.5 shrink-0 text-[#2997ff]"
                            weight="fill"
                          />
                          {item}
                        </span>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            </div>
          </div>
        </section>

        {/* 4. Full-Bleed WebGL Optical Compression Theater */}
        <section
          ref={compressionRef}
          id="compression"
          className="relative border-y border-white/[0.07] bg-[#080a10] py-24 sm:py-32"
        >
          <div className="mx-auto max-w-[1280px] px-6">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
              <motion.div
                style={reduce ? undefined : { y: compressionTextY }}
                className="will-change-transform lg:col-span-5"
              >
                <h2 className="text-[32px] font-semibold leading-[1.14] tracking-[-0.032em] text-[#f5f6f8] sm:text-[44px]">
                  默认打开远程压缩，
                  <br />
                  聊再久也不容易卡顿。
                </h2>
                <p className="mt-4 text-[15.5px] leading-relaxed text-[#98a3b8]">
                  配置完成就会自动开启云端压缩。写长方案、改大项目时，自动把冗长上下文精简下来，既省额度，也更稳定。
                </p>

                <div className="mt-7 space-y-3">
                  <div className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-[#0d111a] px-4 py-3.5">
                    <Pulse
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#2997ff]"
                      weight="bold"
                    />
                    <div>
                      <div className="text-[14px] font-semibold text-[#f5f6f8]">
                        长对话不丢记忆
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#98a3b8]">
                        聊了几十轮依然能记住前面的内容，不用担心对话太长被硬生生截断。
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-[#0d111a] px-4 py-3.5">
                    <ShieldCheck
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#2997ff]"
                      weight="bold"
                    />
                    <div>
                      <div className="text-[14px] font-semibold text-[#f5f6f8]">
                        告别莫名其妙的报错
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#98a3b8]">
                        自动避开账号登录与中转配置的常见冲突，打开就能稳定发消息。
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => setPulseCount((c) => c + 1)}
                    className="optical-glass inline-flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-medium text-[#f5f6f8] transition-all hover:border-[#2997ff]/50 hover:text-[#7cc2ff] active:scale-[0.98]"
                  >
                    <Sparkle className="h-4 w-4 text-[#2997ff]" weight="fill" />
                    演示压缩效果
                  </button>
                </div>
              </motion.div>

              {/* Live WebGL2 22-Ribbon Optical Funnel */}
              <motion.div
                style={reduce ? undefined : { y: compressionStageY }}
                onClick={() => setPulseCount((c) => c + 1)}
                className="titanium-card relative h-[360px] overflow-hidden rounded-[28px] will-change-transform sm:h-[430px] lg:col-span-7"
              >
                <Suspense
                  fallback={
                    <div className="h-full w-full bg-[radial-gradient(circle_at_50%_50%,rgba(41,151,255,0.12),transparent_65%)]" />
                  }
                >
                  <CompressionWebGL
                    pulseTrigger={pulseCount}
                    scrollProgressRef={compressionScrollRef}
                  />
                </Suspense>
                <div className="pointer-events-none absolute inset-x-5 top-5 flex items-center justify-between text-[11.5px] text-[#98a3b8]">
                  <span className="rounded-full bg-[#06070a]/75 px-3 py-1 ring-1 ring-white/10">
                    长对话内容
                  </span>
                  <span className="rounded-full bg-[#2997ff]/15 px-3 py-1 text-[#7cc2ff] ring-1 ring-[#2997ff]/30">
                    云端精简传输
                  </span>
                </div>
                <div className="pointer-events-none absolute inset-x-5 bottom-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#06070a]/78 px-4 py-2.5 text-[12.5px] text-[#b9c4d6] ring-1 ring-white/[0.08] backdrop-blur-md">
                  <span>默认自动开启远程压缩</span>
                  <span className="text-[#7cc2ff]">更省额度 · 更少断联</span>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* 5. Asymmetric 5-Cell Apple Bento Grid (Zero Empty Slots, High Visual Diversity) */}
        <section ref={toolsRef} id="tools" className="py-24 sm:py-32">
          <div className="mx-auto max-w-[1280px] px-6">
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.35 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-[660px]"
            >
              <h2 className="text-[32px] font-semibold leading-[1.14] tracking-[-0.032em] text-[#f5f6f8] sm:text-[44px]">
                日常维护的小工具，
                <br />
                也都顺手备齐了。
              </h2>
            </motion.div>

            {/* 5-Cell Asymmetric Bento: Row 1 (7+5) + Row 2 (4+4+4 -> varied heights/materials, actually 5+7 -> Row 1: 7+5, Row 2: 4+4+4? Even better: 12-col exact 5 cells: Row1 7+5, Row2 4+3+5 so every row is asymmetric!) */}
            <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-12">
              {/* Cell 1 (Wide 7 cols): Config Doctor + Studio Glass Background with internal optical parallax */}
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="titanium-card titanium-card-interactive relative flex min-h-[300px] flex-col justify-between overflow-hidden rounded-[24px] p-7 md:col-span-7"
              >
                <motion.img
                  src="/studio-glass.jpg"
                  alt="精密光学玻璃多层折射渲染图"
                  style={
                    reduce
                      ? undefined
                      : { y: glassImgY, scale: glassImgScale }
                  }
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55 will-change-transform"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080a10]/95 via-[#080a10]/78 to-[#080a10]/35"
                />
                <div className="relative z-10 flex items-center gap-2.5 text-[#2997ff]">
                  <Wrench className="h-5 w-5" weight="bold" />
                  <span className="text-[13px] font-semibold text-[#d7e3f4]">
                    配置体检
                  </span>
                </div>
                <div className="relative z-10 mt-10 max-w-[44ch]">
                  <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-[#f5f6f8]">
                    用着不对劲？先点一下体检。
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[#a8b4c8]">
                    一键检查配置异常、账号冲突和历史记录状态，发现问题直接帮你修好，每次修改前都会自动留备份。
                  </p>
                </div>
              </motion.div>

              {/* Cell 2 (5 cols): Quick Launch Engine (Cobalt Deep Tinted Surface with staggered depth drift) */}
              <motion.div
                style={reduce ? undefined : { y: bentoAccentY }}
                initial={reduce ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.6, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                className="titanium-card-interactive relative flex min-h-[300px] flex-col justify-between overflow-hidden rounded-[24px] border border-[#2997ff]/30 bg-[radial-gradient(120%_100%_at_90%_0%,rgba(41,151,255,0.22)_0%,rgba(12,16,25,0.96)_62%)] p-7 will-change-transform md:col-span-5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[#7cc2ff]">
                    <Lightning className="h-5 w-5" weight="fill" />
                    <span className="text-[13px] font-semibold">
                      快速启动
                    </span>
                  </div>
                  <span className="rounded-full bg-[#2997ff]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#7cc2ff]">
                    支持自动拉起
                  </span>
                </div>

                <div className="mt-8">
                  <h3 className="text-[23px] font-semibold tracking-[-0.025em] text-[#f5f6f8]">
                    关掉拖慢启动的后台项，点开就用。
                  </h3>
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[#a8b4c8]">
                    启动前自动清理残留缓存、精简多余浮窗，也可以设成打开软件自动拉起 Codex。
                  </p>
                </div>
              </motion.div>

              {/* Cell 3 (5 cols): Interactive Extensions & Skills Visual Switcher */}
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.6, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="titanium-card titanium-card-interactive flex flex-col justify-between rounded-[24px] p-7 md:col-span-5"
              >
                <div>
                  <div className="flex items-center gap-2 text-[#2997ff]">
                    <SlidersHorizontal className="h-5 w-5" weight="bold" />
                    <span className="text-[13px] font-semibold text-[#d7e3f4]">
                      扩展与技能管理
                    </span>
                  </div>
                  <h3 className="mt-4 text-[21px] font-semibold tracking-[-0.02em] text-[#f5f6f8]">
                    常用扩展和技能，拨动开关就能管理。
                  </h3>
                </div>

                {/* Live Interactive Micro-Preview */}
                <div className="mt-5 space-y-2">
                  {DEMO_EXTENSIONS.map((item) => {
                    const on = mcpToggles[item.name];
                    return (
                      <div
                        key={item.name}
                        className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#0a0d14] px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="text-[13px] font-medium text-[#e2eaf7]">
                            {item.name}
                          </span>
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] text-[#8b99b0]">
                            {item.tag}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`切换 ${item.name}`}
                          onClick={() =>
                            setMcpToggles((prev) => ({
                              ...prev,
                              [item.name]: !prev[item.name],
                            }))
                          }
                          className={`relative inline-flex h-5 w-9 cursor-pointer items-center rounded-full transition-colors ${
                            on ? "bg-[#2997ff]" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                              on ? "translate-x-4.5" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </motion.div>

              {/* Cell 4 (3 cols): Model Directory & Reasoning Effort */}
              <motion.div
                style={reduce ? undefined : { y: bentoMidY }}
                initial={reduce ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.6, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                className="titanium-card titanium-card-interactive flex flex-col justify-between rounded-[24px] p-7 will-change-transform md:col-span-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-[#2997ff]">
                    <Cpu className="h-5 w-5" weight="bold" />
                    <span className="text-[13px] font-semibold text-[#d7e3f4]">
                      模型与思考深度
                    </span>
                  </div>
                  <h3 className="mt-4 text-[21px] font-semibold tracking-[-0.02em] text-[#f5f6f8]">
                    同步最新模型，按任务轻重切思考深度。
                  </h3>
                </div>

                <div className="mt-6">
                  <div className="mb-2 text-[11.5px] text-[#8b99b0]">
                    默认思考深度
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {REASONING_TIERS.map((tier) => {
                      const active = selectedTier === tier.id;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => setSelectedTier(tier.id)}
                          className={`rounded-xl border px-3 py-2 text-[12.5px] font-medium transition-all ${
                            active
                              ? "border-[#2997ff] bg-[#2997ff]/18 text-[#f5f6f8]"
                              : "border-white/[0.08] bg-[#0a0d14] text-[#8b99b0] hover:border-white/20"
                          }`}
                        >
                          {tier.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>

              {/* Cell 5 (4 cols): Direct WeChat Top-up + Space Cleanup */}
              <motion.div
                initial={reduce ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.6, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="titanium-card titanium-card-interactive flex flex-col justify-between rounded-[24px] p-7 md:col-span-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-[#2997ff]">
                    <HardDrives className="h-5 w-5" weight="bold" />
                    <span className="text-[13px] font-semibold text-[#d7e3f4]">
                      充值与清理
                    </span>
                  </div>
                  <h3 className="mt-4 text-[21px] font-semibold tracking-[-0.02em] text-[#f5f6f8]">
                    微信直接扫码充值，定期给电脑腾空间。
                  </h3>
                  <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#98a3b8]">
                    不用切浏览器，软件里就能看余额、兑激活码、微信扫码充值；还能一键清理缓存日志、无损释放磁盘占用。
                  </p>
                </div>

                <div className="mt-6 flex items-center gap-2.5 text-[12.5px] text-[#b9c4d6]">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#0a0d14] px-3 py-1">
                    <CreditCard className="h-3.5 w-3.5 text-[#2997ff]" weight="bold" />
                    微信扫码直充
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#0a0d14] px-3 py-1">
                    一键空间瘦身
                  </span>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* 6. Smart UA-Aware Download Hub & Verification Matrix */}
        <section
          ref={downloadRef}
          id="download"
          className="relative border-t border-white/[0.07] bg-[radial-gradient(80%_60%_at_50%_0%,rgba(41,151,255,0.12)_0%,rgba(6,7,10,1)_70%)] py-24 sm:py-32"
        >
          <div className="mx-auto max-w-[1040px] px-6">
            <div className="text-center">
              {/* Eyebrow #2 (Max 2 eyebrows across the entire page) */}
              <div className="inline-flex items-center gap-2 rounded-full border border-[#2997ff]/30 bg-[#2997ff]/10 px-3.5 py-1 text-[12px] font-medium text-[#7cc2ff]">
                <Desktop className="h-3.5 w-3.5" weight="bold" />
                {platform.badgeText}
              </div>

              <h2 className="mt-5 text-[34px] font-semibold leading-[1.1] tracking-[-0.035em] text-[#f5f6f8] sm:text-[50px]">
                下载 VibeWbz
              </h2>
              <p className="mx-auto mt-3.5 max-w-[48ch] text-[15.5px] leading-relaxed text-[#98a3b8]">
                {platform.subNote}
              </p>
            </div>

            {/* Platform Cards (Balanced Dual-Platform: macOS + Windows Live Downloads) */}
            <motion.div
              style={reduce ? undefined : { y: downloadCardsY }}
              className="mt-12 grid grid-cols-1 gap-5 will-change-transform md:grid-cols-2"
            >
              {/* macOS Live Release Card */}
              <div
                className={`flex flex-col justify-between rounded-[24px] p-7 transition-all ${
                  isMac
                    ? "border border-[#2997ff]/50 bg-[#0f1624] shadow-[0_24px_64px_-32px_rgba(41,151,255,0.5)]"
                    : "titanium-card"
                }`}
              >
                <div>
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`grid h-12 w-12 place-items-center rounded-2xl ring-1 ${
                        isMac
                          ? "bg-[#2997ff]/15 text-[#2997ff] ring-[#2997ff]/30"
                          : "bg-white/[0.06] text-[#c7d3e6] ring-white/10"
                      }`}
                    >
                      <AppleLogo className="h-6 w-6" weight="fill" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-[19px] font-semibold text-[#f5f6f8]">
                          macOS 版
                        </h3>
                        {isMac && (
                          <span className="rounded-full bg-[#2997ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#04070d]">
                            适配当前设备
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#98a3b8]">
                        支持 Apple 芯片与 Intel Mac · macOS 12 及以上
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <MagneticButton
                      href={RELEASE_INFO.macDmgUrl}
                      download={RELEASE_INFO.macDmgFileName}
                      className={`inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-6 text-[14.5px] font-semibold transition-all active:scale-[0.98] ${
                        isMac
                          ? "bg-[#2997ff] text-[#04070d] hover:bg-[#4dabff]"
                          : "optical-glass text-[#f5f6f8] hover:border-white/25"
                      }`}
                    >
                      <DownloadSimple className="h-4 w-4" weight="bold" />
                      下载 macOS 版 (.dmg)
                    </MagneticButton>

                    <span className="font-mono text-[12.5px] text-[#98a3b8]">
                      v{RELEASE_INFO.version} · {RELEASE_INFO.macDmgSizeLabel}
                    </span>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/[0.08] bg-[#07090f] px-4 py-3 text-[12.5px] text-[#98a3b8]">
                  <span className="inline-flex items-center gap-1.5 text-[#c7d3e6]">
                    <ShieldCheck className="h-4 w-4 text-[#2997ff]" weight="fill" />
                    原版镜像已校验
                  </span>
                  <span>拖拽进应用程序即可使用</span>
                </div>
              </div>

              {/* Windows Live Release Card */}
              <div
                className={`flex flex-col justify-between rounded-[24px] p-7 transition-all ${
                  isWin
                    ? "border border-[#2997ff]/50 bg-[#0f1624] shadow-[0_24px_64px_-32px_rgba(41,151,255,0.5)]"
                    : "titanium-card"
                }`}
              >
                <div>
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`grid h-12 w-12 place-items-center rounded-2xl ring-1 ${
                        isWin
                          ? "bg-[#2997ff]/15 text-[#2997ff] ring-[#2997ff]/30"
                          : "bg-white/[0.06] text-[#c7d3e6] ring-white/10"
                      }`}
                    >
                      <WindowsLogo className="h-6 w-6" weight="fill" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-[19px] font-semibold text-[#f5f6f8]">
                          Windows 版
                        </h3>
                        {isWin && (
                          <span className="rounded-full bg-[#2997ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#04070d]">
                            适配当前设备
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#98a3b8]">
                        支持 Windows 10 / 11 (64 位) · 安装向导一键完成
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <MagneticButton
                      href={RELEASE_INFO.winExeUrl}
                      download={RELEASE_INFO.winExeFileName}
                      className={`inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-6 text-[14.5px] font-semibold transition-all active:scale-[0.98] ${
                        isWin
                          ? "bg-[#2997ff] text-[#04070d] hover:bg-[#4dabff]"
                          : "optical-glass text-[#f5f6f8] hover:border-white/25"
                      }`}
                    >
                      <DownloadSimple className="h-4 w-4" weight="bold" />
                      下载 Windows 版 (.exe)
                    </MagneticButton>

                    <span className="font-mono text-[12.5px] text-[#98a3b8]">
                      v{RELEASE_INFO.version} · {RELEASE_INFO.winExeSizeLabel}
                    </span>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/[0.08] bg-[#07090f] px-4 py-3 text-[12.5px] text-[#98a3b8]">
                  <span className="inline-flex items-center gap-1.5 text-[#c7d3e6]">
                    <ShieldCheck className="h-4 w-4 text-[#2997ff]" weight="fill" />
                    原版安装程序已校验
                  </span>
                  <span>双击运行，30 秒完成安装</span>
                </div>
              </div>
            </motion.div>

            {/* Crisp 3-Step Installation Bar */}
            <div className="mt-8 grid grid-cols-1 gap-4 rounded-[22px] border border-white/[0.07] bg-[#0a0d14]/85 p-5 sm:grid-cols-3 sm:divide-x sm:divide-white/[0.07]">
              <div className="sm:pr-4">
                <div className="font-mono text-[11.5px] text-[#2997ff]">
                  01
                </div>
                <div className="mt-1 text-[14px] font-medium text-[#f5f6f8]">
                  {isWin
                    ? "双击安装包，按提示完成安装"
                    : "打开 DMG，拖进「应用程序」"}
                </div>
              </div>
              <div className="sm:px-5">
                <div className="font-mono text-[11.5px] text-[#2997ff]">
                  02
                </div>
                <div className="mt-1 text-[14px] font-medium text-[#f5f6f8]">
                  登录中转账号，点「一键配好」
                </div>
              </div>
              <div className="sm:pl-5">
                <div className="font-mono text-[11.5px] text-[#2997ff]">
                  03
                </div>
                <div className="mt-1 text-[14px] font-medium text-[#f5f6f8]">
                  打开中文版 Codex，直接开始工作
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-white/[0.07] py-9">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center justify-between gap-4 px-6 text-[12.5px] text-[#7c889e] sm:flex-row">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="VibeWbz"
              className="h-5 w-5 rounded-md opacity-90"
            />
            <span>VibeWbz v{RELEASE_INFO.version}</span>
            <span className="text-white/15">·</span>
            <span>Codex 桌面助手</span>
          </div>

          <div className="flex items-center gap-5">
            <a
              href={RELEASE_INFO.relayPortalUrl}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-[#f5f6f8]"
            >
              ai.939593.xyz
            </a>
            <a
              href={RELEASE_INFO.macDmgUrl}
              download={RELEASE_INFO.macDmgFileName}
              className="transition-colors hover:text-[#f5f6f8]"
            >
              macOS 版
            </a>
            <a
              href={RELEASE_INFO.winExeUrl}
              download={RELEASE_INFO.winExeFileName}
              className="transition-colors hover:text-[#f5f6f8]"
            >
              Windows 版
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
