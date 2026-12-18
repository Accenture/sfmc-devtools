import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import fs from 'fs-extra';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
chai.use(chaiFiles);

const deployDir = 'deploy/testInstance/testBU/event/';

/**
 * writes an event into the deploy folder that is based on another event of the deploy folder
 *
 * @param {string} sourceKey key of the event to copy
 * @param {string} key key of the event to write; same as sourceKey to change that event
 * @param {function(ReturnType<JSON['parse']>): void} edit changes the parsed event
 * @returns {Promise.<void>} -
 */
async function writeDeployEvent(sourceKey, key, edit) {
    const event = await fs.readJson(`${deployDir}${sourceKey}.event-meta.json`);
    event.eventDefinitionKey = key;
    event.name = key;
    edit(event);
    await fs.writeJson(`${deployDir}${key}.event-meta.json`, event);
}

describe('type: event', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a event', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['event']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.event ? Object.keys(result.event).length : 0,
                6,
                'unexpected amount of events'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_event', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'get'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_event_automation', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'get-automation'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                10,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create an event & dataExtension via schema', async () => {
            // prepare
            await testUtils.copyFile(
                'interaction/v1/eventDefinitions/post_withSchema-response.json',
                'interaction/v1/eventDefinitions/post-response.json'
            );
            await testUtils.copyFile(
                'dataExtension/retrieve-createdViaEvent-response.xml',
                'dataExtension/retrieve-response.xml'
            );
            await testUtils.copyFile(
                'dataExtension/update-afterCreatedViaEvent-response.xml',
                'dataExtension/update-response.xml'
            );

            await handler.deploy('testInstance/testBU', ['event'], ['testNew_event_withSchema']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.event ? Object.keys(result.event).length : 0,
                7,
                'unexpected number of events'
            );
            // get callouts
            const createCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/eventDefinitions/'
            );
            // confirm created item
            assert.deepEqual(
                createCallout,
                await testUtils.getExpectedJson('9999999', 'event', 'post_withSchema-callout'),
                'create-payload JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testNew_event_withSchema', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'post_withSchema'),
                'returned new-JSON was not equal expected for insert event'
            );
            // confirm we changed the dataExtension key correctly
            const updateCalloutDE = testUtils.getSoapCallouts('Update', 'DataExtension');
            expect(updateCalloutDE[0]).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'dataExtension',
                    'update-callout-afterCreatedViaEvent',
                    'xml'
                )
            );

            // confirm created dataExtension
            assert.deepEqual(
                await testUtils.getActualJson('testNew_event_withSchema', 'dataExtension'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'dataExtension',
                    'retrieve_event_withSchema'
                ),

                'returned metadata was not equal expected'
            );

            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                21,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create an event with pre-Existing dataExtension', async () => {
            // prepare
            await testUtils.copyFile(
                'interaction/v1/eventDefinitions/post_withExistingDE-response.json',
                'interaction/v1/eventDefinitions/post-response.json'
            );

            await handler.deploy(
                'testInstance/testBU',
                ['event'],
                ['testNew_event_withExistingDE']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.event ? Object.keys(result.event).length : 0,
                7,
                'unexpected number of events'
            );
            // get callouts
            const createCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/eventDefinitions/'
            );
            // confirm created item
            assert.deepEqual(
                createCallout,
                await testUtils.getExpectedJson('9999999', 'event', 'post_withExistingDE-callout'),
                'create-payload JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testNew_event_withExistingDE', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'post_withExistingDE'),
                'returned new-JSON was not equal expected for insert event'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update an event', async () => {
            await handler.deploy('testInstance/testBU', ['event'], ['testExisting_event']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.event ? Object.keys(result.event).length : 0,
                6,
                'unexpected number of events'
            );
            // get callouts
            const updateCallout = testUtils.getRestCallout(
                'put',
                '/interaction/v1/eventDefinitions/%'
            );
            // confirm updated item
            assert.deepEqual(
                updateCallout,
                await testUtils.getExpectedJson('9999999', 'event', 'put-callout'),
                'update-payload JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_event', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'put'),
                'returned existing-JSON was not equal expected for update event'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                12,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy with missing dataExtension ================', () => {
        const missingDeError =
            "Dependent dataExtension with CustomerKey='missingDE' was not found on your BU";

        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        for (const { title, key, options } of [
            { title: 'an existing event', key: 'testExisting_event', options: {} },
            {
                title: 'an existing event with --changeKeyValue',
                key: 'testExisting_event',
                options: { changeKeyValue: 'testExisting_event_renamed' },
            },
            {
                title: 'an event that exists under its key plus --keySuffix',
                key: 'testExisting',
                options: { keySuffix: '_event' },
            },
        ]) {
            it(`Should not update ${title}`, async () => {
                await writeDeployEvent('testExisting_event', key, (event) => {
                    event.r__dataExtension_key = 'missingDE';
                });
                handler.setOptions(options);
                // WHEN
                const { result, messages } = await testUtils.deployCapturing('error', 'event', [
                    key,
                ]);
                // THEN
                assert.equal(process.exitCode, 1, 'deploy should have failed');
                assert.isTrue(
                    messages.some((msg) => msg.includes(missingDeError)),
                    'missing dataExtension should be logged'
                );
                assert.deepEqual(testUtils.getWriteRequests(), [], 'nothing should have been sent');
                assert.deepEqual(
                    Object.keys(result['testInstance/testBU'].event),
                    [],
                    'event should not be reported as deployed'
                );
                return;
            });
        }

        it('Should update an existing event that does not reference a dataExtension', async () => {
            await writeDeployEvent('testExisting_event', 'testExisting_event', (event) => {
                delete event.r__dataExtension_key;
            });
            // WHEN
            const result = await handler.deploy(
                'testInstance/testBU',
                ['event'],
                ['testExisting_event']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(
                Object.keys(result['testInstance/testBU'].event),
                ['testExisting_event'],
                'event should have been updated'
            );
            assert.deepEqual(
                testUtils.getWriteRequests().map((call) => [call.method, call.url]),
                [['put', '/interaction/v1/eventDefinitions/key:testExisting_event']],
                'only the update should have been sent'
            );
            return;
        });

        it('Should create a new event with a schema but skip the ones that cannot be deployed', async () => {
            await testUtils.copyFile(
                'interaction/v1/eventDefinitions/post_withSchema-response.json',
                'interaction/v1/eventDefinitions/post-response.json'
            );
            await testUtils.copyFile(
                'dataExtension/retrieve-createdViaEvent-response.xml',
                'dataExtension/retrieve-response.xml'
            );
            await testUtils.copyFile(
                'dataExtension/update-afterCreatedViaEvent-response.xml',
                'dataExtension/update-response.xml'
            );
            await writeDeployEvent('testExisting_event', 'testExisting_event', (event) => {
                event.r__dataExtension_key = 'missingDE';
            });
            await writeDeployEvent(
                'testNew_event_withSchema',
                'testNew_event_noSchema',
                (event) => {
                    event.r__dataExtension_key = 'missingDE';
                    delete event.schema;
                }
            );
            await writeDeployEvent(
                'testNew_event_withSchema',
                'testNew_event_withSchema',
                (event) => {
                    event.r__dataExtension_key = 'testNew_event_withSchema';
                }
            );
            // WHEN
            const { result, messages } = await testUtils.deployCapturing('error', 'event', [
                'testExisting_event',
                'testNew_event_noSchema',
                'testNew_event_withSchema',
            ]);
            // THEN
            assert.equal(process.exitCode, 1, 'skipped events should set a non-zero exit code');
            assert.isTrue(
                messages.some((msg) => msg.includes(missingDeError)),
                'missing dataExtension of the existing event should be logged'
            );
            assert.isTrue(
                messages.some((msg) => msg.includes('related dataExtension missingDE not found')),
                'missing dataExtension of the new event should be logged'
            );
            assert.deepEqual(
                testUtils
                    .getWriteRequests()
                    .filter((call) => call.url.startsWith('/interaction/'))
                    .map((call) => [call.method, JSON.parse(call.data).eventDefinitionKey]),
                [['post', 'testNew_event_withSchema']],
                'only the new event with a schema should have been sent'
            );
            assert.deepEqual(
                Object.keys(result['testInstance/testBU'].event),
                ['testNew_event_withSchema'],
                'only the new event with a schema should be reported as deployed'
            );
            return;
        });

        it('Should not publish a journey if its event was skipped in the same deploy', async () => {
            const eventKey = 'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e';
            await writeDeployEvent('testExisting_event', eventKey, (event) => {
                event.type = 'EmailAudience';
                event.r__dataExtension_key = 'missingDE';
            });
            handler.setOptions({ publish: true, skipStatusCheck: true });
            // WHEN
            const { result, messages } = await testUtils.runCapturing('error', () =>
                handler.deploy('testInstance/testBU', {
                    event: [eventKey],
                    journey: ['testExisting_journey_Multistep'],
                })
            );
            // THEN
            assert.equal(process.exitCode, 1, 'skipped publish should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(result['testInstance/testBU'].journey),
                ['testExisting_journey_Multistep'],
                'journey should still have been deployed'
            );
            assert.include(
                messages,
                ` ☇ skipping publish of journey testExisting_journey_Multistep: depends on items that failed in this deploy: event:"${eventKey}"`,
                'skipped journey should be logged with the failed event'
            );
            assert.isFalse(
                testUtils.getWriteRequests().some((call) => call.url.includes('/eventDefinitions')),
                'event should not have been sent'
            );
            assert.isFalse(
                testUtils.getWriteRequests().some((call) => call.url.includes('/publishAsync/')),
                'journey should not have been published'
            );
            return;
        });
    });

    describe('FixKeys ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should exit fixKeys because event is not supported intentionally', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys('testInstance/testBU', ['event']);
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // check which keys were fixed
            assert.equal(
                resultFixKeys['testInstance/testBU'],
                undefined,
                'expected to find no keys to be fixed'
            );

            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                0,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a event template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['event']);
            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'event',
                ['testExisting_event'],
                ['testSourceMarket']
            );
            // WHEN
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

            assert.equal(
                result.event ? Object.keys(result.event).length : 0,
                1,
                'only one event expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_event', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'template'),
                'returned template JSON of buildTemplate was not equal expected'
            );
            // THEN
            await handler.buildDefinition(
                'testInstance/testBU',
                'event',
                ['testExisting_event'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_event', 'event'),
                await testUtils.getExpectedJson('9999999', 'event', 'build'),
                'returned deployment JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                10,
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
                'event',
                'testExisting_event'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deleteByKey should not have thrown an error');
            assert.equal(isDeleted, true, 'deleteByKey should have returned true');
            return;
        });
    });
});
