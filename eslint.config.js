import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["node_modules/**", ".wrangler/**", "worker-configuration.d.ts", "public/shared/**"],
  },
  {
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
    },
    rules: {
      ...js.configs.recommended.rules,
      eqeqeq: "error",
      "no-var": "error",
      "prefer-const": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
    },
  },
  {
    files: ["worker.js"],
    languageOptions: {
      globals: {
        ...globals.serviceworker,
        crypto: "readonly",
        TextEncoder: "readonly",
        TextDecoder: "readonly",
        ReadableStream: "readonly",
        URL: "readonly",
        Request: "readonly",
        Response: "readonly",
      },
    },
  },
  {
    files: ["public/*.js"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ["public/flock.js"],
    languageOptions: {
      globals: {
        GlyphGrid: "readonly",
        Lit: "readonly",
        skinTone: "readonly",
        pen: "readonly",
        paintLand: "readonly",
        clamp: "readonly",
        mix: "readonly",
        smooth: "readonly",
        hex: "readonly",
        hash2: "readonly",
        noise2: "readonly",
        runScene: "readonly",
      },
    },
  },
  {
    files: ["tests/*.test.js", "eslint.config.js"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
];
