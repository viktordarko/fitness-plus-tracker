import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    coverage: { include: ["lib/**/*.ts"], exclude: ["lib/database.types.ts"] },
  },
});
