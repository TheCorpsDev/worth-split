import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import refresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import texts from '../../scripts/eslint/no-hardcoded-text.mjs';
export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended, {
  files: ['src/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks, 'react-refresh': refresh },
  rules: { ...hooks.configs.recommended.rules, ...refresh.configs.vite.rules },
}, {
  files: ['src/**/*.{ts,tsx}'], ignores: ['src/i18n/**', 'src/lib/language.ts', 'src/**/*.test.{ts,tsx}'], plugins: { texts },
  rules: { 'texts/no-hardcoded-text': ['error', 'interface'] },
}, { ignores: ['dist/**'] });
