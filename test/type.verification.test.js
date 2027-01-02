import * as chai from 'chai';
const assert = chai.assert;

import chaiFiles from 'chai-files';
import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import Automation from '../lib/metadataTypes/Automation.js';
import Verification from '../lib/metadataTypes/Verification.js';
chai.use(chaiFiles);

describe('type: verification', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a verification', async () => {
            // WHEN
            const retrieved = await handler.retrieve('testInstance/testBU', ['verification']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.verification ? Object.keys(result.verification).length : 0,
                1,
                'only one verification expected'
            );
            assert.equal(
                retrieved['testInstance/testBU']?.verification
                    ? Object.keys(retrieved['testInstance/testBU']?.verification).length
                    : 0,
                1,
                'one verifications to be retrieved'
            );

            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation__s1.7', 'verification'),
                await testUtils.getExpectedJson('9999999', 'verification', 'get'),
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

    describe('Empty automation retrieval regressions ================', () => {
        for (const initialState of ['undefined', 'stale earlier-BU']) {
            it(`Should preserve the submitted create key when the map is ${initialState}`, async () => {
                const automationFields = [
                    'retrieve',
                    'client',
                    'buObject',
                    'properties',
                    '_skipNotificationRetrieve',
                    '_cachedMetadataMap',
                ];
                const automationDescriptors = automationFields.map((field) =>
                    Object.getOwnPropertyDescriptor(Automation, field)
                );
                const mapDescriptor = Object.getOwnPropertyDescriptor(
                    Verification,
                    'verificationIdKeyMap'
                );
                const submittedKey = 'testNew_automation__s1.7';
                const createdId = 'created-verification-id';
                try {
                    Verification.verificationIdKeyMap =
                        initialState === 'undefined'
                            ? undefined
                            : { [createdId]: 'earlierBU_automation__s1.1' };
                    Automation.retrieve = async () => ({ metadata: {}, type: 'automation' });

                    const retrieved = await Verification.retrieveForCache();
                    assert.deepEqual(retrieved, { metadata: {}, type: 'verification' });

                    const response = await Verification.postCreateTasks(
                        {},
                        { dataVerificationDefinitionId: createdId },
                        { c__automation_step: submittedKey }
                    );
                    const parsed = Verification.parseResponseBody([response]);
                    assert.deepEqual(Object.keys(parsed), [submittedKey]);
                    assert.equal(parsed[submittedKey].c__automation_step, submittedKey);
                    assert.deepEqual(Verification.verificationIdKeyMap, {});
                } finally {
                    for (const [index, field] of automationFields.entries()) {
                        if (automationDescriptors[index]) {
                            Object.defineProperty(Automation, field, automationDescriptors[index]);
                        } else {
                            delete Automation[field];
                        }
                    }
                    if (mapDescriptor) {
                        Object.defineProperty(Verification, 'verificationIdKeyMap', mapDescriptor);
                    } else {
                        delete Verification.verificationIdKeyMap;
                    }
                }
            });
        }
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a verification', async () => {
            // WHEN

            const deployed = await handler.deploy('testInstance/testBU', ['verification']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.verification ? Object.keys(result.verification).length : 0,
                2,
                'two verifications expected'
            );
            assert.equal(
                deployed['testInstance/testBU']?.verification
                    ? Object.keys(deployed['testInstance/testBU']?.verification).length
                    : 0,
                2,
                'two verifications to be deployed'
            );
            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_automation__s1.7', 'verification'),
                await testUtils.getExpectedJson('9999999', 'verification', 'post'),
                'returned new-JSON was not equal expected for insert verification'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation__s1.7', 'verification'),
                await testUtils.getExpectedJson('9999999', 'verification', 'patch'),
                'returned existing-JSON was not equal expected for update verification'
            );
            // the API takes a comma-joined string; on disk it's an array (see preDeployTasks)
            const patchRequest = testUtils.getRestCallout(
                'patch',
                '/automation/v1/dataverifications/testExisting_39f6a488%'
            );
            assert.equal(
                patchRequest.notificationEmailAddress,
                'test@accenture.com,second@accenture.com',
                'PATCH should send the array joined with commas'
            );
            const postRequests = testUtils.getRestCallout(
                'post',
                '/automation/v1/dataverifications%',
                true
            );
            assert.equal(
                postRequests[0].notificationEmailAddress,
                '',
                'POST should send an empty string for an empty array'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                16,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('notificationEmailAddress ================', () => {
        it('Should store the API string as a trimmed array and join it back for the API', async () => {
            // API shape (string) -> on-disk shape (array)
            const apiItem = /** @type {import('../types/mcdev.d.js').VerificationItem} */ (
                await File.readJSON(
                    './test/resources/9999999/automation/v1/dataverifications/testExisting_39f6a488-20eb-4ba0-b0b9/get-response.json'
                )
            );
            apiItem.notificationEmailAddress = ' first@accenture.com , ,second@accenture.com';
            const retrieved = await Verification.postRetrieveTasks(structuredClone(apiItem));
            assert.deepEqual(retrieved.notificationEmailAddress, [
                'first@accenture.com',
                'second@accenture.com',
            ]);
            apiItem.notificationEmailAddress = '';
            const retrievedEmpty = await Verification.postRetrieveTasks(structuredClone(apiItem));
            assert.deepEqual(retrievedEmpty.notificationEmailAddress, []);

            // on-disk shape (array) -> API shape (string)
            // preDeployTasks resolves the data extension from the cache
            cache.initCache({ mid: 9999999, eid: 9999999 });
            cache.setMetadata('dataExtension', {
                testExisting_dataExtension: {
                    CustomerKey: 'testExisting_dataExtension',
                    ObjectID: '21711373-72c1-ec11-b83b-48df37d1deb7',
                },
            });
            const diskItem = /** @type {import('../types/mcdev.d.js').VerificationItem} */ (
                await testUtils.getExpectedJson('9999999', 'verification', 'patch')
            );
            diskItem.notificationEmailAddress = [
                ' first@accenture.com ',
                '',
                'second@accenture.com',
                ' '.repeat(3),
            ];
            const deployed = await Verification.preDeployTasks(structuredClone(diskItem));
            assert.equal(
                deployed.notificationEmailAddress,
                'first@accenture.com,second@accenture.com'
            );
            diskItem.notificationEmailAddress = [];
            const deployedEmpty = await Verification.preDeployTasks(structuredClone(diskItem));
            assert.equal(deployedEmpty.notificationEmailAddress, '');
        });
    });

    describe('Templating ================', () => {
        it('Should create a verification template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['verification']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'verification',
                ['testExisting_automation__s1.7'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.verification ? Object.keys(result.verification).length : 0,
                1,
                'only one verification expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson(
                    'testExisting_automation__s1.7',
                    'verification'
                ),
                await testUtils.getExpectedJson('9999999', 'verification', 'template'),
                'returned template JSON was not equal expected'
            );
            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'verification',
                ['testExisting_automation__s1.7'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualDeployJson(
                    'testTemplated_automation__s1.7',
                    'verification'
                ),
                await testUtils.getExpectedJson('9999999', 'verification', 'build'),
                'returned deployment JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                14,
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
                'verification',
                'testExisting_39f6a488-20eb-4ba0-b0b9'
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deleteByKey should have thrown an error due to lack of support'
            );
            assert.equal(isDeleted, true, 'deleteByKey should have returned true for success');
            return;
        });
    });
});
