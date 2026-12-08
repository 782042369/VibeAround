import { useEffect, useRef } from "react";
import * as THREE from "three";

const RIBBON_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  uniform float uLineIndex;
  uniform float uTotalLines;

  varying float vProgress;
  varying float vEnergy;

  void main() {
    vec3 pos = position;
    // x runs from -4.2 (wide uncompressed context) to +4.2 (ultra-dense compressed beam)
    float t = (pos.x + 4.2) / 8.4;
    vProgress = t;

    float normIdx = (uLineIndex / max(uTotalLines - 1.0, 1.0)) * 2.0 - 1.0;

    // Funnel envelope: wide raw tokens on the left -> razor-tight compressed stream on the right
    float compressFactor = mix(1.0, 0.085, smoothstep(0.18, 0.72, t));
    float wave =
      sin(pos.x * 1.35 - uTime * 2.2 + uLineIndex * 0.55) * 0.34 * compressFactor +
      cos(pos.x * 2.4 - uTime * 3.1 - uLineIndex * 0.4) * 0.14 * compressFactor;

    pos.y = normIdx * 1.48 * compressFactor + wave;
    pos.z = cos(pos.x * 1.1 - uTime * 1.6 + uLineIndex * 0.8) * 0.55 * compressFactor;

    // Travelling optical packet energy along the ribbon
    float packet = exp(-pow(fract(t - uTime * 0.36 + uLineIndex * 0.07) - 0.5, 2.0) * 58.0);
    float burst = exp(-pow(t - uPulse, 2.0) * 28.0) * step(0.01, uPulse) * step(uPulse, 1.15);
    vEnergy = packet + burst * 1.65;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const RIBBON_FRAGMENT = /* glsl */ `
  varying float vProgress;
  varying float vEnergy;

  void main() {
    vec3 rawSilver = vec3(0.45, 0.54, 0.68);
    vec3 cobaltCore = vec3(0.16, 0.59, 1.0);
    vec3 icePeak = vec3(0.84, 0.94, 1.0);

    vec3 base = mix(rawSilver, cobaltCore, smoothstep(0.22, 0.68, vProgress));
    vec3 color = base + mix(cobaltCore, icePeak, 0.65) * vEnergy * 1.25;

    float edgeFade = smoothstep(0.0, 0.12, vProgress) * smoothstep(1.0, 0.88, vProgress);
    float alpha = (0.28 + vEnergy * 0.72) * edgeFade;

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

export function CompressionWebGL({
  pulseTrigger,
  scrollProgressRef,
}: {
  pulseTrigger: number;
  scrollProgressRef?: React.RefObject<number>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef(0);

  useEffect(() => {
    if (pulseTrigger > 0) {
      pulseRef.current = 0.02;
    }
  }, [pulseTrigger]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      36,
      host.clientWidth / Math.max(host.clientHeight, 1),
      0.1,
      30,
    );
    camera.position.set(0, 0.25, 6.2);

    const group = new THREE.Group();
    scene.add(group);

    // Optical prism ring at the compression focal point (x = 0.1)
    const prismGeo = new THREE.TorusGeometry(0.68, 0.014, 16, 96);
    const prismMat = new THREE.MeshBasicMaterial({
      color: 0x2997ff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });
    const prismRing = new THREE.Mesh(prismGeo, prismMat);
    prismRing.position.set(0.15, 0, 0);
    prismRing.rotation.y = Math.PI / 2;
    group.add(prismRing);

    const outerPrismGeo = new THREE.TorusGeometry(0.95, 0.006, 12, 96);
    const outerPrismMat = new THREE.MeshBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
    });
    const outerPrism = new THREE.Mesh(outerPrismGeo, outerPrismMat);
    outerPrism.position.set(0.15, 0, 0);
    outerPrism.rotation.y = Math.PI / 2;
    group.add(outerPrism);

    // 22 optical context ribbons
    const totalLines = 22;
    const segments = 140;
    const basePoints = new Float32Array((segments + 1) * 3);
    for (let s = 0; s <= segments; s++) {
      basePoints[s * 3] = -4.2 + (s / segments) * 8.4;
      basePoints[s * 3 + 1] = 0;
      basePoints[s * 3 + 2] = 0;
    }

    const lineGeos: THREE.BufferGeometry[] = [];
    const lineMats: THREE.ShaderMaterial[] = [];

    for (let i = 0; i < totalLines; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(basePoints, 3));
      const mat = new THREE.ShaderMaterial({
        vertexShader: RIBBON_VERTEX,
        fragmentShader: RIBBON_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uPulse: { value: 0 },
          uLineIndex: { value: i },
          uTotalLines: { value: totalLines },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      group.add(line);
      lineGeos.push(geo);
      lineMats.push(mat);
    }

    const targetTilt = new THREE.Vector2(0, 0);
    const currentTilt = new THREE.Vector2(0, 0);
    let smoothScroll = 0.5;
    let visible = true;

    const handleMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1);
      targetTilt.set(nx, ny);
    };
    const handleLeave = () => targetTilt.set(0, 0);

    host.addEventListener("pointermove", handleMove, { passive: true });
    host.addEventListener("pointerleave", handleLeave, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      const w = host.clientWidth;
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
      },
      { threshold: 0.05 },
    );
    visibilityObserver.observe(host);

    const clock = new THREE.Clock();
    let rafId = 0;

    const tick = () => {
      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(tick);
      }
      if (!visible && !prefersReduced) return;

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = prefersReduced ? 2.4 : clock.getElapsedTime();

      if (pulseRef.current > 0) {
        pulseRef.current += dt * 1.35;
        if (pulseRef.current > 1.25) pulseRef.current = 0;
      }

      currentTilt.lerp(targetTilt, 0.07);
      const rawScroll = scrollProgressRef?.current ?? 0.5;
      smoothScroll += (rawScroll - smoothScroll) * 0.08;
      const scrollCentered = (smoothScroll - 0.5) * 2.0; // -1..1

      group.rotation.y = currentTilt.x * 0.24 + scrollCentered * 0.28;
      group.rotation.x = -currentTilt.y * 0.16 + scrollCentered * 0.14;
      group.position.y = -scrollCentered * 0.28;
      camera.position.z = 6.2 - Math.abs(scrollCentered) * 0.45;

      prismRing.rotation.x = elapsed * 0.6 + scrollCentered * 0.9;
      outerPrism.rotation.x = -elapsed * 0.35 - scrollCentered * 0.7;

      for (const mat of lineMats) {
        mat.uniforms.uTime.value = elapsed;
        mat.uniforms.uPulse.value = pulseRef.current;
      }

      renderer.render(scene, camera);
    };

    tick();

    return () => {
      window.cancelAnimationFrame(rafId);
      host.removeEventListener("pointermove", handleMove);
      host.removeEventListener("pointerleave", handleLeave);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      prismGeo.dispose();
      prismMat.dispose();
      outerPrismGeo.dispose();
      outerPrismMat.dispose();
      lineGeos.forEach((g) => g.dispose());
      lineMats.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className="relative h-full w-full cursor-pointer"
      title="移动鼠标观察光束折射"
    />
  );
}
