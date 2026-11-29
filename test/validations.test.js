import assert from 'node:assert/strict';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
let validation;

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
        ({ default: validation } = await import('../lib/util/validations.js'));
    });

    afterEach(async () => {
        for (const root of roots.splice(0)) {
            await unlink(path.join(root, '.mcdev-validations.js'));
            await unlink(path.join(root, 'package.json'));
            await rmdir(root);
        }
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
});
