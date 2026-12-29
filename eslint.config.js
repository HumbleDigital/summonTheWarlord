// eslint.config.js
import js from "@eslint/js";
import globals from "globals";
import baseline from "./standards/eslint.baseline.mjs";

export default [
  // Copied standards must remain byte-identical to fleet-infra.
  { ignores: ["standards/**"] },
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
