export type PlatformKind =
  | "macos-arm64"
  | "macos-x64"
  | "windows"
  | "linux"
  | "mobile";

export interface DetectedPlatform {
  kind: PlatformKind;
  osLabel: string;
  archLabel: string;
  badgeText: string;
  primaryButtonLabel: string;
  subNote: string;
  sizeLabel: string;
  canDirectDownload: boolean;
  downloadUrl: string;
  fileName: string;
}

export const RELEASE_INFO = {
  version: "0.7.15",
  releasedAt: "2026-12-11",
  macDmgUrl: "/downloads/ZhixingAi_0.7.15_macos-universal.dmg",
  macDmgFileName: "ZhixingAi_0.7.15_macos-universal.dmg",
  macDmgSizeLabel: "18.2 MB",
  winExeUrl: "/downloads/ZhixingAi_0.7.15_windows-x64-setup.exe",
  winExeFileName: "ZhixingAi_0.7.15_windows-x64-setup.exe",
  winExeSizeLabel: "6.0 MB",
  relayPortalUrl: "https://ai.939593.xyz",
} as const;

interface NavigatorUAData {
  platform?: string;
  mobile?: boolean;
  getHighEntropyValues?: (
    hints: string[],
  ) => Promise<{ architecture?: string; platform?: string }>;
}

function detectWebGLAppleSilicon(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    if (!gl) return false;
    const ext = (gl as WebGLRenderingContext).getExtension(
      "WEBGL_debug_renderer_info",
    );
    if (!ext) return false;
    const renderer = String(
      (gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) ||
        "",
    );
    return /Apple\s*(M[1-9]|GPU)/i.test(renderer);
  } catch {
    return false;
  }
}

export function buildPlatformInfo(kind: PlatformKind): DetectedPlatform {
  switch (kind) {
    case "macos-arm64":
      return {
        kind,
        osLabel: "macOS",
        archLabel: "Apple Silicon (M 系列)",
        badgeText: "当前设备：macOS · Apple Silicon",
        primaryButtonLabel: "下载 macOS 版",
        subNote: `v${RELEASE_INFO.version} · ${RELEASE_INFO.macDmgSizeLabel} · 支持 M 系列与 Intel Mac，下载后拖进应用程序即可`,
        sizeLabel: RELEASE_INFO.macDmgSizeLabel,
        canDirectDownload: true,
        downloadUrl: RELEASE_INFO.macDmgUrl,
        fileName: RELEASE_INFO.macDmgFileName,
      };
    case "macos-x64":
      return {
        kind,
        osLabel: "macOS",
        archLabel: "Intel 处理器",
        badgeText: "当前设备：macOS · Intel",
        primaryButtonLabel: "下载 macOS 版",
        subNote: `v${RELEASE_INFO.version} · ${RELEASE_INFO.macDmgSizeLabel} · 适用于 Intel Mac，下载后拖进应用程序即可`,
        sizeLabel: RELEASE_INFO.macDmgSizeLabel,
        canDirectDownload: true,
        downloadUrl: RELEASE_INFO.macDmgUrl,
        fileName: RELEASE_INFO.macDmgFileName,
      };
    case "windows":
      return {
        kind,
        osLabel: "Windows",
        archLabel: "x64",
        badgeText: "当前设备：Windows 10 / 11",
        primaryButtonLabel: "下载 Windows 版",
        subNote: `v${RELEASE_INFO.version} · ${RELEASE_INFO.winExeSizeLabel} · 支持 Windows 10 / 11 (64 位)，下载后双击安装即可`,
        sizeLabel: RELEASE_INFO.winExeSizeLabel,
        canDirectDownload: true,
        downloadUrl: RELEASE_INFO.winExeUrl,
        fileName: RELEASE_INFO.winExeFileName,
      };
    case "mobile":
      return {
        kind,
        osLabel: "手机浏览器",
        archLabel: "请在电脑上下载",
        badgeText: "当前设备：手机",
        primaryButtonLabel: "复制链接发到电脑",
        subNote: "这是电脑端桌面工具，复制链接发到 Mac 或 Windows 电脑上打开即可安装",
        sizeLabel: "",
        canDirectDownload: false,
        downloadUrl: "#download",
        fileName: RELEASE_INFO.macDmgFileName,
      };
    default:
      return {
        kind: "linux",
        osLabel: "Linux / 其他桌面",
        archLabel: "桌面环境",
        badgeText: "当前设备：Linux",
        primaryButtonLabel: "查看安装包",
        subNote: "目前已提供 macOS 与 Windows 10 / 11 正式安装包",
        sizeLabel: "",
        canDirectDownload: false,
        downloadUrl: "#download",
        fileName: RELEASE_INFO.macDmgFileName,
      };
  }
}

export function detectInitialPlatform(): DetectedPlatform {
  if (typeof navigator === "undefined") {
    return buildPlatformInfo("macos-arm64");
  }
  const ua = navigator.userAgent || "";
  const navPlatform = navigator.platform || "";

  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua)) {
    const isIpadDesktop =
      /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
    if (isIpadDesktop || /iPhone|iPad|iPod|Android|Mobile/i.test(ua)) {
      return buildPlatformInfo("mobile");
    }
  }

  if (/Win/i.test(navPlatform) || /Windows/i.test(ua)) {
    return buildPlatformInfo("windows");
  }

  if (/Mac/i.test(navPlatform) || /Macintosh|Mac OS X/i.test(ua)) {
    const isArm = detectWebGLAppleSilicon();
    return buildPlatformInfo(isArm ? "macos-arm64" : "macos-x64");
  }

  return buildPlatformInfo("linux");
}

export async function refineDetectedPlatform(
  current: DetectedPlatform,
): Promise<DetectedPlatform> {
  if (typeof navigator === "undefined") return current;
  const uaData = (navigator as Navigator & { userAgentData?: NavigatorUAData })
    .userAgentData;
  if (!uaData?.getHighEntropyValues) return current;

  try {
    const hints = await uaData.getHighEntropyValues([
      "architecture",
      "platform",
    ]);
    const plat = (hints.platform || "").toLowerCase();
    const arch = (hints.architecture || "").toLowerCase();

    if (plat.includes("mac")) {
      if (arch.includes("arm")) return buildPlatformInfo("macos-arm64");
      if (arch.includes("x86")) return buildPlatformInfo("macos-x64");
    }
    if (plat.includes("win")) {
      return buildPlatformInfo("windows");
    }
    if (plat.includes("android") || plat.includes("ios")) {
      return buildPlatformInfo("mobile");
    }
  } catch {
    // Ignore unsupported high-entropy hints
  }
  return current;
}
