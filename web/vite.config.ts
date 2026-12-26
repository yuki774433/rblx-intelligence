import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  // Caminhos relativos: o mesmo pacote funciona no servidor próprio e dentro de uma pasta do GitHub Pages.
  base: "./",
  plugins: [react()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(echarts|zrender)/.test(id) ? "charts" : undefined) } },
  },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:4870" } },
});
