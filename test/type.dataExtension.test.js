import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import File from '../lib/util/file.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import { Util } from '../lib/util/util.js';
import DataExtension from '../lib/metadataTypes/DataExtension.js';
import DataExtensionField from '../lib/metadataTypes/DataExtensionField.js';
import { mock } from 'node:test';
chai.use(chaiFiles);

describe('type: dataExtension', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a dataExtension', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                8,
                'unexpected number of dataExtension'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_dataExtension', 'dataExtension'),
                await testUtils.getExpectedJson('9999999', 'dataExtension', 'retrieve'),

                'returned metadata was not equal expected'
            );
            // check if MD file was created and equals expectations
            expect(
                await testUtils.getActualDoc('testExisting_dataExtension', 'dataExtension')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'dataExtension', 'retrieve', 'md')
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a shared dataExtension', async () => {
            // WHEN
            await handler.retrieve('testInstance/_ParentBU_', ['dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                1,
                'only one dataExtension expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'retrieve'),

                'returned metadata was not equal expected'
            );
            // check if MD file was created and equals expectations
            expect(
                await testUtils.getActualDoc(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                )
            ).to.equal(
                await testUtils.getExpectedFile('1111111', 'dataExtension', 'retrieve', 'md')
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not fail if shared dataExtension cannot be retrieved', async () => {
            // WHEN
            await handler.retrieve('testInstance/_ParentBU_', ['dataExtension', 'query']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                1,
                'only one dataExtension expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'retrieve'),

                'returned metadata was not equal expected'
            );
            // check if MD file was created and equals expectations
            expect(
                await testUtils.getActualDoc(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                )
            ).to.equal(
                await testUtils.getExpectedFile('1111111', 'dataExtension', 'retrieve', 'md')
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                7,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & update a dataExtension including a field rename', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/testBU', ['dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            assert.equal(
                deployResult['testInstance/testBU']?.dataExtension
                    ? Object.keys(deployResult['testInstance/testBU']?.dataExtension).length
                    : 0,
                2,
                'two dataExtensions to be deployed'
            );

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                10,
                'unexpected number of dataExtensions'
            );
            // insert
            assert.deepEqual(
                await testUtils.getActualJson('testNew_dataExtension', 'dataExtension'),
                await testUtils.getExpectedJson('9999999', 'dataExtension', 'create'),
                'returned metadata was not equal expected for create'
            );
            // update
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_dataExtension', 'dataExtension'),
                await testUtils.getExpectedJson('9999999', 'dataExtension', 'update'),
                'returned metadata was not equal expected for update'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                10,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should count a dataExtension without a definitive --matchName match as skipped update, not as filtered', async () => {
            // GIVEN name matching finds an existing dataExtension but cannot use it (e.g. it is in another folder)
            handler.setOptions({ matchName: true });
            mock.method(DataExtension, 'getCacheMatchedByName', () => {
                throw new Error('found match in cache by name but folder is different');
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            let deployResult;
            try {
                deployResult = await handler.deploy('testInstance/testBU', ['dataExtension']);
            } finally {
                Util.logger.info = originalInfo;
                mock.restoreAll();
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.equal(
                deployResult['testInstance/testBU']?.dataExtension
                    ? Object.keys(deployResult['testInstance/testBU']?.dataExtension).length
                    : 0,
                1,
                'only the dataExtension matched by key should be deployed'
            );
            // the new dataExtension is counted once, as a skipped update
            assert.include(
                infos,
                'dataExtension upsert: 0 of 0 created / 1 of 2 updated',
                'upsert summary should count the skipped dataExtension once in the update total'
            );
            return;
        });

        it('Should only count the dataExtensions that --noUpdate really skipped in its skip message', async () => {
            // GIVEN one dataExtension is matched by key and another one has no definitive --matchName match
            handler.setOptions({ noUpdate: true, matchName: true });
            mock.method(DataExtension, 'getCacheMatchedByName', () => {
                throw new Error('found match in cache by name but folder is different');
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            try {
                await handler.deploy('testInstance/testBU', ['dataExtension']);
            } finally {
                Util.logger.info = originalInfo;
                mock.restoreAll();
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.include(
                infos,
                ' ☇ skipping update of 1 dataExtension: --noUpdate flag is set',
                'skip message should not count the dataExtension that was skipped due to an error'
            );
            assert.include(
                infos,
                'dataExtension upsert: 0 of 0 created / 0 of 2 updated',
                'upsert summary should still count both dataExtensions in the update total'
            );
            assert.lengthOf(
                testUtils.getSoapCallouts('Update', 'DataExtension', true) || [],
                0,
                'no update request should be sent'
            );
            return;
        });

        it('Should not print the --noUpdate skip message if all dataExtension updates were skipped for other reasons', async () => {
            // GIVEN loading the existing fields of the only dataExtension to update fails
            handler.setOptions({ noUpdate: true });
            mock.method(DataExtensionField, 'prepareDeployColumnsOnUpdate', () => {
                throw new Error('could not load existing fields');
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            try {
                await handler.deploy('testInstance/testBU', ['dataExtension']);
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
                'dataExtension upsert: 1 of 1 created / 0 of 1 updated',
                'upsert summary should be unchanged'
            );
            return;
        });

        it('Should not send the update of a dataExtension whose field preparation failed and count it once as skipped update', async () => {
            // GIVEN loading the existing fields of the dataExtension to update fails
            mock.method(DataExtensionField, 'prepareDeployColumnsOnUpdate', () => {
                throw new Error('could not load existing fields');
            });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            let deployResult;
            try {
                deployResult = await handler.deploy('testInstance/testBU', ['dataExtension']);
            } finally {
                Util.logger.info = originalInfo;
                mock.restoreAll();
            }
            // THEN
            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.deepEqual(
                Object.keys(deployResult['testInstance/testBU']?.dataExtension || {}),
                ['testNew_dataExtension'],
                'only the new dataExtension should be deployed'
            );
            assert.lengthOf(
                testUtils.getSoapCallouts('Update', 'DataExtension', true) || [],
                0,
                'no update request should be sent for the skipped dataExtension'
            );
            // the skipped dataExtension is counted once, as a skipped update - not as filtered
            assert.include(
                infos,
                'dataExtension upsert: 1 of 1 created / 0 of 1 updated',
                'upsert summary should count the skipped dataExtension once in the update total'
            );
            return;
        });

        it('Should not report template fields as missing when updating a template-based dataExtension', async () => {
            // GIVEN the existing DE is based on the TriggeredSendDataExtension template (fields SubscriberKey, EmailAddress)
            const path =
                './deploy/testInstance/testBU/dataExtension/testExisting_dataExtension.dataExtension-meta.json';
            const item = await File.readJSON(path);
            item.r__dataExtensionTemplate_name = 'TriggeredSendDataExtension';
            await File.writeJSON(path, item);
            // WHEN
            const { messages } = await testUtils.runCapturing(['warn', 'info'], () =>
                handler.deploy(
                    'testInstance/testBU',
                    ['dataExtension'],
                    ['testExisting_dataExtension']
                )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            const warning = messages.find((msg) =>
                msg.includes('on the server but not in the deploy payload')
            );
            assert.include(
                warning,
                'found 2 fields',
                'only the 2 genuinely extra server fields should be reported'
            );
            const deleteHint = messages.find((msg) => msg.includes('mcdev delete'));
            assert.include(
                deleteHint,
                'dataExtensionField:"testExisting_dataExtension.numberField"'
            );
            assert.include(
                deleteHint,
                'dataExtensionField:"testExisting_dataExtension.decimalField"'
            );
            assert.notInclude(
                deleteHint,
                'EmailAddress',
                'template field EmailAddress must not be suggested for deletion'
            );
            return;
        });

        it('Should create & update a shared dataExtension', async () => {
            // WHEN
            const deployResult = await handler.deploy('testInstance/_ParentBU_', ['dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            assert.equal(
                deployResult['testInstance/_ParentBU_']?.dataExtension
                    ? Object.keys(deployResult['testInstance/_ParentBU_']?.dataExtension).length
                    : 0,
                2,
                'two dataExtensions to be deployed'
            );

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                2,
                'two dataExtensions expected'
            );
            // insert
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testNew_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'create'),
                'returned metadata was not equal expected for create'
            );
            // update
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'update'),
                'returned metadata was not equal expected for update'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                7,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create & update a shared dataExtension with --fixShared & --skipInteraction', async () => {
            // WHEN
            handler.setOptions({ fixShared: 'testBU', skipInteraction: true, _runningTest: true });

            const deployResult = await handler.deploy('testInstance/_ParentBU_', ['dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            assert.equal(
                deployResult['testInstance/_ParentBU_']?.dataExtension
                    ? Object.keys(deployResult['testInstance/_ParentBU_']?.dataExtension).length
                    : 0,
                2,
                'two dataExtensions to be deployed'
            );

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                2,
                'two dataExtensions expected'
            );
            // insert
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testNew_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'create'),
                'returned metadata was not equal expected for create'
            );
            // update
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_dataExtensionShared',
                    'dataExtension',
                    '_ParentBU_'
                ),
                await testUtils.getExpectedJson('1111111', 'dataExtension', 'update'),
                'returned metadata was not equal expected for update'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                11,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a dataExtension template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['dataExtension']);
            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'dataExtension',
                ['testExisting_dataExtension'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            // WHEN
            assert.equal(
                result.dataExtension ? Object.keys(result.dataExtension).length : 0,
                1,
                'only one dataExtension expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson(
                    'testExisting_dataExtension',
                    'dataExtension'
                ),
                await testUtils.getExpectedJson('9999999', 'dataExtension', 'template'),
                'returned template was not equal expected'
            );
            // THEN
            await handler.buildDefinition(
                'testInstance/testBU',
                'dataExtension',
                ['testExisting_dataExtension'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_dataExtension', 'dataExtension'),
                await testUtils.getExpectedJson('9999999', 'dataExtension', 'build'),
                'returned deployment file was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Delete ================', () => {
        it('Should delete the dataExtension', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'dataExtension',
                'testExisting_dataExtension'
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
            const fileList = await handler.getFilesToCommit(
                'testInstance/testBU',
                'dataExtension',
                ['testExisting_dataExtension']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'getFilesToCommit should not have thrown an error');
            assert.equal(fileList.length, 2, 'expected only 2 file paths (json, md)');

            assert.equal(
                fileList[0].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/dataExtension/testExisting_dataExtension.dataExtension-meta.json',
                'wrong JSON path'
            );
            assert.equal(
                fileList[1].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/dataExtension/testExisting_dataExtension.dataExtension-doc.md',
                'wrong MD path'
            );
            return;
        });
    });
});
