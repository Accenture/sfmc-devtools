import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import jsdoc from 'eslint-plugin-jsdoc';
import sfmc from 'eslint-plugin-sfmc';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';

const browserFiles = ['retrieve/**/*.js', 'deploy/**/*.js'];
const nodeFiles = ['.mcdev-validations.js', 'lib/**/*.js', 'eslint.config.js'];
// HTML processor `*.js` children are server-side JavaScript (SSJS), never browser or Node code.
const serverBlocks = ['**/*.html/*.js'];
// Browser JavaScript the sfmc processor extracts from HTML <script> tags (eslint-plugin-sfmc >= 5.7.0).
const htmlBrowserBlocks = ['**/*.html/browser-*.mjs'];
const modernFiles = [...browserFiles, ...nodeFiles];

export default [
    {
        ignores: ['docs/**', 'logs/**', 'node_modules/**', 'template/**', '**/*.BAK', '**/*.BAK/**']
    },
    {
        ...unicorn.configs.recommended,
        files: ['**/*.{js,mjs,cjs,ssjs}'],
        // Runtime presets below supply globals, rather than Unicorn's modern builtins.
        languageOptions: { ...unicorn.configs.recommended.languageOptions, globals: {} }
    },
    ...sfmc.configs.recommended,
    ...sfmc.configs.embedded,
    ...sfmc.unicornSsjs(unicorn),
    {
        ...js.configs.recommended,
        files: [...modernFiles, ...htmlBrowserBlocks],
        ignores: serverBlocks
    },
    {
        ...jsdoc.configs['flat/recommended'],
        files: modernFiles,
        ignores: serverBlocks
    },
    {
        files: [...modernFiles, ...htmlBrowserBlocks],
        ignores: serverBlocks,
        rules: {
            'no-var': 'error',
            'prefer-const': 'error'
        }
    },
    {
        files: browserFiles,
        ignores: serverBlocks,
        languageOptions: {
            globals: globals.browser,
            ecmaVersion: 'latest',
            sourceType: 'module'
        }
    },
    {
        files: nodeFiles,
        ignores: serverBlocks,
        languageOptions: {
            globals: globals.nodeBuiltin,
            ecmaVersion: 2024,
            sourceType: 'module'
        },
        settings: { jsdoc: { mode: 'typescript' } }
    },
    // Formatting runs separately through Prettier, not as an ESLint rule.
    eslintConfigPrettier
];
