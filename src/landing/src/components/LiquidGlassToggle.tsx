import { useEffect, useRef } from "react";

import {
  clamp,
  dampFactor,
  drawRoundedRect,
  lerp,
  sharedLiquidGlass,
  smootherstep,
  smootherstepDeriv,
} from "../lib/liquidGlassEngine";

/**
 * WebGL2 (#version 300 es) Liquid Glass Fluid Toggle.
 * Faithful React port of Dinggao's reference toggle:
 * - Sculptural recessed pill track with evenly spaced vertical hairline ticks
 * - Cobalt-to-sky active fill expanding smoothly with toggle progress
 * - Velocity-coupled horizontal stretch (+24%) via `smootherstepDeriv`
 * - Exact RGB chromatic dispersion (1.12 / 1.00 / 0.88) & convex lens magnification
 */
export function LiquidGlassToggle({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  const hostRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    target: checked ? 1 : 0,
    fromVal: checked ? 1 : 0,
    toVal: checked ? 1 : 0,
    transitT: 1,
    curVal: checked ? 1 : 0,
    curVel: 0,
    dragging: false,
    downX: 0,
    moved: false,
    raf: 0,
    lastMs: 0,
  });

  useEffect(() => {
    const st = stateRef.current;
    const nextTarget = checked ? 1 : 0;
    if (st.target !== nextTarget) {
      st.fromVal = st.curVal;
      st.toVal = nextTarget;
      st.target = nextTarget;
      st.transitT = 0;
      hostRef.current?.dispatchEvent(new Event("lgt-wake"));
    }
  }, [checked]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const targetCtx = canvas.getContext("2d");
    if (!targetCtx) return;

    const trackCanvas = document.createElement("canvas");
    const trackCtx = trackCanvas.getContext("2d", { alpha: false });
    if (!trackCtx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = 74;
    const cssH = 34;
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    canvas.width = w;
    canvas.height = h;
    trackCanvas.width = w;
    trackCanvas.height = h;

    const renderFrame = (val: number, vel: number) => {
      const sc = w / 220;
      const cx = w * 0.5;
      const cy = h * 0.5;

      const trackW = w - 8 * sc;
      const trackH = h - 8 * sc;
      const trackX = cx - trackW * 0.5;
      const trackY = cy - trackH * 0.5;
      const trackR = trackH * 0.5;

      const thumbMargin = 4.5 * sc;
      const thumbBaseR = trackR - thumbMargin;
      const minThumbX = trackX + thumbMargin + thumbBaseR;
      const maxThumbX = trackX + trackW - thumbMargin - thumbBaseR;
      const thumbX = lerp(minThumbX, maxThumbX, val);

      // Dark obsidian stage matching Bento row surface (#0a0d14)
      trackCtx.fillStyle = "#0a0d14";
      trackCtx.fillRect(0, 0, w, h);

      // Ambient cobalt-sky glow when ON
      if (val > 0.01) {
        const aura = trackCtx.createRadialGradient(
          cx + (val - 0.5) * 18 * sc,
          cy,
          4 * sc,
          cx,
          cy,
          trackW * 0.65,
        );
        aura.addColorStop(0, `rgba(56, 189, 248, ${(0.24 * val).toFixed(3)})`);
        aura.addColorStop(1, "rgba(10, 13, 20, 0)");
        trackCtx.fillStyle = aura;
        trackCtx.fillRect(0, 0, w, h);
      }

      // Recessed sculptural pill track
      trackCtx.save();
      drawRoundedRect(trackCtx, trackX, trackY, trackW, trackH, trackR);
      const trackGrad = trackCtx.createLinearGradient(
        trackX,
        trackY,
        trackX,
        trackY + trackH,
      );
      trackGrad.addColorStop(0, "#141a28");
      trackGrad.addColorStop(0.5, "#1b2336");
      trackGrad.addColorStop(1, "#222c42");
      trackCtx.fillStyle = trackGrad;
      trackCtx.fill();
      trackCtx.clip();

      // Active cobalt-to-sky fill expanding smoothly with toggle progress
      if (val > 0.005) {
        const fillW = lerp(trackH, trackW, val);
        drawRoundedRect(trackCtx, trackX, trackY, fillW, trackH, trackR);
        const activeGrad = trackCtx.createLinearGradient(
          trackX,
          cy,
          trackX + trackW,
          cy,
        );
        activeGrad.addColorStop(0, "#2563eb");
        activeGrad.addColorStop(0.58, "#3b82f6");
        activeGrad.addColorStop(1, "#38bdf8");
        trackCtx.globalAlpha = clamp(val * 1.4, 0, 1);
        trackCtx.fillStyle = activeGrad;
        trackCtx.fill();
        trackCtx.globalAlpha = 1;
      }

      // Vertical hairline ticks magnified by the convex liquid glass droplet!
      const tickCount = 9;
      const tickStartX = trackX + 20 * sc;
      const tickEndX = trackX + trackW - 20 * sc;
      const fillEdgeX = trackX + lerp(trackH * 0.5, trackW - 8 * sc, val);
      trackCtx.lineCap = "round";
      for (let i = 0; i < tickCount; i++) {
        const u = i / (tickCount - 1);
        const tx = lerp(tickStartX, tickEndX, u);
        const isMajor = i % 2 === 0;
        const th = (isMajor ? 22 : 14) * sc;
        const insideBlue = val > 0.04 && tx <= fillEdgeX;
        trackCtx.beginPath();
        trackCtx.moveTo(tx, cy - th * 0.5);
        trackCtx.lineTo(tx, cy + th * 0.5);
        trackCtx.lineWidth = (isMajor ? 2.0 : 1.4) * sc;
        trackCtx.strokeStyle = insideBlue
          ? "rgba(255, 255, 255, 0.58)"
          : "rgba(203, 213, 225, 0.25)";
        trackCtx.stroke();
      }

      // Subtle inner recessed top shadow
      drawRoundedRect(
        trackCtx,
        trackX + 0.5 * sc,
        trackY + 0.5 * sc,
        trackW - 1 * sc,
        trackH - 1 * sc,
        trackR,
      );
      trackCtx.strokeStyle = "rgba(0, 0, 0, 0.28)";
      trackCtx.lineWidth = 2.0 * sc;
      trackCtx.stroke();
      trackCtx.restore();

      // Crisp specular lip around track
      drawRoundedRect(trackCtx, trackX, trackY, trackW, trackH, trackR);
      trackCtx.strokeStyle = "rgba(255, 255, 255, 0.14)";
      trackCtx.lineWidth = 1.2 * sc;
      trackCtx.stroke();

      // Velocity-coupled horizontal stretch (+24%) & slight vertical compression (-4%)
      const absV = clamp(Math.abs(vel), 0, 1.0);
      const halfW = thumbBaseR * (1.0 + 0.24 * absV);
      const halfH = thumbBaseR * (1.0 - 0.04 * absV);

      const ok = sharedLiquidGlass.render({
        sourceCanvas: trackCanvas,
        targetCtx,
        width: w,
        height: h,
        centerX: thumbX,
        centerY: cy,
        halfW,
        halfH,
        lift: absV,
        scale: sc * 0.88,
        alphaOnly: false,
        tintStrength: 1.0,
      });

      if (!ok) {
        targetCtx.drawImage(trackCanvas, 0, 0);
      }
    };

    const tick = (now: number) => {
      const st = stateRef.current;
      const dt = st.lastMs ? Math.min(0.05, (now - st.lastMs) / 1000) : 0.016;
      st.lastMs = now;

      if (st.dragging) {
        const prev = st.curVal;
        st.curVal = lerp(st.curVal, st.target, dampFactor(16, dt));
        const instVel = clamp(((st.curVal - prev) / Math.max(dt, 0.004)) * 0.42, -1, 1);
        st.curVel = lerp(st.curVel, instVel, dampFactor(14, dt));
      } else {
        // Exact C2 quintic smootherstep + exact derivative stretch during transit
        const durationSec = 0.42;
        st.transitT = clamp(st.transitT + dt / durationSec, 0, 1);
        const s = smootherstep(st.transitT);
        const dir = st.toVal >= st.fromVal ? 1 : -1;
        const deriv = (smootherstepDeriv(st.transitT) / 1.875) * dir;
        st.curVal = lerp(st.fromVal, st.toVal, s);
        st.curVel = lerp(st.curVel, deriv, dampFactor(18, dt));
      }

      renderFrame(st.curVal, st.curVel);

      const settled =
        !st.dragging &&
        st.transitT >= 1 &&
        Math.abs(st.curVal - st.toVal) < 0.002 &&
        Math.abs(st.curVel) < 0.005;

      if (!settled) {
        st.raf = window.requestAnimationFrame(tick);
      } else {
        st.curVal = st.toVal;
        st.curVel = 0;
        renderFrame(st.curVal, 0);
        st.raf = 0;
        st.lastMs = 0;
      }
    };

    const wake = () => {
      const st = stateRef.current;
      if (!st.raf) {
        st.lastMs = performance.now();
        st.raf = window.requestAnimationFrame(tick);
      }
    };

    host.addEventListener("lgt-wake", wake);
    renderFrame(stateRef.current.curVal, 0);

    return () => {
      if (stateRef.current.raf) {
        window.cancelAnimationFrame(stateRef.current.raf);
        stateRef.current.raf = 0;
      }
      host.removeEventListener("lgt-wake", wake);
    };
  }, []);

  const wake = () => hostRef.current?.dispatchEvent(new Event("lgt-wake"));

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = stateRef.current;
    st.dragging = true;
    st.downX = e.clientX;
    st.moved = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    wake();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = stateRef.current;
    if (!st.dragging) return;
    if (Math.abs(e.clientX - st.downX) > 4) {
      st.moved = true;
      const rect = e.currentTarget.getBoundingClientRect();
      st.target = clamp((e.clientX - rect.left - 14) / (rect.width - 28), 0, 1);
      wake();
    }
  };

  const handlePointerUp = () => {
    const st = stateRef.current;
    if (!st.dragging) return;
    st.dragging = false;
    const next = st.moved ? st.target > 0.5 : !checked;
    st.fromVal = st.curVal;
    st.toVal = next ? 1 : 0;
    st.target = st.toVal;
    st.transitT = 0;
    onChange(next);
    wake();
  };

  return (
    <button
      ref={hostRef}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        stateRef.current.dragging = false;
      }}
      className="relative h-[34px] w-[74px] shrink-0 cursor-pointer touch-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2997ff]"
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none block h-full w-full rounded-full"
      />
    </button>
  );
}
