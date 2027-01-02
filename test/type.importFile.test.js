import * as chai from 'chai';
const assert = chai.assert;

import chaiFiles from 'chai-files';
import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import ImportFile from '../lib/metadataTypes/ImportFile.js';
chai.use(chaiFiles);

describe('type: importFile', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a importFile', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['importFile']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.importFile ? Object.keys(result.importFile).length : 0,
                3,
                'unexpected number of items retrieved'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'get'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_importFileSMS', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'get-sms'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_importFileDataImport', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'get-dataImport'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                16,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a importFile by key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['importFile'],
                ['testExisting_importFile']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.importFile ? Object.keys(result.importFile).length : 0,
                1,
                'only one importFile expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'get'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                14,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a importFile', async () => {
            // WHEN

            await handler.deploy('testInstance/testBU', ['importFile']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.importFile ? Object.keys(result.importFile).length : 0,
                4,
                'unexptected number of importFiles in cache'
            );
            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'post'),
                'returned new-JSON was not equal expected for insert importFile'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'patch'),
                'returned existing-JSON was not equal expected for update importFile'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                18,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('notificationEmailAddress ================', () => {
        it('Should store the API string as a trimmed array and join it back for the API', async () => {
            // API shape (string) -> on-disk shape (array); the SMS import is the one with an address
            const response = await File.readJSON(
                './test/resources/9999999/automation/v1/imports/get-response.json'
            );
            const apiItem = /** @type {import('../types/mcdev.d.js').MetadataTypeItem} */ (
                structuredClone(
                    response.items.find(
                        (/** @type {import('../types/mcdev.d.js').MetadataTypeItem} */ item) =>
                            item.customerKey === 'testExisting_importFileSMS'
                    )
                )
            );
            apiItem.notificationEmailAddress = ' first@accenture.com , ,second@accenture.com';
            const retrieved = await ImportFile.postRetrieveTasks(structuredClone(apiItem));
            assert.deepEqual(retrieved.notificationEmailAddress, [
                'first@accenture.com',
                'second@accenture.com',
            ]);
            apiItem.notificationEmailAddress = '';
            const retrievedEmpty = await ImportFile.postRetrieveTasks(structuredClone(apiItem));
            assert.deepEqual(retrievedEmpty.notificationEmailAddress, []);

            // on-disk shape (array) -> API shape (string)
            // preDeployTasks resolves the file location and data extension from the cache
            cache.initCache({ mid: 9999999, eid: 9999999 });
            cache.setMetadata('fileLocation', {
                'ExactTarget Enhanced FTP': { id: 42, locationTypeId: 0 },
            });
            cache.setMetadata('dataExtension', {
                testExisting_dataExtension: {
                    CustomerKey: 'testExisting_dataExtension',
                    ObjectID: '21711373-72c1-ec11-b83b-48df37d1deb7',
                    Name: 'Test Data Extension',
                },
            });
            const diskItem = /** @type {import('../types/mcdev.d.js').MetadataTypeItem} */ (
                await File.readJSON(
                    './test/mockRoot/deploy/testInstance/testBU/importFile/testExisting_importFile.importFile-meta.json'
                )
            );
            diskItem.notificationEmailAddress = [
                ' first@accenture.com ',
                '',
                'second@accenture.com',
                ' '.repeat(3),
            ];
            const deployed = await ImportFile.preDeployTasks(structuredClone(diskItem));
            assert.equal(
                deployed.notificationEmailAddress,
                'first@accenture.com,second@accenture.com'
            );
            diskItem.notificationEmailAddress = [];
            const deployedEmpty = await ImportFile.preDeployTasks(structuredClone(diskItem));
            assert.equal(deployedEmpty.notificationEmailAddress, '');
        });
    });

    describe('Templating ================', () => {
        it('Should create a importFile template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['importFile']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'importFile',
                ['testExisting_importFile'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.importFile ? Object.keys(result.importFile).length : 0,
                1,
                'only one importFile expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'template'),
                'returned template JSON was not equal expected'
            );
            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'importFile',
                ['testExisting_importFile'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_importFile', 'importFile'),
                await testUtils.getExpectedJson('9999999', 'importFile', 'build'),
                'returned deployment JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                16,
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
                'importFile',
                'testExisting_importFile'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deleteByKey should not have thrown an error');
            assert.equal(isDeleted, true, 'deleteByKey should have returned true');
            return;
        });
    });
});
