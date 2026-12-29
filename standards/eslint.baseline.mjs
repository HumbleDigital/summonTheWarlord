// Canonical ESLint 9+ flat config baseline for Node 24 TypeScript ESM repos.
// Managed in fleet-infra/standards/ — DO NOT EDIT copied copies in downstream repos.
// Add repo-specific stricter rules in your repo's eslint.config.mjs after spreading this baseline.

import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/', 'node_modules/', 'coverage/'],
  },
  ...tseslint.configs.strict,
  {
    rules: {
      // ESM project — disallow CommonJS require()
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='require']",
          message: 'require() is disallowed in ESM projects. Use import.',
        },
        {
          selector: "CallExpression[callee.object.name='require']",
          message: 'require() is disallowed in ESM projects. Use import.',
        },
      ],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
);
