import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import ts from "typescript-eslint";

export default defineConfig(
  globalIgnores(["dist/**", "src-tauri/**", "work/**", "web/**"]),
  js.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [ts.configs.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["**/*.cjs", "eslint.config.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["tests/load/load.js"],
    languageOptions: { globals: globals.browser },
  },
);
