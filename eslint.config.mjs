// The rules for the code in this repository. `pnpm lint` runs them, and so does CI.
// Formatting, the line length included, is Prettier's job: see .prettierrc.json.
//
// Code that was written before these rules keeps its `any`s and a few hook dependencies for now:
// they are counted per file in eslint-suppressions.json. A file may have fewer of them, never more,
// and new files have none. See "Lint and format" in README.md.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/', 'docs/', 'deploy/', 'apps/ios/'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    plugins: { 'import-x': importX },
    settings: {
      // The cycle rule follows imports into TypeScript files, so it has to read them.
      'import-x/extensions': ['.ts', '.tsx', '.js', '.mjs'],
      'import-x/parsers': { '@typescript-eslint/parser': ['.ts', '.tsx'] },
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          project: ['apps/*/tsconfig.json', 'packages/*/tsconfig.json'],
          noWarnOnMultipleProjects: true,
        }),
      ],
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // A module never imports one that imports it back, not even through a type.
      'import-x/no-cycle': ['error', { includeTypes: true }],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // The admin side loads when it is opened (`lazy` in main.tsx). A static import from a customer
    // screen would put it back into the first load.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/{calc,reporting,care,admin}.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\./(calc|reporting|care|admin)$',
              message: 'The admin pages load when opened: move what you need into a file of its own.',
            },
          ],
        },
      ],
    },
  },
);
