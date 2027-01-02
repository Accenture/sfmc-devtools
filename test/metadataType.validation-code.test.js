import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as testUtils from './utils.js';
import '../lib/index.js';
import Asset from '../lib/metadataTypes/Asset.js';
import Query from '../lib/metadataTypes/Query.js';
import Script from '../lib/metadataTypes/Script.js';
import File from '../lib/util/file.js';
import { Util } from '../lib/util/util.js';

const deployDir = 'deploy/testInstance/testBU';
const templateDir = 'template';
const ampscriptTag = '<script runat="server" language="ampscript">SET @a = 1</script>';
const block = {
    customerKey: 'testCode_htmlblock',
    name: 'testCode_htmlblock',
    assetType: { name: 'htmlblock' },
    r__folder_Path: 'Content Builder/testFolder',
};

/**
 * sets noAmpscriptHtmlTag to error for deploy and buildDefinition
 */
function setErrorLevel() {
    Asset.properties = /** @type {typeof Asset.properties} */ (
        /** @type {unknown} */ ({
            options: {
                validation: {
                    deploy: { noAmpscriptHtmlTag: 'error' },
                    buildDefinition: { noAmpscriptHtmlTag: 'error' },
                },
            },
        })
    );
}

describe('MetadataType.validation: code of the item during deploy and buildDefinition', () => {
    let options;
    let properties;

    beforeEach(() => {
        testUtils.mockSetup();
        options = Util.OPTIONS;
        properties = Asset.properties;
        Util.OPTIONS = {};
    });

    afterEach(() => {
        Util.OPTIONS = options;
        Asset.properties = properties;
        testUtils.mockReset();
    });

    it('noAmpscriptHtmlTag blocks an asset on deploy based on its code file', async () => {
        setErrorLevel();
        const subType = 'block';
        await File.writeToFile(
            [deployDir, 'asset', subType],
            block.customerKey + '.asset-' + subType + '-meta',
            'html',
            ampscriptTag
        );

        await assert.rejects(
            Asset.validation('deploy', block, deployDir),
            /Please use %%\[\]%% instead of <script runat="server" language="ampscript">/
        );
    });

    it('noAmpscriptHtmlTag passes an asset on deploy whose code file is clean', async () => {
        setErrorLevel();
        const subType = 'block';
        await File.writeToFile(
            [deployDir, 'asset', subType],
            block.customerKey + '.asset-' + subType + '-meta',
            'html',
            '%%[ SET @a = 1 ]%%'
        );

        assert.deepEqual(await Asset.validation('deploy', block, deployDir), block);
    });

    it('noAmpscriptHtmlTag checks the templated code of the template on buildDefinition', async () => {
        setErrorLevel();
        const subType = 'block';
        await File.writeToFile(
            [templateDir, 'asset', subType],
            'templateName.asset-' + subType + '-meta',
            'html',
            '{{{code}}}'
        );

        await assert.rejects(
            Asset.validation('buildDefinition', block, deployDir, {
                dir: templateDir,
                templateName: 'templateName',
                variables: { code: ampscriptTag },
            }),
            /Please use %%\[\]%% instead of <script runat="server" language="ampscript">/
        );
        assert.deepEqual(
            await Asset.validation('buildDefinition', block, deployDir, {
                dir: templateDir,
                templateName: 'templateName',
                variables: { code: '%%[ SET @a = 1 ]%%' },
            }),
            block
        );
    });

    it('gives rules the code of a script without the script tag that deploy adds', async () => {
        await File.writeToFile(
            [deployDir, 'script'],
            'testCode_script.script-meta',
            'ssjs',
            'Platform.Load("core", "1.1.5");'
        );

        assert.deepEqual(await Script.getCodeForValidation({ key: 'testCode_script' }, deployDir), [
            {
                subFolder: null,
                fileName: 'testCode_script',
                fileExt: 'ssjs',
                content: 'Platform.Load("core", "1.1.5");',
            },
        ]);
    });

    it('gives rules the code of an asset in the same shape as during retrieve', async () => {
        await File.writeToFile(
            [deployDir, 'asset', 'block'],
            block.customerKey + '.asset-block-meta',
            'html',
            '<p>block</p>'
        );
        assert.deepEqual(await Asset.getCodeForValidation(block, deployDir), [
            {
                subFolder: null,
                fileName: block.customerKey,
                fileExt: 'html',
                content: '<p>block</p>',
            },
        ]);
    });

    it('gives rules the code of a 2022+ webpage from metadata.content', async () => {
        const webpage = {
            customerKey: 'testCode_webpage',
            name: 'testCode_webpage',
            assetType: { name: 'webpage' },
        };
        await File.writeToFile(
            [deployDir, 'asset', 'webstudio', webpage.customerKey],
            'content.asset-webstudio-meta',
            'html',
            '<html>page</html>'
        );
        assert.deepEqual(await Asset.getCodeForValidation(webpage, deployDir), [
            { subFolder: null, fileName: 'content', fileExt: 'html', content: '<html>page</html>' },
        ]);
    });

    it('finds the code file of a key that contains characters changed in file names', async () => {
        await File.writeToFile([deployDir, 'query'], 'test?query.query-meta', 'sql', 'SELECT 1');
        assert.deepEqual(await Query.getCodeForValidation({ key: 'test?query' }, deployDir), [
            { subFolder: null, fileName: 'test?query', fileExt: 'sql', content: 'SELECT 1' },
        ]);
    });
});

/**
 * sets the level of both rules for all methods
 *
 * @param {string} level validation level of cleanCode
 */
function setLevel(level) {
    const config = { cleanCode: level, seenCode: 'warn' };
    Script.properties = /** @type {typeof Script.properties} */ (
        /** @type {unknown} */ ({
            options: {
                validation: { retrieve: config, deploy: config, buildDefinition: config },
            },
        })
    );
}

describe("MetadataType.validation: a rule's fix() that changes code", () => {
    const script = { key: 'testFix_script', name: 'testFix_script' };
    const notice = /bad code \(the code changes of fix\(\) are not applied during /;
    // "cleanCode" repairs the code, "seenCode" reports what the rules after it get to see
    const rules = `
        export function validation(definition, item, targetDir, codeArr) {
            const bad = () => codeArr.some((code) => code.content.includes('bad'));
            return {
                cleanCode: {
                    failedMsg: 'bad code',
                    passed: () => !bad(),
                    fix() {
                        if (this.passed()) return true;
                        for (const code of codeArr) code.content = code.content.replaceAll('bad', 'good');
                        return false;
                    },
                },
                seenCode: { failedMsg: 'still sees bad code', passed: () => !bad() },
            };
        }`;
    let root;
    let cwd;
    let options;
    let properties;
    let info;
    let warn;
    let logged;

    before(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'mcdev-validation-fix-'));
        await writeFile(path.join(root, '.mcdev-validations.js'), rules);
        await mkdir(path.join(root, 'script'));
        await writeFile(path.join(root, 'script', script.key + '.script-meta.ssjs'), 'bad();');
    });

    after(async () => {
        await rm(root, { recursive: true, force: true });
    });

    beforeEach(() => {
        cwd = process.cwd();
        process.chdir(root);
        options = Util.OPTIONS;
        properties = Script.properties;
        Util.OPTIONS = { fix: true };
        info = Util.logger.info;
        warn = Util.logger.warn;
        logged = [];
        Util.logger.info = Util.logger.warn = (msg) => {
            logged.push(msg);
            return Util.logger;
        };
    });

    afterEach(() => {
        process.chdir(cwd);
        Util.OPTIONS = options;
        Script.properties = properties;
        Util.logger.info = info;
        Util.logger.warn = warn;
    });

    it('keeps the repaired code during retrieve', async () => {
        setLevel('error');
        const codeArr = [{ content: 'bad();' }];

        const result = await Script.validation('retrieve', { json: script, codeArr }, root);

        assert.equal(result.codeArr[0].content, 'good();');
        assert.match(logged.join('\n'), /auto-fixed: bad code/);
    });

    for (const level of ['error', 'fix']) {
        it(`blocks the item on deploy when the rule is set to "${level}"`, async () => {
            setLevel(level);

            await assert.rejects(Script.validation('deploy', { ...script }, root), notice);
            assert.doesNotMatch(logged.join('\n'), /auto-fixed/);
        });
    }

    it('only warns on deploy when the rule is set to "warn" and shows later rules the old code', async () => {
        setLevel('warn');

        assert.deepEqual(await Script.validation('deploy', { ...script }, root), script);
        assert.match(logged.join('\n'), notice);
        assert.match(logged.join('\n'), /still sees bad code/);
        assert.doesNotMatch(logged.join('\n'), /auto-fixed/);
    });

    it('blocks the item on buildDefinition', async () => {
        setLevel('error');

        await assert.rejects(
            Script.validation('buildDefinition', { ...script }, root, {
                dir: root,
                templateName: script.key,
                variables: {},
            }),
            notice
        );
        assert.doesNotMatch(logged.join('\n'), /auto-fixed/);
    });
});
