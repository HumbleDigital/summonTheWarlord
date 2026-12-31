// eslint.config.js
import js from "@eslint/js";
import globals from "globals";
import baseline from "./standards/eslint.baseline.mjs";

export default [
  js.configs.recommended,
  ...baseline,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
  },
];
