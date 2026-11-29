import assert from 'node:assert/strict';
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
