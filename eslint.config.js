// Lint: only rules that catch real mistakes (no style rules). Run with `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'build/**', 'data/**', 'node_modules/**', 'docs/**', 'src/vendor/**', 'public/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser } },
  },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'tests/**/*.js', '*.js', '*.mjs'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
  },
  // no-control-regex and no-irregular-whitespace: the data scripts match those characters on purpose.
  // no-useless-escape: the end-to-end checks are written inside template strings.
  { rules: { 'no-control-regex': 'off', 'no-irregular-whitespace': 'off', 'no-useless-escape': 'off', 'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }], 'no-empty': ['error', { allowEmptyCatch: true }] } },
];
