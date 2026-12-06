import * as NodePath from "node:path";
import "vite-plus/test/config";
import { defineConfig } from "vite-plus";

const packagesRoot = NodePath.resolve(import.meta.dirname, "..");

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@tucana/guardian/cli",
        replacement: NodePath.join(packagesRoot, "guardian/src/cli.ts"),
      },
      {
        find: "@tucana/guardian",
        replacement: NodePath.join(packagesRoot, "guardian/src/index.ts"),
      },
      {
        find: "@tucana/jev-core/jsonl",
        replacement: NodePath.join(packagesRoot, "jev-core/src/jsonl.ts"),
      },
      {
        find: "@tucana/jev-core",
        replacement: NodePath.join(packagesRoot, "jev-core/src/index.ts"),
      },
    ],
  },
  test: {
    name: "tucana-code",
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
