import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Util } from '../lib/util/util.js';
let validation;
let checkCustomRules;

const definition = { type: 'asset', keyField: 'key', nameField: 'name' };

/**
 * creates a project root with the given .mcdev-validations.js source
 *
 * @param {string[]} roots list of created roots, for cleanup
 * @param {string} source content of .mcdev-validations.js
 * @returns {Promise.<string>} project root
 */
async function createRoot(roots, source) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mcdev-validations-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
    await writeFile(path.join(root, '.mcdev-validations.js'), source);
    return root;
}

describe('util: validations', () => {
    const roots = [];

    before(async () => {
        ({ default: validation, checkCustomRules } = await import('../lib/util/validations.js'));
    });

    afterEach(async () => {
        for (const root of roots.splice(0)) {
            for (const file of ['.mcdev-validations.js', 'package.json']) {
                try {
                    await unlink(path.join(root, file));
                } catch {
                    // file was not created for this root
                }
            }
            await rmdir(root);
        }
    });

    it('exports the built-in rules synchronously via mcdev/util/validations', async () => {
        const { getDefaultRules } = await import('mcdev/util/validations');
        const code = [
            {
                subFolder: null,
                fileName: 'x.asset-htmlblock-meta',
                fileExt: 'html',
                content: '<script runat="server" language="ampscript">SET @a = 1</script>',
            },
        ];
        const failing = getDefaultRules(
            definition,
            { key: '0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f', r__folder_Path: 'Content Builder' },
            code
        );
        assert.ok(!(failing instanceof Promise), 'getDefaultRules must not be async');
        assert.deepEqual(Object.keys(failing).toSorted(), [
            'noAmpscriptHtmlTag',
            'noGuidKeys',
            'noRootFolder',
        ]);
        assert.equal(failing.noGuidKeys.passed(), false);
        assert.equal(failing.noRootFolder.passed(), false);
        assert.equal(failing.noAmpscriptHtmlTag.passed(), false);

        const passing = getDefaultRules(
            definition,
            { key: 'readable_key', r__folder_Path: 'Content Builder/sub' },
            []
        );
        assert.equal(passing.noGuidKeys.passed(), true);
        assert.equal(passing.noRootFolder.passed(), true);
        assert.equal(passing.noAmpscriptHtmlTag.passed(), true);

        const root = await mkdtemp(path.join(os.tmpdir(), 'mcdev-validations-'));
        roots.push(root);
        const all = await validation(definition, { key: 'x' }, '', null, root);
        assert.deepEqual(
            Object.keys(all).toSorted(),
            Object.keys(getDefaultRules(definition, { key: 'x' }, null)).toSorted()
        );
    });

    it('blocks the item when custom validation() throws and never reuses the rules of the previous item', async () => {
        const root = await createRoot(
            roots,
            `export function validation(definition, item) {
    if (item.key === 'boom') {
        throw new Error('rules file crashed');
    }
    return { myRule: { failedMsg: 'failed for ' + item.key, passed: () => item.key !== 'bad' } };
}
`
        );
        const bad = await validation(definition, { key: 'bad' }, '', null, root);
        assert.equal(bad.myRule.failedMsg, 'failed for bad');
        assert.equal(bad.myRule.passed(), false);

        await assert.rejects(
            validation(definition, { key: 'boom' }, '', null, root),
            /validation\(\) of \.mcdev-validations\.js failed for asset boom: rules file crashed/
        );

        const good = await validation(definition, { key: 'good' }, '', null, root);
        assert.equal(good.myRule.failedMsg, 'failed for good');
        assert.equal(good.myRule.passed(), true);
    });

    for (const { label, thrown, expected } of [
        { label: 'null', thrown: 'null', expected: 'null' },
        { label: 'a string', thrown: "'plain text'", expected: 'plain text' },
    ]) {
        it(`gives a readable message when custom validation() throws ${label}`, async () => {
            const root = await createRoot(
                roots,
                `export function validation() {\n    throw ${thrown};\n}\n`
            );
            await assert.rejects(validation(definition, { key: 'x' }, '', null, root), {
                message: `validation() of .mcdev-validations.js failed for asset x: ${expected}`,
            });
        });
    }

    describe('with --skipValidation', () => {
        const properties = { options: { validation: { deploy: { noGuidKeys: 'error' } } } };
        const builtInRules = ['noAmpscriptHtmlTag', 'noGuidKeys', 'noRootFolder'];
        let exitCode;
        let options;
        let warn;
        let warnings;

        beforeEach(() => {
            exitCode = process.exitCode;
            process.exitCode = 0;
            options = Util.OPTIONS;
            Util.OPTIONS = { skipValidation: true };
            warnings = [];
            warn = Util.logger.warn;
            Util.logger.warn = (message) => {
                warnings.push(String(message));
                return Util.logger;
            };
        });

        afterEach(() => {
            Util.logger.warn = warn;
            Util.OPTIONS = options;
            process.exitCode = exitCode;
        });

        for (const { label, source } of [
            { label: 'has a syntax error', source: 'export function validation( {\n' },
            { label: 'does not export validation()', source: 'export const rules = {};\n' },
        ]) {
            it(`warns once and continues with the built-in rules when the file ${label}`, async () => {
                const root = await createRoot(roots, source);

                assert.equal(await checkCustomRules(properties, root), true);
                assert.equal(process.exitCode, 0);
                assert.equal(warnings.length, 1);
                assert.match(
                    warnings[0],
                    /^Could not load custom validation rules from \.mcdev-validations\.js: /
                );
                for (const key of ['a', 'b']) {
                    const rules = await validation(definition, { key }, '', null, root);
                    assert.deepEqual(Object.keys(rules).toSorted(), builtInRules);
                }
                assert.equal(warnings.length, 1, 'the items should not repeat the warning');
            });
        }

        it('warns and continues with the built-in rules when custom validation() throws', async () => {
            const root = await createRoot(
                roots,
                `export function validation(definition, item) {
    if (item.key === 'boom') {
        throw new Error('rules file crashed');
    }
    return { myRule: { failedMsg: 'failed', passed: () => true } };
}
`
            );
            assert.equal(await checkCustomRules(properties, root), true);

            const boom = await validation(definition, { key: 'boom' }, '', null, root);
            assert.deepEqual(Object.keys(boom).toSorted(), builtInRules);
            assert.deepEqual(warnings, [
                'validation() of .mcdev-validations.js failed for asset boom: rules file crashed',
            ]);
            assert.equal(process.exitCode, 0);

            const good = await validation(definition, { key: 'good' }, '', null, root);
            assert.deepEqual(Object.keys(good).toSorted(), [...builtInRules, 'myRule'].toSorted());
            assert.equal(warnings.length, 1);
        });
    });

    describe('loading .mcdev-validations.js', () => {
        const properties = { options: { validation: { deploy: { noGuidKeys: 'error' } } } };
        let exitCode;

        beforeEach(() => {
            exitCode = process.exitCode;
        });

        afterEach(() => {
            process.exitCode = exitCode;
        });

        it('runs only the built-in rules when the project has no .mcdev-validations.js', async () => {
            const root = await mkdtemp(path.join(os.tmpdir(), 'mcdev-validations-'));
            roots.push(root);

            assert.equal(await checkCustomRules(properties, root), true);
            const rules = await validation(definition, { key: 'x' }, '', null, root);
            assert.deepEqual(Object.keys(rules).toSorted(), [
                'noAmpscriptHtmlTag',
                'noGuidKeys',
                'noRootFolder',
            ]);
        });

        for (const { label, source } of [
            {
                label: 'an import inside the file cannot be resolved',
                source: "import './missing-helper.js';\nexport function validation() { return {}; }\n",
            },
            { label: 'the file has a syntax error', source: 'export function validation( {\n' },
            {
                label: 'the file does not export validation()',
                source: 'export const rules = {};\n',
            },
        ]) {
            it(`stops the run with one error when ${label}`, async () => {
                const root = await createRoot(roots, source);

                assert.equal(await checkCustomRules(properties, root), false);
                assert.equal(process.exitCode, 1);
                await assert.rejects(
                    validation(definition, { key: 'x' }, '', null, root),
                    /^Error: Could not load custom validation rules from \.mcdev-validations\.js: /
                );
            });
        }

        it('does not load the file when no validation is configured', async () => {
            const root = await createRoot(roots, 'export function validation( {\n');

            assert.equal(await checkCustomRules({ options: {} }, root), true);
        });
    });
});
