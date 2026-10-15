import File from '../lib/util/file.js';
import Asset from '../lib/metadataTypes/Asset.js';

import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import { Util } from '../lib/util/util.js';
import * as fsNode from 'node:fs/promises';
import path from 'node:path';
chai.use(chaiFiles);

/**
 * gets file from Retrieve folder
 *
 * @param {string} customerKey of metadata
 * @param {string} subtype of metadata
 * @returns {Promise.<ReturnType<JSON['parse']>>} file in string form
 */
async function getActualJson(customerKey, subtype) {
    try {
        return await File.readJSON(
            `./retrieve/testInstance/testBU/asset/${subtype}/${customerKey}.asset-${subtype}-meta.json`
        );
    } catch {
        return await File.readJSON(
            `./retrieve/testInstance/testBU/asset/${subtype}/${customerKey}/${customerKey}.asset-${subtype}-meta.json`
        );
    }
}

/**
 * gets file from Retrieve folder
 *
 * @param {string} customerKey of metadata
 * @param {string} subtype of metadata
 * @param {string} ext file extension
 * @param {string} [filename] optional fileprefix that differs from customerKey
 * @returns {Promise.<string | null>} file path
 */
async function getActualFile(customerKey, subtype, ext, filename) {
    const path = `./retrieve/testInstance/testBU/asset/${subtype}/${customerKey}.asset-${subtype}-meta.${ext}`;
    const pathSub = `./retrieve/testInstance/testBU/asset/${subtype}/${customerKey}/${filename}.asset-${subtype}-meta.${ext}`;

    try {
        return await File.readFile(filename ? pathSub : path, 'utf8');
    } catch {
        console.log(`File not found: ${filename ? pathSub : path}`); // eslint-disable-line no-console
        return null;
    }
}

/**
 * gets file from Template folder
 *
 * @param {string} customerKey of metadata
 * @param {string} subtype of metadata
 * @returns {Promise.<object>} parsed template JSON
 */
async function getActualTemplateJson(customerKey, subtype) {
    try {
        return await File.readJSON(
            `./template/asset/${subtype}/${customerKey}.asset-${subtype}-meta.json`
        );
    } catch {
        return await File.readJSON(
            `./template/asset/${subtype}/${customerKey}/${customerKey}.asset-${subtype}-meta.json`
        );
    }
}

/**
 * gets file from Template folder
 *
 * @param {string} ext file extension
 * @param {string} [filename] optional fileprefix that differs from the key
 * @returns {Promise.<string | undefined>} file
 */
async function getActualTemplateFile(ext, filename) {
    const path = `./template/asset/email/testExisting_asset_templatebasedemail.asset-email-meta.${ext}`;
    const pathSub = `./template/asset/email/testExisting_asset_templatebasedemail/${filename}.asset-email-meta.${ext}`;

    try {
        return File.readFile(filename ? pathSub : path, 'utf8');
    } catch {
        console.log(`File not found: ${filename ? pathSub : path}`); // eslint-disable-line no-console
        return;
    }
}

/**
 * gets file from Deploy folder
 *
 * @param {string} customerKey of metadata
 * @param {string} subtype of metadata
 * @returns {Promise.<string>} file in string form
 */
async function getActualDeployJson(customerKey, subtype) {
    try {
        return await File.readJSON(
            `./deploy/testInstance/testBU/asset/${subtype}/${customerKey}.asset-${subtype}-meta.json`
        );
    } catch {
        return await File.readJSON(
            `./deploy/testInstance/testBU/asset/${subtype}/${customerKey}/${customerKey}.asset-${subtype}-meta.json`
        );
    }
}

/**
 * gets file from Deploy folder
 *
 * @param {string} customerKey of metadata
 * @param {string} subtype of metadata
 * @param {string} ext file extension
 * @param {string} [filename] optional fileprefix that differs from customerKey
 * @returns {Promise.<string | undefined>} file content
 */
async function getActualDeployFile(customerKey, subtype, ext, filename) {
    const path = `./deploy/testInstance/testBU/asset/${subtype}/${customerKey}.asset-${subtype}-meta.${ext}`;
    const pathSub = `./deploy/testInstance/testBU/asset/${subtype}/${customerKey}/${filename}.asset-${subtype}-meta.${ext}`;

    try {
        return File.readFile(filename ? pathSub : path, 'utf8');
    } catch {
        console.log(`File not found: ${filename ? pathSub : path}`); // eslint-disable-line no-console
        return;
    }
}

describe('type: asset', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a asset & ensure non-ssjs code is not removed', async () => {
            // WHEN
            const retrieve = await handler.retrieve('testInstance/testBU', ['asset']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(
                retrieve['testInstance/testBU'].asset
                    ? Object.keys(retrieve['testInstance/testBU'].asset).length
                    : 0,
                18,
                'Unexpected number of assets in retrieve response'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                21,
                'Unexpected number of assets in cache'
            );

            assert.deepEqual(
                await getActualJson('testExisting_asset_htmlblock', 'block'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'testExisting_asset_htmlblock-retrieve'
                ),
                'returned metadata was not equal expected'
            );
            expect(await getActualFile('testExisting_asset_htmlblock', 'block', 'html')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_htmlblock-retrieve',
                    'html'
                )
            );

            assert.deepEqual(
                await getActualJson('testExisting_asset_templatebasedemail', 'email'),
                await testUtils.getExpectedJson('9999999', 'asset', 'retrieve-templatebasedemail'),
                'returned metadata was not equal expected'
            );
            expect(
                await getActualFile(
                    'testExisting_asset_templatebasedemail',
                    'email',
                    'html',
                    'views.html.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'retrieve-templatebasedemail-html',
                    'html'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_templatebasedemail',
                    'email',
                    'amp',
                    'views.preheader.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'retrieve-templatebasedemail-preheader',
                    'amp'
                )
            );

            assert.deepEqual(
                await getActualJson('test_coderesource_js', 'webstudio'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'test_coderesource_js-retrieve'
                ),
                'returned metadata was not equal expected'
            );
            expect(await getActualFile('test_coderesource_js', 'webstudio', 'js')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'test_coderesource_js-retrieve',
                    'js'
                )
            );

            assert.deepEqual(
                await getActualJson('test_coderesource_json', 'webstudio'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'test_coderesource_json-retrieve'
                ),
                'returned metadata was not equal expected'
            );
            expect(await getActualFile('test_coderesource_json', 'webstudio', 'jsonc')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'test_coderesource_json-retrieve',
                    'jsonc'
                )
            );

            assert.deepEqual(
                await getActualJson('test_coderesource_xml', 'webstudio'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'test_coderesource_xml-retrieve'
                ),
                'returned metadata was not equal expected'
            );
            expect(await getActualFile('test_coderesource_xml', 'webstudio', 'xml')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'test_coderesource_xml-retrieve',
                    'xml'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve asset-webstudio', async () => {
            // WHEN
            const retrieve = await handler.retrieve('testInstance/testBU', ['asset-webstudio']);

            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(
                retrieve['testInstance/testBU'].asset
                    ? Object.keys(retrieve['testInstance/testBU'].asset).length
                    : 0,
                7,
                'Unexpected number of assets in retrieve response'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                16,
                'Unexpected number of assets in cache'
            );

            assert.deepEqual(
                await getActualJson('test_landingpage', 'webstudio'),
                await testUtils.getExpectedJson('9999999', 'asset', 'test_landingpage-retrieve'),
                'returned metadata was not equal expected'
            );

            assert.deepEqual(
                await getActualJson('test_microsite', 'webstudio'),
                await testUtils.getExpectedJson('9999999', 'asset', 'test_microsite-retrieve'),
                'returned metadata was not equal expected'
            );

            assert.deepEqual(
                await getActualJson('test_interactivecontent', 'webstudio'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'test_interactivecontent-retrieve'
                ),
                'returned metadata was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                14,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should log the asset subtypes once per caching step while retrieving asset-webstudio', async () => {
            // WHEN
            const { messages: infos } = await testUtils.runCapturing('info', () =>
                handler.retrieve('testInstance/testBU', ['asset-webstudio'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            const cachingHeaders = infos
                .map((message, index) => ({ message, index }))
                .filter(({ message }) =>
                    /Caching dependent Metadata: (shared )?asset$/.test(message)
                );
            assert.isNotEmpty(cachingHeaders, 'asset caching should be logged');
            for (const { message, index } of cachingHeaders) {
                assert.match(
                    infos[index + 1],
                    / - Subtypes?: /,
                    `subtypes should be logged right after "${message.trim()}"`
                );
                assert.notMatch(
                    infos[index + 2],
                    / - Subtypes?: /,
                    `subtypes should be logged only once after "${message.trim()}"`
                );
            }
            return;
        });

        it('Should retrieve an asset by key and overwrite conflict-marked JSON', async () => {
            const basePath = './retrieve/testInstance/testBU/asset/block';
            await File.writeToFile(
                basePath,
                'testExisting_asset_htmlblock.asset-block-meta',
                'json',
                '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> incoming\n'
            );
            await File.writeToFile(basePath, 'sentinel', 'txt', 'preserve unrelated file');
            // WHEN
            const retrieve = await handler.retrieve(
                'testInstance/testBU',
                ['asset'],
                ['testExisting_asset_htmlblock']
            );

            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(
                retrieve['testInstance/testBU'].asset
                    ? Object.keys(retrieve['testInstance/testBU'].asset).length
                    : 0,
                1,
                'Unexpected number of assets in retrieve response'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                16,
                'Unexpected number of assets in cache'
            );

            assert.deepEqual(
                await getActualJson('testExisting_asset_htmlblock', 'block'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'testExisting_asset_htmlblock-retrieve'
                ),
                'returned metadata was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                8,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            assert.equal(
                await File.readFile(`${basePath}/sentinel.txt`, 'utf8'),
                'preserve unrelated file'
            );
            return;
        });

        it('Should retain valid asset cleanup when re-retrieving by key', async () => {
            const key = 'testExisting_asset_htmlblock';
            const basePath = './retrieve/testInstance/testBU/asset/block';
            await handler.retrieve('testInstance/testBU', ['asset'], [key]);
            await File.writeToFile(basePath, `${key}.asset-block-meta`, 'ssjs', 'stale code');
            await handler.retrieve('testInstance/testBU', ['asset'], [key]);

            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(await File.pathExists(`${basePath}/${key}.asset-block-meta.ssjs`), false);
            assert.deepEqual(
                await getActualJson(key, 'block'),
                await testUtils.getExpectedJson('9999999', 'asset', `${key}-retrieve`)
            );
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create an asset with mis-matching memberId, automatically adding the MID suffix', async () => {
            handler.setOptions({ autoMidSuffix: true });
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testNew_asset']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.customerKey,
                'testNew_asset-9999999',
                'customerKey should be testNew_asset-9999999 due to --autoMidSuffix'
            );

            // insert
            assert.deepEqual(
                await getActualJson('testNew_asset-9999999', 'block'),
                await testUtils.getExpectedJson('9999999', 'asset', 'create'),
                'returned metadata was not equal expected for create'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update an asset with --matchName', async () => {
            handler.setOptions({ matchName: true });
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testExisting_asset_html-matchName']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const currentCache = cache.getCache();

            const upsertCallout = testUtils.getRestCallout(
                'patch',
                '/asset/v1/content/assets/1295064'
            );
            assert.equal(
                upsertCallout?.customerKey,
                'testExisting_asset_html-matchName',
                'customerKey should be testExisting_asset_html-matchName'
            );
            assert.equal(
                upsertCallout?.id,
                currentCache.asset['testExisting_asset_htmlblock'].id,
                'id should be that of the existing testExisting_asset_htmlblock'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not update an asset with --matchName due to multiple potential matches', async () => {
            handler.setOptions({ matchName: true });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            let deployResult;
            try {
                deployResult = await handler.deploy(
                    'testInstance/testBU',
                    ['asset'],
                    ['testExisting_asset_html-matchNamFail']
                );
            } finally {
                Util.logger.info = originalInfo;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            // the skipped asset must still be counted as a possible update
            assert.include(
                infos,
                'asset upsert: 0 of 0 created / 0 of 1 updated',
                'upsert summary should count the skipped asset in the update total'
            );

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                0,
                'Unexpected number of assets deployed'
            );

            const upsertCallout = testUtils.getRestCallout('patch', '/asset/v1/content/assets/%');
            assert.equal(upsertCallout, null, 'there should have been no patch');

            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset with --matchName because it found no match', async () => {
            handler.setOptions({ matchName: true });
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testExisting_asset_html-matchNameAdd']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );

            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.customerKey,
                'testExisting_asset_html-matchNameAdd',
                'asset.customerKey should be testExisting_asset_html-matchNameAdd'
            );
            assert.equal(
                upsertCallout?.id,
                undefined,
                'asset.id should not be set as we are in a create call'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset with mis-matching memberId and --keySuffix', async () => {
            handler.setOptions({ keySuffix: '_DEV' });
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testNew_asset']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.customerKey,
                'testNew_asset_DEV',
                'customerKey should be testNew_asset_DEV due to --keySuffix'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset with mis-matching memberId', async () => {
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testNew_asset']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.customerKey,
                'testNew_asset',
                'customerKey should be testNew_asset'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset that loads a pre-existing content block via CBBK', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_asset_withCBBK_preexisting'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.customerKey,
                'testNew_asset_withCBBK_preexisting',
                'customerKey should be testNew_asset'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not create an asset that attempts to load a non-existent content block via CBBK', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_asset_withCBBK_notexisting'],
            });
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                0,
                'Unexpected number of assets deployed'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset that loads a content block via CBBK that is also created in the same package', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_asset_withCBBK_notexisting', 'testNew_asset_htmlblock'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.deepEqual(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset)
                    : [],
                ['testNew_asset_htmlblock', 'testNew_asset_withCBBK_notexisting'],
                'unexpected assets deployed'
            );

            // check if we really issued callouts for those 2 blocks AND if they were run in the right order despite the key list for deploy() getting it in the wrong order
            const upsertCallouts = testUtils.getRestCallout(
                'post',
                '/asset/v1/content/assets/',
                true
            );
            assert.equal(
                upsertCallouts[0]?.customerKey,
                'testNew_asset_htmlblock',
                'first create callout not for expected asset'
            );
            assert.equal(
                upsertCallouts[1]?.customerKey,
                'testNew_asset_withCBBK_notexisting',
                'second create callout not for expected asset'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not create an asset that attempts to load a non-existent content block via r__asset_key', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_assetMessage'],
            });
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                0,
                'Unexpected number of assets deployed'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an asset that loads a content block via r__asset_key that is also created in the same package', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_assetMessage', 'testNew_asset_htmlblock'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.deepEqual(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset)
                    : [],
                ['testNew_asset_htmlblock', 'testNew_assetMessage'],
                'unexpected assets deployed'
            );

            // check if we really issued callouts for those 2 blocks AND if they were run in the right order despite the key list for deploy() getting it in the wrong order
            const upsertCallouts = testUtils.getRestCallout(
                'post',
                '/asset/v1/content/assets/',
                true
            );
            assert.equal(
                upsertCallouts[0]?.customerKey,
                'testNew_asset_htmlblock',
                'first create callout not for expected asset'
            );
            assert.equal(
                upsertCallouts[1]?.customerKey,
                'testNew_assetMessage',
                'second create callout not for expected asset'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create a templatebased email and its template connected via r__asset_key', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', {
                asset: ['testNew_asset_templatebasedemail', 'testNew_asset_template'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.deepEqual(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset)
                    : [],
                ['testNew_asset_template', 'testNew_asset_templatebasedemail'],
                'unexpected assets deployed'
            );

            // check if we really issued callouts for those 2 blocks AND if they were run in the right order despite the key list for deploy() getting it in the wrong order
            const upsertCallouts = testUtils.getRestCallout(
                'post',
                '/asset/v1/content/assets/',
                true
            );
            assert.equal(
                upsertCallouts[0]?.customerKey,
                'testNew_asset_template',
                'first create callout not for expected asset'
            );
            assert.equal(
                upsertCallouts[1]?.customerKey,
                'testNew_asset_templatebasedemail',
                'second create callout not for expected asset'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update an asset-block and refresh triggeredSends related to emails containing the block', async () => {
            handler.setOptions({ refresh: true });
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testExisting_block_refresh']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const refreshUpdates = testUtils.getSoapCallouts('Update', 'TriggeredSendDefinition');
            assert.equal(refreshUpdates.length, 3, 'Exactly one dependent send must be refreshed');
            assert.deepEqual(
                refreshUpdates.map((xml) => xml.match(/<CustomerKey>([^<]+)<\/CustomerKey>/)?.[1]),
                Array.from({ length: 3 }, () => 'testExistingRefresh_triggeredSend'),
                'Unrelated triggered sends must not be updated'
            );
            assert.include(
                refreshUpdates[0],
                '<TriggeredSendStatus>Inactive</TriggeredSendStatus>'
            );
            assert.include(refreshUpdates[1], '<RefreshContent>true</RefreshContent>');
            assert.include(refreshUpdates[2], '<TriggeredSendStatus>Active</TriggeredSendStatus>');
            assert.equal(
                testUtils.getAPIHistoryLength(),
                22,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an SSJS code snippet without adding empty lines at the start', async () => {
            // GIVEN an SSJS file that starts with empty lines and does not end on a line break
            await File.writeToFile(
                ['./deploy/testInstance/testBU/asset/other'],
                'testNew_asset_ssjs.asset-other-meta',
                'ssjs',
                '\n\nPlatform.Load("core", "1.1.1");\nWrite("hello");'
            );
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['asset'],
                ['testNew_asset_ssjs']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.equal(
                deployResult['testInstance/testBU']?.asset
                    ? Object.keys(deployResult['testInstance/testBU']?.asset).length
                    : 0,
                1,
                'Unexpected number of assets deployed'
            );
            const upsertCallout = testUtils.getRestCallout('post', '/asset/v1/content/assets/');
            assert.equal(
                upsertCallout?.content,
                '<script runat="server">\nPlatform.Load("core", "1.1.1");\nWrite("hello");\n</script>',
                'SSJS must be wrapped without empty lines at the start'
            );
            // the retrieved copy of the deployed item must start with the first line of code
            const retrieved = await getActualFile('testNew_asset_ssjs', 'other', 'ssjs');
            assert.isString(retrieved, 'retrieved SSJS file not found');
            assert.match(
                retrieved,
                /^Platform\.Load\(/,
                'retrieved SSJS file must start with the first line of code'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a asset template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['asset']);

            const expectedApiCallsRetrieve = 33;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                expectedApiCallsRetrieve,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'asset',
                ['testExisting_asset_templatebasedemail', 'testExisting_asset_htmlblock'],
                ['testSourceMarket']
            );
            // WHEN
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                2,
                'unexpected number of assets templated'
            );

            // testExisting_asset_templatebasedemail
            assert.deepEqual(
                await getActualTemplateJson('testExisting_asset_templatebasedemail', 'email'),
                await testUtils.getExpectedJson('9999999', 'asset', 'template-templatebasedemail'),
                'returned template JSON of buildTemplate was not equal expected'
            );
            expect(await getActualTemplateFile('html', 'views.html.content')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'template-templatebasedemail-html',
                    'html'
                )
            );
            expect(await getActualTemplateFile('amp', 'views.preheader.content')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'template-templatebasedemail-preheader',
                    'amp'
                )
            );

            const definitions = await handler.buildDefinition(
                'testInstance/testBU',
                'asset',
                ['testExisting_asset_templatebasedemail', 'testExisting_asset_htmlblock'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.equal(
                definitions.asset ? Object.keys(definitions.asset).length : 0,
                2,
                'unexpected number of assets templated'
            );

            // testTemplated_asset_templatebasedemail
            assert.deepEqual(
                await getActualDeployJson('testTemplated_asset_templatebasedemail', 'email'),
                await testUtils.getExpectedJson('9999999', 'asset', 'build-templatebasedemail'),
                'returned deployment JSON was not equal expected'
            );
            expect(
                await getActualDeployFile(
                    'testTemplated_asset_templatebasedemail',
                    'email',
                    'html',
                    'views.html.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'build-templatebasedemail-html',
                    'html'
                )
            );
            expect(
                await getActualDeployFile(
                    'testTemplated_asset_templatebasedemail',
                    'email',
                    'amp',
                    'views.preheader.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'build-templatebasedemail-preheader',
                    'amp'
                )
            );

            // testTemplated_asset_htmlblock
            assert.deepEqual(
                await getActualDeployJson('testTemplated_asset_htmlblock', 'block'),
                await testUtils.getExpectedJson('9999999', 'asset', 'build-asset_htmlblock'),
                'returned deployment JSON was not equal expected'
            );
            expect(
                await getActualDeployFile('testTemplated_asset_htmlblock', 'block', 'html')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'asset', 'build-asset_htmlblock', 'html')
            );

            assert.equal(
                testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                0,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create a asset template via buildTemplate with --dependencies', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['asset']);

            const expectedApiCallsRetrieve = 33;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                expectedApiCallsRetrieve,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            handler.setOptions({ dependencies: true, skipInteraction: true });

            // GIVEN there is a template
            const templatedItems = await handler.buildTemplate(
                'testInstance/testBU',
                'asset',
                ['testExisting_asset_templatebasedemail'],
                ['testSourceMarket']
            );
            // WHEN
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                templatedItems.asset ? templatedItems.asset.length : 0,
                6,
                'Unexpted number of assets templated'
            );
            assert.deepEqual(
                templatedItems.asset.map((item) => item.customerKey),
                [
                    '{{{prefix}}}asset_htmlblock',
                    '{{{prefix}}}asset_template',
                    '{{{prefix}}}asset_templatebasedemail',
                    '{{{prefix}}}htmlblock 3 spaces',
                    '{{{prefix}}}htmlblock1',
                    '{{{prefix}}}htmlblock2',
                ],
                'expected specific assets to be templated'
            );

            // testExisting_asset_templatebasedemail
            assert.deepEqual(
                await getActualTemplateJson('testExisting_asset_templatebasedemail', 'email'),
                await testUtils.getExpectedJson('9999999', 'asset', 'template-templatebasedemail'),
                'returned template JSON of buildTemplate was not equal expected'
            );

            expect(await getActualTemplateFile('html', 'views.html.content')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'template-templatebasedemail-html',
                    'html'
                )
            );
            expect(await getActualTemplateFile('amp', 'views.preheader.content')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'template-templatebasedemail-preheader',
                    'amp'
                )
            );

            // testExisting_asset_template
            assert.deepEqual(
                await getActualTemplateJson('testExisting_asset_template', 'template'),
                await testUtils.getExpectedJson('9999999', 'asset', 'template-emailTemplate'),
                'returned template JSON of buildTemplate was not equal expected'
            );

            // testExisting_asset_htmlblock
            assert.deepEqual(
                await getActualTemplateJson('testExisting_asset_htmlblock', 'block'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'asset',
                    'template-testExisting_asset_htmlblock'
                ),
                'returned template JSON of buildTemplate was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should stringify shareAsset numeric paths during buildTemplate', async () => {
            await handler.retrieve('testInstance/testBU', ['asset']);

            const expectedApiCallsRetrieve = 33;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                expectedApiCallsRetrieve,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            const sourceKey = 'testExisting_asset_htmlblock';
            const templatingKey = 'testExisting_asset_htmlblock_shareAsset';
            const source = await getActualJson(sourceKey, 'block');
            source.customerKey = templatingKey;
            source.name = templatingKey;
            source.fileProperties.fileName = templatingKey;
            source.businessUnitAvailability = [
                {
                    view: true,
                    update: true,
                    delete: false,
                    memberId: 9999999,
                    transferOwnership: false,
                },
            ];
            source.sharingProperties = {
                sharedWith: [9999999],
                sharingType: 'view',
            };
            const sourceHtml = await getActualFile(sourceKey, 'block', 'html');
            await File.writeJSONToFile(
                './retrieve/testInstance/testBU/asset/block',
                `${templatingKey}.asset-block-meta`,
                source
            );
            await File.writeToFile(
                './retrieve/testInstance/testBU/asset/block',
                `${templatingKey}.asset-block-meta`,
                'html',
                sourceHtml
            );

            handler.setOptions({ shareAsset: true });
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'asset',
                [templatingKey],
                ['testSourceMarket']
            );

            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                1,
                'unexpected number of assets templated'
            );
            assert.equal(
                testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                0,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            const expectedTemplateJson = {
                assetType: {
                    displayName: 'HTML Block',
                    name: 'htmlblock',
                },
                availableViews: [],
                businessUnitAvailability: [
                    {
                        delete: false,
                        memberId: '{{{mid}}}',
                        transferOwnership: false,
                        update: true,
                        view: true,
                    },
                ],
                createdBy: {},
                customerKey: '{{{prefix}}}asset_htmlblock_shareAsset',
                design: '',
                fileProperties: {
                    fileName: '{{{prefix}}}asset_htmlblock_shareAsset',
                },
                memberId: '{{{mid}}}',
                meta: {
                    wrapperStyles: {
                        mobile: {
                            visible: true,
                        },
                        styling: {},
                    },
                },
                modelVersion: 2,
                modifiedBy: {},
                name: '{{{prefix}}}asset_htmlblock_shareAsset',
                r__folder_Path: 'Content Builder',
                sharingProperties: {
                    sharedWith: ['{{{mid}}}'],
                    sharingType: 'view',
                },
                status: {
                    name: 'Draft',
                },
            };
            assert.deepEqual(
                await getActualTemplateJson(templatingKey, 'block'),
                expectedTemplateJson
            );
            return;
        });

        it('Should build an SSJS code snippet without adding empty lines at the start', async () => {
            // GIVEN a template of a code snippet block with SSJS
            await File.writeJSONToFile(
                ['./template/asset/other'],
                'testExisting_asset_ssjs.asset-other-meta',
                {
                    customerKey: '{{{prefix}}}asset_ssjs',
                    assetType: { name: 'codesnippetblock', displayName: 'Code Snippet Block' },
                    fileProperties: { fileName: '{{{prefix}}}asset_ssjs' },
                    name: '{{{prefix}}}asset_ssjs',
                    status: { name: 'Draft' },
                    availableViews: [],
                    modelVersion: 2,
                    r__folder_Path: 'Content Builder',
                }
            );
            const code = 'Platform.Load("core", "1.1.1");\nWrite("hello");\n';
            await File.writeToFile(
                ['./template/asset/other'],
                'testExisting_asset_ssjs.asset-other-meta',
                'ssjs',
                code
            );
            // WHEN
            const definitions = await handler.buildDefinition(
                'testInstance/testBU',
                'asset',
                ['testExisting_asset_ssjs'],
                ['testTargetMarket']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.equal(
                definitions.asset ? Object.keys(definitions.asset).length : 0,
                1,
                'unexpected number of assets built'
            );
            assert.equal(
                await getActualDeployFile('testTemplated_asset_ssjs', 'other', 'ssjs'),
                code,
                'built SSJS file must start with the first line of code'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                0,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Delete ================', () => {
        it('Should delete the item', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'asset',
                'testExisting_asset'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deleteByKey should not have thrown an error');
            assert.equal(isDeleted, true, 'deleteByKey should have returned true');
            return;
        });
    });

    describe('ResolveID ================', () => {
        it('Should resolve the id of the item but NOT find the asset locally', async () => {
            // WHEN
            const resolveIdJson = await handler.resolveId(
                'testInstance/testBU',
                'asset',
                '1295064'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'resolveId should not have thrown an error');
            assert.deepEqual(
                resolveIdJson,
                /** @type {{key:string, name:string, path:string}} */ (
                    /** @type {unknown} */ (
                        await testUtils.getExpectedJson(
                            '9999999',
                            'asset',
                            'resolveId-1295064-noPath'
                        )
                    )
                ),
                'returned response was not equal expected'
            );
            return;
        });

        it('Should resolve the id with --json option enabled', async () => {
            handler.setOptions({ json: true });
            // WHEN
            await handler.resolveId('testInstance/testBU', 'asset', '1295064');
            // THEN
            assert.equal(process.exitCode, 0, 'resolveId should not have thrown an error');
            return;
        });

        it('Should resolve the id of the item AND find the asset locally', async () => {
            // prep test by retrieving the file
            await handler.retrieve(
                'testInstance/testBU',
                ['asset-block'],
                ['testExisting_asset_htmlblock']
            );
            // WHEN
            const resolveIdJson = await handler.resolveId(
                'testInstance/testBU',
                'asset',
                '1295064'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'resolveId should not have thrown an error');
            assert.deepEqual(
                resolveIdJson,
                /** @type {{key:string, name:string, path:string}} */ (
                    /** @type {unknown} */ (
                        await testUtils.getExpectedJson(
                            '9999999',
                            'asset',
                            'resolveId-1295064-withPath'
                        )
                    )
                ),
                'returned response was not equal expected'
            );
            return;
        });

        it('Should NOT resolve the id of the item', async () => {
            // WHEN
            const resolveIdJson = await handler.resolveId('testInstance/testBU', 'asset', '-1234');
            // THEN
            assert.equal(process.exitCode, 404, 'resolveId should have thrown an error');
            // IMPORTANT: this will throw a false "TEST-ERROR" but our testing framework currently needs to not find the file to throw a 404
            assert.deepEqual(
                resolveIdJson,
                /** @type {{key:string, name:string, path:string}} */ (
                    /** @type {unknown} */ (
                        await testUtils.getExpectedJson(
                            '9999999',
                            'asset',
                            'resolveId-1234-notFound'
                        )
                    )
                ),
                'returned response was not equal expected'
            );
            return;
        });
    });

    describe('ReplaceContentBlockByX ================', () => {
        it('Should replace references with ContentBlockByName w/o deploy', async () => {
            handler.setOptions({ skipDeploy: true });

            // WHEN
            const replace = await handler.replaceCbReference(
                'testInstance/testBU',
                {
                    asset: null,
                },
                'name'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                replace['testInstance/testBU'].asset,
                [
                    'testExisting_asset_htmlblock',
                    'testExisting_htmlblock1',
                    'testExisting_htmlblock 3 spaces',
                    'testExisting_email_block_refresh',
                    'testExisting_asset_message',
                    'testExisting_mobilePush_asset_DEV',
                ],
                'should have found the right assets that need updating'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                18,
                'Unexpected number of assets in cache'
            );
            // check if conversions happened
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'html',
                    'views.html.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-html-rcb-name',
                    'html'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.preheader.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-preheader-rcb-name',
                    'amp'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.text.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-text-rcb-name',
                    'amp'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                35,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should replace references with ContentBlockById w/o deploy', async () => {
            handler.setOptions({ skipDeploy: true });

            // WHEN
            const replace = await handler.replaceCbReference(
                'testInstance/testBU',
                {
                    asset: null,
                },
                'id'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                replace['testInstance/testBU'].asset,
                [
                    'testExisting_htmlblock1',
                    'testExisting_htmlblock 3 spaces',
                    'testExisting_email_block_refresh',
                    'testExisting_asset_message',
                    'testExisting_mobilePush_asset_DEV',
                ],
                'should have found the right assets that need updating'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                18,
                'Unexpected number of assets in cache'
            );
            // check if conversions happened
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'html',
                    'views.html.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-html-rcb-id',
                    'html'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.preheader.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-preheader-rcb-id',
                    'amp'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.text.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-text-rcb-id',
                    'amp'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                35,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should replace references with ContentBlockByKey w/o deploy', async () => {
            handler.setOptions({ skipDeploy: true });

            // WHEN
            const replace = await handler.replaceCbReference(
                'testInstance/testBU',
                {
                    asset: null,
                },
                'key'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                replace['testInstance/testBU'].asset,
                [
                    'testExisting_asset_htmlblock',
                    'testExisting_htmlblock1',
                    'testExisting_asset_message',
                ],
                'should have found the right assets that need updating'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.asset ? Object.keys(result.asset).length : 0,
                18,
                'Unexpected number of assets in cache'
            );
            // check if conversions happened
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'html',
                    'views.html.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-html-rcb-key',
                    'html'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.preheader.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-preheader-rcb-key',
                    'amp'
                )
            );
            expect(
                await getActualFile(
                    'testExisting_asset_message',
                    'email',
                    'amp',
                    'views.text.content'
                )
            ).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'asset',
                    'testExisting_asset_message-text-rcb-key',
                    'amp'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                35,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('_mergeCode webpage ================', () => {
        let deployDir;
        const subtypeExtension = '.asset-webstudio-meta';

        beforeEach(async () => {
            // Keep the path relative: the production filename filter encodes drive colons.
            deployDir = await fsNode.mkdtemp('./mcdev-asset-webpage-content-');
        });

        afterEach(async () => {
            await fsNode.rm(deployDir, { recursive: true, force: true });
        });

        it('should merge the recorded top-level content response without views', async () => {
            // Sanitized live response supplied by rlilov in PR #2648, issuecomment-6120092441.
            // The response shape varies by BU; its creation date is not the trigger.
            const response = await File.readJSON(
                './test/resources/9999999/asset/v1/content/assets/12345/get-response.json'
            );
            const htmlContent = response.content;
            const customerKey = response.customerKey;
            assert.notProperty(response, 'views');
            const { json: metadata, codeArr } = Asset._extractCode(response);
            const assetDir = path.join(deployDir, 'asset', 'webstudio', customerKey);
            await fsNode.mkdir(assetDir, { recursive: true });
            for (const code of codeArr) {
                await fsNode.writeFile(
                    path.join(assetDir, `${code.fileName}${subtypeExtension}.${code.fileExt}`),
                    code.content,
                    'utf8'
                );
            }

            // WHEN
            const fileList = await Asset._mergeCode(metadata, deployDir, 'webstudio', customerKey);

            // THEN it should not throw and should return the merged content
            assert.equal(fileList.length, 1, 'expected exactly one merged file');
            assert.equal(fileList[0].fileName, `content${subtypeExtension}`);
            assert.equal(fileList[0].fileExt, 'html');
            assert.equal(
                fileList[0].content,
                htmlContent,
                'fileList entry should carry metadata.content, not metadata.views.html.content'
            );
            assert.equal(
                metadata.content,
                htmlContent,
                'metadata.content should have been populated from disk'
            );

            // The deployment dependency scan must retain this asset, not report a missing block.
            const ordered = await Asset._getUpsertOrderAndSkipMissing(
                { [customerKey]: metadata },
                deployDir
            );
            assert.deepEqual(Object.keys(ordered), [customerKey]);
        });

        it('should preserve the existing views.html.content layout', async () => {
            const pool = await File.readJSON(
                './test/resources/9999999/asset/v1/content/assets/assets-pool.json'
            );
            const response = pool['950143'].body;
            const htmlContent = response.views.html.content;
            const customerKey = response.customerKey;
            const { json: metadata, codeArr } = Asset._extractCode(response);
            const assetDir = path.join(deployDir, 'asset', 'webstudio', customerKey);
            await fsNode.mkdir(assetDir, { recursive: true });
            for (const code of codeArr) {
                await fsNode.writeFile(
                    path.join(assetDir, `${code.fileName}${subtypeExtension}.${code.fileExt}`),
                    code.content,
                    'utf8'
                );
            }
            const fileList = await Asset._mergeCode(metadata, deployDir, 'webstudio', customerKey);
            assert.equal(fileList[0].fileName, `views.html.content${subtypeExtension}`);
            assert.equal(fileList[0].content, htmlContent);
            assert.equal(metadata.views.html.content, htmlContent);
            assert.notProperty(metadata, 'content');
        });
    });
});
