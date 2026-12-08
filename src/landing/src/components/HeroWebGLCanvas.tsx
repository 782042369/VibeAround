import { useEffect, useRef } from "react";
import * as THREE from "three";

const CORE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform float uScroll;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vViewDir;
  varying float vSheen;

  // Ultra-smooth harmonic breathing (zero lumpy high-frequency noise)
  float smoothBreath(vec3 p, float t) {
    float wave1 = sin(p.x * 1.6 + t * 0.9) * cos(p.y * 1.4 - t * 0.7);
    float wave2 = sin(p.z * 1.5 + t * 0.65);
    return (wave1 * 0.65 + wave2 * 0.35);
  }

  vec3 displacedPoint(vec3 p, vec3 n, float t, float amp) {
    return p + n * (smoothBreath(p, t) * amp);
  }

  void main() {
    float t = uTime;
    // Very restrained amplitude keeps the silhouette razor-smooth like machined liquid glass
    float amp = 0.022 + uHover * 0.01 + uScroll * 0.012;

    vec3 n = normalize(normal);
    vec3 pos = displacedPoint(position, n, t, amp);

    // Build orthonormal tangent frame to analytically recompute exact smooth normals
    vec3 upRef = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(upRef, n));
    vec3 bitangent = normalize(cross(n, tangent));

    float eps = 0.015;
    vec3 pT = displacedPoint(position + tangent * eps, n, t, amp);
    vec3 pB = displacedPoint(position + bitangent * eps, n, t, amp);
    vec3 recomputedNormal = normalize(cross(pT - pos, pB - pos));
    // Ensure orientation matches original outward normal
    if (dot(recomputedNormal, n) < 0.0) {
      recomputedNormal = -recomputedNormal;
    }

    vSheen = smoothBreath(position, t);

    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormal = normalize(mat3(modelMatrix) * recomputedNormal);
    vViewDir = normalize(cameraPosition - worldPosition.xyz);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHover;
  uniform vec2 uPointer;

  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vViewDir;
  varying float vSheen;

  // Procedural Apple-studio softbox environment reflection for silky liquid-chrome look
  vec3 sampleStudioEnv(vec3 R, float t) {
    // Horizon gradient (obsidian floor -> brushed titanium mid -> cool studio sky)
    float y = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 env = mix(vec3(0.02, 0.028, 0.048), vec3(0.08, 0.11, 0.17), smoothstep(0.15, 0.85, y));

    // Softbox Strip 1 (overhead cool-white Apple keynote strip)
    float strip1 = smoothstep(0.62, 0.94, dot(R, normalize(vec3(0.35 + sin(t * 0.25) * 0.15, 0.88, 0.32))));
    env += vec3(0.86, 0.93, 1.0) * pow(strip1, 2.2) * 1.35;

    // Softbox Strip 2 (electric cobalt side key light)
    float strip2 = smoothstep(0.45, 0.92, dot(R, normalize(vec3(-0.82, 0.22, 0.52))));
    env += vec3(0.16, 0.59, 1.0) * pow(strip2, 1.8) * 1.15;

    // Softbox Strip 3 (subtle rear ice rim light)
    float strip3 = smoothstep(0.58, 0.96, dot(R, normalize(vec3(0.55, -0.45, -0.7))));
    env += vec3(0.42, 0.76, 1.0) * pow(strip3, 2.0) * 0.75;

    // Fine brushed-metal specular band
    float band = exp(-pow((R.y - 0.18 - sin(R.x * 2.0 + t * 0.4) * 0.06) * 7.5, 2.0));
    env += vec3(0.28, 0.56, 0.95) * band * 0.35;

    return env;
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    vec3 R = reflect(-V, N);

    float ndotv = max(dot(N, V), 0.0);

    // Physical Schlick Fresnel + double clearcoat grazing rim
    float fresnel = pow(1.0 - ndotv, 3.6);
    float clearcoatRim = pow(1.0 - ndotv, 7.2);

    // Subtle chromatic dispersion on grazing angles (R / G / B offset reflection)
    vec3 envR = sampleStudioEnv(normalize(R + vec3(0.018, 0.0, 0.0)), uTime);
    vec3 envG = sampleStudioEnv(R, uTime);
    vec3 envB = sampleStudioEnv(normalize(R - vec3(0.018, 0.012, 0.0)), uTime);
    vec3 envChromatic = vec3(envR.r, envG.g, envB.b);

    // Key lights reacting subtly to pointer
    vec3 L1 = normalize(vec3(2.6 + uPointer.x * 1.6, 3.2 + uPointer.y * 1.2, 3.8));
    vec3 L2 = normalize(vec3(-3.0, -1.5, 2.6));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float specSharp = pow(max(dot(N, H1), 0.0), 180.0);
    float specBroad = pow(max(dot(N, H1), 0.0), 28.0);
    float specFill = pow(max(dot(N, H2), 0.0), 54.0);

    vec3 deepTitanium = vec3(0.026, 0.036, 0.058);
    vec3 cobalt = vec3(0.16, 0.59, 1.0);
    vec3 pearlWhite = vec3(0.90, 0.95, 1.0);

    // Blend obsidian anodized core with smooth studio reflections
    vec3 color = mix(deepTitanium, envChromatic, 0.36 + fresnel * 0.64);

    // Silky internal cobalt glow modulated gently by curvature
    color += cobalt * (0.06 + 0.05 * vSheen) * (1.0 - ndotv * 0.55);

    // Crisp multi-lobe Apple hardware specular highlights
    color += pearlWhite * specSharp * 1.35;
    color += vec3(0.52, 0.78, 1.0) * specBroad * 0.34;
    color += cobalt * specFill * 0.42;

    // Razor-sharp optical Fresnel rim
    color += cobalt * fresnel * (0.78 + uHover * 0.25);
    color += pearlWhite * clearcoatRim * 1.15;

    // ACES-like filmic tone mapping for silky highlight roll-off
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.96));

    gl_FragColor = vec4(color, 1.0);
  }
`;

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    // Traveling silky specular arc pulse along the machined ring
    float head = fract(vUv.x - uTime * uSpeed);
    float arc = smoothstep(0.62, 1.0, head);
    float alpha = uOpacity * (0.28 + arc * 1.65);
    vec3 col = mix(uColor, vec3(0.82, 0.93, 1.0), arc * 0.7);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uScroll;
  uniform vec2 uPointer;

  attribute float aScale;
  attribute float aPhase;
  attribute float aOrbit;

  varying float vAlpha;
  varying float vAccent;

  void main() {
    vec3 pos = position;

    float angle = uTime * (0.065 + aOrbit * 0.11) + aPhase;
    float s = sin(angle);
    float c = cos(angle);

    vec2 rotated = mat2(c, -s, s, c) * pos.xz;
    pos.x = rotated.x;
    pos.z = rotated.y;

    pos.y += sin(uTime * 0.55 + aPhase * 3.0) * 0.12;
    // Layered parallax driven by both pointer and scroll depth
    pos.x += uPointer.x * (0.22 + aOrbit * 0.42);
    pos.y += uPointer.y * (0.18 + aOrbit * 0.34) + uScroll * (0.85 + aOrbit * 2.1);
    pos.z += uScroll * (2.2 + aOrbit * 2.8);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(-mvPosition.z, 0.5);

    gl_PointSize = clamp((aScale * 30.0 * uPixelRatio) / dist, 1.2, 13.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 0.65 + 0.35 * sin(uTime * 1.6 + aPhase * 7.0);
    vAlpha = twinkle * smoothstep(14.5, 2.2, dist);
    vAccent = fract(aPhase * 1.73);
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vAccent;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;

    float core = smoothstep(0.5, 0.03, d);
    float halo = pow(core, 2.4);

    vec3 silver = vec3(0.82, 0.88, 0.98);
    vec3 cobalt = vec3(0.18, 0.62, 1.0);
    vec3 col = mix(silver, cobalt, smoothstep(0.38, 0.86, vAccent));

    gl_FragColor = vec4(col, halo * vAlpha * 0.78);
  }
`;

export function HeroWebGLCanvas({
  scrollProgressRef,
}: {
  scrollProgressRef: React.RefObject<number>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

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
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      40,
    );
    camera.position.set(0, 0.06, 5.55);

    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Ultra-High-Tessellation Liquid-Titanium Sculpture (360 x 84 = mirror-smooth curves)
    const coreGeo = new THREE.TorusKnotGeometry(1.04, 0.305, 360, 84, 2, 3);
    const coreUniforms = {
      uTime: { value: 0 },
      uHover: { value: 0 },
      uScroll: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
    };
    const coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      uniforms: coreUniforms,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    rig.add(coreMesh);

    // 2. Three Precision Machined Orbital Light Rings (smooth 220-segment curves, zero jagged lattice)
    const ringConfigs = [
      {
        radius: 1.98,
        tube: 0.0055,
        rotX: 1.16,
        rotY: 0.34,
        speed: 0.14,
        opacity: 0.48,
        color: new THREE.Color(0x2997ff),
      },
      {
        radius: 2.34,
        tube: 0.0038,
        rotX: 1.96,
        rotY: -0.58,
        speed: -0.09,
        opacity: 0.32,
        color: new THREE.Color(0x9fb8db),
      },
      {
        radius: 2.74,
        tube: 0.0032,
        rotX: 0.56,
        rotY: 0.92,
        speed: 0.06,
        opacity: 0.22,
        color: new THREE.Color(0x2997ff),
      },
    ];
    const rings: THREE.Mesh[] = [];
    const ringGeos: THREE.TorusGeometry[] = [];
    const ringMats: THREE.ShaderMaterial[] = [];

    for (const cfg of ringConfigs) {
      const geo = new THREE.TorusGeometry(cfg.radius, cfg.tube, 20, 220);
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX_SHADER,
        fragmentShader: RING_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: cfg.speed },
          uOpacity: { value: cfg.opacity },
          uColor: { value: cfg.color },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.set(cfg.rotX, cfg.rotY, 0);
      rig.add(mesh);
      rings.push(mesh);
      ringGeos.push(geo);
      ringMats.push(mat);
    }

    // 3. 5,000 GPU-Accelerated Depth-Parallax Light Particles
    const particleCount = 5000;
    const positions = new Float32Array(particleCount * 3);
    const scales = new Float32Array(particleCount);
    const phases = new Float32Array(particleCount);
    const orbits = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      const isDisc = i < particleCount * 0.6;
      if (isDisc) {
        const radius = 1.7 + Math.pow(Math.random(), 0.72) * 5.2;
        const theta = Math.random() * Math.PI * 2;
        const spreadY = (Math.random() - 0.5) * (0.45 + radius * 0.24);
        positions[i * 3] = Math.cos(theta) * radius;
        positions[i * 3 + 1] = spreadY;
        positions[i * 3 + 2] = Math.sin(theta) * radius - 0.85;
      } else {
        const r = 2.4 + Math.random() * 5.8;
        const u = Math.random();
        const v = Math.random();
        const theta = u * 2.0 * Math.PI;
        const phi = Math.acos(2.0 * v - 1.0);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = r * Math.cos(phi) - 1.0;
      }
      scales[i] = 0.45 + Math.pow(Math.random(), 2.3) * 2.05;
      phases[i] = Math.random() * Math.PI * 2;
      orbits[i] = Math.random();
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
    particleGeo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    particleGeo.setAttribute("aOrbit", new THREE.BufferAttribute(orbits, 1));

    const particleUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
      uScroll: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
    };
    const particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      uniforms: particleUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    let baseRigX = 1.62;
    let baseRigY = 0.04;
    let baseRigScale = 1.0;

    const updateLayout = () => {
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      const isDesktop = w >= 1024;
      baseRigX = isDesktop ? 1.62 : 0;
      baseRigY = isDesktop ? 0.04 : -0.34;
      baseRigScale = isDesktop ? 0.98 : 0.76;
      rig.position.set(baseRigX, baseRigY, 0);
      rig.scale.setScalar(baseRigScale);
    };
    updateLayout();

    const targetPointer = new THREE.Vector2(0, 0);
    const smoothPointer = new THREE.Vector2(0, 0);
    let targetHover = 0;
    let smoothHover = 0;
    let smoothScroll = 0;
    let isVisible = true;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1);
      targetPointer.set(nx, ny);
      targetHover = 1;
    };

    const handlePointerLeave = () => {
      targetPointer.set(0, 0);
      targetHover = 0;
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerleave", handlePointerLeave, { passive: true });

    const resizeObserver = new ResizeObserver(updateLayout);
    resizeObserver.observe(container);

    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
      },
      { threshold: 0.01 },
    );
    visibilityObserver.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;

    const renderFrame = () => {
      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
      if (!isVisible && !prefersReduced) return;

      const elapsed = prefersReduced ? 1.8 : clock.getElapsedTime();
      const rawScroll = scrollProgressRef.current ?? 0;

      // Silky damped interpolation for pointer, hover, and scroll parallax
      smoothPointer.lerp(targetPointer, 0.055);
      smoothHover += (targetHover - smoothHover) * 0.045;
      smoothScroll += (rawScroll - smoothScroll) * 0.085;

      coreUniforms.uTime.value = elapsed;
      coreUniforms.uHover.value = smoothHover;
      coreUniforms.uScroll.value = smoothScroll;
      coreUniforms.uPointer.value.copy(smoothPointer);

      particleUniforms.uTime.value = elapsed;
      particleUniforms.uScroll.value = smoothScroll;
      particleUniforms.uPointer.value.copy(smoothPointer);

      for (const rm of ringMats) {
        rm.uniforms.uTime.value = elapsed;
      }

      // Dramatic Apple-Keynote scroll parallax choreography on the 3D rig
      rig.position.x = baseRigX - smoothScroll * 0.65;
      rig.position.y = baseRigY + smoothScroll * 0.78;
      rig.scale.setScalar(baseRigScale * (1.0 + smoothScroll * 0.16));

      coreMesh.rotation.x =
        elapsed * 0.14 + smoothPointer.y * 0.36 + smoothScroll * 1.35;
      coreMesh.rotation.y =
        elapsed * 0.21 + smoothPointer.x * 0.48 + smoothScroll * 1.85;
      coreMesh.rotation.z = elapsed * 0.055 - smoothScroll * 0.45;

      rings[0].rotation.z = elapsed * 0.18 + smoothScroll * 1.1;
      rings[1].rotation.z = -elapsed * 0.13 - smoothScroll * 0.85;
      rings[2].rotation.z = elapsed * 0.09 + smoothScroll * 0.65;

      camera.position.x = smoothPointer.x * 0.28;
      camera.position.y = 0.06 + smoothPointer.y * 0.2 - smoothScroll * 0.42;
      camera.position.z = 5.55 - smoothScroll * 1.55;
      camera.lookAt(rig.position.x * 0.22, smoothScroll * 0.18, 0);

      renderer.render(scene, camera);
    };

    renderFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerleave", handlePointerLeave);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      coreGeo.dispose();
      coreMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      ringGeos.forEach((g) => g.dispose());
      ringMats.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [scrollProgressRef]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
