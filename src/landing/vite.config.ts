import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import { splitChunks } from "@xiaowaibuzheng/rolldown-vite-split-chunks";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const COMPRESSIBLE_EXTS = new Set([".html", ".js", ".css", ".svg", ".json"]);

/**
 * Generates static `.br` (Brotli q11) and `.gz` (Gzip q9) sidecar files so
 * Nginx (`brotli_static on; gzip_static on;`) serves maximum compression at zero CPU cost.
 */
function staticPrecompressPlugin(minBytes = 1024): Plugin {
  let outDir = "dist";
  return {
    name: "vibewbz-static-precompress",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
          const full = join(dir, entry);
          const st = statSync(full);
          if (st.isDirectory()) {
            walk(full);
            continue;
          }
          if (!COMPRESSIBLE_EXTS.has(extname(full)) || st.size < minBytes) {
            continue;
          }
          const raw = readFileSync(full);
          const br = brotliCompressSync(raw, {
            params: {
              [constants.BROTLI_PARAM_QUALITY]: 11,
              [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
            },
          });
          if (br.length < raw.length) {
            writeFileSync(`${full}.br`, br);
          }
          const gz = gzipSync(raw, { level: 9 });
          if (gz.length < raw.length) {
            writeFileSync(`${full}.gz`, gz);
          }
        }
      };
      walk(outDir);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    splitChunks({
      vendor_prefix: "p-",
      async_suffix: "-async",
    }),
    staticPrecompressPlugin(),
  ],
  build: {
    outDir: "dist",
    sourcemap: false,
    cssCodeSplit: true,
    assetsInlineLimit: 4096,
  },
});
