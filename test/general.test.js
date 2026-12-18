import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import { Util } from '../lib/util/util.js';
import MetadataType from '../lib/metadataTypes/MetadataType.js';
import Asset from '../lib/metadataTypes/Asset.js';
import File from '../lib/util/file.js';
import fs from 'fs-extra';
import config from '../lib/util/config.js';
import DevOps from '../lib/util/devops.js';
chai.use(chaiFiles);

/**
 * returns a copy of the config with two source market lists for the same BU
 *
 * @param {import('../types/mcdev.d.js').Mcdevrc} properties mcdev config
 * @returns {import('../types/mcdev.d.js').Mcdevrc} config copy
 */
function twoSourceMarketLists(properties) {
    const localProperties = structuredClone(properties);
    localProperties.marketList['source-noMatch'] = {
        'testInstance/testBU': 'testSourceMarket',
        filter: { include: { key: { '*': ['%_noMatch'] } } },
    };
    localProperties.marketList['source-match'] = {
        'testInstance/testBU': 'testSourceMarket',
        filter: {
            include: { key: { query: ['testExisting_%'] } },
            exclude: { key: { '*': ['%_skip', '%_old'] } },
        },
    };
    localProperties.options.deployment.sourceTargetMapping = {
        'source-noMatch': 'deployment-target',
        'source-match': 'deployment-target',
    };
    return localProperties;
}

describe('GENERAL', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('ReplaceContentBlockByX ================', () => {
        it('Should recommend a deploy command with one quoted -m per key after skipping deploy', async () => {
            handler.setOptions({ skipDeploy: true });

            // WHEN
            const { messages } = await testUtils.runCapturing('info', () =>
                handler.replaceCbReference('testInstance/testBU', { asset: null }, 'id')
            );
            // THEN
            assert.equal(process.exitCode, 0, 'command should not have thrown an error');
            assert.include(
                messages,
                '    mcdev d testInstance/testBU -m "asset:testExisting_htmlblock1" -m "asset:testExisting_htmlblock 3 spaces" -m "asset:testExisting_email_block_refresh" -m "asset:testExisting_asset_message" -m "asset:testExisting_mobilePush_asset_DEV" --fromRetrieve'
            );
        });

        describe('with types specified ================', () => {
            it('Should replace references with ContentBlockByName w/o deploy', async () => {
                handler.setOptions({ skipDeploy: true });

                // WHEN
                const replace = await handler.replaceCbReference(
                    'testInstance/testBU',
                    {
                        journey: null,
                        senderProfile: null,
                    },
                    'name'
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                // retrieve result
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right journeys that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-name'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-name'),
                    'returned JSON was not equal expected'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    50,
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
                        journey: null,
                        senderProfile: null,
                    },
                    'id'
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                // retrieve result
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right journeys that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-id'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-id'),
                    'returned JSON was not equal expected'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    50,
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
                        journey: null,
                        senderProfile: null,
                    },
                    'key'
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                // retrieve result
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right assets that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-key'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-key'),
                    'returned JSON was not equal expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    50,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });
        });

        describe('without types specified ================', () => {
            it('Should replace references with ContentBlockByName w/o deploy', async () => {
                handler.setOptions({ skipDeploy: true });

                // WHEN
                const replace = await handler.replaceCbReference(
                    'testInstance/testBU',
                    undefined,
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
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right assets that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].script,
                    [
                        'testExisting_script_ampscript',
                        'testExisting_script_ampincluded',
                        'testExisting_script_mixed',
                    ],
                    'should have found the right scripts that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-name'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-name'),
                    'returned JSON was not equal expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    93,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });

            it('Should replace references with ContentBlockById w/o deploy', async () => {
                handler.setOptions({ skipDeploy: true });

                // WHEN
                const replace = await handler.replaceCbReference(
                    'testInstance/testBU',
                    undefined,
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
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right assets that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].script,
                    ['testExisting_script_ampscript', 'testExisting_script_mixed'],
                    'should have found the right scripts that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-id'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-id'),
                    'returned JSON was not equal expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    93,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });

            it('Should replace references with ContentBlockByKey w/o deploy', async () => {
                handler.setOptions({ skipDeploy: true });

                // WHEN
                const replace = await handler.replaceCbReference(
                    'testInstance/testBU',
                    undefined,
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
                assert.deepEqual(
                    replace['testInstance/testBU'].journey,
                    ['testExisting_journey_Quicksend'],
                    'should have found the right assets that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].script,
                    ['testExisting_script_ampscript', 'testExisting_script_ampincluded'],
                    'should have found the right scripts that need updating'
                );
                assert.deepEqual(
                    replace['testInstance/testBU'].senderProfile,
                    ['testExisting_senderProfile_rcb'],
                    'should have found the right senderProfiles that need updating'
                );

                // check if conversions happened
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-key'),
                    'returned JSON was not equal expected'
                );
                assert.deepEqual(
                    await testUtils.getActualJson(
                        'testExisting_senderProfile_rcb',
                        'senderProfile'
                    ),
                    await testUtils.getExpectedJson('9999999', 'senderProfile', 'get-rcb-key'),
                    'returned JSON was not equal expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    93,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });
        });
    });

    describe('with --metadata ================', () => {
        describe('retrieve --metadata ~~~', () => {
            it('retrieve single type without keys', async () => {
                const argvMetadata = ['dataExtract'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.retrieve(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

                const retrievedTypes = Object.keys(result[buName]);
                assert.equal(retrievedTypes.length, 1, 'retrieve should have returned 1 type');
                assert.equal(
                    retrievedTypes[0],
                    'dataExtract',
                    'retrieve should have returned 1 type'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    9,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('retrieve multiple type without keys', async () => {
                const argvMetadata = ['dataExtension', 'senderProfile'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.retrieve(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

                const retrievedTypes = Object.keys(result[buName]);
                assert.equal(retrievedTypes.length, 2, 'retrieve should have returned 2 types');
                assert.equal(
                    retrievedTypes[0],
                    'dataExtension',
                    'retrieve should have returned dataExtension'
                );
                assert.equal(
                    retrievedTypes[1],
                    'senderProfile',
                    'retrieve should have returned senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    3,
                    'retrieve should have returned 3 senderProfile'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    10,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('retrieve multiple type with keys', async () => {
                const argvMetadata = [
                    'dataExtension',
                    'dataExtract:wrong-key',
                    'senderProfile:Default',
                    'query:testExisting_query',
                    'query:key:testExisting_query2',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.retrieve(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

                const retrievedTypes = Object.keys(result[buName]);
                assert.equal(retrievedTypes.length, 4, 'retrieve should have returned 4 types');
                assert.equal(
                    retrievedTypes.includes('dataExtension'),
                    true,
                    'retrieve should have returned dataExtension'
                );
                assert.equal(
                    retrievedTypes.includes('dataExtract'),
                    true,
                    'retrieve should have returned dataExtract'
                );
                assert.equal(
                    retrievedTypes.includes('senderProfile'),
                    true,
                    'retrieve should have returned senderProfile'
                );
                assert.equal(
                    retrievedTypes.includes('query'),
                    true,
                    'retrieve should have returned query'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtension']).length,
                    8,
                    'retrieve should have returned 7 dataExtension'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtract']).length,
                    0,
                    'retrieve should have returned 0 dataExtracts'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    1,
                    'retrieve should have returned 1 senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['query']).length,
                    2,
                    'retrieve should have returned 2 query'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    18,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });
        });

        describe('deploy --metadata ~~~', () => {
            beforeEach(() => {
                testUtils.mockSetup(true);
            });

            it('deploy single type without keys', async () => {
                const argvMetadata = ['dataExtract'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 1, 'deploy should have returned 1 type');
                assert.equal(deployedTypes[0], 'dataExtract', 'deploy should have returned 1 type');
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    13,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('deploy multiple type without keys', async () => {
                const argvMetadata = ['dataExtension', 'senderProfile'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 2, 'deploy should have returned 2 types');
                assert.equal(
                    deployedTypes[0],
                    'dataExtension',
                    'deploy should have returned dataExtension'
                );
                assert.equal(
                    deployedTypes[1],
                    'senderProfile',
                    'deploy should have returned senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtension']).length,
                    2,
                    'deploy should have returned 2 dataExtension'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    2,
                    'deploy should have returned 2 senderProfile'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    20,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('deploy multiple type with keys', async () => {
                const argvMetadata = [
                    'dataExtension',
                    'dataExtract:wrong-key',
                    'senderProfile:testExisting_senderProfile',
                    'query:testExisting_query',
                    'query:key:wrong-key2',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 3, 'deploy should have returned 3 types');
                assert.equal(
                    deployedTypes.includes('dataExtension'),
                    true,
                    'deploy should have returned dataExtension'
                );
                assert.equal(
                    deployedTypes.includes('dataExtract'),
                    false,
                    'deploy should have returned dataExtract'
                );
                assert.equal(
                    deployedTypes.includes('senderProfile'),
                    true,
                    'deploy should have returned senderProfile'
                );
                assert.equal(
                    deployedTypes.includes('query'),
                    true,
                    'deploy should have returned query'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtension']).length,
                    2,
                    'deploy should have returned 2 dataExtension'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    1,
                    'deploy should have returned 1 senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['query']).length,
                    1,
                    'deploy should have returned 1 query'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    19,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('deploy multiple type with keys and --noUpdate', async () => {
                handler.setOptions({ noUpdate: true });

                const argvMetadata = [
                    'dataExtension',
                    'dataExtract:wrong-key',
                    'senderProfile:testExisting_senderProfile',
                    'query:testExisting_query',
                    'query:key:wrong-key2',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 3, 'deploy should have returned 3 types');
                assert.equal(
                    deployedTypes.includes('dataExtension'),
                    true,
                    'deploy should have returned dataExtension'
                );
                assert.equal(
                    deployedTypes.includes('dataExtract'),
                    false,
                    'deploy should have returned dataExtract'
                );
                assert.equal(
                    deployedTypes.includes('senderProfile'),
                    true,
                    'deploy should have returned senderProfile'
                );
                assert.equal(
                    deployedTypes.includes('query'),
                    true,
                    'deploy should have returned query'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtension']).length,
                    1,
                    'deploy should have returned 1 dataExtension'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    0,
                    'deploy should have returned 0 senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['query']).length,
                    0,
                    'deploy should have returned 0 query'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    16,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('skip deploy event with bad filename or bad extension', async () => {
                testUtils.copyToDeploy('event-deploy', 'event');

                const argvMetadata = [
                    'event:testNew_event_badExtension',
                    'event:testNew_event_badName',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                const buName = 'testInstance/testBU';
                await handler.deploy(buName, typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 1, 'deploy should not have thrown an error');

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('skip deploy asset with bad filename or bad extension', async () => {
                testUtils.copyToDeploy('asset-deploy', 'asset');
                const argvMetadata = [
                    'asset:testNew_asset_badExtension',
                    'asset:testNew_asset_badName',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                const buName = 'testInstance/testBU';
                await handler.deploy(buName, typeKeyCombo);

                // THEN
                assert.equal(process.exitCode, 1, 'deploy should have thrown an error');

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('skip deploy based on validation rule "filterPrefixByBu" with --fix without error', async () => {
                testUtils.copyToDeploy('asset-deploy2', 'asset');
                testUtils.copyToDeploy('dataExtension-deploy', 'dataExtension');

                const buName = 'testInstance/testBU';

                handler.setOptions({ fix: true });

                await handler.deploy(buName, {
                    asset: ['testBlacklist_asset_htmlblock'],
                    dataExtension: ['testBlacklist_dataExtension'],
                });

                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    8,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('skip deploy based on validation rule "filterPrefixByBu" without --fix but with error', async () => {
                testUtils.copyToDeploy('asset-deploy2', 'asset');
                testUtils.copyToDeploy('dataExtension-deploy', 'dataExtension');

                const buName = 'testInstance/testBU';

                await handler.deploy(buName, {
                    asset: ['testBlacklist_asset_htmlblock'],
                    dataExtension: ['testBlacklist_dataExtension'],
                });

                // THEN
                assert.equal(process.exitCode, 1, 'deploy should have thrown an error');

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    8,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });
        });

        describe('template --metadata ~~~', () => {
            it('supports regex templates for exact quoted Dynamic values without partial matches', () => {
                const markets = {
                    mode: {
                        search: '("Dynamic")',
                        replace: 'Static',
                        template: '"{{{mode}}}"',
                    },
                };
                const input = { mode: 'Dynamic', other: 'DynamicContent', repeated: 'Dynamic' };
                const template = Util.replaceByObject(input, markets);
                assert.deepEqual(template, {
                    mode: '{{{mode}}}',
                    other: 'DynamicContent',
                    repeated: '{{{mode}}}',
                });
                assert.deepEqual(
                    JSON.parse(MetadataType.applyTemplateValues(JSON.stringify(template), markets)),
                    { mode: 'Static', other: 'DynamicContent', repeated: 'Static' }
                );
                assert.equal(input.mode, 'Dynamic');
            });

            it('preserves native regex captures and whitespace across extracted code', () => {
                const code = 'SET @count = 123\nSET @count\t=\t456\n';
                const markets = {
                    count: {
                        search: String.raw`(SET @count\s*=\s*)\d+(\s*)`,
                        replace: 0,
                        template: '$1{{{count}}}$2',
                    },
                };
                const template = MetadataType.applyTemplateNames(code, markets);
                assert.equal(template, 'SET @count = {{{count}}}\nSET @count\t=\t{{{count}}}\n');
                assert.equal(
                    MetadataType.applyTemplateValues(template, markets),
                    'SET @count = 0\nSET @count\t=\t0\n'
                );
                assert.equal(
                    Util.replaceByObject('a123b a456b', {
                        count: { search: String.raw`(a)\d+(b)`, replace: 1, template: '$11$2' },
                    }),
                    'a1b a1b'
                );
            });

            it('mixes regex defaults with escaped scalars and retains falsy scalar skipping', () => {
                const markets = {
                    short: 'alpha',
                    long: 'alpha.beta',
                    literal: 'a+b[$]',
                    digits: { search: String.raw`\b\d+\b`, replace: 0 },
                    disabled: { search: 'ENABLED', replace: false },
                    empty: { search: 'REMOVE', replace: '' },
                    skippedZero: 0,
                    skippedFalse: false,
                    skippedEmpty: '',
                };
                const template = Util.replaceByObject(
                    'alpha.beta alpha a+b[$] 123 ENABLED REMOVE false',
                    markets
                );
                assert.equal(
                    template,
                    '{{{long}}} {{{short}}} {{{literal}}} {{{digits}}} {{{disabled}}} {{{empty}}} false'
                );
                const frozen = Object.freeze({
                    ...markets,
                    digits: Object.freeze(markets.digits),
                    disabled: Object.freeze(markets.disabled),
                    empty: Object.freeze(markets.empty),
                });
                assert.equal(
                    MetadataType.applyTemplateValues(template, frozen),
                    'alpha.beta alpha a+b[$] 0 false  false'
                );
                assert.deepEqual(frozen, markets);
                assert.deepEqual(
                    JSON.parse(
                        MetadataType.applyTemplateValues(
                            '{"count":"{{{digits}}}","enabled":"{{{disabled}}}","empty":"{{{empty}}}"}',
                            frozen
                        )
                    ),
                    { count: '0', enabled: 'false', empty: '' }
                );
                assert.equal(
                    MetadataType.applyTemplateValues('{{{literal}}}', {
                        literal: { search: 'unused', replace: '$1/$&' },
                    }),
                    '$1/$&'
                );
            });

            it('preserves legacy overlap ordering for truthy numeric and boolean scalars', () => {
                assert.equal(
                    Util.replaceByObject('123 12', { short: 12, long: 123 }),
                    '{{{short}}}3 {{{short}}}'
                );
                assert.equal(
                    Util.replaceByObject('true trueish', { short: true, long: 'trueish' }),
                    '{{{short}}} {{{short}}}ish'
                );
            });

            it('buildTemplate + buildDefinition integrates regex entries in JSON strings and SQL', async () => {
                const properties = await File.readJSON('.mcdevrc.json');
                const source = {
                    prefix: 'source_',
                    mode: { search: '("Dynamic")', replace: 'Dynamic', template: '"{{{mode}}}"' },
                    count: {
                        search: String.raw`(SET @count\s*=\s*)\d+(\s*)`,
                        replace: 123,
                        template: '$1{{{count}}}$2',
                    },
                    enabled: { search: 'ENABLED', replace: true },
                    empty: { search: 'REMOVE', replace: 'REMOVE' },
                };
                properties.markets.regexSource = source;
                properties.markets.regexTarget = {
                    ...source,
                    prefix: 'target_',
                    mode: { ...source.mode, replace: 'Static' },
                    count: { ...source.count, replace: 0 },
                    enabled: { ...source.enabled, replace: false },
                    empty: { ...source.empty, replace: '' },
                };
                await fs.writeJSON('.mcdevrc.json', properties);
                config.properties = null;
                const directory = 'retrieve/testInstance/testBU/query';
                await fs.outputJSON(`${directory}/source_query.query-meta.json`, {
                    name: 'source_query',
                    key: 'source_query',
                    description: 'Dynamic',
                    r__dataExtension_key: 'DynamicContent',
                    targetUpdateTypeName: 'Overwrite',
                    r__folder_Path: 'Query',
                });
                await fs.outputFile(
                    `${directory}/source_query.query-meta.sql`,
                    'SET @count = 123\nSET @count\t=\t456\nSELECT ENABLED, REMOVE\n'
                );
                await handler.buildTemplate(
                    'testInstance/testBU',
                    'query',
                    ['source_query'],
                    ['regexSource']
                );
                assert.equal(process.exitCode, 0);
                const template = JSON.parse(
                    await testUtils.getActualTemplateFile('source_query', 'query', 'json')
                );
                assert.equal(template.description, '{{{mode}}}');
                assert.equal(template.r__dataExtension_key, 'DynamicContent');
                assert.equal(
                    await testUtils.getActualTemplateFile('source_query', 'query', 'sql'),
                    'SET @count = {{{count}}}\nSET @count\t=\t{{{count}}}\nSELECT {{{enabled}}}, {{{empty}}}\n'
                );
                await handler.buildDefinition(
                    'testInstance/testBU',
                    'query',
                    ['source_query'],
                    ['regexTarget']
                );
                assert.equal(process.exitCode, 0);
                const built = JSON.parse(
                    await testUtils.getActualDeployFile('target_query', 'query', 'json')
                );
                assert.equal(built.description, 'Static');
                assert.equal(built.r__dataExtension_key, 'DynamicContent');
                assert.equal(
                    await testUtils.getActualDeployFile('target_query', 'query', 'sql'),
                    'SET @count = 0\nSET @count\t=\t0\nSELECT false, \n'
                );
                assert.equal(testUtils.getAPIHistoryLength(), 0);
                assert.deepEqual(
                    (await File.readJSON('.mcdevrc.json')).markets.regexSource,
                    source
                );
                config.properties = null;
            });

            it('buildTemplate + buildDefinition for multiple types with keys', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU', ['automation', 'query']);

                const expectedApiCallsRetrieve = 37;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                // *** buildTemplate ***
                const templateResult = await handler.buildTemplate(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testSourceMarket']
                );
                assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
                // check automation
                assert.equal(
                    templateResult.automation ? Object.keys(templateResult.automation).length : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                    'returned template was not equal expected'
                );
                // check query
                assert.equal(
                    templateResult.query ? Object.keys(templateResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'template'),
                    'returned template JSON of buildTemplate was not equal expected'
                );
                expect(
                    await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***
                const definitionResult = await handler.buildDefinition(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testTargetMarket']
                );
                assert.equal(
                    process.exitCode,
                    0,
                    'buildDefinition should not have thrown an error'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('buildTemplate + buildDefinition for multiple types with keys and --retrieve', async () => {
                const expectedApiCallsRetrieve = 34;

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                handler.setOptions({ retrieve: true });

                // *** buildTemplate ***
                const templateResult = await handler.buildTemplate(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testSourceMarket']
                );
                assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
                // check automation
                assert.equal(
                    templateResult.automation ? Object.keys(templateResult.automation).length : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                    'returned template was not equal expected'
                );
                // check query
                assert.equal(
                    templateResult.query ? Object.keys(templateResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'template'),
                    'returned template JSON of buildTemplate was not equal expected'
                );
                expect(
                    await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***
                const definitionResult = await handler.buildDefinition(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testTargetMarket']
                );
                assert.equal(
                    process.exitCode,
                    0,
                    'buildDefinition should not have thrown an error'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('buildTemplate + buildDefinition for multiple types with keys and --dependencies', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU');

                const expectedApiCallsRetrieve = 120;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                // set skipInteraction to true to skip re-retrieving question
                handler.setOptions({ dependencies: true, skipInteraction: true });

                // *** buildTemplate ***
                const templateResult = await handler.buildTemplate(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testSourceMarket']
                );
                assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

                // check type list
                assert.deepEqual(
                    Object.keys(templateResult),
                    [
                        'automation',
                        'dataExtension',
                        'dataExtract',
                        'domainVerification',
                        'emailSend',
                        'fileTransfer',
                        'importFile',
                        'query',
                        'script',
                        'sendClassification',
                        'senderProfile',
                        'verification',
                    ],
                    'did not create deployment packages for all relevant types'
                );

                // check automation
                assert.equal(
                    templateResult.automation ? Object.keys(templateResult.automation).length : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                    'returned template was not equal expected'
                );
                // check query
                assert.equal(
                    templateResult.query ? Object.keys(templateResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'template'),
                    'returned template JSON of buildTemplate was not equal expected'
                );
                expect(
                    await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***
                const definitionResult = await handler.buildDefinition(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testTargetMarket']
                );
                assert.equal(
                    process.exitCode,
                    0,
                    'buildDefinition should not have thrown an error'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    4,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('buildTemplate + buildDefinition for multiple types with keys and --dependencies and --retrieve', async () => {
                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                handler.setOptions({ dependencies: true, retrieve: true });

                // *** buildTemplate ***
                const templateResult = await handler.buildTemplate(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testSourceMarket']
                );
                assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

                // check type list
                assert.deepEqual(
                    Object.keys(templateResult),
                    [
                        'automation',
                        'dataExtension',
                        'dataExtract',
                        'domainVerification',
                        'emailSend',
                        'fileTransfer',
                        'importFile',
                        'query',
                        'script',
                        'sendClassification',
                        'senderProfile',
                        'verification',
                    ],
                    'did not create deployment packages for all relevant types'
                );

                // check automation
                assert.equal(
                    templateResult.automation ? Object.keys(templateResult.automation).length : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                    'returned template was not equal expected'
                );
                // check query
                assert.equal(
                    templateResult.query ? Object.keys(templateResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'template'),
                    'returned template JSON of buildTemplate was not equal expected'
                );
                expect(
                    await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***
                const definitionResult = await handler.buildDefinition(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testTargetMarket']
                );
                assert.equal(
                    process.exitCode,
                    0,
                    'buildDefinition should not have thrown an error'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                const expectedApiCallsRetrieve = 124;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('buildTemplate + buildDefinitionBulk multiple type with keys', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU', ['automation', 'query']);

                const expectedApiCallsRetrieve = 37;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                // *** buildTemplate ***
                const templateResult = await handler.buildTemplate(
                    buName,
                    typeKeyCombo,
                    undefined,
                    ['testSourceMarket']
                );
                assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
                // check automation
                assert.equal(
                    templateResult.automation ? Object.keys(templateResult.automation).length : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                    'returned template was not equal expected'
                );
                // check query
                assert.equal(
                    templateResult.query ? Object.keys(templateResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'template'),
                    'returned template JSON of buildTemplate was not equal expected'
                );
                expect(
                    await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinitionBulk chained ***
                const definitionResult = await handler.buildDefinitionBulk(
                    'deployment-target',
                    typeKeyCombo
                );
                assert.equal(
                    process.exitCode,
                    0,
                    'buildDefinitionBulk should not have thrown an error'
                );

                // check automation
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/_ParentBU_']
                                  ?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testExisting_automation',
                        'automation',
                        'json'
                    )
                ).to.exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_automation',
                        'automation',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;

                // check query
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'json'))
                    .to.exist;
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'sql')).to
                    .exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'sql',
                        '_ParentBU_'
                    )
                ).to.exist;

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('clone multiple type with keys', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU', ['automation', 'query']);

                const expectedApiCallsRetrieve = 37;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                handler.setOptions({ skipInteraction: true, purge: false });
                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.clone(buName, buName, typeKeyCombo);
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***
                // cannot be checked in build anymore because it writes templates into a temporary folder and deletes them afterwards

                // *** buildDefinition ***

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testExisting_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'clone'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testExisting_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'clone'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testExisting_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'clone', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build multiple type with keys', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU', ['automation', 'query']);

                const expectedApiCallsRetrieve = 37;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                handler.setOptions({ skipInteraction: true, purge: false });
                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.build(
                    buName,
                    buName,
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['testTargetMarket']
                );
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***

                // check automation
                // assert.deepEqual(
                //     await testUtils.getActualTemporaryTemplateJson(
                //         'testExisting_automation',
                //         'automation'
                //     ),
                //     await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                //     'returned template was not equal expected'
                // );
                // // check query
                // assert.deepEqual(
                //     await testUtils.getActualTemporaryTemplateJson('testExisting_query', 'query'),
                //     await testUtils.getExpectedJson('9999999', 'query', 'template'),
                //     'returned template JSON of buildTemplate was not equal expected'
                // );
                // expect(
                //     await testUtils.getActualTemporaryTemplateFile(
                //         'testExisting_query',
                //         'query',
                //         'sql'
                //     )
                // ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build multiple type with keys and --dependencies', async () => {
                // download everything before we test buildTemplate
                await handler.retrieve('testInstance/testBU');

                const expectedApiCallsRetrieve = 120;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                // set skipInteraction to true to skip re-retrieving question
                handler.setOptions({ dependencies: true, skipInteraction: true, purge: true });

                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.build(
                    buName,
                    buName,
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['testTargetMarket']
                );
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***

                // // check automation
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                //     await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                //     'returned template was not equal expected'
                // );
                // // check query
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                //     await testUtils.getExpectedJson('9999999', 'query', 'template'),
                //     'returned template JSON of buildTemplate was not equal expected'
                // );
                // expect(
                //     await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                // ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***

                // check type list
                assert.deepEqual(
                    Object.keys(definitionResult),
                    [
                        'automation',
                        'dataExtension',
                        'dataExtract',
                        'domainVerification',
                        'emailSend',
                        'fileTransfer',
                        'importFile',
                        'query',
                        'script',
                        'sendClassification',
                        'senderProfile',
                        'verification',
                    ],
                    'did not create deployment packages for all relevant types'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    4,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build multiple type with keys and --dependencies and --retrieve', async () => {
                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                handler.setOptions({
                    dependencies: true,
                    retrieve: true,
                    skipInteraction: true,
                    purge: true,
                });

                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.build(
                    buName,
                    buName,
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['testTargetMarket']
                );
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***

                // check automation
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                //     await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                //     'returned template was not equal expected'
                // );
                // // check query
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                //     await testUtils.getExpectedJson('9999999', 'query', 'template'),
                //     'returned template JSON of buildTemplate was not equal expected'
                // );
                // expect(
                //     await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                // ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinition ***

                // check type list
                assert.deepEqual(
                    Object.keys(definitionResult),
                    [
                        'automation',
                        'dataExtension',
                        'dataExtract',
                        'domainVerification',
                        'emailSend',
                        'fileTransfer',
                        'importFile',
                        'query',
                        'script',
                        'sendClassification',
                        'senderProfile',
                        'verification',
                    ],
                    'did not create deployment packages for all relevant types'
                );

                // check automation
                assert.equal(
                    definitionResult.automation
                        ? Object.keys(definitionResult.automation).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check query
                assert.equal(
                    definitionResult.query ? Object.keys(definitionResult.query).length : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                const expectedApiCallsRetrieve = 124;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build multiple type with keys and --bulk', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU', ['automation', 'query']);

                const expectedApiCallsRetrieve = 37;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';
                handler.setOptions({ skipInteraction: true, purge: false });

                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.build(
                    buName,
                    'ignored',
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['deployment-target'],
                    true
                );
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***

                // // check automation
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                //     await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                //     'returned template was not equal expected'
                // );
                // // check query
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                //     await testUtils.getExpectedJson('9999999', 'query', 'template'),
                //     'returned template JSON of buildTemplate was not equal expected'
                // );
                // expect(
                //     await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                // ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinitionBulk ***

                // check automation
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/_ParentBU_']
                                  ?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testExisting_automation',
                        'automation',
                        'json'
                    )
                ).to.exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_automation',
                        'automation',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;

                // check query
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'json'))
                    .to.exist;
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'sql')).to
                    .exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'sql',
                        '_ParentBU_'
                    )
                ).to.exist;

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build multiple type with keys and --bulk and --dependencies', async () => {
                // download first before we test buildTemplate
                await handler.retrieve('testInstance/testBU');

                const expectedApiCallsRetrieve = 120;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                // preparation
                const argvMetadata = [
                    'automation:testExisting_automation',
                    'query:testExisting_query',
                    'query:bad',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                assert.notEqual(
                    typeof typeKeyCombo,
                    'undefined',
                    'typeKeyCombo should not be undefined'
                );
                const buName = 'testInstance/testBU';

                // set skipInteraction to true to skip re-retrieving question
                handler.setOptions({ dependencies: true, skipInteraction: true, purge: true });

                // *** build: buildTemplate and buildDefinition chained ***
                const definitionResult = await handler.build(
                    buName,
                    'ignored',
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['deployment-target'],
                    true
                );
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // *** buildTemplate ***

                // // check automation
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                //     await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                //     'returned template was not equal expected'
                // );
                // // check query
                // assert.deepEqual(
                //     await testUtils.getActualTemplateJson('testExisting_query', 'query'),
                //     await testUtils.getExpectedJson('9999999', 'query', 'template'),
                //     'returned template JSON of buildTemplate was not equal expected'
                // );
                // expect(
                //     await testUtils.getActualTemplateFile('testExisting_query', 'query', 'sql')
                // ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'template', 'sql'));

                // *** buildDefinitionBulk ***

                // check type list
                assert.deepEqual(
                    Object.keys(definitionResult),
                    [
                        'automation',
                        'dataExtension',
                        'dataExtract',
                        'domainVerification',
                        'emailSend',
                        'fileTransfer',
                        'importFile',
                        'query',
                        'script',
                        'sendClassification',
                        'senderProfile',
                        'verification',
                    ],
                    'did not create deployment packages for all relevant types'
                );

                // check automation
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.equal(
                    definitionResult.automation?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.automation?.['testInstance/_ParentBU_']
                                  ?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one automation expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                    await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                    'returned deployment file was not equal expected'
                );

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testExisting_automation',
                        'automation',
                        'json'
                    )
                ).to.exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_automation',
                        'automation',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;

                // check query
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testSourceMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/testBU']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.equal(
                    definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.query?.['testInstance/_ParentBU_']?.testTargetMarket
                          ).length
                        : 0,
                    1,
                    'only one query expected'
                );
                assert.deepEqual(
                    await testUtils.getActualDeployJson('testTemplated_query', 'query'),
                    await testUtils.getExpectedJson('9999999', 'query', 'build'),
                    'returned deployment JSON was not equal expected'
                );
                expect(
                    await testUtils.getActualDeployFile('testTemplated_query', 'query', 'sql')
                ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'build', 'sql'));

                // check if files were also created for other BU-market combos
                // testBU: testSourceMarket
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'json'))
                    .to.exist;
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'sql')).to
                    .exist;
                // _ParentBU_: testTargetMarket
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'json',
                        '_ParentBU_'
                    )
                ).to.exist;
                expect(
                    await testUtils.getActualDeployFile(
                        'testTemplated_query',
                        'query',
                        'sql',
                        '_ParentBU_'
                    )
                ).to.exist;

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    4,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build but error after buildTemplate step because keys were not found', async () => {
                const buName = 'testInstance/testBU';
                const typeKeyCombo = {
                    asset: ['404'],
                    dataExtension: ['404'],
                };

                // handler.setOptions({ skipInteraction: true, purge: false, fix: true });

                await handler.build(
                    buName,
                    'ignored',
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['parent'],
                    true
                );

                // THEN
                assert.equal(process.exitCode, 1, 'build should not have thrown an error');

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build stops with a clean error if the template market does not exist', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });

                const { result, messages } = await testUtils.runCapturing(['warn', 'error'], () =>
                    handler.build(
                        'testInstance/testBU',
                        'ignored',
                        { query: ['testExisting_query'] },
                        ['notExistingMarket'],
                        ['parent'],
                        true
                    )
                );

                // THEN
                assert.equal(process.exitCode, 1, 'build should have signalled an error');
                assert.equal(result, undefined, 'build should not return a result');
                assert.deepEqual(messages, [
                    "Could not find the market 'notExistingMarket' in your configuration file.",
                ]);
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('build keeps the error for an unknown market when called for a market list', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });

                const { result, messages } = await testUtils.runCapturing(['warn', 'error'], () =>
                    handler.build(
                        'testInstance/testBU',
                        undefined,
                        { query: ['testExisting_query'] },
                        ['notExistingMarket'],
                        ['deployment-target'],
                        true,
                        undefined,
                        'source-unknownMarket'
                    )
                );

                // THEN
                assert.equal(process.exitCode, 1, 'build should have signalled an error');
                assert.equal(result, undefined, 'build should not return a result');
                assert.deepEqual(messages, [
                    "Could not find the market 'notExistingMarket' in your configuration file.",
                ]);
            });

            it('build stops with a clean error if the template BU does not exist', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });

                const { result, messages } = await testUtils.runCapturing(['warn', 'error'], () =>
                    handler.build(
                        'testInstance/notExistingBU',
                        'ignored',
                        { query: ['testExisting_query'] },
                        ['testSourceMarket'],
                        ['parent'],
                        true
                    )
                );

                // THEN
                assert.equal(process.exitCode, 1, 'build should have signalled an error');
                assert.equal(result, undefined, 'build should not return a result');
                assert.deepEqual(messages, [
                    "Business Unit 'notExistingBU' not found for credential 'testInstance'",
                ]);
            });

            it('build restores the template directory if buildTemplate throws', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const templateDirBefore = (await config.getProperties()).directories.template;
                assert.notEqual(
                    templateDirBefore,
                    '.mcdev/template/',
                    'precondition: template directory must not be switched yet'
                );
                const buildTemplateOriginal = handler.buildTemplate;
                handler.buildTemplate = async () => {
                    throw new Error('buildTemplate test error');
                };
                try {
                    let caught;
                    try {
                        await handler.build(
                            'testInstance/testBU',
                            'ignored',
                            { query: ['testExisting_query'] },
                            ['testSourceMarket'],
                            ['parent'],
                            true
                        );
                    } catch (ex) {
                        caught = ex;
                    }
                    // THEN
                    assert.equal(caught?.message, 'buildTemplate test error');
                    assert.equal(
                        (await config.getProperties()).directories.template,
                        templateDirBefore,
                        'template directory should have been restored'
                    );
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                }
            });

            it('build restores the template directory if buildDefinitionBulk throws', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const templateDirBefore = (await config.getProperties()).directories.template;
                assert.notEqual(
                    templateDirBefore,
                    '.mcdev/template/',
                    'precondition: template directory must not be switched yet'
                );
                const buildTemplateOriginal = handler.buildTemplate;
                const buildDefinitionBulkOriginal = handler.buildDefinitionBulk;
                handler.buildTemplate = async () => ({ query: [{ key: 'testExisting_query' }] });
                handler.buildDefinitionBulk = async () => {
                    throw new Error('buildDefinitionBulk test error');
                };
                try {
                    let caught;
                    try {
                        await handler.build(
                            'testInstance/testBU',
                            'ignored',
                            { query: ['testExisting_query'] },
                            ['testSourceMarket'],
                            ['parent'],
                            true
                        );
                    } catch (ex) {
                        caught = ex;
                    }
                    // THEN
                    assert.equal(caught?.message, 'buildDefinitionBulk test error');
                    assert.equal(
                        (await config.getProperties()).directories.template,
                        templateDirBefore,
                        'template directory should have been restored'
                    );
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                    handler.buildDefinitionBulk = buildDefinitionBulkOriginal;
                }
            });

            it('build empties the temporary template folder before it creates templates', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const staleTemplate = '.mcdev/template/query/stale_query.query-meta.json';
                await fs.outputFile(staleTemplate, '{}');
                const ownTemplate =
                    (await config.getProperties()).directories.template + 'query/own.txt';
                await fs.outputFile(ownTemplate, 'own');
                const buildTemplateOriginal = handler.buildTemplate;
                let staleTemplateSeen;
                handler.buildTemplate = async () => {
                    staleTemplateSeen = await fs.pathExists(staleTemplate);
                    return {};
                };
                try {
                    await handler.build(
                        'testInstance/testBU',
                        'ignored',
                        { query: ['testExisting_query'] },
                        ['testSourceMarket'],
                        ['parent'],
                        true
                    );
                    // THEN
                    assert.equal(
                        staleTemplateSeen,
                        false,
                        'template of an earlier run should have been removed before buildTemplate ran'
                    );
                    assert.equal(
                        await fs.pathExists(ownTemplate),
                        true,
                        'the own template directory must not be touched'
                    );
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                }
            });

            it('build removes the temporary template folder if no templates were created', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const buildTemplateOriginal = handler.buildTemplate;
                handler.buildTemplate = async () => {
                    await fs.outputFile('.mcdev/template/query/partial.query-meta.json', '{}');
                    return {};
                };
                try {
                    const result = await handler.build(
                        'testInstance/testBU',
                        'ignored',
                        { query: ['testExisting_query'] },
                        ['testSourceMarket'],
                        ['parent'],
                        true
                    );
                    // THEN
                    assert.equal(result, undefined, 'build should not return a result');
                    assert.equal(
                        await fs.pathExists('.mcdev/template/'),
                        false,
                        'temporary template folder should have been removed'
                    );
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                }
            });

            it('build removes the temporary template folder if buildDefinitionBulk throws', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const buildTemplateOriginal = handler.buildTemplate;
                const buildDefinitionBulkOriginal = handler.buildDefinitionBulk;
                handler.buildTemplate = async () => {
                    await fs.outputFile(
                        '.mcdev/template/query/testExisting_query.query-meta.json',
                        '{}'
                    );
                    return { query: [{ key: 'testExisting_query' }] };
                };
                handler.buildDefinitionBulk = async () => {
                    throw new Error('buildDefinitionBulk test error');
                };
                try {
                    let caught;
                    try {
                        await handler.build(
                            'testInstance/testBU',
                            'ignored',
                            { query: ['testExisting_query'] },
                            ['testSourceMarket'],
                            ['parent'],
                            true
                        );
                    } catch (ex) {
                        caught = ex;
                    }
                    // THEN
                    assert.equal(caught?.message, 'buildDefinitionBulk test error');
                    assert.equal(
                        await fs.pathExists('.mcdev/template/'),
                        false,
                        'temporary template folder should have been removed'
                    );
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                    handler.buildDefinitionBulk = buildDefinitionBulkOriginal;
                }
            });

            it('build keeps the original error if removing the temporary template folder fails', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const buildTemplateOriginal = handler.buildTemplate;
                const removeOriginal = File.remove;
                handler.buildTemplate = async () => {
                    File.remove = async () => {
                        throw new Error('remove test error');
                    };
                    throw new Error('buildTemplate test error');
                };
                try {
                    let caught;
                    try {
                        await handler.build(
                            'testInstance/testBU',
                            'ignored',
                            { query: ['testExisting_query'] },
                            ['testSourceMarket'],
                            ['parent'],
                            true
                        );
                    } catch (ex) {
                        caught = ex;
                    }
                    // THEN
                    assert.equal(caught?.message, 'buildTemplate test error');
                } finally {
                    handler.buildTemplate = buildTemplateOriginal;
                    File.remove = removeOriginal;
                }
            });

            it('skip build based on validation rule "filterPrefixByBu" with --fix without error', async () => {
                const buName = 'testInstance/testBU';
                const typeKeyCombo = {
                    asset: ['testExisting_asset_htmlblock'],
                    dataExtension: ['testExisting_dataExtension'],
                };
                await handler.retrieve(buName, typeKeyCombo);

                const expectedApiCallsRetrieve = 11;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                handler.setOptions({ skipInteraction: true, purge: false, fix: true });

                const definitionResult = await handler.build(
                    buName,
                    'ignored',
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['parent'],
                    true
                );

                // THEN
                assert.equal(process.exitCode, 0, 'build should not have thrown an error');

                // confirm that no deployment package was created
                assert.equal(
                    definitionResult.asset?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.asset?.['testInstance/_ParentBU_']?.testTargetMarket
                          ).length
                        : 0,
                    0,
                    '0 asset expected'
                );
                assert.equal(
                    definitionResult.dataExtension?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.dataExtension?.['testInstance/_ParentBU_']
                                  ?.testTargetMarket
                          ).length
                        : 0,
                    0,
                    '0 dataExtension expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('skip deploy based on validation rule "filterPrefixByBu" without --fix but with error', async () => {
                const buName = 'testInstance/testBU';
                const typeKeyCombo = {
                    asset: ['testExisting_asset_htmlblock'],
                    dataExtension: ['testExisting_dataExtension'],
                };
                await handler.retrieve(buName, typeKeyCombo);

                const expectedApiCallsRetrieve = 11;
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    expectedApiCallsRetrieve,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );

                handler.setOptions({ skipInteraction: true, purge: false });

                const definitionResult = await handler.build(
                    buName,
                    'ignored',
                    typeKeyCombo,
                    ['testSourceMarket'],
                    ['parent'],
                    true
                );

                // THEN
                assert.equal(process.exitCode, 1, 'build should have thrown an error');

                // confirm that no deployment package was created
                assert.equal(
                    definitionResult.asset?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.asset?.['testInstance/_ParentBU_']?.testTargetMarket
                          ).length
                        : 0,
                    0,
                    '0 asset expected'
                );
                assert.equal(
                    definitionResult.dataExtension?.['testInstance/_ParentBU_']?.testTargetMarket
                        ? Object.keys(
                              definitionResult.dataExtension?.['testInstance/_ParentBU_']
                                  ?.testTargetMarket
                          ).length
                        : 0,
                    0,
                    '0 dataExtension expected'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });
        });

        describe('createDeltaPkg with several market lists ~~~', () => {
            it('names market list and filters and keeps exit code 0 if one market list builds nothing', async () => {
                await handler.retrieve('testInstance/testBU', ['query']);
                handler.setOptions({ skipInteraction: true, purge: false });
                const properties = twoSourceMarketLists(await config.getProperties());
                const diffArr = /** @type {import('../types/mcdev.d.js').DeltaPkgItem[]} */ ([
                    {
                        _credential: 'testInstance',
                        _businessUnit: 'testBU',
                        type: 'query',
                        name: 'testExisting_query',
                        externalKey: 'testExisting_query',
                        gitAction: 'add/update',
                    },
                ]);

                const { result, messages } = await testUtils.runCapturing(
                    ['info', 'warn', 'error'],
                    () => {
                        Util.startLogger();
                        return DevOps.buildDeltaDefinitions(properties, 'main', diffArr);
                    }
                );

                assert.equal(process.exitCode, 0, 'createDeltaPkg should not have thrown an error');
                assert.lengthOf(/** @type {object[]} */ (result), 2);
                assert.includeMembers(messages, [
                    'Source market list "source-noMatch" (testInstance/testBU → testSourceMarket) → target market list "deployment-target"',
                    'include-key-filter: *: %_noMatch',
                    'No templates created for market list "source-noMatch" (all items filtered or no changes). Skipping build.',
                    'Source market list "source-match" (testInstance/testBU → testSourceMarket) → target market list "deployment-target"',
                    'exclude-key-filter: *: %_skip, %_old',
                    'include-key-filter: query: testExisting_%',
                    'Templated 1 items for market list "source-match"',
                ]);
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'json'))
                    .to.exist;
            });

            it('runs the git diff once for two market lists of the same source BU', async () => {
                await handler.retrieve('testInstance/testBU', ['query']);
                handler.setOptions({ skipInteraction: true, purge: false });
                const properties = twoSourceMarketLists(await config.getProperties());
                const diffArr = /** @type {import('../types/mcdev.d.js').DeltaPkgItem[]} */ ([
                    {
                        _credential: 'testInstance',
                        _businessUnit: 'testBU',
                        type: 'query',
                        name: 'testExisting_query',
                        externalKey: 'testExisting_query',
                        gitAction: 'add/update',
                    },
                ]);
                const getDeltaListOriginal = DevOps.getDeltaList;
                const deltaCalls = [];
                DevOps.getDeltaList = async (...args) => {
                    deltaCalls.push(args);
                    return structuredClone(diffArr);
                };
                let captured;
                try {
                    captured = await testUtils.runCapturing(['info', 'warn', 'error'], () => {
                        Util.startLogger();
                        return DevOps.buildDeltaDefinitions(properties, 'main');
                    });
                } finally {
                    DevOps.getDeltaList = getDeltaListOriginal;
                }
                const { result, messages } = captured;

                assert.equal(process.exitCode, 0, 'createDeltaPkg should not have thrown an error');
                assert.lengthOf(deltaCalls, 1, 'git diff should run once per source BU');
                assert.equal(deltaCalls[0][3], 'testInstance/testBU');
                assert.lengthOf(/** @type {object[]} */ (result), 2);
                assert.includeMembers(messages, [
                    'Source market list "source-noMatch" (testInstance/testBU → testSourceMarket) → target market list "deployment-target"',
                    'Source market list "source-match" (testInstance/testBU → testSourceMarket) → target market list "deployment-target"',
                    'Templated 1 items for market list "source-match"',
                ]);
                assert.equal(
                    messages.some((msg) =>
                        msg.includes(
                            'Reusing changes of testInstance/testBU analysed for a previous market list'
                        )
                    ),
                    true,
                    'reuse of the delta should be logged'
                );
                expect(await testUtils.getActualDeployFile('testExisting_query', 'query', 'json'))
                    .to.exist;
            });

            it('logs "no changes" under each market list without changes, also for a reused delta', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const properties = twoSourceMarketLists(await config.getProperties());
                const getDeltaListOriginal = DevOps.getDeltaList;
                const deltaCalls = [];
                DevOps.getDeltaList = async (...args) => {
                    deltaCalls.push(args);
                    return [];
                };
                let captured;
                try {
                    captured = await testUtils.runCapturing(['info', 'warn', 'error'], () => {
                        Util.startLogger();
                        return DevOps.buildDeltaDefinitions(properties, 'main');
                    });
                } finally {
                    DevOps.getDeltaList = getDeltaListOriginal;
                }
                const { result, messages } = captured;

                assert.equal(process.exitCode, 0, 'createDeltaPkg should not have thrown an error');
                assert.lengthOf(deltaCalls, 1, 'git diff should run once per source BU');
                assert.deepEqual(result, [], 'nothing should have been built');
                const noChangesMsg = ' - no changes for this source market list. Skipping.';
                assert.lengthOf(
                    messages.filter((msg) => msg === noChangesMsg),
                    2,
                    'both market lists (fresh and reused delta) should log the "no changes" line'
                );
                const headerIndex = messages.indexOf(
                    'Source market list "source-match" (testInstance/testBU → testSourceMarket) → target market list "deployment-target"'
                );
                assert.isAbove(headerIndex, -1);
                assert.equal(
                    messages.indexOf(noChangesMsg, headerIndex) > headerIndex,
                    true,
                    'the "no changes" line should follow the market list header'
                );
                assert.equal(
                    messages.some((msg) => msg.startsWith('Templated ')),
                    false,
                    'no templates should have been created'
                );
            });

            it('warns without exit code 1 if no market list has changes', async () => {
                handler.setOptions({ skipInteraction: true, purge: false });
                const properties = twoSourceMarketLists(await config.getProperties());

                const { result, messages } = await testUtils.runCapturing(['warn', 'error'], () => {
                    Util.startLogger();
                    return DevOps.buildDeltaDefinitions(properties, 'main', []);
                });

                assert.equal(process.exitCode, 0, 'createDeltaPkg should not have thrown an error');
                assert.deepEqual(result, []);
                assert.include(
                    messages,
                    '- ⚠️ No Templates or Deploy Definitions created. Check if you expected no changes.'
                );
            });
        });

        describe('Delete --metadata ~~~', () => {
            it('Should delete the items', async () => {
                const argvMetadata = [
                    'asset:testExisting_asset',
                    'automation:testExisting_automation',
                    'journey:testExisting_journey_Quicksend/1',
                    'journey:testExisting_journey_Multistep/1',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                // WHEN
                const isDeleted = await handler.deleteByKey('testInstance/testBU', typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'deleteByKey should not have thrown an error');
                assert.equal(isDeleted, true, 'deleteByKey should have returned true');
                return;
            });
        });

        describe('Publish --metadata ~~~', () => {
            it('Should publish the journey', async () => {
                handler.setOptions({ skipStatusCheck: true });
                const argvMetadata = [
                    'journey:testExisting_journey_Multistep',
                    'journey:testExisting_temail_notPublished',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                // WHEN
                const publish = await handler.publish('testInstance/testBU', typeKeyCombo);
                // THEN
                assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
                assert.deepEqual(
                    publish['testInstance/testBU']?.journey,
                    ['testExisting_journey_Multistep', 'testExisting_temail_notPublished'],
                    'should have published the right journey'
                );
                return;
            });
        });

        describe('Execute/Start --metadata ~~~', () => {
            it('Should execute the item', async () => {
                const argvMetadata = [
                    'query:testExisting_query',
                    'automation:testExisting_automation',
                ];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                // WHEN
                const executedKeys = await handler.execute('testInstance/testBU', typeKeyCombo);
                assert.equal(process.exitCode, 0, 'execute should not have thrown an error');

                // query
                assert.equal(
                    executedKeys['testInstance/testBU']?.query?.length,
                    1,
                    'returned number of keys does not correspond to number of expected fixed keys'
                );
                assert.equal(
                    executedKeys['testInstance/testBU']?.query[0],
                    'testExisting_query',
                    'returned keys do not correspond to expected fixed keys'
                );

                // automation
                assert.equal(
                    executedKeys['testInstance/testBU']?.automation?.length,
                    1,
                    'automation was supposed to be executed'
                );
                assert.equal(
                    executedKeys['testInstance/testBU']?.automation[0],
                    'testExisting_automation',
                    'returned keys do not correspond to expected fixed keys'
                );

                return;
            });
        });

        describe('Pause --metadata ~~~', () => {
            it('Should pause the item', async () => {
                const argvMetadata = ['automation:testExisting_automation_pause'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                // WHEN
                const pausedKeys = await handler.pause('testInstance/testBU', typeKeyCombo);
                assert.equal(process.exitCode, 0, 'pause should not have thrown an error');

                // automation
                assert.equal(
                    pausedKeys['testInstance/testBU']?.automation?.length,
                    1,
                    'returned number of keys does not correspond to number of expected fixed keys'
                );
                assert.equal(
                    pausedKeys['testInstance/testBU']?.automation[0],
                    'testExisting_automation_pause',
                    'returned keys do not correspond to expected fixed keys'
                );

                return;
            });
        });

        describe('Schedule --metadata ~~~', () => {
            it('Should schedule the item', async () => {
                const argvMetadata = ['automation:testExisting_automation'];
                const typeKeyCombo = handler.metadataToTypeKey(argvMetadata);
                // WHEN
                const scheduled = await handler.schedule('testInstance/testBU', typeKeyCombo);
                assert.equal(process.exitCode, 0, 'execute should not have thrown an error');

                // automation
                assert.equal(
                    scheduled['testInstance/testBU']?.automation?.length,
                    1,
                    'returned number of keys does not correspond to number of expected fixed keys'
                );
                assert.equal(
                    scheduled['testInstance/testBU']?.automation[0],
                    'testExisting_automation',
                    'returned keys do not correspond to expected fixed keys'
                );

                return;
            });
        });
    });

    describe('without --metadata ================', () => {
        describe('retrieve without --metadata ~~~', () => {
            it('retrieve multiple type with keys', async () => {
                const buName = 'testInstance/testBU';
                const result = await handler.retrieve(
                    buName,
                    ['dataExtract', 'senderProfile'],
                    ['wrong-key', 'Default']
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

                const retrievedTypes = Object.keys(result[buName]);
                assert.equal(retrievedTypes.length, 2, 'retrieve should have returned 2 types');
                assert.equal(
                    retrievedTypes.includes('dataExtract'),
                    true,
                    'retrieve should have returned dataExtract'
                );
                assert.equal(
                    retrievedTypes.includes('senderProfile'),
                    true,
                    'retrieve should have returned senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtract']).length,
                    0,
                    'retrieve should have returned 0 dataExtracts'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    1,
                    'retrieve should have returned 1 senderProfile'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    12,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });
        });

        describe('deploy without --metadata ~~~', () => {
            beforeEach(() => {
                testUtils.mockSetup(true);
            });

            it('deploy multiple type without keys', async () => {
                const argvMetadata = ['dataExtension', 'senderProfile'];
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(buName, argvMetadata);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 2, 'deploy should have returned 2 types');
                assert.equal(
                    deployedTypes[0],
                    'dataExtension',
                    'deploy should have returned dataExtension'
                );
                assert.equal(
                    deployedTypes[1],
                    'senderProfile',
                    'deploy should have returned senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['dataExtension']).length,
                    2,
                    'deploy should have returned 2 dataExtension'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    2,
                    'deploy should have returned 2 senderProfile'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    20,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });

            it('deploy multiple type with keys', async () => {
                const buName = 'testInstance/testBU';
                const result = await handler.deploy(
                    buName,
                    ['dataExtension', 'dataExtract', 'senderProfile', 'query'],
                    ['wrong-key', 'wrong-key2', 'testExisting_senderProfile', 'testExisting_query']
                );
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

                const deployedTypes = Object.keys(result[buName]);
                assert.equal(deployedTypes.length, 2, 'deploy should have returned 2 types');
                assert.equal(
                    deployedTypes.includes('dataExtension'),
                    false,
                    'deploy should have returned dataExtension'
                );
                assert.equal(
                    deployedTypes.includes('dataExtract'),
                    false,
                    'deploy should have returned dataExtract'
                );
                assert.equal(
                    deployedTypes.includes('senderProfile'),
                    true,
                    'deploy should have returned senderProfile'
                );
                assert.equal(
                    deployedTypes.includes('query'),
                    true,
                    'deploy should have returned query'
                );
                assert.equal(
                    Object.keys(result[buName]['senderProfile']).length,
                    1,
                    'deploy should have returned 1 senderProfile'
                );
                assert.equal(
                    Object.keys(result[buName]['query']).length,
                    1,
                    'deploy should have returned 1 query'
                );
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    13,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
            });
        });

        describe('Refresh ================', () => {
            it('Should not refresh anything due to missing type', async () => {
                // WHEN
                const replace = await handler.refresh('testInstance/testBU', null);
                // THEN
                assert.equal(process.exitCode, 1, 'refresh should have thrown an error');
                // retrieve result

                assert.deepEqual(
                    Object.keys(replace).length,
                    0,
                    'should not have replaced anything'
                );

                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    0,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });
        });
    });

    describe('init ================', () => {
        it('should init a local project without downloading BUs');

        it('should init a local project and download all BUs');
    });

    describe('join ================', () => {
        it('should clone a project from git');
    });

    describe('upgrade ================', () => {
        it('should upgrade a project to the latest version');
    });

    describe('reloadBUs ================', () => {
        it('should load all BUs from the server and refresh the config');
    });

    describe('selectTypes ================', () => {
        it('should change which types are selected for default retrieval');
    });

    describe('explainTypes ================', () => {
        it('preserves the shared-asset flag through cache retrieval', async () => {
            const client = Asset.client;
            const urls = [];
            Asset.client = /** @type {typeof Asset.client} */ (
                /** @type {unknown} */ ({
                    rest: {
                        post: async (uri) => {
                            urls.push(uri);
                            return { items: [], count: 0, page: 1, pageSize: 50 };
                        },
                    },
                })
            );
            try {
                const shared = await Asset.retrieveForCache(undefined, ['block'], undefined, true);
                const local = await Asset.retrieveForCache(undefined, ['block'], undefined, false);
                assert.deepEqual(shared.metadata, {});
                assert.deepEqual(local.metadata, {});
                assert.deepEqual(urls, [
                    '/asset/v1/content/assets/query?scope=shared',
                    '/asset/v1/content/assets/query',
                ]);
            } finally {
                Asset.client = client;
            }
        });

        it('without options', () => {
            handler.explainTypes();
            assert.equal(process.exitCode, 0, 'explainTypes should not have thrown an error');

            return;
        });

        it('with --json set', () => {
            handler.setOptions({ json: true });
            const typeArr = handler.explainTypes();

            assert.equal(
                process.exitCode,
                0,
                'explainTypes --json should not have thrown an error'
            );

            // check if properties are all there
            expect(typeArr[0]).to.have.all.keys(
                'name',
                'apiName',
                'retrieveByDefault',
                'description',
                'supports'
            );
            expect(typeArr[0].supports).to.have.all.keys(
                'retrieve',
                'create',
                'update',
                'delete',
                'changeKey',
                'buildTemplate'
            );

            // check if certain types were returned
            assert.equal(
                typeArr.find((type) => type.apiName === 'dataExtension')?.apiName,
                'dataExtension',
                'Expected to find dataExtension type'
            );

            return;
        });
    });

    describe('createDeltaPkg ================', () => {
        it('should show diff to master branch');
        // mcdev createDeltaPkg master # resolves to master..HEAD
        it('should show diff between master and develop branch');
        // mcdev createDeltaPkg master..develop
        it(
            'should show diff between master and develop branch and filter the results to only show MyProject/BU1'
        );
        // mcdev createDeltaPkg master..develop --filter 'MyProject/BU1'
    });
});
