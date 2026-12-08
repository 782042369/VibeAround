/**
 * Shared WebGL2 (#version 300 es) Liquid Glass Optical Refraction Engine.
 *
 * Uses a SINGLE shared WebGL2 context to render any number of Liquid Glass
 * buttons and fluid toggles with zero risk of hitting browser WebGL context limits.
 *
 * Implements Dinggao's exact SDF capsule lens refraction, RGB chromatic dispersion
 * (1.12 / 1.00 / 0.88), translucent water-drop dome sheen, dual-direction Fresnel
 * highlights, and cyan lower caustic (#38bdf8).
 */

const FULLSCREEN_VS = `#version 300 es
  const vec2 POS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  out vec2 v_uv;
  void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }
`;

const LIQUID_GLASS_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform sampler2D u_tex;
  uniform vec2 u_res;
  uniform vec2 u_center;
  uniform vec2 u_halfSize;
  uniform float u_lift;
  uniform float u_scale;
  uniform float u_alphaOnly;
  uniform vec2 u_lightShift;
  uniform float u_tintStrength;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  vec2 gradCapsule(vec2 p, float halfLen) {
    vec2 q = p;
    q.x -= clamp(q.x, -halfLen, halfLen);
    float len = length(q);
    return len > 1e-4 ? (q / len) : vec2(0.0, 1.0);
  }

  void main() {
    vec2 px = v_uv * u_res;
    vec2 p = px - u_center;
    float r = u_halfSize.y;
    float halfLen = max(0.0, u_halfSize.x - r);
    float d = sdRoundedBox(p, u_halfSize, r);

    vec4 bgSample = texture(u_tex, v_uv);
    vec3 bg = bgSample.rgb;

    // Dynamic floating shadow expanding as glass lifts
    vec2 shadowShift = vec2(1.5, -5.0 - u_lift * 4.5) * u_scale;
    float dShadow = sdRoundedBox(p - shadowShift, u_halfSize * vec2(0.96, 0.94), r * 0.94);
    float softShadow = 1.0 - smoothstep(-3.0 * u_scale, (14.0 + u_lift * 8.0) * u_scale, dShadow);
    float contactShadow = 1.0 - smoothstep(-1.5 * u_scale, 6.0 * u_scale, dShadow + 1.8 * u_scale);
    vec3 shadowedBg = mix(bg, bg * vec3(0.55, 0.66, 0.84), softShadow * 0.42 + contactShadow * 0.20);

    float aa = 1.15 * u_scale;
    float inside = 1.0 - smoothstep(-aa, aa, d);
    if (inside <= 0.001) {
      if (u_alphaOnly > 0.5) {
        outColor = vec4(0.0, 0.0, 0.0, 0.0);
      } else {
        outColor = vec4(shadowedBg, bgSample.a);
      }
      return;
    }

    vec2 grad = gradCapsule(p, halfLen);
    float bezelW = r * 0.80;
    float edgeT = clamp(1.0 + d / bezelW, 0.0, 1.0);

    // Convex optical lens refraction with exact RGB chromatic dispersion (1.12 / 1.00 / 0.88)
    float rimProfile = pow(edgeT, 2.0);
    vec2 rimRefract = -grad * rimProfile * (24.0 * u_scale) / u_res;
    vec2 coreMag = -p * 0.145 / u_res;
    vec2 baseDisp = rimRefract + coreMag;

    vec2 uvR = clamp(v_uv + baseDisp * 1.12, 0.001, 0.999);
    vec2 uvG = clamp(v_uv + baseDisp * 1.00, 0.001, 0.999);
    vec2 uvB = clamp(v_uv + baseDisp * 0.88, 0.001, 0.999);

    vec3 refracted;
    refracted.r = texture(u_tex, uvR).r;
    refracted.g = texture(u_tex, uvG).g;
    refracted.b = texture(u_tex, uvB).b;

    // Subtle iridescent prism dispersion along the curved bevel
    float prismEdge = pow(edgeT, 2.6);
    vec3 prismGlow = vec3(
      smoothstep(-0.3, 0.9, grad.x) * 0.16,
      smoothstep(-0.4, 0.9, -grad.y) * 0.24,
      smoothstep(-0.3, 0.9, -grad.x + 0.35) * 0.30
    ) * prismEdge;

    vec2 dirA = normalize(vec2(-0.58, 0.81) + u_lightShift * 0.38);
    vec2 dirB = normalize(vec2( 0.58, -0.81) - u_lightShift * 0.28);

    // Translucent water-drop dome sheen & lower cyan caustic
    vec3 glass = mix(refracted, vec3(0.96, 0.99, 1.0), 0.11 + u_tintStrength * 0.07);
    vec2 normP = p / max(u_halfSize, vec2(1.0));
    float domeSheen = smoothstep(0.85, -0.55, normP.x * 0.38 - normP.y * 0.95 - u_lightShift.x * 0.35) * (1.0 - edgeT * 0.32);
    glass = mix(glass, vec3(1.0), domeSheen * (0.24 + u_lift * 0.08));

    float caustic = pow(edgeT, 2.2) * max(0.0, dot(grad, dirB));
    glass += vec3(0.220, 0.741, 0.973) * caustic * (0.34 + u_lift * 0.14);
    glass += prismGlow * (0.65 + u_lift * 0.35);

    // Crisp dual-direction Fresnel rim highlights
    float rimBand = pow(edgeT, 3.0);
    float fresnelA = pow(max(0.0, dot(grad, dirA)), 1.4) * rimBand;
    float fresnelB = pow(max(0.0, dot(grad, dirB)), 1.75) * rimBand;

    glass = mix(glass, vec3(0.99, 0.995, 1.0), clamp(fresnelA * 0.96, 0.0, 1.0));
    glass += vec3(0.220, 0.741, 0.973) * fresnelB * 0.62;

    // Specular optical contour stroke
    float strokeBand = smoothstep(0.88, 0.992, edgeT);
    float lightBias = clamp(dot(grad, dirA) * 0.5 + 0.5, 0.0, 1.0);
    vec3 contourCol = mix(vec3(0.48, 0.74, 0.96), vec3(1.0), lightBias);
    glass = mix(glass, contourCol, strokeBand * 0.68);

    if (u_alphaOnly > 0.5) {
      outColor = vec4(clamp(glass, 0.0, 1.0), inside);
    } else {
      outColor = vec4(mix(shadowedBg, clamp(glass, 0.0, 1.0), inside), 1.0);
    }
  }
`;

export interface LiquidGlassPassParams {
  sourceCanvas: HTMLCanvasElement;
  targetCtx: CanvasRenderingContext2D;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  halfW: number;
  halfH: number;
  lift: number;
  scale: number;
  alphaOnly: boolean;
  lightShiftX?: number;
  lightShiftY?: number;
  tintStrength?: number;
}

class SharedLiquidGlassEngine {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private tex: WebGLTexture | null = null;
  private texW = 0;
  private texH = 0;
  private failed = false;

  private uTex: WebGLUniformLocation | null = null;
  private uRes: WebGLUniformLocation | null = null;
  private uCenter: WebGLUniformLocation | null = null;
  private uHalfSize: WebGLUniformLocation | null = null;
  private uLift: WebGLUniformLocation | null = null;
  private uScale: WebGLUniformLocation | null = null;
  private uAlphaOnly: WebGLUniformLocation | null = null;
  private uLightShift: WebGLUniformLocation | null = null;
  private uTintStrength: WebGLUniformLocation | null = null;

  private ensureInit(): boolean {
    if (this.failed) return false;
    if (this.gl && this.program) return true;
    if (typeof document === "undefined") return false;

    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      this.failed = true;
      return false;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, FULLSCREEN_VS);
    const fs = compile(gl.FRAGMENT_SHADER, LIQUID_GLASS_FS);
    if (!vs || !fs) {
      this.failed = true;
      return false;
    }

    const prog = gl.createProgram();
    if (!prog) {
      this.failed = true;
      return false;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      this.failed = true;
      return false;
    }

    this.canvas = canvas;
    this.gl = gl;
    this.program = prog;
    this.vao = gl.createVertexArray();
    this.tex = gl.createTexture();

    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.uTex = gl.getUniformLocation(prog, "u_tex");
    this.uRes = gl.getUniformLocation(prog, "u_res");
    this.uCenter = gl.getUniformLocation(prog, "u_center");
    this.uHalfSize = gl.getUniformLocation(prog, "u_halfSize");
    this.uLift = gl.getUniformLocation(prog, "u_lift");
    this.uScale = gl.getUniformLocation(prog, "u_scale");
    this.uAlphaOnly = gl.getUniformLocation(prog, "u_alphaOnly");
    this.uLightShift = gl.getUniformLocation(prog, "u_lightShift");
    this.uTintStrength = gl.getUniformLocation(prog, "u_tintStrength");

    return true;
  }

  public render(params: LiquidGlassPassParams): boolean {
    if (!this.ensureInit() || !this.gl || !this.canvas || !this.program || !this.tex) {
      return false;
    }
    const gl = this.gl;
    const { width, height } = params;
    if (width < 2 || height < 2) return false;

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    if (this.texW !== width || this.texH !== height) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        params.sourceCanvas,
      );
      this.texW = width;
      this.texH = height;
    } else {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        params.sourceCanvas,
      );
    }

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform1i(this.uTex, 0);
    gl.uniform2f(this.uRes, width, height);
    gl.uniform2f(this.uCenter, params.centerX, height - params.centerY);
    gl.uniform2f(this.uHalfSize, params.halfW, params.halfH);
    gl.uniform1f(this.uLift, params.lift);
    gl.uniform1f(this.uScale, params.scale);
    gl.uniform1f(this.uAlphaOnly, params.alphaOnly ? 1.0 : 0.0);
    gl.uniform2f(
      this.uLightShift,
      params.lightShiftX ?? 0,
      params.lightShiftY ?? 0,
    );
    gl.uniform1f(this.uTintStrength, params.tintStrength ?? 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    params.targetCtx.clearRect(0, 0, width, height);
    params.targetCtx.drawImage(this.canvas, 0, 0, width, height);
    return true;
  }
}

export const sharedLiquidGlass = new SharedLiquidGlassEngine();

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smootherstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * c * (c * (c * 6 - 15) + 10);
}

export function smootherstepDeriv(t: number): number {
  const c = clamp(t, 0, 1);
  return 30 * c * c * (c - 1) * (c - 1);
}

export function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05));
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}
