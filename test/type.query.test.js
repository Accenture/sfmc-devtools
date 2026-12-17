import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import File from '../lib/util/file.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import DataExtension from '../lib/metadataTypes/DataExtension.js';
import Query from '../lib/metadataTypes/Query.js';
import { Util } from '../lib/util/util.js';
import { mock } from 'node:test';
chai.use(chaiFiles);

describe('type: query', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve all queries', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                5,
                'only 5 queries expected'
            );
            // normal test
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'get'),
                'returned metadata with correct key was not equal expected'
            );
            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'get', 'sql')
            );
            // check if r__dataExtension_key was overwritten
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query2', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'get2'),
                'returned metadata with wrong key was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should resolve shared dataExtensions in query when retrieved together with dataExtension', async () => {
            // WHEN
            // this test verifies the fix for: shared DEs not resolved if query+dataExtension is retrieved together
            await handler.retrieve('testInstance/testBU', ['dataExtension', 'query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                5,
                'only 5 queries expected'
            );
            // verify that shared DE was resolved correctly in query (this is the key bug fix check)
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_SharedDE', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'get_sharedDE'),
                'returned metadata was not equal expected - shared DE should be resolved even when dataExtension is retrieved together with query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_SharedDE', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'get_sharedDE', 'sql'));

            assert.equal(
                testUtils.getAPIHistoryLength(),
                8,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve one specific query by key and overwrite conflict-marked JSON', async () => {
            const basePath = './retrieve/testInstance/testBU/query';
            await File.writeToFile(
                basePath,
                'testExisting_query.query-meta',
                'json',
                '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> incoming\n'
            );
            await File.writeToFile(basePath, 'sentinel', 'txt', 'preserve unrelated file');
            // WHEN
            await handler.retrieve('testInstance/testBU', ['query'], ['testExisting_query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                1,
                'only one query expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'get'),
                'returned metadata was not equal expected'
            );
            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'get', 'sql')
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            assert.equal(
                await File.readFile(`${basePath}/sentinel.txt`, 'utf8'),
                'preserve unrelated file'
            );
            return;
        });

        it('Should retrieve one specific query via --like', async () => {
            // WHEN
            handler.setOptions({ like: { key: '%Existing_query' } });
            await handler.retrieve('testInstance/testBU', ['query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                5,
                '5 queries in cache expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'get'),
                'returned metadata was not equal expected'
            );
            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'get', 'sql')
            );
            expect(await testUtils.getActualFile('testExisting_query2', 'query', 'sql')).to.not
                .exist;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not retrieve any query via --like and key due to a mismatching filter', async () => {
            // WHEN
            handler.setOptions({ like: { key: 'NotExisting_query' } });
            await handler.retrieve('testInstance/testBU', ['query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                5,
                '5 queries in cache expected'
            );

            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.not
                .exist;
            expect(await testUtils.getActualFile('testExisting_query2', 'query', 'sql')).to.not
                .exist;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a query', async () => {
            // WHEN
            const resultDeploy = await handler.deploy(
                'testInstance/testBU',
                ['query'],
                ['testNew_query', 'testExisting_query']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.equal(
                resultDeploy['testInstance/testBU']?.query
                    ? Object.keys(resultDeploy['testInstance/testBU']?.query).length
                    : 0,
                2,
                'two queries to be deployed'
            );
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                6,
                '6 queries expected in cache'
            );
            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'post'),
                'returned metadata was not equal expected for insert query'
            );
            expect(await testUtils.getActualFile('testNew_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'post', 'sql')
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch'),
                'returned metadata was not equal expected for insert query'
            );
            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'patch', 'sql')
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                7,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should only count the queries that --noUpdate really skipped in its skip message', async () => {
            // GIVEN preparing one of the two existing queries fails
            handler.setOptions({ noUpdate: true });
            const originalPreDeployTasks = Query.preDeployTasks;
            mock.method(Query, 'preDeployTasks', function (metadata, deployDir) {
                if (metadata.key === 'testExisting_query_fixKeys') {
                    throw new Error('could not prepare query');
                }
                return originalPreDeployTasks.call(this, metadata, deployDir);
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            try {
                await handler.deploy('testInstance/testBU', ['query']);
            } finally {
                Util.logger.info = originalInfo;
                mock.restoreAll();
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.deepEqual(
                infos.filter((message) => message.includes('--noUpdate flag is set')),
                [' ☇ skipping update of 1 query: --noUpdate flag is set'],
                'skip message should be printed once and not count the query that was skipped due to an error'
            );
            assert.include(
                infos,
                'query upsert: 1 of 1 created / 0 of 2 updated',
                'upsert summary should still count both existing queries in the update total'
            );
            assert.equal(
                testUtils.getRestCallout('patch', '/automation/v1/queries/%'),
                null,
                'there should have been no patch'
            );
            return;
        });

        it('Should not print the --noUpdate skip message if all query updates were skipped for other reasons', async () => {
            // GIVEN preparing the only query to update fails
            handler.setOptions({ noUpdate: true });
            mock.method(Query, 'preDeployTasks', () => {
                throw new Error('could not prepare query');
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            try {
                await handler.deploy('testInstance/testBU', ['query'], ['testExisting_query']);
            } finally {
                Util.logger.info = originalInfo;
                mock.restoreAll();
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.lengthOf(
                infos.filter((message) => message.includes('--noUpdate flag is set')),
                0,
                'skip message should not be printed as --noUpdate skipped nothing'
            );
            assert.include(
                infos,
                'query upsert: 0 of 0 created / 0 of 1 updated',
                'upsert summary should be unchanged'
            );
            return;
        });

        it('Should deploy and execute with --execute', async () => {
            handler.setOptions({ execute: true });
            // WHEN
            await handler.deploy(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query', 'testNew_query']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy with --execute should not have thrown an error'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch'),
                'returned metadata was not equal expected for insert query'
            );
            expect(await testUtils.getActualFile('testExisting_query', 'query', 'sql')).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'patch', 'sql')
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                11,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not execute a query with --execute whose target dataExtension failed in the same deploy but execute the others', async () => {
            handler.setOptions({ execute: true });
            // let the update of testExisting_dataExtension fail
            const originalDeUpdate = DataExtension.update;
            DataExtension.update = async (metadata) => {
                Util.logger.error(
                    ` ☇ error updating dataExtension '${metadata.CustomerKey}': simulated failure`
                );
                return null;
            };
            // only testExisting_query depends on testExisting_dataExtension in this deploy
            const originalGetJsonFromFS = Query.getJsonFromFS;
            Query.getJsonFromFS = async (...args) => {
                const metadata = await originalGetJsonFromFS.apply(Query, args);
                if (metadata.testNew_query) {
                    metadata.testNew_query.r__dataExtension_key =
                        'testExisting_dataExtension_exclusion';
                }
                return metadata;
            };
            const executedBatches = [];
            const originalQueryExecute = Query.execute;
            Query.execute = async (keyArr) => {
                executedBatches.push(keyArr);
                return originalQueryExecute.call(Query, keyArr);
            };
            let deployed;
            let messages;
            try {
                ({ result: deployed, messages } = await testUtils.runCapturing(
                    ['error', 'warn'],
                    () =>
                        handler.deploy('testInstance/testBU', {
                            dataExtension: ['testExisting_dataExtension'],
                            query: ['testExisting_query', 'testNew_query'],
                        })
                ));
            } finally {
                DataExtension.update = originalDeUpdate;
                Query.getJsonFromFS = originalGetJsonFromFS;
                Query.execute = originalQueryExecute;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped execute should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deployed['testInstance/testBU']?.query || {}).toSorted(),
                ['testExisting_query', 'testNew_query'],
                'both queries should still have been deployed'
            );
            assert.deepEqual(
                executedBatches,
                [['testNew_query']],
                'only the query without failed dependencies should have been executed'
            );
            assert.include(
                messages,
                ' ☇ skipping execute of query testExisting_query: depends on items that failed in this deploy: dataExtension:"testExisting_dataExtension"',
                'skipped query should be logged with the failed dataExtension'
            );
            assert.include(
                messages,
                'mcdev execute testInstance/testBU -m "query:testExisting_query"',
                'execute command for the skipped query should be logged'
            );
            return;
        });
    });

    describe('FixKeys ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should change the key during update with --changeKeyValue', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys']
            );
            handler.setOptions({
                changeKeyValue: 'testExisting_query_fixedKeys',
                fromRetrieve: true,
            });
            const deployed = await handler.deploy(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy --changeKeyValue should not have thrown an error'
            );
            const upsertCallout = testUtils.getRestCallout('patch', '/automation/v1/queries/%');
            assert.equal(
                upsertCallout?.key,
                'testExisting_query_fixedKeys',
                'key in create callout was not as expected'
            );

            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query).length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query)[0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );

            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should change the key during update with --changeKeyField', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys']
            );
            handler.setOptions({ changeKeyField: 'name', fromRetrieve: true });
            const deployed = await handler.deploy(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy --changeKeyValue should not have thrown an error'
            );
            const upsertCallout = testUtils.getRestCallout('patch', '/automation/v1/queries/%');
            assert.equal(
                upsertCallout?.key,
                'testExisting_query_fixedKeys',
                'key in create callout was not as expected'
            );

            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query).length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query)[0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should change the key during update with --changeKeyField and --keySuffix', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeysSuffix']
            );
            handler.setOptions({ changeKeyField: 'name', keySuffix: '_DEV', fromRetrieve: true });
            const deployed = await handler.deploy(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeysSuffix']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy --changeKeyValue --keySuffix should not have thrown an error'
            );
            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query).length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            const upsertCallout = testUtils.getRestCallout('patch', '/automation/v1/queries/%');

            assert.equal(
                upsertCallout?.key,
                'testExisting_query_fixedKeysSuff_DEV',
                'key in create callout was not as expected'
            );
            assert.equal(
                Object.keys(deployed['testInstance/testBU'].query)[0],
                'testExisting_query_fixedKeysSuff_DEV',
                'returned keys do not correspond to expected fixed keys'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeysSuff_DEV', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeysSuffix'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile(
                    'testExisting_query_fixedKeysSuff_DEV',
                    'query',
                    'sql'
                )
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeysSuffix', 'sql')
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should change the key during create with and --keySuffix', async () => {
            handler.setOptions({ keySuffix: '_DEV' });
            const deployed = await handler.deploy(
                'testInstance/_ParentBU_',
                ['query'],
                ['testNew_query']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy --keySuffix should not have thrown an error');
            assert.equal(
                Object.keys(deployed['testInstance/_ParentBU_'].query).length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                Object.keys(deployed['testInstance/_ParentBU_'].query)[0],
                'testNew_query_DEV',
                'returned keys do not correspond to expected fixed keys'
            );

            const createCallout = testUtils.getRestCallout('post', '/automation/v1/queries/');
            assert.equal(
                createCallout?.key,
                'testNew_query_DEV',
                'key in create callout was not as expected'
            );

            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_query_DEV', 'query', '_ParentBU_'),
                await testUtils.getExpectedJson('1111111', 'query', 'patch_keySuffix'),
                'returned metadata was not equal expected for update query'
            );

            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should run fixKeys but not find fixable keys and hence stop', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // check which keys were fixed
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                0,
                'expected to find no keys to be fixed'
            );

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
                1,
                'one query expected'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key WITHOUT re-retrieving dependent types', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys', 'testExisting_query']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                14,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key with --keySuffix WITHOUT re-retrieving dependent types', async () => {
            // WHEN
            handler.setOptions({
                keySuffix: '_DEV',
                skipInteraction: { fixKeysReretrieve: false },
            });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeysSuffix']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');

            const upsertCallout = testUtils.getRestCallout('patch', '/automation/v1/queries/%');
            assert.equal(
                upsertCallout?.key,
                'testExisting_query_fixedKeysSuff_DEV',
                'key in create callout was not as expected'
            );

            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeysSuff_DEV',
                'returned keys do not correspond to expected fixed keys'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeysSuff_DEV', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeysSuffix'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile(
                    'testExisting_query_fixedKeysSuff_DEV',
                    'query',
                    'sql'
                )
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeysSuffix', 'sql')
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys for all given keys, not only the first one', async () => {
            // WHEN
            handler.setOptions({ keySuffix: '', skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                [
                    'testExisting_query',
                    'testExisting_query_fixKeys',
                    'testExisting_query_fixKeysSuffix',
                ]
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            const patchCallouts = testUtils.getRestCallout(
                'patch',
                '/automation/v1/queries/%',
                true
            );
            assert.deepEqual(
                patchCallouts.map((callout) => callout.key).toSorted(),
                ['testExisting_query_fixedKeys', 'testExisting_query_fixedKeysSuffix'],
                'every given key that does not match its name should have been sent with the new key'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                2,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            return;
        });

        it('Should fixKeys by key WITHOUT re-retrieving dependent types and then --execute', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false }, execute: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys', 'testExisting_query']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'fixKeys with --execute should not have thrown an error'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                16,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key AND re-retrieve dependent types', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: true } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys', 'testExisting_query']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                48,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key AND re-retrieve dependent types and then --execute', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: true }, execute: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query_fixKeys', 'testExisting_query']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'fixKeys with --execute should not have thrown an error'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                50,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys via --like WITHOUT re-retrieving dependent types', async () => {
            // WHEN
            handler.setOptions({
                like: { key: 'testExisting_query_f%' },
                skipInteraction: { fixKeysReretrieve: false },
            });
            const resultFixKeys = await handler.fixKeys('testInstance/testBU', ['query']);
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'].length,
                2,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['query'][0],
                'testExisting_query_fixedKeys',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_query_fixedKeys', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'patch_fixKeys'),
                'returned metadata was not equal expected for update query'
            );
            expect(
                await testUtils.getActualFile('testExisting_query_fixedKeys', 'query', 'sql')
            ).to.equal(await testUtils.getExpectedFile('9999999', 'query', 'patch_fixKeys', 'sql'));
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should warn about shared dataExtension in _ParentBU_ when running buildTemplate with --dependencies on child BU', async () => {
            // Retrieve shared DEs from _ParentBU_ to disk first
            await handler.retrieve('testInstance/_ParentBU_', ['dataExtension']);
            assert.equal(
                process.exitCode,
                0,
                '_ParentBU_ retrieve should not have thrown an error'
            );
            const expectedApiCallsParentBURetrieve = 4;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                expectedApiCallsParentBURetrieve,
                'Unexpected number of requests for _ParentBU_ dataExtension retrieve'
            );

            // Retrieve query from child BU (testBU)
            await handler.retrieve('testInstance/testBU', ['query']);
            assert.equal(
                process.exitCode,
                0,
                'testBU query retrieve should not have thrown an error'
            );
            const expectedApiCallsTestBURetrieve = 5;
            assert.equal(
                testUtils.getAPIHistoryLength() - expectedApiCallsParentBURetrieve,
                expectedApiCallsTestBURetrieve,
                'Unexpected number of requests for testBU query retrieve'
            );

            // Run buildTemplate with --dependencies: shared DE must show a warning, not be included in result
            handler.setOptions({ dependencies: true, skipInteraction: true });
            const templateResult = await handler.buildTemplate(
                'testInstance/testBU',
                'query',
                ['testExisting_query_SharedDE'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

            // Verify query was templated
            assert.equal(
                templateResult.query ? templateResult.query.length : 0,
                1,
                'expected one query to be templated'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_query_SharedDE', 'query'),
                await testUtils.getExpectedJson('9999999', 'query', 'template_sharedDE'),
                'returned query template JSON was not equal expected'
            );
            expect(
                await testUtils.getActualTemplateFile('testExisting_query_SharedDE', 'query', 'sql')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'query', 'template_sharedDE', 'sql')
            );

            // Verify shared DE was NOT included in template result (only a warning should be shown)
            assert.equal(
                templateResult.dataExtension ? templateResult.dataExtension.length : 0,
                0,
                'shared DE should not be included in the child BU template result - only a warning should be shown'
            );

            return;
        });

        it('Should create a query template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['query']);
            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'query',
                ['testExisting_query'],
                ['testSourceMarket']
            );
            // WHEN
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

            assert.equal(
                result.query ? Object.keys(result.query).length : 0,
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
            // THEN
            await handler.buildDefinition(
                'testInstance/testBU',
                'query',
                ['testExisting_query'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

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
                5,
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
                'query',
                'testExisting_query'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

            assert.equal(isDeleted, true, 'should have deleted the item');
            return;
        });
    });

    describe('CI/CD ================', () => {
        it('Should return a list of files based on their type and key', async () => {
            // WHEN
            const fileList = await handler.getFilesToCommit('testInstance/testBU', 'query', [
                'testExisting_query',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'getFilesToCommit should not have thrown an error');
            assert.equal(fileList.length, 2, 'expected only 2 file paths');

            assert.equal(
                fileList[0].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/query/testExisting_query.query-meta.json',
                'wrong JSON path'
            );
            assert.equal(
                fileList[1].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/query/testExisting_query.query-meta.sql',
                'wrong JSON path'
            );
            return;
        });
    });

    describe('Execute ================', () => {
        it('Should start a query by key', async () => {
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query']
            );
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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
            return;
        });

        it('Should start a query selected via --like', async () => {
            handler.setOptions({ like: { key: 'testExist%query' } });
            const executedKeys = await handler.execute('testInstance/testBU', ['query']);
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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
            return;
        });

        it('Should not start executing a query because key and --like was specified', async () => {
            handler.setOptions({ like: { key: 'testExisting%' } });
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['query'],
                ['testExisting_query']
            );
            assert.equal(process.exitCode, 1, 'execute should have thrown an error');
            assert.equal(
                Object.keys(executedKeys).length,
                0,
                'query was not supposed to be executed'
            );
            return;
        });
    });
});
