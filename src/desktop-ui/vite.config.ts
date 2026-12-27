import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "path";
import { defineConfig } from "vite";

const packageJson = JSON.parse(
  readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
) as { version?: string };
const packageVersion = packageJson.version ?? "0.0.0";

export default defineConfig(({ mode }) => {
  const versionLabel =
    mode === "production" ? packageVersion : `${packageVersion} dev`;

  return {
    define: {
      __APP_VERSION_LABEL__: JSON.stringify(versionLabel),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: [
        { find: "@", replacement: path.resolve(__dirname, "./src") },
      ],
    },
    clearScreen: false,
    server: {
      port: 5181,
      strictPort: true,
      proxy: {
        "/tray": {
          target: "http://localhost:5182",
          rewrite: (p) => p.replace(/^\/tray/, ""),
        },
      },
    },
  };
});
