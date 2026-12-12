import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "happy-dom",
    globals: true,
    passWithNoTests: true,
    setupFiles: ["./vitest.setup.ts"],
    exclude: ["**/*.test.mts", "node_modules/**"],
  },
  resolve: {
    alias: {
      "@": import.meta.dirname,
    },
  },
});
