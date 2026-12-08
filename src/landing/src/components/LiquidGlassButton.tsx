import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";

import {
  clamp,
  dampFactor,
  lerp,
  sharedLiquidGlass,
} from "../lib/liquidGlassEngine";

export type LiquidGlassVariant = "primary" | "crystal" | "subtle";

export function LiquidGlassButton({
  children,
  variant = "primary",
  className = "",
  href,
  download,
  onClick,
  ariaLabel,
  magnetic = true,
  active = false,
  fullWidth = false,
}: {
  children: ReactNode;
  variant?: LiquidGlassVariant;
  className?: string;
  href?: string;
  download?: string;
  onClick?: () => void;
  ariaLabel?: string;
  magnetic?: boolean;
  active?: boolean;
  fullWidth?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 260, damping: 20, mass: 0.4 });
  const springY = useSpring(y, { stiffness: 260, damping: 20, mass: 0.4 });

  // Live animation state kept outside React render loop
  const animState = useRef({
    hover: 0,
    targetHover: 0,
    pressed: 0,
    targetPressed: 0,
    px: 0,
    py: 0,
    targetPx: 0,
    targetPy: 0,
    dirty: true,
    raf: 0,
    lastMs: 0,
    variant,
    active,
  });

  useEffect(() => {
    animState.current.variant = variant;
    animState.current.active = active;
    animState.current.dirty = true;
  }, [variant, active]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const displayCanvas = displayCanvasRef.current;
    if (!wrap || !displayCanvas) return;

    const targetCtx = displayCanvas.getContext("2d");
    if (!targetCtx) return;

    const srcCanvas = document.createElement("canvas");
    const srcCtx = srcCanvas.getContext("2d");
    if (!srcCtx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 2;
    let h = 2;

    const drawBackdrop = (st: typeof animState.current) => {
      const isPrimary = st.variant === "primary" || st.active;
      const isSubtle = st.variant === "subtle" && !st.active;
      const cx = w * 0.5 + st.px * w * 0.24;
      const cy = h * 0.5 + st.py * h * 0.28;

      if (isPrimary) {
        // Luminous Apple cobalt-to-sky liquid gradient with deep center for crisp white text contrast
        const base = srcCtx.createLinearGradient(0, 0, w, h);
        base.addColorStop(0, "#1546b8");
        base.addColorStop(0.52, "#1c67e0");
        base.addColorStop(1, "#229be0");
        srcCtx.fillStyle = base;
        srcCtx.fillRect(0, 0, w, h);

        // Specular caustic aura under pointer (kept refined so white text stays WCAG AAA sharp)
        const glow = srcCtx.createRadialGradient(
          cx,
          cy,
          h * 0.08,
          cx,
          cy,
          w * 0.62,
        );
        glow.addColorStop(0, `rgba(180, 232, 255, ${(0.28 + st.hover * 0.18).toFixed(3)})`);
        glow.addColorStop(0.45, `rgba(56, 189, 248, ${(0.18 + st.hover * 0.14).toFixed(3)})`);
        glow.addColorStop(1, "rgba(21, 70, 184, 0)");
        srcCtx.fillStyle = glow;
        srcCtx.fillRect(0, 0, w, h);

        // Subtle optical light ribs for the convex lens rim to refract with chromatic dispersion!
        const ribCount = 9;
        srcCtx.strokeStyle = `rgba(255, 255, 255, ${(0.11 + st.hover * 0.07).toFixed(3)})`;
        srcCtx.lineWidth = Math.max(1, dpr * 1.1);
        for (let i = 0; i < ribCount; i++) {
          const rx = ((i + 0.5) / ribCount) * w;
          srcCtx.beginPath();
          srcCtx.moveTo(rx, h * 0.14);
          srcCtx.lineTo(rx, h * 0.86);
          srcCtx.stroke();
        }
      } else {
        // Frosted liquid crystal button (deeper obsidian-indigo core + luminous cyan-prism bezel)
        const base = srcCtx.createLinearGradient(0, 0, w, h);
        if (isSubtle) {
          base.addColorStop(0, "#0b101c");
          base.addColorStop(0.5, "#11192b");
          base.addColorStop(1, "#0d1424");
        } else {
          base.addColorStop(0, "#0f1728");
          base.addColorStop(0.48, "#16223b");
          base.addColorStop(1, "#101c33");
        }
        srcCtx.fillStyle = base;
        srcCtx.fillRect(0, 0, w, h);

        // Chromatic pearl-cyan caustic pocket refracted cleanly by the lens edge
        const glow = srcCtx.createRadialGradient(
          cx,
          cy,
          h * 0.05,
          cx,
          cy,
          w * 0.65,
        );
        glow.addColorStop(0, `rgba(175, 226, 255, ${(0.18 + st.hover * 0.18).toFixed(3)})`);
        glow.addColorStop(0.45, `rgba(56, 189, 248, ${(0.12 + st.hover * 0.14).toFixed(3)})`);
        glow.addColorStop(1, "rgba(11, 16, 28, 0)");
        srcCtx.fillStyle = glow;
        srcCtx.fillRect(0, 0, w, h);

        // Subtle warm-gold & cool-cyan edge ticks so the lens rim shows authentic RGB dispersion
        const ribCount = 7;
        for (let i = 0; i < ribCount; i++) {
          const rx = ((i + 0.5) / ribCount) * w;
          srcCtx.strokeStyle =
            i % 2 === 0
              ? `rgba(186, 230, 253, ${(0.14 + st.hover * 0.09).toFixed(3)})`
              : `rgba(255, 255, 255, ${(0.09 + st.hover * 0.06).toFixed(3)})`;
          srcCtx.lineWidth = Math.max(1, dpr);
          srcCtx.beginPath();
          srcCtx.moveTo(rx, h * 0.18);
          srcCtx.lineTo(rx, h * 0.82);
          srcCtx.stroke();
        }
      }
    };

    const renderOnce = () => {
      if (w < 4 || h < 4) return;
      const st = animState.current;
      drawBackdrop(st);
      const lift = clamp(st.hover * 0.72 - st.pressed * 0.35, 0, 1);
      const pad = Math.max(1.5, dpr * 1.2);
      const ok = sharedLiquidGlass.render({
        sourceCanvas: srcCanvas,
        targetCtx,
        width: w,
        height: h,
        centerX: w * 0.5,
        centerY: h * 0.5,
        halfW: w * 0.5 - pad,
        halfH: h * 0.5 - pad,
        lift,
        scale: dpr * 0.85,
        alphaOnly: true,
        lightShiftX: st.px,
        lightShiftY: -st.py,
        tintStrength: st.variant === "primary" || st.active ? 0.15 : 0.22,
      });
      if (!ok) {
        targetCtx.clearRect(0, 0, w, h);
        targetCtx.drawImage(srcCanvas, 0, 0);
      }
    };

    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      w = Math.max(4, Math.round(rect.width * dpr));
      h = Math.max(4, Math.round(rect.height * dpr));
      displayCanvas.width = w;
      displayCanvas.height = h;
      srcCanvas.width = w;
      srcCanvas.height = h;
      renderOnce();
    };

    const loop = (now: number) => {
      const st = animState.current;
      const dt = st.lastMs ? Math.min(0.05, (now - st.lastMs) / 1000) : 0.016;
      st.lastMs = now;

      const k = dampFactor(14, dt);
      st.hover = lerp(st.hover, st.targetHover, k);
      st.pressed = lerp(st.pressed, st.targetPressed, dampFactor(20, dt));
      st.px = lerp(st.px, st.targetPx, dampFactor(12, dt));
      st.py = lerp(st.py, st.targetPy, dampFactor(12, dt));

      renderOnce();

      const settled =
        Math.abs(st.hover - st.targetHover) < 0.004 &&
        Math.abs(st.pressed - st.targetPressed) < 0.004 &&
        Math.abs(st.px - st.targetPx) < 0.004 &&
        Math.abs(st.py - st.targetPy) < 0.004 &&
        !st.dirty;

      st.dirty = false;
      if (!settled) {
        st.raf = window.requestAnimationFrame(loop);
      } else {
        st.raf = 0;
        st.lastMs = 0;
      }
    };

    const kick = () => {
      const st = animState.current;
      if (!st.raf) {
        st.lastMs = performance.now();
        st.raf = window.requestAnimationFrame(loop);
      }
    };

    const ro = new ResizeObserver(syncSize);
    ro.observe(wrap);
    syncSize();

    // Expose kick on element dataset-free closure via custom events on wrap
    const onWake = () => kick();
    wrap.addEventListener("lg-wake", onWake);

    return () => {
      if (animState.current.raf) {
        window.cancelAnimationFrame(animState.current.raf);
        animState.current.raf = 0;
      }
      wrap.removeEventListener("lg-wake", onWake);
      ro.disconnect();
    };
  }, []);

  const wake = () => {
    wrapRef.current?.dispatchEvent(new Event("lg-wake"));
  };

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const nx = clamp(((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1, -1, 1);
    const ny = clamp(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1, -1, 1);
    const st = animState.current;
    st.targetHover = 1;
    st.targetPx = nx;
    st.targetPy = ny;
    wake();

    if (magnetic && !reduce) {
      x.set(nx * 5.5);
      y.set(ny * 4.0);
    }
  };

  const handleLeave = () => {
    const st = animState.current;
    st.targetHover = 0;
    st.targetPressed = 0;
    st.targetPx = 0;
    st.targetPy = 0;
    wake();
    x.set(0);
    y.set(0);
  };

  const handleDown = () => {
    animState.current.targetPressed = 1;
    wake();
  };

  const handleUp = () => {
    animState.current.targetPressed = 0;
    wake();
  };

  const isPrimaryStyle = variant === "primary" || active;
  const baseClass = `group relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-semibold transition-transform duration-150 active:scale-[0.97] ${
    isPrimaryStyle
      ? "text-white shadow-[0_14px_34px_-10px_rgba(41,151,255,0.58)]"
      : "text-[#f2f7ff] shadow-[0_10px_28px_-12px_rgba(0,0,0,0.72)]"
  } ${className}`;

  const innerContent = (
    <>
      <canvas
        ref={displayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full rounded-full"
      />
      <span className="relative z-10 inline-flex items-center gap-2 drop-shadow-[0_1px_2px_rgba(4,10,24,0.45)]">
        {children}
      </span>
    </>
  );

  return (
    <motion.div
      ref={wrapRef}
      style={magnetic && !reduce ? { x: springX, y: springY } : undefined}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      className={fullWidth ? "block w-full" : "inline-block"}
    >
      {href ? (
        <a
          href={href}
          download={download}
          onClick={onClick}
          aria-label={ariaLabel}
          className={baseClass}
        >
          {innerContent}
        </a>
      ) : (
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={baseClass}
        >
          {innerContent}
        </button>
      )}
    </motion.div>
  );
}
