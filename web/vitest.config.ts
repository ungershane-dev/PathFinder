import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    // node_modules is a link to node_modules.nosync (kept out of iCloud), which vitest's default exclude doesn't cover
    include: ["src/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "src/test/empty.ts"),
    },
  },
});
