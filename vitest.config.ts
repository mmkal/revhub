import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": new URL("./apps/diffshub", import.meta.url).pathname,
    },
  },
  test: {
    environment: "node",
    include: [
      "server/**/*.test.ts",
      "src/**/*.test.ts",
      "apps/diffshub/components/*.test.tsx",
      "apps/diffshub/lib/*.test.ts",
    ],
  },
});
