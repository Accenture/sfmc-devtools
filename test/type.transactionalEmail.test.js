import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
chai.use(chaiFiles);

describe('type: transactionalEmail', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a transactionalEmail', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['transactionalEmail']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.transactionalEmail ? Object.keys(result.transactionalEmail).length : 0,
                3,
                'unexpected number of transactionalEmail'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'get'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                14,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should log the asset subtypes only once while caching dependent assets', async () => {
            // WHEN
            const { messages: infos } = await testUtils.runCapturing('info', () =>
                handler.retrieve('testInstance/testBU', ['transactionalEmail'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            const headerIndex = infos.indexOf('Caching dependent Metadata: asset');
            assert.isAtLeast(headerIndex, 0, 'asset caching header should be logged');
            assert.match(
                infos[headerIndex + 1],
                / - Subtypes?: /,
                'subtypes should be logged right after the caching header'
            );
            assert.notMatch(
                infos[headerIndex + 2],
                / - Subtypes?: /,
                'asset subtypes should be logged only once'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a transactionalEmail', async () => {
            // WHEN
            await handler.deploy('testInstance/testBU', ['transactionalEmail']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.transactionalEmail ? Object.keys(result.transactionalEmail).length : 0,
                4,
                'unexpected number of transactionalEmails'
            );
            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'post'),
                'returned JSON was not equal expected for insert transactionalEmail'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'patch'),
                'returned JSON was not equal expected for update transactionalEmail'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                16,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should recommend a one-line command to retrieve auto-created journeys', async () => {
            // WHEN
            const { messages } = await testUtils.runCapturing('warn', () =>
                handler.deploy('testInstance/testBU', ['transactionalEmail'], ['testNew_temail'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.include(
                messages,
                'Please download related journeys via: mcdev retrieve testInstance/testBU -m "journey:testNew_RANDOM_interaction"'
            );
        });

        it('Should update a transactionalEmail without options.isSendLogging and without the journey-link warning', async () => {
            // WHEN
            const { messages } = await testUtils.deployCapturing('warn', 'transactionalEmail', [
                'testExisting_temail',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            const patchBody = testUtils.getRestCallout(
                'patch',
                '/messaging/v1/email/definitions/testExisting_temail'
            );
            assert.deepEqual(
                patchBody.options,
                { trackLinks: true, isReconcilable: false },
                'isSendLogging and createJourney should not be sent'
            );
            assert.isFalse(
                messages.some((msg) => msg.includes('Cannot update journey link during update')),
                'journey-link warning should not be logged on update'
            );
        });

        it('Should NOT change the key during update with --changeKeyValue and instead fail due to missing support', async () => {
            // WHEN
            handler.setOptions({ changeKeyValue: 'updatedKey' });
            await handler.deploy(
                'testInstance/testBU',
                ['transactionalEmail'],
                ['testExisting_temail']
            );
            // THEN
            assert.equal(
                process.exitCode,
                1,
                'deploy should have thrown an error due to lack of support'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a transactionalEmail template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['transactionalEmail']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'transactionalEmail',
                ['testExisting_temail'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.transactionalEmail ? Object.keys(result.transactionalEmail).length : 0,
                1,
                'only one transactionalEmail expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'template'),
                'returned template JSON was not equal expected'
            );
            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'transactionalEmail',
                ['testExisting_temail'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'build'),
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
                'transactionalEmail',
                'testExisting_temail'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

            assert.equal(isDeleted, true, 'should have deleted the item');
            return;
        });

        it('Should skip deleting the journey that was deleted together with its transactionalEmail', async () => {
            // WHEN
            const { result, messages } = await testUtils.deleteCapturing(
                ['info', 'warn', 'error'],
                {
                    transactionalEmail: ['testExisting_temail'],
                    journey: ['testExisting_temail'],
                }
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');
            assert.equal(result, true, 'should have deleted the item');
            assert.include(messages, ' - deleted transactionalEmail: testExisting_temail');
            assert.include(
                messages,
                ' - deleted journey testExisting_temail together with transactionalEmail testExisting_temail'
            );
            assert.include(
                messages,
                ' - skipping deletion of journey testExisting_temail: already deleted together with transactionalEmail testExisting_temail'
            );
            assert.isNull(
                testUtils.getRestCallout('delete', '/interaction/v1/interactions/%', false, true),
                'journey should not have been deleted a second time'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'get',
                    '/interaction/v1/interactions/key:testExisting_temail?extras=activities',
                    false,
                    true
                ),
                'journey should not have been looked up'
            );
        });

        it('Should forget items deleted together with another item once the delete command ended', async () => {
            // GIVEN a previous delete command removed the journey together with the transactionalEmail
            await handler.deleteByKey(
                'testInstance/testBU',
                'transactionalEmail',
                'testExisting_temail'
            );
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'journey',
                'testExisting_temail'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');
            assert.equal(isDeleted, true, 'should have deleted the item');
            assert.isTrue(
                testUtils
                    .getAPIHistory()
                    .delete.some(
                        (call) =>
                            call.url ===
                            '/interaction/v1/interactions/dsfdsafdsa-922c-4568-85a5-e5cc77efc3be'
                    ),
                'journey should have been deleted by the second command'
            );
        });
    });
});
