import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import texts from '../../scripts/eslint/no-hardcoded-text.mjs';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { ignores: ['dist/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
  // Gli script da terminale (`db`) parlano a chi gestisce il server, non agli utenti.
  { files: ['src/**/*.ts'], ignores: ['src/i18n/**', 'src/db/**'], plugins: { texts }, rules: { 'texts/no-hardcoded-text': ['error', 'italian'] } },
);
