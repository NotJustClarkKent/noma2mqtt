import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import perfectionist from 'eslint-plugin-perfectionist';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { perfectionist },
    rules: {
      // Conventions: always-block ifs, no single-letter ids, separate type imports.
      curly: ['error', 'all'],
      'id-length': ['error', { min: 2, properties: 'never', exceptionPatterns: ['^_$'] }],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
      // Import order: value imports (node: -> external -> @/ -> relative), one blank
      // line, then type imports. See the conventions doc for the exact layout.
      'perfectionist/sort-imports': [
        'error',
        {
          type: 'natural',
          order: 'asc',
          internalPattern: ['^@/', '^@test/'],
          newlinesBetween: 0,
          groups: [
            'builtin',
            'external',
            'internal',
            'parent',
            'sibling',
            'index',
            { newlinesBetween: 1 },
            'type',
          ],
        },
      ],
    },
  },
  eslintConfigPrettier,
  {
    rules: {
      semi: ['error', 'always'],
    },
  },
);
