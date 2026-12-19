// Lint rules: ESLint's recommended checks (real mistakes, not style). Run with `npm run lint`.
import js from '@eslint/js';
import globals from 'globals';

// Code that runs both in the browser and on the room server (or that the tests run in Node): no DOM, no Node APIs.
const SHARED = ['game', 'stack', 'rules', 'cardtext', 'levels', 'combat', 'actions', 'stamp', 'decklist', 'strikes', 'copies', 'stacks', 'counts', 'cardrefs', 'library', 'abilities', 'triggers', 'again', 'activated', 'cycling', 'dice', 'replace', 'respond', 'effects', 'effects/*'].map(f => `horde/js/${f}.js`);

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
  { files: ['server/**/*.js', 'test/**/*.js', 'scripts/**/*.js', 'eslint.config.js'], languageOptions: { globals: globals.node } },
];
