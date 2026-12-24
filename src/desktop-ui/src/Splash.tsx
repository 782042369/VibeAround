/**
 * 启动过渡屏组件，视觉与 index.html 静态首屏保持完全一致。
 *
 * @param props.visible - 是否显示启动过渡屏
 * @returns 启动屏元素或 null
 */
export function Splash({ visible }: { visible: boolean }) {
  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background:
          "radial-gradient(640px 420px at 50% 42%, rgba(20, 69, 48, 0.06), transparent 70%), linear-gradient(180deg, #fafcfb 0%, #f4f7f5 100%)",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "PingFang SC", "SF Pro Display", "Segoe UI", sans-serif',
        userSelect: "none",
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            position: "absolute",
            width: 112,
            height: 112,
            borderRadius: 32,
            background:
              "radial-gradient(circle, rgba(20, 69, 48, 0.16) 0%, rgba(34, 133, 88, 0.04) 55%, transparent 72%)",
            animation: "zx-halo 2.2s ease-in-out infinite",
          }}
        />
        <div
          style={{
            position: "relative",
            width: 78,
            height: 78,
            borderRadius: 22,
            background: "#f8fbf9",
            border: "1.5px solid #d5e2db",
            boxShadow:
              "0 12px 30px -10px rgba(15, 43, 30, 0.16), 0 2px 6px rgba(15, 43, 30, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.9)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg
            width={58}
            height={58}
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M22 21 H78 V32 L61.3 47 H45.3 L62 32 H22 Z"
              fill="#144530"
            />
            <path
              d="M78 79 H22 V68 L38.7 53 H54.7 L38 68 H78 Z"
              fill="#144530"
            />
          </svg>
        </div>
      </div>
      <div
        style={{
          marginTop: 22,
          fontSize: 22,
          fontWeight: 700,
          letterSpacing: "0.06em",
          color: "#0f172a",
        }}
      >
        知行
        <span style={{ color: "#144530", marginLeft: 2 }}>Ai</span>
      </div>
      <div
        style={{
          marginTop: 7,
          fontSize: 12.5,
          letterSpacing: "0.14em",
          color: "#64748b",
        }}
      >
        Codex 桌面端一站式助手
      </div>
      <div
        style={{
          marginTop: 28,
          width: 132,
          height: 3,
          borderRadius: 999,
          background: "rgba(20, 69, 48, 0.1)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: "46%",
            height: "100%",
            borderRadius: 999,
            background:
              "linear-gradient(90deg, #144530 0%, #248a5b 60%, #144530 100%)",
            animation: "zx-slide 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite",
          }}
        />
      </div>
    </div>
  );
}
