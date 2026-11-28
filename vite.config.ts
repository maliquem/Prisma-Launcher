import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],
  // JS em pedaços por janela e tela, CSS num arquivo só: a ordem da cascata fica a de sempre, sem
  // depender de qual tela abriu primeiro.
  build: {
    cssCodeSplit: false,
    // Os .css num pedaço só, junto da lista `ui/styles.ts`: assim saem na ordem dela (sem isso o
    // components.css, importado por muitos, ia para um pedaço comum e subia para o começo).
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "styles", test: /\.css$|[\\/]src[\\/]ui[\\/](styles|fonts)\.ts$/, priority: 10 }],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
