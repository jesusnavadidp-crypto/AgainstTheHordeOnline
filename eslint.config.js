// Lint rules: ESLint's recommended checks (real mistakes, not style). Run with `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

// Code that runs both in the browser and on the room server: no DOM, no Node APIs.
const SHARED = ['horde/js/game.js', 'horde/js/rules.js', 'horde/js/actions.js', 'horde/js/stamp.js', 'horde/js/decklist.js', 'horde/js/strikes.js'];

export default [
  { ignores: ['**/node_modules/', '.claude/'] },              // .claude/ holds local worktrees
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],             // `try { localStorage… } catch {}` is on purpose
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  { files: ['horde/js/**/*.js'], ignores: SHARED, languageOptions: { globals: globals.browser } },
  { files: ['horde/sw.js'], languageOptions: { sourceType: 'script', globals: globals.serviceworker } },
  { files: SHARED, languageOptions: { globals: { structuredClone: 'readonly', console: 'readonly' } } },
  { files: ['server/**/*.js', 'test/**/*.js', 'eslint.config.js'], languageOptions: { globals: globals.node } },
];
