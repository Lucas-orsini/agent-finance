import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Résout l'alias « @/* » défini dans tsconfig.json.
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    setupFiles: ["./src/test/setup.ts"],
    // Chaque test repart d'un état propre (mocks, variables d'env, globals).
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
