import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import chaiFiles from 'chai-files';
import fs from 'fs-extra';
import { axiosInstance } from '../node_modules/sfmc-sdk/lib/util.js';
import cache from '../lib/util/cache.js';
import handler from '../lib/index.js';
import Deployer from '../lib/Deployer.js';
import Journey from '../lib/metadataTypes/Journey.js';
import TriggeredSend from '../lib/metadataTypes/TriggeredSend.js';
import { Util } from '../lib/util/util.js';

const journeyTestAccess =
    /** @type {{_preDeployTasks_activities(metadata: ReturnType<JSON['parse']>): Promise.<void>}} */ (
        /** @type {unknown} */ (Journey)
    );
const mobileIdAccess =
    /** @type {{_findMobileMessageIdInCache(id: string): string | undefined, _resolveMobileMessageId(id: string): Promise.<string>}} */ (
        /** @type {unknown} */ (Journey)
    );
const parseKeyInputAccess =
    /** @type {{_parseKeyInput(input: string): {key: string, objectId: string, version: string}}} */ (
        /** @type {unknown} */ (Journey)
    );
import * as testUtils from './utils.js';
chai.use(chaiFiles);

/**
 * asserts that the warnings of a successful publish/validate status were logged as gray info suggestions
 *
 * @param {string[]} infos captured info messages
 * @param {string[]} warns captured warn messages
 */
function assertSuggestionsLoggedAsGrayInfo(infos, warns) {
    assert.include(
        infos,
        ' ' + Util.getGrayMsg('   Suggestions from Salesforce:'),
        'suggestions header should be logged as gray info'
    );
    assert.include(
        infos,
        ' ' +
            Util.getGrayMsg(
                '     #1: The journey has a long wait (1 days), please consider reducing wait to under 4 minutes.'
            ),
        'suggestion text should be logged as gray info'
    );
    assert.include(
        infos,
        ' ' + Util.getGrayMsg('     Code: 121547'),
        'suggestion code should be logged as gray info'
    );
    assert.isFalse(
        warns.some(
            (message) =>
                message.includes('Warnings:') || message.includes('The journey has a long wait')
        ),
        'suggestions should not be logged as warn'
    );
}

/**
 * journey cache with two multi-step journeys whose latest version (5) differs from the versions passed in
 *
 * @param {string} status status of the latest version
 * @returns {import('../types/mcdev.d.js').MetadataTypeMapObj} journey cache
 */
function getJourneyCache(status) {
    return {
        type: 'journey',
        metadata: {
            keyA: {
                id: 'id-A',
                key: 'keyA',
                name: 'Journey A',
                version: 5,
                status,
                definitionType: 'Multistep',
            },
            keyB: {
                id: 'id-B',
                key: 'keyB',
                name: 'Journey B',
                version: 5,
                status,
                definitionType: 'Multistep',
            },
        },
    };
}

/**
 * @param {string} key journey key
 * @returns {string} path of the journey in the deploy folder
 */
const getDeployPath = (key) => `deploy/testInstance/testBU/journey/${key}.journey-meta.json`;
const journeyListPath = 'test/resources/9999999/interaction/v1/interactions/get-response.json';

/**
 * changes the deploy file of the published transactional journey testExisting_temail
 *
 * @param {function(ReturnType<JSON['parse']>): void} edit changes the parsed journey
 * @param {string} [key] key of the deploy file if it was renamed
 * @returns {Promise.<void>} -
 */
async function editTemailDeployFile(edit, key = 'testExisting_temail') {
    const path = getDeployPath(key);
    const journey = await fs.readJson(path);
    edit(journey);
    await fs.writeJson(path, journey);
}

/**
 * gives a journey in the deploy folder another key
 *
 * @param {string} oldKey current key
 * @param {string} newKey new key
 * @param {string} [newFileName] file name if it differs from the new key
 * @returns {Promise.<void>} -
 */
async function renameJourneyDeployFile(oldKey, newKey, newFileName = newKey) {
    const journey = await fs.readJson(getDeployPath(oldKey));
    journey.key = newKey;
    await fs.writeJson(getDeployPath(newFileName), journey);
    await fs.remove(getDeployPath(oldKey));
}

/**
 * changes testExisting_temail as returned by the journey list (used for the cache)
 *
 * @param {function(ReturnType<JSON['parse']>): void} edit changes the parsed journey
 * @returns {Promise.<void>} -
 */
function editTemailOnBu(edit) {
    return editJourneyOnBu('testExisting_temail', edit);
}

/**
 * changes a journey as returned by the journey list (used for the cache)
 *
 * @param {string} key journey key
 * @param {function(ReturnType<JSON['parse']>): void} edit changes the parsed journey
 * @returns {Promise.<void>} -
 */
async function editJourneyOnBu(key, edit) {
    const list = await fs.readJson(journeyListPath);
    edit(list.items.find((item) => item.key === key));
    await fs.writeJson(journeyListPath, list);
}

/**
 * changes the transactionalEmail testExisting_temail as returned by the API
 *
 * @param {function(ReturnType<JSON['parse']>): void} edit changes the parsed transactionalEmail
 * @returns {Promise.<void>} -
 */
async function editTemailTransactionalEmailOnBu(edit) {
    const path =
        'test/resources/9999999/messaging/v1/email/definitions/testExisting_temail/get-response.json';
    const transactionalEmail = await fs.readJson(path);
    edit(transactionalEmail);
    await fs.writeJson(path, transactionalEmail);
}

/**
 * returns the calls that change the published transactional journey testExisting_temail or its transactionalEmail
 *
 * @returns {{pause: object[], resume: object[], patch: object[], put: object[]}} request bodies per call type
 */
function getTemailWriteCalls() {
    const history = testUtils.getAPIHistory();
    /**
     * @param {string} method http method
     * @param {string} url url without domain
     * @returns {object[]} parsed request bodies
     */
    const find = (method, url) =>
        (history[method] || [])
            .filter((item) => item.url === url)
            .map((item) => JSON.parse(item.data));
    return {
        pause: find('post', '/interaction/v1/interactions/transactional/pause'),
        resume: find('post', '/interaction/v1/interactions/transactional/resume'),
        patch: find('patch', '/messaging/v1/email/definitions/testExisting_temail'),
        put: find('put', '/interaction/v1/interactions/key:testExisting_temail'),
    };
}

/**
 * returns all calls that write to journeys or transactionalEmails
 *
 * @returns {{method: string, url: string, key: string}[]} calls with the key in the request body
 */
function getWriteCalls() {
    const history = testUtils.getAPIHistory();
    return ['post', 'put', 'patch', 'delete'].flatMap((method) =>
        (history[method] || [])
            .filter(
                (item) => item.url.startsWith('/interaction/') || item.url.startsWith('/messaging/')
            )
            .map((item) => ({
                method,
                url: item.url,
                key: item.data ? JSON.parse(item.data).key : undefined,
            }))
    );
}

/**
 * deploys a journey that exists under its key on the BU and asserts that --keySuffix is refused
 *
 * @param {string} key journey key
 * @returns {Promise.<void>} -
 */
async function assertKeySuffixRefused(key) {
    const { result: deploy, messages } = await testUtils.runCapturing(['info', 'error'], () =>
        handler.deploy('testInstance/testBU', ['journey'], [key])
    );
    assert.equal(process.exitCode, 1, 'refused key change should set a non-zero exit code');
    assert.lengthOf(
        messages.filter((msg) =>
            msg.includes(
                `type journey does not support --keySuffix for existing items: ${key} exists on the BU and its key cannot be changed`
            )
        ),
        1,
        'error should be logged once'
    );
    assert.isFalse(
        messages.some((msg) => msg.includes('Changing journey key')),
        'key change should not be announced'
    );
    assert.deepEqual(
        Object.keys(deploy['testInstance/testBU']?.journey || {}),
        [],
        'journey should not have been deployed'
    );
    assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
}

describe('type: journey', function () {
    // file-system heavy suite: keep it green on slow/loaded machines
    this.timeout(30_000);

    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Parse key input ================', () => {
        const id = '0175b971-71a3-4d8e-98ac-48121f3fbf4f';
        const cases = [
            {
                label: 'key',
                input: 'myKey',
                expected: { key: 'myKey', objectId: undefined, version: undefined },
            },
            {
                label: 'key/version',
                input: 'myKey/2',
                expected: { key: 'myKey', objectId: undefined, version: '2' },
            },
            {
                label: 'key/*',
                input: 'myKey/*',
                expected: { key: 'myKey', objectId: undefined, version: '*' },
            },
            {
                label: 'id:',
                input: `id:${id}`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
            {
                label: 'id:/version',
                input: `id:${id}/3`,
                expected: { key: undefined, objectId: id, version: '3' },
            },
            {
                label: '%23',
                input: `%23${id}`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
            {
                label: '%23/version',
                input: `%23${id}/3`,
                expected: { key: undefined, objectId: id, version: '3' },
            },
            {
                label: 'id:%23',
                input: `id:%23${id}`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
            {
                label: 'id:%23/version',
                input: `id:%23${id}/3`,
                expected: { key: undefined, objectId: id, version: '3' },
            },
            {
                label: 'key/ (empty version)',
                input: 'myKey/',
                expected: { key: 'myKey', objectId: undefined, version: undefined },
            },
            {
                label: 'id:/ (empty version)',
                input: `id:${id}/`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
            {
                label: '%23/ (empty version)',
                input: `%23${id}/`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
            {
                label: 'id:%23/ (empty version)',
                input: `id:%23${id}/`,
                expected: { key: undefined, objectId: id, version: undefined },
            },
        ];
        for (const { label, input, expected } of cases) {
            it(`Should parse ${label} input`, () => {
                assert.deepStrictEqual(parseKeyInputAccess._parseKeyInput(input), expected);
            });
        }
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a journey w/o keys', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['journey']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                6,
                'unexpected number of journeys'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Multistep', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-multistep'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_journey_updatecontact_sharedDE',
                    'journey'
                ),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-updatecontact-sharedDE'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve journeys with dataExtension type simultaneously (mcdev retrieve cred/bu -m journey dataExtension)', async () => {
            // WHEN - both types at once, no keys: unrelated DEs present alongside UPDATECONTACTDATA DEs
            await handler.retrieve('testInstance/testBU', ['journey', 'dataExtension']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                6,
                'unexpected number of journeys (includes local-DE and shared-DE UPDATECONTACTDATA journeys)'
            );
            // Verify UPDATECONTACTDATA activity with local DE is correctly resolved
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_updatecontact', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-updatecontact'),
                'returned JSON was not equal expected for journey with local DE updatecontact activity'
            );
            // Verify UPDATECONTACTDATA activity with shared DE is correctly resolved
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_journey_updatecontact_sharedDE',
                    'journey'
                ),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-updatecontact-sharedDE'),
                'returned JSON was not equal expected for journey with shared DE updatecontact activity'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                36,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve only published journeys', async () => {
            handler.setOptions({ onlyPublished: true });
            // WHEN
            await handler.retrieve('testInstance/testBU', ['journey']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                2,
                'unexpected number of journeys'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                27,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a Quicksend journey with key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Quicksend']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                21,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a Multistep journey with key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );

            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Multistep', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-multistep'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                21,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a journey with key/ (empty version) exactly like with the plain key', async () => {
            // WHEN
            const retrieved = await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep/']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.deepEqual(
                Object.keys(retrieved['testInstance/testBU'].journey),
                ['testExisting_journey_Multistep'],
                'the journey should be returned under its plain key'
            );
            const journeyGets = testUtils
                .getAPIHistory()
                .get.map((call) => call.url)
                .filter((url) => url.startsWith('/interaction/v1/interactions/key:'));
            assert.deepEqual(
                journeyGets,
                [
                    '/interaction/v1/interactions/key:testExisting_journey_Multistep?extras=activities',
                ],
                'no versionNumber should be sent for an empty version'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Multistep', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-multistep'),
                'returned JSON was not equal expected'
            );
            return;
        });

        it('Should retrieve a Multistep journey with key/version and store it under the plain key', async () => {
            // WHEN
            const retrieved = await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep/1']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.deepEqual(
                Object.keys(retrieved['testInstance/testBU'].journey),
                ['testExisting_journey_Multistep'],
                'the journey should be returned under its plain key'
            );
            const journeyGets = testUtils
                .getAPIHistory()
                .get.map((call) => call.url)
                .filter((url) => url.startsWith('/interaction/v1/interactions/key:'));
            assert.deepEqual(
                journeyGets,
                [
                    '/interaction/v1/interactions/key:testExisting_journey_Multistep?extras=activities&versionNumber=1',
                ],
                'the version should be sent as versionNumber, not as part of the key'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Multistep', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-multistep'),
                'returned JSON was not equal expected'
            );
            return;
        });

        for (const { field, triggeredSendReference } of [
            { field: 'ObjectID', triggeredSendReference: { id: 'missingId', key: 'missingKey' } },
            { field: 'CustomerKey', triggeredSendReference: { key: 'missingKey' } },
        ]) {
            it(`Should still save a journey if the nested triggeredSend of an EMAILV2 activity cannot be found by ${field}`, async () => {
                const fixturePath =
                    'test/resources/9999999/interaction/v1/interactions/key_testExisting_journey_Multistep/get-response.json';
                const fixture = await fs.readJson(fixturePath);
                const fixtureArguments = fixture.activities.find(
                    (activity) => activity.type === 'EMAILV2'
                ).configurationArguments;
                delete fixtureArguments.triggeredSendId;
                delete fixtureArguments.triggeredSendKey;
                delete fixtureArguments.triggeredSend.id;
                delete fixtureArguments.triggeredSend.key;
                Object.assign(fixtureArguments.triggeredSend, triggeredSendReference);
                await fs.writeJson(fixturePath, fixture);
                const { messages: warnings } = await testUtils.runCapturing('warn', () =>
                    handler.retrieve(
                        'testInstance/testBU',
                        ['journey'],
                        ['testExisting_journey_Multistep']
                    )
                );

                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                const triggeredSend = (
                    await testUtils.getActualJson('testExisting_journey_Multistep', 'journey')
                ).activities.find((activity) => activity.type === 'EMAILV2').configurationArguments
                    .triggeredSend;
                assert.deepInclude(triggeredSend, triggeredSendReference);
                assert.notProperty(triggeredSend, 'r__triggeredSend_key');
                const missingValue = triggeredSendReference.id ?? triggeredSendReference.key;
                assert.isDefined(
                    warnings.find(
                        (message) =>
                            message.includes('activity-key=EMAILV2-1') &&
                            message.includes(
                                `Dependent triggeredSend with ${field}='${missingValue}' was not found on your BU`
                            )
                    ),
                    'the missing triggeredSend should have been logged as a warning'
                );
            });
        }

        it('Should retrieve the testExisting_journey_Push journey resolving its mobilePush & mobilePushApp dependencies with key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Push']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );

            const actualJourney = await testUtils.getActualJson(
                'testExisting_journey_Push',
                'journey'
            );
            assert.deepEqual(
                actualJourney,
                await testUtils.getExpectedJson(
                    '9999999',
                    'journey',
                    'get-testExisting_journey_Push'
                ),
                'returned JSON was not equal expected'
            );
            // confirm the mobilePush & mobilePushApp dependencies resolved on the push activity
            const pushActivity = actualJourney.activities.find(
                (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
            );
            assert.equal(
                pushActivity.configurationArguments.r__mobilePush_key,
                'MTk6MTE0OjA',
                'mobilePush dependency should have resolved to r__mobilePush_key'
            );
            assert.equal(
                pushActivity.configurationArguments.r__mobilePushApp_key,
                'd4f2c26f-2104-40f8-873e-c33bc579e744',
                'mobilePushApp dependency should have resolved to the id of the app in r__mobilePushApp_key'
            );
            // cross-BU coverage: retrieve must write BOTH the id-based _key AND the portable _name
            // ref for every resolved mobile dependency
            assert.equal(
                pushActivity.configurationArguments.r__mobilePush_name,
                'testExisting_mobilePush_asset_DEV',
                'mobilePush dependency should ALSO carry the portable r__mobilePush_name'
            );
            assert.equal(
                pushActivity.configurationArguments.r__mobilePushApp_name,
                'Test Push App Two',
                'mobilePushApp dependency should ALSO carry the portable r__mobilePushApp_name'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                21,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve an SMSSYNC journey and persist portable mobileMessage refs', async () => {
            await handler.retrieve('testInstance/testBU', ['journey'], ['smsParityJourney']);

            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            const actualJourney = await testUtils.getActualJson('smsParityJourney', 'journey');
            assert.deepEqual(
                actualJourney,
                await testUtils.getExpectedJson('9999999', 'journey', 'get-sms-parity'),
                'fixture-backed retrieve should persist the transformed Journey'
            );
            const smsArguments = actualJourney.activities.find(
                (activity) => activity.type === 'SMSSYNC'
            ).configurationArguments;
            assert.equal(smsArguments.r__mobileMessage_key, 'NTIzOjc4OjA');
            assert.equal(smsArguments.r__mobileMessage_name, 'testExisting_mobileMessage');
            assert.notProperty(smsArguments, 'messageId');
        });

        it('Should retrieve a published SMSSYNC journey whose messageId uses entity code 625 without a not-found warning', async () => {
            const fixturePath =
                'test/resources/9999999/interaction/v1/interactions/key_smsParityJourney/get-response.json';
            const fixture = await fs.readJson(fixturePath);
            // NTIzOjYyNTow = 523:625:0 while the mobileMessage API returns NTIzOjc4OjA = 523:78:0
            for (const activity of fixture.activities) {
                if (activity.type === 'SMSSYNC') {
                    activity.configurationArguments.messageId = 'NTIzOjYyNTow';
                }
            }
            await fs.writeJson(fixturePath, fixture);
            const warnings = [];
            const originalWarn = Util.logger.warn;
            /**
             * Captures retrieve warnings while preserving logger behavior.
             *
             * @param {unknown} message logger message
             * @returns {import('winston').Logger} logger instance
             */
            Util.logger.warn = function (message) {
                warnings.push(String(message));
                return originalWarn.call(this, message);
            };
            try {
                await handler.retrieve('testInstance/testBU', ['journey'], ['smsParityJourney']);
            } finally {
                Util.logger.warn = originalWarn;
            }
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.isUndefined(
                warnings.find((message) => message.includes('was not found on your BU')),
                'the 625-form id must resolve to the cached mobileMessage'
            );
            const smsArguments = (
                await testUtils.getActualJson('smsParityJourney', 'journey')
            ).activities.find((activity) => activity.type === 'SMSSYNC').configurationArguments;
            assert.equal(
                smsArguments.r__mobileMessage_key,
                'NTIzOjYyNTow',
                'the key stays as the journey stores it'
            );
            assert.equal(smsArguments.r__mobileMessage_name, 'testExisting_mobileMessage');
        });

        it('Should match a published journey messageId (entity code 625) to the cached mobileMessage (entity code 78) by its numeric prefix', async () => {
            const journeyAccess = mobileIdAccess;
            cache.initCache({ mid: 9999999, eid: 1111111 });
            // NDQ6NjI1OjA = 44:625:0 (as stored by a published journey), NDQ6Nzg6MA = 44:78:0 (as returned by the mobileMessage API)
            cache.setMetadata('mobileMessage', {
                NDQ6Nzg6MA: { id: 'NDQ6Nzg6MA', name: 'Journey SMS', sendMethod: 'INTERACTION' },
                NDU6Nzg6MA: { id: 'NDU6Nzg6MA', name: 'Journey SMS', sendMethod: 'INTERACTION' },
            });
            assert.equal(
                journeyAccess._findMobileMessageIdInCache('NDQ6NjI1OjA'),
                'NDQ6Nzg6MA',
                'entity code must be ignored'
            );
            assert.equal(
                await journeyAccess._resolveMobileMessageId('NDU6NjI1OjA'),
                'NDU6Nzg6MA',
                'resolution must not need an API call when the cache knows the item'
            );
            assert.equal(
                journeyAccess._findMobileMessageIdInCache('NDQ6Nzg6MA'),
                'NDQ6Nzg6MA',
                'exact id must still match'
            );
            assert.isUndefined(
                journeyAccess._findMobileMessageIdInCache('NDY6NjI1OjA'),
                'unknown number must not match'
            );
        });

        it('Should strip the redundant mobilePushApp fields on retrieve and restore them on deploy', async () => {
            const stripAccess = /** @type {{_stripMobilePushAppFromStore(a: object): void}} */ (
                /** @type {unknown} */ (Journey)
            );
            const activity = {
                metaData: {
                    store: {
                        messageConfiguration: {
                            payload: { application: { id: 'appGuid', name: 'App' } },
                            application: {
                                id: 'appGuid',
                                name: 'App',
                                value: 'App',
                                title: 'App',
                                disabled: false,
                                expired: false,
                            },
                        },
                    },
                },
            };
            stripAccess._stripMobilePushAppFromStore(activity);
            assert.deepEqual(/** @type {object} */ (activity.metaData.store.messageConfiguration), {
                application: { disabled: false, expired: false },
            });

            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', {});
            cache.setMetadata('mobilePushApp', {
                appKey: { id: 'targetGuid', key: 'appKey', name: 'Target App' },
            });
            cache.setMetadata('mobileCode', {
                123: { id: 'codeId', code: '123', countryCode: 'NL' },
            });
            const smsActivity = {
                key: 'SMSSYNC-1',
                type: 'SMSSYNC',
                configurationArguments: { r__mobileCode_key: '123' },
            };
            const pushActivity = {
                key: 'PUSH-1',
                type: 'PUSHNOTIFICATIONACTIVITY',
                ...activity,
                configurationArguments: {
                    r__mobilePushApp_key: 'appKey',
                    r__mobilePushApp_name: 'Target App',
                },
            };
            await journeyTestAccess._preDeployTasks_activities({
                key: 'newJourney',
                activities: [smsActivity, pushActivity],
            });
            assert.deepEqual(
                /** @type {ReturnType<JSON['parse']>} */ (smsActivity).metaData.store
                    .messageConfiguration.selectedCode,
                { countryCode: 'NL', id: 'codeId', code: '123' }
            );
            assert.deepEqual(pushActivity.metaData.store.messageConfiguration, {
                payload: { application: { id: 'targetGuid', name: 'Target App' } },
                application: {
                    id: 'targetGuid',
                    name: 'Target App',
                    value: 'Target App',
                    title: 'Target App',
                    disabled: false,
                    expired: false,
                },
            });
        });

        it('Should still resolve a mobilePushApp referenced by its legacy key (written before key==id) on deploy', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', {});
            cache.setMetadata('mobilePushApp', {
                'd4f2c26f-2104-40f8-873e-c33bc579e744': {
                    id: 'd4f2c26f-2104-40f8-873e-c33bc579e744',
                    key: 'YjhMeTFBUWgtRUNIUHNNN3hYbm5SQToxMTc6MA',
                    name: 'Test Push App Two',
                },
            });
            const configurationArguments = {
                r__mobilePushApp_key: 'YjhMeTFBUWgtRUNIUHNNN3hYbm5SQToxMTc6MA',
            };
            await journeyTestAccess._preDeployTasks_activities({
                key: 'newJourney',
                activities: [
                    { key: 'PUSH-1', type: 'PUSHNOTIFICATIONACTIVITY', configurationArguments },
                ],
            });
            assert.deepEqual(
                /** @type {ReturnType<JSON['parse']>} */ (configurationArguments).application,
                { id: 'd4f2c26f-2104-40f8-873e-c33bc579e744', name: 'Test Push App Two' },
                'the legacy key should have been resolved to the mobilePushApp with that id'
            );
        });

        it('Should ignore journey-owned copies when resolving mobile references by name', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', { existingJourney: { key: 'existingJourney' } });
            cache.setMetadata('mobileMessage', {
                original: { id: 'original', name: 'Shared Name' },
                copy: { id: 'copy', name: 'Shared Name', sendMethod: 'INTERACTION' },
            });
            const configurationArguments = {
                r__mobileMessage_key: 'otherBuKey',
                r__mobileMessage_name: 'Shared Name',
            };
            await journeyTestAccess._preDeployTasks_activities({
                key: 'existingJourney',
                activities: [{ key: 'SMSSYNC-1', type: 'SMSSYNC', configurationArguments }],
            });
            assert.equal(
                /** @type {ReturnType<JSON['parse']>} */ (configurationArguments).messageId,
                'original'
            );
        });

        it('Should not guess a mobileMessage when the numeric prefix is ambiguous', () => {
            const journeyAccess = mobileIdAccess;
            cache.initCache({ mid: 9999999, eid: 1111111 });
            // NDQ6Nzg6MA = 44:78:0 and NDQ6NjI1OjA = 44:625:0 are both cached
            cache.setMetadata('mobileMessage', {
                NDQ6Nzg6MA: { id: 'NDQ6Nzg6MA', name: 'A' },
                NDQ6NjI1OjA: { id: 'NDQ6NjI1OjA', name: 'B' },
            });
            assert.isUndefined(journeyAccess._findMobileMessageIdInCache('NDQ6NzAwOjA'));
        });

        it('Should retrieve a journey containing an UPDATECONTACTDATA activity with key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_updatecontact']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );

            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_updatecontact', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-updatecontact'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                22,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a journey containing an UPDATECONTACTDATA activity referencing a shared DE with key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_updatecontact_sharedDE']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );

            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_journey_updatecontact_sharedDE',
                    'journey'
                ),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-updatecontact-sharedDE'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                22,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a Transactional Email journey with key', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['journey'], ['testExisting_temail']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );

            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                25,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should take the email of a Transactional Email journey from its transactionalEmail', async () => {
            // GIVEN the email of the transactionalEmail was changed after the journey was published
            await editTemailTransactionalEmailOnBu((transactionalEmail) => {
                transactionalEmail.content.customerKey = 'testExisting_asset_templatebasedemail';
            });
            // WHEN
            const { messages } = await testUtils.runCapturing('info', () =>
                handler.retrieve('testInstance/testBU', ['journey'], ['testExisting_temail'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            const expected = await testUtils.getExpectedJson(
                '9999999',
                'journey',
                'get-transactionalEmail'
            );
            Object.assign(expected.activities[0].configurationArguments.triggeredSend, {
                r__asset_key: 'testExisting_asset_templatebasedemail',
                r__asset_name_readOnly: ' testExisting_asset_templatebasedemail',
            });
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                expected,
                'email should have been taken from the transactionalEmail, everything else unchanged'
            );
            assert.include(
                messages,
                ' - journey testExisting_temail (testExisting_temail): using email testExisting_asset_templatebasedemail of transactionalEmail testExisting_temail instead of testExisting_asset_message stored in the journey',
                'the changed email should be logged'
            );
            return;
        });

        it('Should keep the email of a Transactional Email journey with a warning if its transactionalEmail has no email', async () => {
            // GIVEN the transactionalEmail has no content
            await editTemailTransactionalEmailOnBu((transactionalEmail) => {
                delete transactionalEmail.content;
            });
            // WHEN
            const { messages } = await testUtils.runCapturing('warn', () =>
                handler.retrieve('testInstance/testBU', ['journey'], ['testExisting_temail'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                'email stored in the journey should have been kept'
            );
            assert.include(
                messages,
                ' - journey testExisting_temail (testExisting_temail): transactionalEmail testExisting_temail has no email. Keeping the email stored in the journey.',
                'missing email should be warned about'
            );
            return;
        });

        it('Should retrieve a journey with id', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['id:3c3f4112-9b43-43ca-8a89-aa0375b2c1a2']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                21,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a journey with name', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['name:testExisting_journey_Quicksend']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only 1 journeys expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                22,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should NOT change the key during update with --changeKeyValue and instead fail due to missing support', async () => {
            // WHEN
            handler.setOptions({ changeKeyValue: 'updatedKey' });
            await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Quicksend']
            );
            // THEN
            assert.equal(
                process.exitCode,
                1,
                'deploy should have thrown an error due to lack of support'
            );
            return;
        });

        for (const { title, key, status } of [
            { title: 'Quicksend Draft', key: 'testExisting_journey_Quicksend' },
            { title: 'Multistep Draft', key: 'testExisting_journey_Multistep' },
            {
                title: 'Multistep Published',
                key: 'testExisting_journey_Multistep',
                status: 'Published',
            },
            { title: 'Transactional Draft', key: 'testExisting_temail_notPublished' },
        ]) {
            it(`Should skip an existing journey (${title}) with an error and send nothing with --keySuffix`, async () => {
                if (status) {
                    await editJourneyOnBu(key, (journey) => {
                        journey.status = status;
                    });
                }
                handler.setOptions({ keySuffix: '_DEV' });
                await assertKeySuffixRefused(key);
                return;
            });
        }

        it('Should create a new transactional journey with --keySuffix', async () => {
            handler.setOptions({ keySuffix: '_DEV' });
            // WHEN
            await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testNew_temail_notPublished']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(
                getWriteCalls().map(({ method, url, key }) => ({ method, url, key })),
                [
                    {
                        method: 'post',
                        url: '/interaction/v1/interactions/',
                        key: 'testNew_temail_notPublished_DEV',
                    },
                ],
                'journey should have been created with the suffix'
            );
            return;
        });

        for (const fileKey of ['testExisting_journey', 'testExisting_journey_Multistep']) {
            it(`Should update a Draft journey that has the key with --keySuffix on the BU if the key in the file is ${fileKey}`, async () => {
                if (fileKey !== 'testExisting_journey_Multistep') {
                    await renameJourneyDeployFile('testExisting_journey_Multistep', fileKey);
                }
                handler.setOptions({ keySuffix: '_Multistep' });
                // WHEN
                await handler.deploy('testInstance/testBU', ['journey'], [fileKey]);
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                assert.deepEqual(
                    getWriteCalls().map(({ method, url, key }) => ({ method, url, key })),
                    [
                        {
                            method: 'put',
                            url: '/interaction/v1/interactions/key:testExisting_journey_Multistep',
                            key: 'testExisting_journey_Multistep',
                        },
                    ],
                    'journey should have been updated'
                );
                return;
            });
        }

        describe('published or paused transactional journey ================', () => {
            const definitionId = { definitionId: 'dsfdsafdsa-922c-4568-85a5-e5cc77efc3be' };

            it('Should skip an unchanged published transactional journey with an info message if neither --refresh nor --publish is set', async () => {
                // WHEN
                const { result: deploy, messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'unchanged journey should not have thrown an error'
                );
                assert.deepEqual(
                    Object.keys(deploy['testInstance/testBU']?.journey || {}),
                    [],
                    'journey should not have been deployed'
                );
                assert.include(
                    messages,
                    ' ☇ skipping journey testExisting_temail: no changes to the journey or its transactionalEmail'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            it('Should only warn about name, description and folder changes of a published transactional journey if neither --refresh nor --publish is set', async () => {
                // GIVEN only the name was changed
                await editTemailDeployFile((journey) => {
                    journey.name = 'new name';
                });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'skipped name change should not have thrown an error'
                );
                assert.include(
                    messages,
                    ' ☇ skipping journey testExisting_temail: no changes to its transactionalEmail'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            it('Should skip a published transactional journey with an error if its transactionalEmail changes and neither --refresh nor --publish is set', async () => {
                // GIVEN the email of the journey was changed
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                        'testExisting_asset_templatebasedemail';
                });
                // WHEN
                const { result: deploy, messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    1,
                    'skipped journey should set a non-zero exit code'
                );
                assert.deepEqual(
                    Object.keys(deploy['testInstance/testBU']?.journey || {}),
                    [],
                    'journey should not have been deployed'
                );
                assert.isTrue(
                    messages.some(
                        (msg) =>
                            msg.includes('Not updating Published transactional journey') &&
                            msg.includes('--refresh or --publish')
                    ),
                    'error should name --refresh and --publish'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            it('Should update the transactionalEmail of a published transactional journey with --refresh: pause, PATCH, resume', async () => {
                // GIVEN the email of the journey was changed
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                        'testExisting_asset_templatebasedemail';
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    {
                        pause: [definitionId],
                        resume: [definitionId],
                        patch: [
                            {
                                content: { customerKey: 'testExisting_asset_templatebasedemail' },
                            },
                        ],
                        put: [],
                    },
                    'only the transactionalEmail should have been changed, between pause and resume'
                );
                const pausedAt = messages.findIndex((msg) =>
                    msg.includes('paused journey testExisting_temail')
                );
                const updatedAt = messages.indexOf(
                    ' - updated transactionalEmail testExisting_temail of journey testExisting_temail'
                );
                const resumedAt = messages.findIndex((msg) =>
                    msg.includes('resumed journey testExisting_temail')
                );
                assert.isTrue(
                    pausedAt !== -1 && pausedAt < updatedAt && updatedAt < resumedAt,
                    'transactionalEmail should have been updated between pause and resume'
                );
                assert.isTrue(
                    messages.some((msg) =>
                        msg.includes(
                            'content.customerKey "testExisting_asset_message" → "testExisting_asset_templatebasedemail"'
                        )
                    ),
                    'changed field should be logged'
                );
                // journey and transactionalEmail were re-retrieved
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_temail', 'journey'),
                    await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                    'journey should have been re-retrieved'
                );
                assert.deepEqual(
                    await testUtils.getActualJson('testExisting_temail', 'transactionalEmail'),
                    await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'get'),
                    'transactionalEmail should have been re-retrieved'
                );
                return;
            });

            it('Should update the transactionalEmail of a paused transactional journey with --publish and leave the journey paused', async () => {
                // GIVEN the journey is paused and its email was changed
                await editTemailOnBu((journey) => {
                    journey.status = 'Paused';
                });
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                        'testExisting_asset_templatebasedemail';
                });
                handler.setOptions({ skipStatusCheck: true, publish: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --publish should not have thrown an error'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    {
                        pause: [],
                        resume: [],
                        patch: [
                            {
                                content: { customerKey: 'testExisting_asset_templatebasedemail' },
                            },
                        ],
                        put: [],
                    },
                    'only the transactionalEmail should have been changed'
                );
                assert.isNull(
                    testUtils.getRestCallout(
                        'post',
                        '/interaction/v1/interactions/transactional/create',
                        false,
                        true
                    ),
                    'journey should not have been published'
                );
                assert.include(
                    messages,
                    ' - journey testExisting_temail stays paused as it was before this deploy'
                );
                return;
            });

            it('Should send subscriptions as a whole when one of its fields changed', async () => {
                // GIVEN subscribers are no longer added automatically
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.autoAddSubscribers = false;
                });
                handler.setOptions({ refresh: true });
                // WHEN
                await handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail']);
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.deepEqual(
                    getTemailWriteCalls().patch,
                    [
                        {
                            subscriptions: {
                                list: 'All Subscribers - 277',
                                dataExtension: 'testExisting_dataExtension',
                                autoAddSubscriber: false,
                                updateSubscriber: true,
                            },
                        },
                    ],
                    'unexpected PATCH payload'
                );
                return;
            });

            it('Should remove the data extension from the transactionalEmail with --refresh if the journey no longer has one', async () => {
                // GIVEN the data extension was removed from the journey
                await editTemailDeployFile((journey) => {
                    delete journey.activities[0].metaData.highThroughput.r__dataExtension_key;
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    {
                        pause: [definitionId],
                        resume: [definitionId],
                        patch: [
                            {
                                subscriptions: {
                                    list: 'All Subscribers - 277',
                                    dataExtension: '',
                                    autoAddSubscriber: true,
                                    updateSubscriber: true,
                                },
                            },
                        ],
                        put: [],
                    },
                    'data extension should have been sent as an empty string, which removes it'
                );
                assert.isTrue(
                    messages.some((msg) =>
                        msg.includes(
                            'subscriptions.dataExtension "testExisting_dataExtension" → ""'
                        )
                    ),
                    'removal should be logged'
                );
                return;
            });

            it('Should also remove the data extension if the journey has no highThroughput object', async () => {
                // GIVEN the object that holds the data extension was removed from the journey
                await editTemailDeployFile((journey) => {
                    delete journey.activities[0].metaData.highThroughput;
                });
                handler.setOptions({ refresh: true });
                // WHEN
                await handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail']);
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.equal(
                    getTemailWriteCalls().patch[0]?.subscriptions?.dataExtension,
                    '',
                    'data extension should have been removed'
                );
                return;
            });

            it('Should skip a published transactional journey with an error if its data extension was removed and neither --refresh nor --publish is set', async () => {
                // GIVEN the data extension was removed from the journey
                await editTemailDeployFile((journey) => {
                    delete journey.activities[0].metaData.highThroughput.r__dataExtension_key;
                });
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    1,
                    'skipped journey should set a non-zero exit code'
                );
                assert.isTrue(
                    messages.some((msg) =>
                        msg.includes(
                            'Not updating Published transactional journey: the update changes its live transactionalEmail.'
                        )
                    ),
                    'removal should count as a change of the transactionalEmail'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            for (const refresh of [false, true]) {
                it(`Should report no changes if neither the journey nor its transactionalEmail has a data extension${refresh ? ' with --refresh' : ''}`, async () => {
                    // GIVEN no data extension on either side
                    await editTemailDeployFile((journey) => {
                        delete journey.activities[0].metaData.highThroughput.r__dataExtension_key;
                    });
                    await editTemailTransactionalEmailOnBu((transactionalEmail) => {
                        delete transactionalEmail.subscriptions.dataExtension;
                    });
                    handler.setOptions({ refresh });
                    // WHEN
                    const { messages } = await testUtils.runCapturing(['info', 'warn'], () =>
                        handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                    );
                    // THEN
                    assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                    assert.include(
                        messages,
                        refresh
                            ? ' - journey testExisting_temail: no changes for its transactionalEmail testExisting_temail'
                            : ' ☇ skipping journey testExisting_temail: no changes to the journey or its transactionalEmail'
                    );
                    assert.deepEqual(
                        getTemailWriteCalls(),
                        { pause: [], resume: [], patch: [], put: [] },
                        'nothing should have been changed'
                    );
                    return;
                });
            }

            it('Should keep the data extension if the journey holds an id that retrieve could not resolve', async () => {
                // GIVEN retrieve left the id of the data extension in the journey
                await editTemailDeployFile((journey) => {
                    delete journey.activities[0].metaData.highThroughput.r__dataExtension_key;
                    journey.activities[0].metaData.highThroughput.dataExtensionId = 'unknown-id';
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.include(
                    messages,
                    ' - journey testExisting_temail: no changes for its transactionalEmail testExisting_temail'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            it('Should keep a data extension with a warning that is not found on the BU', async () => {
                // GIVEN the transactionalEmail uses a data extension that retrieve could not have written into the journey
                await editTemailDeployFile((journey) => {
                    delete journey.activities[0].metaData.highThroughput.r__dataExtension_key;
                });
                await editTemailTransactionalEmailOnBu((transactionalEmail) => {
                    transactionalEmail.subscriptions.dataExtension = 'unknownDataExtension';
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('warn', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(process.exitCode, 0, 'warning should not fail the deploy');
                assert.include(
                    messages,
                    ' - journey testExisting_temail: data extension unknownDataExtension of its transactionalEmail testExisting_temail was not found on the BU. Keeping it; remove it in Journey Builder instead.'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            it('Should show the reason of SFMC if the journey cannot be resumed after the update', async () => {
                // GIVEN the email of the journey was changed and SFMC refuses to resume the journey
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                        'testExisting_asset_templatebasedemail';
                });
                handler.setOptions({ refresh: true });
                const errorBody = {
                    errors: [
                        {
                            errorCode: '121501',
                            developerMessage:
                                'MCMS_UTM_Validation_email_does_not_pass_validation: Content.customerKey: testExisting_temail contains validation errors.  Unable to activate definition.',
                            additionalInfo: {},
                        },
                    ],
                };
                testUtils.mockRESTError(
                    '/interaction/v1/interactions/transactional/resume',
                    400,
                    errorBody,
                    'post'
                );
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.include(
                    messages,
                    ' - Resuming journey testExisting_temail / testExisting_temail failed: Request failed with status code 400: MCMS_UTM_Validation_email_does_not_pass_validation: Content.customerKey: testExisting_temail contains validation errors.  Unable to activate definition. (Code 121501)'
                );
                assert.include(
                    messages,
                    ` - journey testExisting_temail stays paused. Run 'mcdev resume testInstance/testBU -m journey:"testExisting_temail"'.`
                );
                return;
            });

            it('Should not change anything if the transactionalEmail already matches the journey', async () => {
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                assert.include(
                    messages,
                    ' - journey testExisting_temail: no changes for its transactionalEmail testExisting_temail'
                );
                return;
            });

            it('Should warn and skip changes of name, description and folder', async () => {
                // GIVEN name and description were changed and the journey is in another folder on the BU
                await editTemailDeployFile((journey) => {
                    journey.name = 'new name';
                    journey.description = 'new description';
                });
                await editTemailOnBu((journey) => {
                    journey.categoryId = 1;
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('warn', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(process.exitCode, 0, 'warnings should not fail the deploy');
                assert.include(
                    messages,
                    ' - journey testExisting_temail: name and description of a Published transactional journey cannot be changed. Skipping that change.'
                );
                assert.include(
                    messages,
                    ' - journey testExisting_temail: folder of a Published transactional journey is not changed by deploy. Skipping that change; move it in Journey Builder instead.'
                );
                assert.deepEqual(
                    getTemailWriteCalls(),
                    { pause: [], resume: [], patch: [], put: [] },
                    'nothing should have been changed'
                );
                return;
            });

            for (const { title, edit, expected } of [
                {
                    title: 'the transactionalEmail key',
                    edit: (journey) => {
                        journey.activities[0].configurationArguments.r__transactionalEmail_key =
                            'otherKey';
                    },
                    expected:
                        'Cannot change the transactionalEmail key (event definition key) of a Published transactional journey from testExisting_temail to otherKey.',
                },
                {
                    title: 'the channel',
                    edit: (journey) => {
                        journey.channel = 'sms';
                    },
                    expected:
                        'Cannot change the channel of a Published transactional journey from email to sms.',
                },
            ]) {
                it(`Should refuse to change ${title} and explain how to recreate the journey`, async () => {
                    await editTemailDeployFile(edit);
                    handler.setOptions({ refresh: true });
                    // WHEN
                    const { messages } = await testUtils.runCapturing('error', () =>
                        handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                    );
                    // THEN
                    assert.equal(process.exitCode, 1, 'refused change should fail the deploy');
                    assert.isTrue(
                        messages.some(
                            (msg) =>
                                msg.includes(expected) &&
                                msg.includes(
                                    `Run 'mcdev delete testInstance/testBU -m transactionalEmail:"testExisting_temail"' to delete the journey and its transactionalEmail, then 'mcdev deploy testInstance/testBU -m journey:"testExisting_temail" --publish' to create both again.`
                                )
                        ),
                        'refusal should explain how to recreate the journey'
                    );
                    assert.deepEqual(
                        getTemailWriteCalls(),
                        { pause: [], resume: [], patch: [], put: [] },
                        'nothing should have been changed'
                    );
                    return;
                });
            }

            for (const status of ['Published', 'Paused']) {
                for (const { title, options } of [
                    {
                        title: '--changeKeyValue and --refresh',
                        options: { changeKeyValue: 'updatedKey', refresh: true },
                    },
                    {
                        title: '--changeKeyField and --refresh',
                        options: { changeKeyField: 'name', refresh: true },
                    },
                    {
                        title: '--changeKeyValue and --publish',
                        options: {
                            changeKeyValue: 'updatedKey',
                            publish: true,
                            skipStatusCheck: true,
                        },
                    },
                    {
                        title: '--changeKeyValue only',
                        options: { changeKeyValue: 'updatedKey' },
                    },
                    { title: '--changeKeyField only', options: { changeKeyField: 'name' } },
                    {
                        title: '--changeKeyValue set to the current key',
                        options: { changeKeyValue: 'testExisting_temail', refresh: true },
                    },
                    {
                        title: '--changeKeyField set to a field without value',
                        options: { changeKeyField: 'doesNotExist', refresh: true },
                    },
                ]) {
                    it(`Should skip a ${status} transactional journey with an error and send nothing with ${title}`, async () => {
                        // GIVEN the transactionalEmail would be changed by --refresh / --publish
                        await editTemailOnBu((journey) => {
                            journey.status = status;
                        });
                        if (options.refresh || options.publish) {
                            await editTemailDeployFile((journey) => {
                                journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                                    'testExisting_asset_templatebasedemail';
                            });
                        }
                        handler.setOptions(options);
                        // WHEN
                        const { result: deploy, messages } = await testUtils.runCapturing(
                            'error',
                            () =>
                                handler.deploy(
                                    'testInstance/testBU',
                                    ['journey'],
                                    ['testExisting_temail']
                                )
                        );
                        // THEN
                        assert.equal(
                            process.exitCode,
                            1,
                            'refused key change should set a non-zero exit code'
                        );
                        assert.deepEqual(
                            messages.filter((msg) => msg.includes('--changeKeyField')),
                            [
                                ' - type journey does not support --changeKeyField and --changeKeyValue. Skipping change.',
                            ],
                            'same error as for other existing journeys should be logged once'
                        );
                        assert.deepEqual(
                            Object.keys(deploy['testInstance/testBU']?.journey || {}),
                            [],
                            'journey should not have been deployed'
                        );
                        assert.deepEqual(
                            getTemailWriteCalls(),
                            { pause: [], resume: [], patch: [], put: [] },
                            'nothing should have been changed'
                        );
                        return;
                    });
                }
            }

            for (const status of ['Published', 'Paused']) {
                it(`Should not update a ${status} transactional journey that has the key with --keySuffix on the BU`, async () => {
                    // GIVEN the deploy file has the key without suffix and the email was changed
                    await renameJourneyDeployFile('testExisting_temail', 'testExisting');
                    await editTemailDeployFile((journey) => {
                        journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                            'testExisting_asset_templatebasedemail';
                    }, 'testExisting');
                    await editTemailOnBu((journey) => {
                        journey.status = status;
                    });
                    handler.setOptions({ keySuffix: '_temail' });
                    // WHEN
                    const { result: deploy, messages } = await testUtils.runCapturing('error', () =>
                        handler.deploy('testInstance/testBU', ['journey'], ['testExisting'])
                    );
                    // THEN
                    assert.equal(
                        process.exitCode,
                        1,
                        'skipped journey should set a non-zero exit code'
                    );
                    assert.isTrue(
                        messages.some((msg) =>
                            msg.includes(
                                `Not updating ${status} transactional journey: the update changes its live transactionalEmail. Run deploy with --refresh or --publish to update it.`
                            )
                        ),
                        'same error as for a live journey with the key from the file should be logged'
                    );
                    assert.deepEqual(
                        Object.keys(deploy['testInstance/testBU']?.journey || {}),
                        [],
                        'journey should not have been deployed'
                    );
                    assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
                    return;
                });

                for (const option of ['refresh', 'publish']) {
                    it(`Should only update the transactionalEmail of a ${status} transactional journey that has the key with --keySuffix on the BU with --${option}`, async () => {
                        // GIVEN the deploy file has the key without suffix and the email was changed
                        await renameJourneyDeployFile('testExisting_temail', 'testExisting');
                        await editTemailDeployFile((journey) => {
                            journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                                'testExisting_asset_templatebasedemail';
                        }, 'testExisting');
                        await editTemailOnBu((journey) => {
                            journey.status = status;
                        });
                        // surrounding spaces are ignored
                        handler.setOptions({
                            keySuffix: ' _temail ',
                            [option]: true,
                            skipStatusCheck: true,
                        });
                        // WHEN
                        await handler.deploy('testInstance/testBU', ['journey'], ['testExisting']);
                        // THEN
                        assert.equal(
                            process.exitCode,
                            0,
                            `deploy --keySuffix --${option} should not have thrown an error`
                        );
                        assert.deepEqual(
                            getTemailWriteCalls(),
                            {
                                pause: status === 'Published' ? [definitionId] : [],
                                resume: status === 'Published' ? [definitionId] : [],
                                patch: [
                                    {
                                        content: {
                                            customerKey: 'testExisting_asset_templatebasedemail',
                                        },
                                    },
                                ],
                                put: [],
                            },
                            'only the transactionalEmail should have been changed'
                        );
                        assert.equal(
                            getWriteCalls().length,
                            status === 'Published' ? 3 : 1,
                            'no other write request expected'
                        );
                        assert.deepEqual(
                            await testUtils.getActualJson('testExisting_temail', 'journey'),
                            await testUtils.getExpectedJson(
                                '9999999',
                                'journey',
                                'get-transactionalEmail'
                            ),
                            'journey should have been re-retrieved under its key on the BU'
                        );
                        return;
                    });
                }

                for (const { title, options } of [
                    { title: '--keySuffix and --refresh', options: { refresh: true } },
                    {
                        title: '--keySuffix and --publish',
                        options: { publish: true, skipStatusCheck: true },
                    },
                    { title: '--keySuffix only', options: {} },
                ]) {
                    it(`Should skip a ${status} transactional journey that has the key from the file with an error and send nothing with ${title}`, async () => {
                        // GIVEN the transactionalEmail would be changed by --refresh / --publish
                        await editTemailOnBu((journey) => {
                            journey.status = status;
                        });
                        await editTemailDeployFile((journey) => {
                            journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                                'testExisting_asset_templatebasedemail';
                        });
                        handler.setOptions({ keySuffix: '_DEV', ...options });
                        // WHEN / THEN
                        await assertKeySuffixRefused('testExisting_temail');
                        return;
                    });
                }
            }

            it('Should name the key on the BU for deletion and the key from the file for deployment when a change is refused with --keySuffix', async () => {
                await renameJourneyDeployFile('testExisting_temail', 'testExisting');
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.r__transactionalEmail_key =
                        'otherKey';
                }, 'testExisting');
                handler.setOptions({ keySuffix: '_temail', refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting'])
                );
                // THEN
                assert.equal(process.exitCode, 1, 'refused change should fail the deploy');
                assert.isTrue(
                    messages.some((msg) =>
                        msg.includes(
                            `Run 'mcdev delete testInstance/testBU -m transactionalEmail:"testExisting_temail"' to delete the journey and its transactionalEmail, then 'mcdev deploy testInstance/testBU -m journey:"testExisting" --keySuffix "_temail" --publish' to create both again.`
                        )
                    ),
                    'refusal should explain how to recreate the journey'
                );
                assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
                return;
            });

            it('Should refuse --changeKeyValue together with --keySuffix if the journey has the key with the suffix on the BU', async () => {
                await renameJourneyDeployFile('testExisting_temail', 'testExisting');
                handler.setOptions({
                    keySuffix: '_temail',
                    changeKeyValue: 'updatedKey',
                    refresh: true,
                });
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting'])
                );
                // THEN
                assert.equal(process.exitCode, 1, 'refused key change should fail the deploy');
                assert.include(
                    messages,
                    ' - type journey does not support --changeKeyField and --changeKeyValue. Skipping change.'
                );
                assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
                return;
            });

            it('Should find a published transactional journey with a percent sign in its key', async () => {
                // GIVEN no transactionalEmail is linked to that key, which is reported once the journey was found
                await renameJourneyDeployFile('testExisting_temail', '50% off', '50%25 off');
                await editTemailOnBu((journey) => {
                    journey.key = '50% off';
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['50% off'])
                );
                // THEN
                assert.isTrue(
                    messages.some((msg) =>
                        msg.includes(
                            `no transactionalEmail linked to it was found on the BU. Run 'mcdev delete testInstance/testBU -m journey:"50% off"', then 'mcdev deploy testInstance/testBU -m journey:"50% off" --publish' to create it again.`
                        )
                    ),
                    'journey should have been found on the BU'
                );
                assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
                return;
            });

            it('Should treat a published transactional journey as usual if its key already ends with --keySuffix', async () => {
                handler.setOptions({ keySuffix: '_temail', refresh: true });
                // WHEN
                const { messages } = await testUtils.runCapturing('info', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                );
                // THEN
                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                assert.include(
                    messages,
                    ' - journey testExisting_temail: no changes for its transactionalEmail testExisting_temail'
                );
                assert.deepEqual(getWriteCalls(), [], 'nothing should have been changed');
                return;
            });

            it('Should update a multi-step journey as usual and the transactionalEmail of a published transactional journey with --refresh', async () => {
                await editTemailDeployFile((journey) => {
                    journey.activities[0].configurationArguments.triggeredSend.r__asset_key =
                        'testExisting_asset_templatebasedemail';
                });
                handler.setOptions({ refresh: true });
                // WHEN
                const deploy = await handler.deploy(
                    'testInstance/testBU',
                    ['journey'],
                    ['testExisting_journey_Multistep', 'testExisting_temail']
                );
                // THEN
                assert.equal(
                    process.exitCode,
                    0,
                    'deploy --refresh should not have thrown an error'
                );
                assert.deepEqual(
                    Object.keys(deploy['testInstance/testBU']?.journey),
                    ['testExisting_journey_Multistep'],
                    'only the multi-step journey should have been upserted'
                );
                assert.isNull(
                    testUtils.getRestCallout(
                        'post',
                        '/interaction/v1/interactions/publishAsync/%',
                        false,
                        true
                    ),
                    'multi-step journey should not have been published'
                );
                const calls = getTemailWriteCalls();
                assert.equal(calls.patch.length, 1, 'transactionalEmail should have been updated');
                assert.deepEqual(calls.put, [], 'transactional journey should not have been PUT');
                return;
            });
        });

        it('Should not pause or update a published transactional journey with --publish when an item it depends on failed in the same deploy', async () => {
            handler.setOptions({ skipStatusCheck: true, publish: true });
            // let the deploy run report a failed dependency for this journey
            const originalGetFailedDependencies = Deployer.getFailedDependencies;
            Deployer.getFailedDependencies = (type, key) =>
                type === 'journey' && key === 'testExisting_temail'
                    ? ['dataExtension:"testExisting_dataExtension"']
                    : [];
            let deploy;
            let messages;
            try {
                // WHEN
                ({ result: deploy, messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy('testInstance/testBU', ['journey'], ['testExisting_temail'])
                ));
            } finally {
                Deployer.getFailedDependencies = originalGetFailedDependencies;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped update should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deploy['testInstance/testBU']?.journey || {}),
                [],
                'journey should not have been updated'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'post',
                    '/interaction/v1/interactions/transactional/pause',
                    false,
                    true
                ),
                'journey should not have been paused'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'put',
                    '/interaction/v1/interactions/key:testExisting_temail',
                    false,
                    true
                ),
                'journey should not have been updated'
            );
            assert.deepEqual(
                getTemailWriteCalls().patch,
                [],
                'transactionalEmail should not have been updated'
            );
            assert.isTrue(
                messages.some((msg) =>
                    msg.includes(
                        'items it depends on failed in this deploy: dataExtension:"testExisting_dataExtension"'
                    )
                ),
                'skipped update should be logged with the failed dependency'
            );
            assert.isNull(Deployer.deployRun, 'deploy run state should be cleared after deploy');
            return;
        });

        it('Should update and publish a transactional journey', async () => {
            // WHEN
            handler.setOptions({ skipStatusCheck: true, publish: true });
            const deploy = await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_temail_notPublished']
            );

            // THEN
            assert.equal(process.exitCode, 0, 'deploy --publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                Object.keys(deploy['testInstance/testBU']?.journey),
                ['testExisting_temail_notPublished'],
                'should have published the right journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/transactional/create'
            );
            // confirm callouts
            assert.deepEqual(
                publishCallout,
                {
                    definitionId: 'd4a900fe-3a8f-4cc5-9a49-81286e3e2cd2',
                },
                'publish-payload JSON was not equal expected'
            );

            // confirm transactionalEmail was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_temail_notPublished',
                    'transactionalEmail'
                ),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                63,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create and publish a transactional journey', async () => {
            // WHEN
            handler.setOptions({ skipStatusCheck: true, publish: true });
            const deploy = await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testNew_temail_notPublished']
            );

            // THEN
            assert.equal(process.exitCode, 0, 'deploy --publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                Object.keys(deploy['testInstance/testBU']?.journey),
                ['testNew_temail_notPublished'],
                'should have published the right journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/transactional/create'
            );
            // confirm callouts
            assert.deepEqual(
                publishCallout,
                {
                    definitionId: '4c39662b-7c47-4df4-8bd6-65f01c313e8c',
                },
                'publish-payload JSON was not equal expected'
            );

            // confirm transactionalEmail was downloaded
            assert.deepEqual(
                await testUtils.getActualJson('testNew_temail_notPublished', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'create-publish'),
                'returned JSON was not equal expected'
            );
            // confirm journey was downloaded
            assert.deepEqual(
                await testUtils.getActualJson('testNew_temail_notPublished', 'journey'),
                await testUtils.getExpectedJson(
                    '9999999',
                    'journey',
                    'create-transactionaEmail-publish'
                ),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                63,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update & publish a  multi-step journey by key (auto-picks latest version)', async () => {
            handler.setOptions({ skipStatusCheck: true, publish: true });
            // WHEN
            const deploy = await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                Object.keys(deploy['testInstance/testBU']?.journey),
                ['testExisting_journey_Multistep'],
                'should have published the right journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );
            // confirm event was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                54,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not publish a journey whose dependency failed in the same deploy but publish the others', async () => {
            handler.setOptions({ skipStatusCheck: true, publish: true });
            // let the update of the triggeredSend used by the multi-step journey fail
            const originalUpdate = TriggeredSend.update;
            TriggeredSend.update = async (metadata) => {
                Util.logger.error(
                    ` ☇ error updating triggeredSend '${metadata.CustomerKey}': simulated failure`
                );
                return null;
            };
            let deploy;
            let messages;
            try {
                // WHEN
                ({ result: deploy, messages } = await testUtils.runCapturing(
                    ['error', 'warn'],
                    () =>
                        handler.deploy('testInstance/testBU', {
                            triggeredSend: ['testExisting_triggeredSend'],
                            journey: [
                                'testExisting_journey_Multistep',
                                'testExisting_temail_notPublished',
                            ],
                        })
                ));
            } finally {
                TriggeredSend.update = originalUpdate;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped publish should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deploy['testInstance/testBU']?.journey).toSorted(),
                ['testExisting_journey_Multistep', 'testExisting_temail_notPublished'],
                'both journeys should still have been deployed'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'post',
                    '/interaction/v1/interactions/publishAsync/%',
                    false,
                    true
                ),
                'multi-step journey with failed dependency should not have been published'
            );
            assert.isNotNull(
                testUtils.getRestCallout(
                    'post',
                    '/interaction/v1/interactions/transactional/create',
                    false,
                    true
                ),
                'transactional journey without failed dependencies should have been published'
            );
            assert.isTrue(
                messages.some(
                    (msg) =>
                        msg.includes(
                            'skipping publish of journey testExisting_journey_Multistep'
                        ) && msg.includes('triggeredSend:"testExisting_triggeredSend"')
                ),
                'skipped journey should be logged with the failed dependency'
            );
            assert.include(
                messages,
                'mcdev publish testInstance/testBU -m "journey:testExisting_journey_Multistep"',
                'publish command for the skipped journey should be logged'
            );
            assert.include(
                messages,
                'Fix the failed items and deploy them, then run the following to publish 1 skipped journey:'
            );
            return;
        });

        it('Should update a journey with UPDATECONTACT activity', async () => {
            // WHEN
            await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_updatecontact']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_updatecontact', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'put-updatecontact'),
                'returned metadata was not equal expected for update journey with updatecontact activity'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                24,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update a journey with UPDATECONTACT activity referencing a shared DE', async () => {
            // WHEN
            await handler.deploy(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_updatecontact_sharedDE']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_journey_updatecontact_sharedDE',
                    'journey'
                ),
                await testUtils.getExpectedJson('9999999', 'journey', 'put-updatecontact-sharedDE'),
                'returned metadata was not equal expected for update journey with shared DE updatecontact activity'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                24,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should resolve mobile journey references key-first/name-fallback with delete parity', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('mobilePush', {
                pushByKey: { id: 'pushByKey', name: 'Wrong Push Name' },
                pushByName: { id: 'pushByName', name: 'Portable Push' },
            });
            cache.setMetadata('mobilePushApp', {
                appByKey: { id: 'appByKeyId', key: 'appByKey', name: 'Wrong App Name' },
                appByName: { id: 'appByNameId', key: 'appByName', name: 'Portable App' },
            });
            cache.setMetadata('mobileMessage', {
                messageByName: { id: 'messageByName', name: 'Portable Message' },
            });

            const configurationArguments = {
                r__mobilePush_key: 'pushByKey',
                r__mobilePush_name: 'Portable Push',
                r__mobilePushApp_key: 'missingAppKey',
                r__mobilePushApp_name: 'Portable App',
                r__mobileMessage_key: 'missingMessageKey',
                r__mobileMessage_name: 'Portable Message',
            };
            await journeyTestAccess._preDeployTasks_activities({
                activities: [{ type: 'PUSHNOTIFICATIONACTIVITY', configurationArguments }],
            });

            assert.equal(configurationArguments.pushMessageId, 'pushByKey', 'push key should win');
            assert.equal(configurationArguments.application.id, 'appByNameId', 'app name fallback');
            assert.equal(
                configurationArguments.messageId,
                'messageByName',
                'message name fallback'
            );
            assert.property(configurationArguments, 'r__mobilePush_key');
            assert.property(configurationArguments, 'r__mobilePush_name');
            assert.notProperty(configurationArguments, 'r__mobilePushApp_key');
            assert.notProperty(configurationArguments, 'r__mobilePushApp_name');
            assert.notProperty(configurationArguments, 'r__mobileMessage_key');
            assert.notProperty(configurationArguments, 'r__mobileMessage_name');
        });

        it('Should resolve an SMSSYNC mobileMessage key before a different name match', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('mobileMessage', {
                messageByKey: { id: 'messageByKey', name: 'Key Selected Name' },
                messageByName: { id: 'messageByName', name: 'Portable Message' },
            });
            const configurationArguments = {
                r__mobileMessage_key: 'messageByKey',
                r__mobileMessage_name: 'Portable Message',
            };

            await journeyTestAccess._preDeployTasks_activities({
                activities: [{ type: 'SMSSYNC', configurationArguments }],
            });

            assert.equal(configurationArguments.messageId, 'messageByKey');
            assert.notProperty(configurationArguments, 'r__mobileMessage_key');
            assert.notProperty(configurationArguments, 'r__mobileMessage_name');
        });

        it('Should drop unresolvable mobile references and journey-owned items from a journey that is being created', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', {});
            cache.setMetadata('mobileMessage', {
                NDQ6Nzg6MA: { id: 'NDQ6Nzg6MA', name: 'Journey SMS', sendMethod: 'INTERACTION' },
            });
            cache.setMetadata('mobilePush', {
                journeyPush: {
                    id: 'journeyPush',
                    name: 'Journey Push',
                    sendInitiator: 3,
                },
            });
            cache.setMetadata('asset', { someAsset: { id: 1, customerKey: 'someAsset' } });
            const activities = [
                {
                    key: 'SMSSYNC-1',
                    type: 'SMSSYNC',
                    configurationArguments: {
                        r__mobileMessage_key: 'NDQ6Nzg6MA',
                        r__mobileMessage_name: 'Journey SMS',
                        r__asset_key: 'someAsset',
                    },
                },
                {
                    key: 'SMSSYNC-2',
                    type: 'SMSSYNC',
                    configurationArguments: {
                        r__mobileMessage_key: 'missingMessageKey',
                        r__mobileMessage_name: 'Missing SMS',
                    },
                },
                {
                    key: 'PUSH-1',
                    type: 'PUSHNOTIFICATIONACTIVITY',
                    configurationArguments: {
                        r__mobilePush_key: 'journeyPush',
                        r__mobilePush_name: 'Journey Push',
                    },
                },
            ];
            await journeyTestAccess._preDeployTasks_activities({
                key: 'newJourney',
                name: 'New Journey',
                activities,
            });
            for (const activity of activities) {
                const args = activity.configurationArguments;
                assert.notProperty(args, 'messageId');
                assert.notProperty(args, 'pushMessageId');
                assert.notProperty(args, 'r__mobileMessage_key');
                assert.notProperty(args, 'r__mobilePush_key');
                assert.notProperty(args, 'r__mobilePush_name');
            }
        });

        const publishCreatedTypes = [
            {
                activityType: 'PUSHNOTIFICATIONACTIVITY',
                type: 'mobilePush',
                idField: 'pushMessageId',
                owned: { sendInitiator: 3 },
            },
            {
                activityType: 'SMSSYNC',
                type: 'mobileMessage',
                idField: 'messageId',
                owned: { sendMethod: 'INTERACTION' },
            },
        ];
        // NDQ6NjI1OjA = 44:625:0 (as stored in journeys), NDQ6Nzg6MA = 44:78:0 (as returned by the mobileMessage API)
        const sourceId = 'NDQ6NjI1OjA';
        for (const { activityType, type, idField, owned } of publishCreatedTypes) {
            /** @type {[string, {id: string, name: string}[], boolean][]} */
            const referenceScenarios = [
                ['no match', [], false],
                [
                    'only a journey-owned item',
                    [{ id: sourceId, name: 'Shared Name', ...owned }],
                    false,
                ],
                [
                    'one standalone item with the same name',
                    [{ id: 'standalone', name: 'Shared Name' }],
                    false,
                ],
                [
                    'an unrelated item with the same id',
                    [
                        {
                            id: type === 'mobileMessage' ? 'NDQ6Nzg6MA' : sourceId,
                            name: 'Unrelated',
                        },
                    ],
                    false,
                ],
                ['a leftover raw id', [], true],
            ];
            for (const [title, cachedItems, hasRawId] of referenceScenarios) {
                for (const journeyExists of [false, true]) {
                    it(`Should not send a ${type} reference for an activity with an asset (${journeyExists ? 'existing' : 'new'} journey, ${title})`, async () => {
                        cache.initCache({ mid: 9999999, eid: 1111111 });
                        cache.setMetadata(
                            'journey',
                            journeyExists ? { myJourney: { key: 'myJourney' } } : {}
                        );
                        cache.setMetadata(
                            type,
                            Object.fromEntries(cachedItems.map((item) => [item.id, item]))
                        );
                        cache.setMetadata('asset', {
                            someAsset: { id: 1, customerKey: 'someAsset' },
                        });
                        const configurationArguments = {
                            r__asset_key: 'someAsset',
                            ...(hasRawId
                                ? { [idField]: sourceId }
                                : {
                                      [`r__${type}_key`]: sourceId,
                                      [`r__${type}_name`]: 'Shared Name',
                                  }),
                        };
                        await journeyTestAccess._preDeployTasks_activities({
                            key: 'myJourney',
                            name: 'My Journey',
                            activities: [
                                { key: 'ACTIVITY-1', type: activityType, configurationArguments },
                            ],
                        });
                        assert.deepEqual(
                            /** @type {ReturnType<JSON['parse']>} */ (configurationArguments),
                            {
                                assetId: 1,
                                applicationExtensionId: '00000000-0000-0000-0000-000000000000',
                            }
                        );
                    });
                }
            }
        }

        for (const activityType of ['PUSHINBOXACTIVITY', 'INAPPSYNCACTIVITY']) {
            it(`Should still resolve the mobilePush reference of ${activityType} with an asset`, async () => {
                cache.initCache({ mid: 9999999, eid: 1111111 });
                cache.setMetadata('mobilePush', { somePush: { id: 'somePush', name: 'Push' } });
                cache.setMetadata('asset', { someAsset: { id: 1, customerKey: 'someAsset' } });
                const configurationArguments = {
                    r__asset_key: 'someAsset',
                    r__mobilePush_key: 'somePush',
                };
                await journeyTestAccess._preDeployTasks_activities({
                    activities: [{ type: activityType, configurationArguments }],
                });
                assert.equal(
                    /** @type {ReturnType<JSON['parse']>} */ (configurationArguments).pushMessageId,
                    'somePush'
                );
            });
        }

        for (const [title, journeyKey, status, method, url] of [
            [
                'create a new journey',
                'testNew_journey_mobile',
                null,
                'post',
                '/interaction/v1/interactions/',
            ],
            [
                'update the draft of an existing journey',
                'testExisting_journey_updatecontact',
                'Draft',
                'put',
                '/interaction/v1/interactions/key:testExisting_journey_updatecontact',
            ],
            [
                'create a new version of a published journey',
                'testExisting_journey_updatecontact',
                'Published',
                'post',
                '/interaction/v1/interactions/',
            ],
        ]) {
            it(`Should ${title} without the references of its push and SMS activities with an asset`, async () => {
                const journey = await fs.readJson(
                    'test/resources/9999999/journey/scenario-update-present-source.json'
                );
                const pushActivity = journey.activities[0];
                journey.key = journeyKey;
                journey.name = journeyKey;
                pushActivity.configurationArguments = {
                    r__mobilePush_key: 'sourceOnlyPushId',
                    r__mobilePush_name: 'Not On This BU',
                    r__mobilePushApp_key: 'sourceOnlyAppKey',
                    r__mobilePushApp_name: 'Test Push App One',
                    r__asset_key: 'testExisting_mobilePush_asset_DEV',
                };
                journey.activities.push({
                    ...pushActivity,
                    key: 'SMSSYNC-1',
                    name: 'Scenario SMS',
                    type: 'SMSSYNC',
                    configurationArguments: {
                        r__mobileMessage_key: 'sourceOnlyMessageId',
                        r__mobileMessage_name: 'Not On This BU',
                        r__asset_key: 'testExisting_mobilePush_asset_DEV',
                    },
                });
                await fs.outputJson(
                    `deploy/testInstance/testBU/journey/${journeyKey}.journey-meta.json`,
                    journey
                );

                const originalRetrieveForCache = Journey.retrieveForCache;
                /**
                 * Sets the status of the existing journey without changing the shared fixture.
                 *
                 * @param {Parameters<typeof originalRetrieveForCache>} args original arguments
                 * @returns {ReturnType<typeof originalRetrieveForCache>} journeys
                 */
                Journey.retrieveForCache = async function (...args) {
                    const result = await originalRetrieveForCache.apply(this, args);
                    if (status) {
                        result.metadata[journeyKey].status = status;
                    }
                    return result;
                };
                try {
                    await handler.deploy('testInstance/testBU', { journey: [journeyKey] });
                } finally {
                    Journey.retrieveForCache = originalRetrieveForCache;
                }

                const history = testUtils.getAPIHistory();
                const writes = ['post', 'put'].flatMap((httpMethod) =>
                    (history[httpMethod] || [])
                        .filter((request) => request.url.startsWith('/interaction/v1/interactions'))
                        .map((request) => ({ httpMethod, url: request.url, data: request.data }))
                );
                assert.deepEqual(
                    writes.map((request) => [request.httpMethod, request.url]),
                    [[method, url]],
                    'exactly one journey request expected'
                );
                const [pushArguments, smsArguments] = JSON.parse(writes[0].data).activities.map(
                    (activity) => activity.configurationArguments
                );
                assert.hasAllKeys(pushArguments, [
                    'application',
                    'applicationExtensionId',
                    'assetId',
                ]);
                assert.equal(
                    pushArguments.application.id,
                    '7d00d57d-0d94-4a5d-85bd-b51a47ba1b9f',
                    'the app should still be found by its name'
                );
                assert.hasAllKeys(smsArguments, ['applicationExtensionId', 'assetId']);
            });
        }

        it('Should not send r__dataExtension_key of an UPDATECONTACTDATA activity without a resolved field', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('dataExtension', {
                someDe: { ObjectID: 'someDeId', CustomerKey: 'someDe' },
            });
            const contactField = { r__dataExtension_key: 'someDe', field: 'someFieldId' };
            await journeyTestAccess._preDeployTasks_activities({
                activities: [
                    {
                        type: 'UPDATECONTACTDATA',
                        arguments: { activityData: { updateContactFields: [contactField] } },
                    },
                ],
            });
            assert.deepEqual(/** @type {ReturnType<JSON['parse']>} */ (contactField), {
                dataExtensionId: 'someDeId',
                field: 'someFieldId',
            });
        });

        it('Should define all r__ fields as neither createable nor updateable', () => {
            const fields = Journey.definition.fields;
            const referenceFields = Object.keys(fields).filter((field) => field.includes('r__'));
            assert.isNotEmpty(referenceFields);
            for (const field of referenceFields) {
                assert.isFalse(fields[field].isCreateable, `${field} must not be createable`);
                assert.isFalse(fields[field].isUpdateable, `${field} must not be updateable`);
            }
        });

        for (const method of ['removeNotCreateableFields', 'removeNotUpdateableFields']) {
            it(`Should remove r__ fields before the request via ${method} but keep them in templates`, () => {
                const configurationArguments = {
                    r__asset_name_readOnly: 'assetName',
                    r__mobileCode_key: 'code',
                    r__mobileKeyword_key: { current: 'code.KEYWORD', next: 'code.NEXT' },
                    r__mobileMessage_key: 'messageKey',
                    r__mobileMessage_name: 'messageName',
                    r__mobilePush_key: 'pushKey',
                    r__mobilePush_name: 'pushName',
                    r__mobilePushApp_key: 'appKey',
                    r__mobilePushApp_name: 'appName',
                };
                const metadata = {
                    activities: [
                        { type: 'PUSHNOTIFICATIONACTIVITY', configurationArguments },
                        {
                            type: 'SMSSYNC',
                            configurationArguments: { r__asset_key: 'assetKey', assetId: 1 },
                        },
                        {
                            type: 'EMAILV2',
                            configurationArguments: {
                                triggeredSend: { r__email_name: 'emailName', emailId: 2 },
                            },
                        },
                    ],
                    triggers: [{ metaData: { r__dataExtension_key: 'deKey' } }],
                };
                const template = structuredClone(metadata);
                Journey.keepTemplateFields(/** @type {ReturnType<JSON['parse']>} */ (template));
                assert.deepEqual(template, metadata, 'templates should keep the references');

                Journey[method](metadata);
                assert.deepEqual(/** @type {ReturnType<JSON['parse']>} */ (metadata), {
                    activities: [
                        { type: 'PUSHNOTIFICATIONACTIVITY', configurationArguments: {} },
                        { type: 'SMSSYNC', configurationArguments: { assetId: 1 } },
                        {
                            type: 'EMAILV2',
                            configurationArguments: { triggeredSend: { emailId: 2 } },
                        },
                    ],
                    triggers: [{ metaData: {} }],
                });
            });
        }

        it('Should keep the messageId of a journey-owned mobileMessage when the SMS activity has no asset', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', {});
            cache.setMetadata('mobileMessage', {
                NDQ6Nzg6MA: { id: 'NDQ6Nzg6MA', name: 'Journey SMS', sendMethod: 'INTERACTION' },
            });
            const configurationArguments = {
                r__mobileMessage_key: 'NDQ6Nzg6MA',
                r__mobileMessage_name: 'Journey SMS',
            };
            await journeyTestAccess._preDeployTasks_activities({
                key: 'newJourney',
                name: 'New Journey',
                activities: [{ key: 'SMSSYNC-1', type: 'SMSSYNC', configurationArguments }],
            });
            assert.equal(configurationArguments.messageId, 'NDQ6Nzg6MA');
            assert.notProperty(configurationArguments, 'r__mobileMessage_key');
            assert.notProperty(configurationArguments, 'r__mobileMessage_name');
        });

        it('Should resolve a journey-stored mobileMessage key (entity code 625) to the cached mobileMessage when updating an existing journey', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('journey', { existingJourney: { key: 'existingJourney' } });
            // NDQ6NjI1OjA = 44:625:0 (journey), NDQ6Nzg6MA = 44:78:0 (mobileMessage API)
            cache.setMetadata('mobileMessage', {
                NDQ6Nzg6MA: { id: 'NDQ6Nzg6MA', name: 'Journey SMS', sendMethod: 'INTERACTION' },
            });
            const configurationArguments = {
                r__mobileMessage_key: 'NDQ6NjI1OjA',
                r__mobileMessage_name: 'Journey SMS',
            };
            await journeyTestAccess._preDeployTasks_activities({
                key: 'existingJourney',
                activities: [{ key: 'SMSSYNC-1', type: 'SMSSYNC', configurationArguments }],
            });
            assert.equal(configurationArguments.messageId, 'NDQ6Nzg6MA');
        });

        it('Should block Journey writes when an SMSSYNC mobileMessage is missing', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            // the journey already exists on the target, hence the reference must not silently disappear
            cache.setMetadata('journey', { existingJourney: { key: 'existingJourney' } });
            cache.setMetadata('mobileMessage', {});
            let missingError;
            try {
                await journeyTestAccess._preDeployTasks_activities({
                    key: 'existingJourney',
                    activities: [
                        {
                            type: 'SMSSYNC',
                            configurationArguments: {
                                r__mobileMessage_key: 'missingMessageKey',
                                r__mobileMessage_name: 'Missing SMS',
                            },
                        },
                    ],
                });
            } catch (ex) {
                missingError = ex;
            }

            assert.equal(
                missingError?.message,
                "mobileMessage 'Missing SMS' not found on target BU — must be deployed first"
            );
            const history = testUtils.getAPIHistory();
            assert.lengthOf(
                (history.post || []).filter(
                    (request) => request.url === '/interaction/v1/interactions/'
                ),
                0
            );
            assert.lengthOf(
                (history.put || []).filter((request) =>
                    request.url.startsWith('/interaction/v1/interactions/')
                ),
                0
            );
        });

        it('Should block Journey writes when an SMSSYNC mobileMessage name is ambiguous', async () => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
            cache.setMetadata('mobileMessage', {
                messageOne: { id: 'messageOne', name: 'Duplicate SMS' },
                messageTwo: { id: 'messageTwo', name: 'Duplicate SMS' },
            });
            let duplicateError;
            try {
                await journeyTestAccess._preDeployTasks_activities({
                    activities: [
                        {
                            type: 'SMSSYNC',
                            configurationArguments: {
                                r__mobileMessage_key: 'missingMessageKey',
                                r__mobileMessage_name: 'Duplicate SMS',
                            },
                        },
                    ],
                });
            } catch (ex) {
                duplicateError = ex;
            }

            assert.include(duplicateError?.message, 'Duplicate SMS');
            assert.include(duplicateError?.message, 'messageOne');
            assert.include(duplicateError?.message, 'messageTwo');
            assert.include(duplicateError?.message, 'clean up the duplicates first');
            const history = testUtils.getAPIHistory();
            assert.lengthOf(
                (history.post || []).filter(
                    (request) => request.url === '/interaction/v1/interactions/'
                ),
                0
            );
            assert.lengthOf(
                (history.put || []).filter((request) =>
                    request.url.startsWith('/interaction/v1/interactions/')
                ),
                0
            );
        });

        for (const scenario of [
            {
                action: 'create',
                journeyKey: 'sms_parity_create',
                responseFixture:
                    'test/resources/9999999/interaction/v1/interactions/post-response-sms_parity_create.json',
                responsePath:
                    'test/resources/9999999/interaction/v1/interactions/post-response.json',
                expectedFixture: 'sms-parity-create-deploy',
                expectedIdentity: 'sms-parity-create-id',
                title: 'Should create a Journey after updating its mobileMessage by unique name',
            },
            {
                action: 'update',
                journeyKey: 'testExisting_journey_updatecontact',
                responseFixture:
                    'test/resources/9999999/interaction/v1/interactions/key_testExisting_journey_updatecontact/put-response-sms-parity.json',
                responsePath:
                    'test/resources/9999999/interaction/v1/interactions/key_testExisting_journey_updatecontact/put-response.json',
                expectedFixture: 'sms-parity-update-deploy',
                expectedIdentity: '0175b971-71a3-4d8e-98ac-48121f3fbf4f',
                title: 'Should update a Journey after updating its mobileMessage by unique name',
            },
        ]) {
            // Register each named SMS success scenario as an isolated Mocha test.
            it(scenario.title, async () => {
                if (scenario.action === 'update') {
                    testUtils.copyToDeploy(
                        'journey/sms-parity-update-source.json',
                        `journey/${scenario.journeyKey}.journey-meta.json`
                    );
                }
                const messagePath =
                    'deploy/testInstance/testBU/mobileMessage/new.mobileMessage-meta.json';
                const message = /** @type {ReturnType<JSON['parse']>} */ (
                    await testUtils.getActualDeployJson('new', 'mobileMessage')
                );
                message.name = 'testExisting_mobileMessage';
                await fs.writeJson(messagePath, message);
                await fs.copy(scenario.responseFixture, scenario.responsePath, { overwrite: true });

                const requestOrder = [];
                const interceptorId = axiosInstance.interceptors.request.use((config) => {
                    requestOrder.push(`${config.method.toLowerCase()} ${config.url}`);
                    return config;
                });
                let deploy;
                try {
                    deploy = await handler.deploy('testInstance/testBU', {
                        mobileMessage: ['new'],
                        journey: [scenario.journeyKey],
                    });
                } finally {
                    axiosInstance.interceptors.request.eject(interceptorId);
                }

                assert.equal(process.exitCode, 0, 'combined deploy should succeed');
                assert.deepEqual(
                    Object.keys(deploy['testInstance/testBU']?.mobileMessage || {}),
                    ['NTIzOjc4OjA'],
                    'mobileMessage result should persist the target-BU id'
                );
                assert.deepEqual(
                    Object.keys(deploy['testInstance/testBU']?.journey || {}),
                    [scenario.journeyKey],
                    'handler result should contain the selected Journey key'
                );
                const deployedJourney = deploy['testInstance/testBU'].journey[scenario.journeyKey];
                assert.equal(
                    deployedJourney.id,
                    scenario.expectedIdentity,
                    'handler result should retain the scenario Journey id'
                );
                assert.equal(
                    deployedJourney.definitionId,
                    scenario.expectedIdentity,
                    'handler result should retain the scenario Journey definitionId'
                );
                const history = testUtils.getAPIHistory();
                const messagePosts = (history.post || []).filter((request) =>
                    request.url.startsWith('/legacy/v1/beta/mobile/message/')
                );
                assert.deepEqual(
                    messagePosts.map((request) => request.url),
                    ['/legacy/v1/beta/mobile/message/NTIzOjc4OjA'],
                    'unique name fallback should update the target mobileMessage by item POST'
                );
                assert.lengthOf(
                    messagePosts.filter(
                        (request) => request.url === '/legacy/v1/beta/mobile/message/'
                    ),
                    0,
                    'unique name fallback must not create a duplicate mobileMessage'
                );
                const journeyMethod = scenario.action === 'create' ? 'post' : 'put';
                const journeyUrl =
                    scenario.action === 'create'
                        ? '/interaction/v1/interactions/'
                        : `/interaction/v1/interactions/key:${scenario.journeyKey}`;
                const journeyWrite = (history[journeyMethod] || []).find(
                    (request) => request.url === journeyUrl
                );
                assert.exists(journeyWrite, `${scenario.action} Journey write should occur`);
                const journeyPayload = JSON.parse(journeyWrite.data);
                const smsArguments = journeyPayload.activities.find(
                    (activity) => activity.type === 'SMSSYNC'
                ).configurationArguments;
                assert.equal(smsArguments.messageId, 'NTIzOjc4OjA');
                assert.notProperty(smsArguments, 'r__mobileMessage_key');
                assert.notProperty(smsArguments, 'r__mobileMessage_name');
                const messageIndex = requestOrder.indexOf(
                    'post /legacy/v1/beta/mobile/message/NTIzOjc4OjA'
                );
                const journeyIndex = requestOrder.indexOf(`${journeyMethod} ${journeyUrl}`);
                assert.isAtLeast(messageIndex, 0, 'mobileMessage item POST should be recorded');
                assert.isAbove(
                    journeyIndex,
                    messageIndex,
                    'mobileMessage item POST must occur before the Journey write'
                );
                assert.equal(
                    (await testUtils.getActualJson('NTIzOjc4OjA', 'mobileMessage')).id,
                    'NTIzOjc4OjA'
                );
                const persistedJourney = await testUtils.getActualJson(
                    scenario.journeyKey,
                    'journey'
                );
                assert.deepEqual(
                    persistedJourney,
                    await testUtils.getExpectedJson('9999999', 'journey', scenario.expectedFixture),
                    'persisted Journey should match the scenario response'
                );
                const persistedSmsActivity = persistedJourney.activities.find(
                    (activity) => activity.type === 'SMSSYNC'
                );
                assert.exists(persistedSmsActivity, 'persisted Journey should retain SMSSYNC');
                assert.equal(
                    persistedSmsActivity.configurationArguments.r__mobileMessage_key,
                    'NTIzOjc4OjA'
                );
                assert.equal(
                    persistedSmsActivity.configurationArguments.r__mobileMessage_name,
                    'testExisting_mobileMessage'
                );
                assert.notProperty(
                    persistedSmsActivity.configurationArguments,
                    'messageId',
                    'persisted portable metadata should not retain the target messageId'
                );
            });
        }

        for (const scenario of [
            {
                journeyKey: 'sms_parity_create',
                messageName: 'Duplicate SMS',
                candidateIds: ['duplicateMessageOne', 'duplicateMessageTwo'],
                title: 'Should block combined deploy when the mobileMessage reference is ambiguous',
            },
        ]) {
            // Register each named SMS failure scenario as an isolated Mocha test.
            it(scenario.title, async () => {
                const journey = /** @type {ReturnType<JSON['parse']>} */ (
                    await testUtils.getActualDeployJson(scenario.journeyKey, 'journey')
                );
                const smsArguments = journey.activities.find(
                    (activity) => activity.type === 'SMSSYNC'
                ).configurationArguments;
                smsArguments.r__mobileMessage_key = 'missingMessageKey';
                smsArguments.r__mobileMessage_name = scenario.messageName;
                await fs.writeJson(
                    `deploy/testInstance/testBU/journey/${scenario.journeyKey}.journey-meta.json`,
                    journey
                );
                const fixturePath =
                    'test/resources/9999999/legacy/v1/beta/mobile/message/get-response.json';
                const fixture = await fs.readJson(fixturePath);
                fixture.entry = scenario.candidateIds.map((id) => ({
                    ...fixture.entry[0],
                    id,
                    name: scenario.messageName,
                }));
                fixture.totalResults = fixture.entry.length;
                await fs.writeJson(fixturePath, fixture);

                const errors = [];
                const originalErrorStack = Util.logger.errorStack;
                /**
                 * Captures the real item-level deploy error while preserving logger behavior.
                 *
                 * @param {Error} error deployment error
                 * @param {string} message item-level context
                 * @returns {unknown} original logger result
                 */
                Util.logger.errorStack = function (error, message) {
                    errors.push(`${message}: ${error?.message || error}`);
                    return originalErrorStack.call(this, error, message);
                };
                try {
                    await handler.deploy('testInstance/testBU', {
                        journey: [scenario.journeyKey],
                    });
                } finally {
                    Util.logger.errorStack = originalErrorStack;
                }

                const emittedError = errors.join('\n');
                assert.include(emittedError, scenario.messageName);
                assert.include(emittedError, scenario.candidateIds[0]);
                assert.include(emittedError, scenario.candidateIds[1]);
                assert.include(emittedError, 'clean up the duplicates first');
                const history = testUtils.getAPIHistory();
                assert.lengthOf(
                    (history.post || []).filter(
                        (request) =>
                            request.url === '/interaction/v1/interactions/' ||
                            request.url.startsWith('/legacy/v1/beta/mobile/message/')
                    ),
                    0,
                    'failure must make no Journey or mobileMessage POST writes'
                );
                assert.lengthOf(
                    (history.put || []).filter((request) =>
                        request.url.startsWith('/interaction/v1/interactions/')
                    ),
                    0,
                    'failure must make no Journey PUT writes'
                );
            });
        }

        /** @type {['create' | 'update', string, string, string, boolean, string][]} */
        const mobilePushScenarios = [
            [
                'create',
                'pre-exists',
                'scenario_create_present',
                'scenario_present_mobilePush',
                true,
                'Should create a journey with its matching mobilePush when mobilePushApp pre-exists',
            ],
            [
                'create',
                'is absent',
                'scenario_create_missing',
                'test_mobilePush_missingApp',
                false,
                'Should create a journey with its matching mobilePush when mobilePushApp is absent',
            ],
            [
                'update',
                'pre-exists',
                'testExisting_journey_updatecontact',
                'scenario_present_mobilePush',
                true,
                'Should update a journey with its matching mobilePush when mobilePushApp pre-exists',
            ],
            [
                'update',
                'is absent',
                'testExisting_journey_updatecontact_sharedDE',
                'test_mobilePush_missingApp',
                false,
                'Should update a journey with its matching mobilePush when mobilePushApp is absent',
            ],
        ];
        for (const [
            action,
            appState,
            journeyKey,
            mobilePushKey,
            succeeds,
            title,
        ] of mobilePushScenarios) {
            // Register each literal scenario as an isolated Mocha test.
            it(title, async () => {
                if (action === 'update') {
                    testUtils.copyToDeploy(
                        `journey/scenario-update-${succeeds ? 'present' : 'missing'}-source.json`,
                        `journey/${journeyKey}.journey-meta.json`
                    );
                }

                cache.initCache({ mid: 9999999, eid: 1111111 });
                cache.setMetadata('mobilePushApp', {
                    targetApp: {
                        id: '7d00d57d-0d94-4a5d-85bd-b51a47ba1b9f',
                        key: 'targetOnlyAppKey',
                        name: 'Test Push App One',
                    },
                });
                assert.notProperty(
                    cache.getCache().mobilePushApp,
                    'sourceOnlyAppKey',
                    `${action}/${appState}: source app key must not exist in the target cache`
                );
                if (!succeeds) {
                    const scenarioMetadata = /** @type {ReturnType<JSON['parse']>} */ (
                        await testUtils.getActualDeployJson(journeyKey, 'journey')
                    );
                    const pushReference = scenarioMetadata.activities.find(
                        (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
                    ).configurationArguments;
                    assert.deepInclude(
                        pushReference,
                        {
                            r__mobilePushApp_key: 'doesNotExist_appKey',
                            r__mobilePushApp_name: 'This App Does Not Exist On Target',
                        },
                        `${action}/${appState}: failing fixture should pair the missing app key and name`
                    );
                    assert.notProperty(
                        cache.getCache().mobilePushApp,
                        pushReference.r__mobilePushApp_key,
                        `${action}/${appState}: referenced app key must not exist in the target cache`
                    );
                }

                const errors = [];
                const originalError = Util.logger.error;
                const originalErrorStack = Util.logger.errorStack;
                /**
                 * Captures deploy errors using the logger contract.
                 *
                 * @param {unknown} message logger message
                 * @returns {import('winston').Logger} logger instance
                 */
                Util.logger.error = function (message) {
                    errors.push(String(message));
                    return this;
                };
                Util.logger.errorStack = (error, message) => {
                    errors.push(`${message}: ${error?.message || error}`);
                    process.exitCode = 1;
                };
                let deploy;
                try {
                    deploy = await handler.deploy('testInstance/testBU', {
                        journey: [journeyKey],
                        mobilePush: [mobilePushKey],
                    });
                } finally {
                    Util.logger.error = originalError;
                    Util.logger.errorStack = originalErrorStack;
                }

                const history = testUtils.getAPIHistory();
                const journeyPosts = (history.post || []).filter(
                    (request) => request.url === '/interaction/v1/interactions/'
                );
                const journeyPuts = (history.put || []).filter((request) =>
                    request.url.startsWith('/interaction/v1/interactions/')
                );
                const mobilePushPosts = (history.post || []).filter(
                    (request) => request.url === '/push/v1/message/'
                );
                const mobilePushPuts = (history.put || []).filter((request) =>
                    request.url.startsWith('/push/v1/message/')
                );

                if (succeeds) {
                    assert.equal(process.exitCode, 0, 'combined deploy should succeed');
                    assert.deepEqual(
                        Object.keys(deploy['testInstance/testBU']?.mobilePush || {}),
                        ['MTk6MTE0OjA'],
                        'the matching mobilePush should resolve by name and update'
                    );
                    assert.deepEqual(
                        Object.keys(deploy['testInstance/testBU']?.journey || {}),
                        [
                            action === 'create'
                                ? 'testNew_temail_notPublished'
                                : 'testExisting_journey_updatecontact',
                        ],
                        `the journey should use the ${action} API path`
                    );
                    assert.deepEqual(
                        mobilePushPuts.map((request) => request.url),
                        ['/push/v1/message/MTk6MTE0OjA'],
                        `${action}/${appState}: matching mobilePush should be updated`
                    );
                    assert.lengthOf(
                        mobilePushPosts,
                        0,
                        `${action}/${appState}: name fallback must not create a duplicate mobilePush`
                    );
                    const expectedJourneyUrl =
                        action === 'create'
                            ? '/interaction/v1/interactions/'
                            : `/interaction/v1/interactions/key:${journeyKey}`;
                    const expectedJourneyWrites = action === 'create' ? journeyPosts : journeyPuts;
                    const oppositeJourneyWrites = action === 'create' ? journeyPuts : journeyPosts;
                    assert.deepEqual(
                        expectedJourneyWrites.map((request) => request.url),
                        [expectedJourneyUrl],
                        `${action}/${appState}: expected Journey write method and path should occur once`
                    );
                    assert.lengthOf(
                        oppositeJourneyWrites,
                        0,
                        `${action}/${appState}: opposite Journey write method must not occur`
                    );
                    const journeyCallout = JSON.parse(expectedJourneyWrites[0].data);
                    const pushActivity = journeyCallout.activities.find(
                        (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
                    );
                    assert.equal(pushActivity.configurationArguments.pushMessageId, 'MTk6MTE0OjA');
                    assert.isEmpty(
                        Object.keys(pushActivity.configurationArguments).filter((field) =>
                            field.startsWith('r__')
                        ),
                        'r__ fields must not be sent'
                    );
                    assert.equal(
                        pushActivity.configurationArguments.application.id,
                        '7d00d57d-0d94-4a5d-85bd-b51a47ba1b9f',
                        'the source app key should miss and the app name fallback should resolve'
                    );
                } else {
                    assert.equal(process.exitCode, 1, 'combined deploy should fail');
                    assert.deepEqual(
                        Object.keys(deploy['testInstance/testBU']?.mobilePush || {}),
                        [],
                        'missing mobilePushApp should prevent mobilePush deployment'
                    );
                    assert.deepEqual(
                        Object.keys(deploy['testInstance/testBU']?.journey || {}),
                        [],
                        'missing mobilePushApp should prevent journey deployment'
                    );
                    const emittedError = errors.join('\n');
                    assert.include(
                        emittedError,
                        'mobilePushApp',
                        `${action}/${appState}: error should identify the missing dependency type`
                    );
                    assert.include(
                        emittedError,
                        'This App Does Not Exist On Target',
                        `${action}/${appState}: error should identify the missing app name after key lookup misses`
                    );
                    assert.lengthOf(
                        journeyPosts,
                        0,
                        `${action}/${appState}: failure must make no Journey POST writes`
                    );
                    assert.lengthOf(
                        journeyPuts,
                        0,
                        `${action}/${appState}: failure must make no Journey PUT writes`
                    );
                    assert.lengthOf(
                        mobilePushPosts,
                        0,
                        `${action}/${appState}: failure must make no mobilePush POST writes`
                    );
                    assert.lengthOf(
                        mobilePushPuts,
                        0,
                        `${action}/${appState}: failure must make no mobilePush PUT writes`
                    );
                }
            });
        }
    });

    describe('Templating ================', () => {
        it('Should create a journey template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['journey']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'journey',
                ['testExisting_journey_Quicksend'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.journey ? Object.keys(result.journey).length : 0,
                1,
                'only one journey expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'template'),
                'returned template JSON was not equal expected'
            );

            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'journey',
                ['testExisting_journey_Quicksend'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'build'),
                'returned deployment JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should only keep mobile references of activities without an asset in the template and in the build', async () => {
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Push']
            );
            const journeyPath =
                'retrieve/testInstance/testBU/journey/testExisting_journey_Push.journey-meta.json';
            const journey = await fs.readJson(journeyPath);
            const pushActivity = journey.activities.find(
                (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
            );
            const pushArguments = pushActivity.configurationArguments;
            assert.containsAllKeys(pushArguments, ['r__asset_key', 'r__mobilePush_key']);
            const pushArgumentsWithoutAsset = { ...pushArguments };
            delete pushArgumentsWithoutAsset.r__asset_key;
            const smsArguments = {
                messageId: 'rawId',
                r__mobileMessage_key: 'smsKey',
                r__mobileMessage_name: 'smsName',
            };
            journey.activities = [
                {
                    ...pushActivity,
                    configurationArguments: { ...pushArguments, pushMessageId: 'rawId' },
                },
                { ...pushActivity, configurationArguments: pushArgumentsWithoutAsset },
                {
                    ...pushActivity,
                    type: 'SMSSYNC',
                    configurationArguments: { ...smsArguments, r__asset_key: 'smsAsset' },
                },
                { ...pushActivity, type: 'SMSSYNC', configurationArguments: smsArguments },
            ];
            await fs.writeJson(journeyPath, journey);

            const templated = await handler.buildTemplate(
                'testInstance/testBU',
                'journey',
                ['testExisting_journey_Push'],
                ['testSourceMarket']
            );
            assert.lengthOf(templated.journey, 1, 'one journey template expected');
            await handler.buildDefinition(
                'testInstance/testBU',
                'journey',
                ['testExisting_journey_Push'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'build should not have thrown an error');

            for (const built of [
                await testUtils.getActualTemplateJson('testExisting_journey_Push', 'journey'),
                await testUtils.getActualDeployJson('testTemplated_journey_Push', 'journey'),
            ]) {
                const [pushWithAsset, pushWithoutAsset, smsWithAsset, smsWithoutAsset] =
                    /** @type {ReturnType<JSON['parse']>} */ (built).activities.map(
                        (activity) => activity.configurationArguments
                    );
                assert.containsAllKeys(pushWithAsset, [
                    'r__asset_key',
                    'r__mobilePushApp_key',
                    'r__mobilePushApp_name',
                ]);
                assert.doesNotHaveAnyKeys(pushWithAsset, [
                    'r__mobilePush_key',
                    'r__mobilePush_name',
                    'pushMessageId',
                ]);
                assert.containsAllKeys(pushWithoutAsset, [
                    'r__mobilePush_key',
                    'r__mobilePush_name',
                ]);
                assert.hasAllKeys(smsWithAsset, ['r__asset_key']);
                assert.deepEqual(smsWithoutAsset, smsArguments);
            }
        });

        it('Should know the email dedupe and push configurationArguments fields when templating', async () => {
            await handler.retrieve(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Push']
            );
            const journeyPath =
                'retrieve/testInstance/testBU/journey/testExisting_journey_Push.journey-meta.json';
            const journey = await fs.readJson(journeyPath);
            const pushArguments = journey.activities.find(
                (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
            ).configurationArguments;
            // the definition is per path, so the email dedupe fields can be checked on the same activity
            pushArguments.dedupeEnabled = true;
            pushArguments.dedupeWindowMinutes = 60;
            pushArguments.keys = String.raw`[{"key":"k1","value":"%%=AttributeValue(\"k1\")=%%"}]`;
            await fs.writeJson(journeyPath, journey);
            const fields = [
                'dedupeEnabled',
                'dedupeWindowMinutes',
                'name',
                'mobilePushReportingName',
                'campaignId',
                'templateType',
                'startDate',
                'endDate',
                'scheduledTimezone',
                'scheduledTzOffset',
                'sendWindowStartTime',
                'sendWindowEndTime',
                'sendWindowTimeZone',
                'sendAudienceMode',
                'iosBadge',
                'sound',
                'keys',
                'interactiveNotification',
                'isPushCopyToInbox',
                'pushCopyToInboxScheduledTimezone',
                'pushCopyToInboxScheduledTzOffset',
                'jbWaitUntilEventKey',
                'followedByWaitUntil',
                'engagementCriteria',
            ];
            assert.containsAllKeys(pushArguments, fields);

            const unknownFields = [];
            const originalVerbose = Util.logger.verbose;
            /**
             * Captures the "not in metadata info" messages while preserving logger behavior.
             *
             * @param {unknown} message logger message
             * @returns {import('winston').Logger} logger instance
             */
            Util.logger.verbose = function (message) {
                if (typeof message === 'string' && message.includes('not in metadata info')) {
                    unknownFields.push(message);
                }
                return originalVerbose.call(Util.logger, message);
            };
            try {
                await handler.buildTemplate(
                    'testInstance/testBU',
                    'journey',
                    ['testExisting_journey_Push'],
                    ['testSourceMarket']
                );
            } finally {
                Util.logger.verbose = originalVerbose;
            }
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            const reported = fields.filter((field) =>
                unknownFields.some((message) =>
                    message.includes(`activities[].configurationArguments.${field} `)
                )
            );
            assert.deepEqual(reported, [], 'fields should be in the journey definition');

            const templated = /** @type {ReturnType<JSON['parse']>} */ (
                await testUtils.getActualTemplateJson('testExisting_journey_Push', 'journey')
            ).activities.find(
                (activity) => activity.type === 'PUSHNOTIFICATIONACTIVITY'
            ).configurationArguments;
            assert.equal(templated.keys, pushArguments.keys, 'keys should be kept as is');
            assert.containsAllKeys(templated, fields);
        });

        it('Should only follow mobile references of activities without an asset with --dependencies', () => {
            const journey = {
                activities: [
                    {
                        type: 'PUSHNOTIFICATIONACTIVITY',
                        configurationArguments: {
                            r__asset_key: 'someAsset',
                            r__mobilePush_key: 'pushWithAsset',
                            r__mobilePushApp_key: 'someApp',
                        },
                    },
                    {
                        type: 'PUSHNOTIFICATIONACTIVITY',
                        configurationArguments: { r__mobilePush_key: 'pushWithoutAsset' },
                    },
                    {
                        type: 'SMSSYNC',
                        configurationArguments: {
                            r__asset_key: 'someAsset',
                            r__mobileMessage_key: 'smsWithAsset',
                        },
                    },
                    {
                        type: 'SMSSYNC',
                        configurationArguments: { r__mobileMessage_key: 'smsWithoutAsset' },
                    },
                    { type: 'WAIT' },
                ],
            };
            const before = structuredClone(journey);
            /**
             * Finds the dependencies in the same way as getDependentFiles.
             *
             * @param {string} type dependent type
             * @returns {string[]} keys
             */
            const getKeys = (type) =>
                Journey.definition.dependencyGraph[type].flatMap(
                    (field) => Journey.getNestedValue(journey, field, type) || []
                );
            assert.deepEqual(getKeys('mobilePush'), ['pushWithoutAsset']);
            assert.deepEqual(getKeys('mobileMessage'), ['smsWithoutAsset']);
            assert.deepEqual(getKeys('mobilePushApp'), ['someApp']);
            assert.deepEqual(getKeys('asset'), ['someAsset']);
            assert.deepEqual(journey, before, 'the journey itself should not be changed');
        });

        it('Should create a journey template via buildTemplate with --dependencies', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['journey', 'asset']);
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

            handler.setOptions({ dependencies: true, retrieve: true });

            // GIVEN there is a template
            const templatedItems = await handler.buildTemplate(
                'testInstance/testBU',
                'journey',
                ['testExisting_journey_Quicksend', 'testExisting_journey_Multistep'],
                ['testSourceMarket']
            );
            // WHEN
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

            assert.deepEqual(
                Object.keys(templatedItems),
                [
                    'asset',
                    'dataExtension',
                    'domainVerification',
                    'event',
                    'journey',
                    'sendClassification',
                    'senderProfile',
                ],
                'expected specific types to be templated'
            );

            // journey
            assert.deepEqual(
                templatedItems.journey.map((item) => item.key),
                ['{{{prefix}}}journey_Multistep', '{{{prefix}}}journey_Quicksend'],
                'expected specific journeys to be templated'
            );
            // event
            assert.deepEqual(
                templatedItems.event.map((item) => item.eventDefinitionKey),
                [
                    'DEAudience-11be962d-064c-83d9-2804-7d1befc10325',
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                ],
                'expected specific events to be templated'
            );
            // dataExtension
            assert.deepEqual(
                templatedItems.dataExtension.map((item) => item.CustomerKey),
                [
                    '{{{prefix}}}DomainExclusion',
                    '{{{prefix}}}journey_Multistep',
                    '{{{prefix}}}journey_Quicksend',
                ],
                'expected specific dataExtensions to be templated'
            );
            // domainVerification
            assert.deepEqual(
                templatedItems.domainVerification.map((item) => item.domain),
                ['joern.berkefeld+test@accenture.com', 'joern.berkefeld@accenture.com'],
                'expected specific domainVerifications to be templated'
            );
            // senderProfile
            assert.deepEqual(
                templatedItems.senderProfile.map((item) => item.CustomerKey),
                ['{{{prefix}}}senderProfile'],
                'expected specific assets to be templated'
            );
            // sendClassification
            assert.deepEqual(
                templatedItems.sendClassification.map((item) => item.CustomerKey),
                ['{{{prefix}}}sendClassification'],
                'expected specific sendClassifications to be templated'
            );
            // asset
            assert.deepEqual(
                templatedItems.asset.map((item) => item.customerKey),
                [
                    '{{{prefix}}}asset_htmlblock',
                    '{{{prefix}}}htmlblock 3 spaces',
                    '{{{prefix}}}htmlblock1',
                    '{{{prefix}}}htmlblock2',
                ],
                'expected specific assets to be templated'
            );
        });
    });

    describe('Delete ================', () => {
        it('Should NOT delete the item due to missing version', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'journey',
                'testExisting_journey_Multistep'
            );
            // THEN
            assert.equal(process.exitCode, 1, 'delete should have thrown an error');

            assert.equal(isDeleted, false, 'should not have deleted the item');
            return;
        });

        it('Should NOT delete the item due to unknown version', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'journey',
                'testExisting_journey_Multistep/2'
            );
            // THEN
            assert.equal(process.exitCode, 1, 'delete should have thrown an error');

            assert.equal(isDeleted, false, 'should not have deleted the item');
            return;
        });

        it('Should delete the item with exact version', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'journey',
                'testExisting_journey_Multistep/1'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

            assert.equal(isDeleted, true, 'should have deleted the item');
            return;
        });

        it('Should delete the item with all versions', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey(
                'testInstance/testBU',
                'journey',
                'testExisting_journey_Multistep/*'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

            assert.equal(isDeleted, true, 'should have deleted the item');
            return;
        });

        it('Should delete 2 items with exact version', async () => {
            // WHEN
            const isDeleted = await handler.deleteByKey('testInstance/testBU', 'journey', [
                'testExisting_journey_Quicksend',
                'testExisting_temail',
                'testExisting_journey_Multistep/1',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

            assert.equal(isDeleted, true, 'should have deleted the item');
            return;
        });

        it('Should confirm that the transactionalEmail was deleted together with its transactional journey and skip deleting it again', async () => {
            // GIVEN SFMC deleted the transactionalEmail together with the published journey
            testUtils.mockRESTError(
                '/messaging/v1/email/definitions/testExisting_temail',
                404,
                {
                    message: 'Unable to find Definition',
                    errorcode: 30003,
                },
                'get'
            );
            // WHEN
            const { result, messages } = await testUtils.deleteCapturing(
                ['info', 'warn', 'error'],
                {
                    journey: ['testExisting_temail'],
                    transactionalEmail: ['testExisting_temail'],
                }
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');
            assert.equal(result, true, 'should have deleted the item');
            assert.include(messages, ' - deleted journey: testExisting_temail');
            assert.include(
                messages,
                ' - deleted transactionalEmail testExisting_temail together with journey testExisting_temail'
            );
            assert.include(
                messages,
                ' - skipping deletion of transactionalEmail testExisting_temail: already deleted together with journey testExisting_temail'
            );
            assert.isFalse(
                messages.some((msg) => msg.includes('SFMC auto-deletes')),
                'unchecked cascade message should not be logged'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'delete',
                    '/messaging/v1/email/definitions/testExisting_temail',
                    false,
                    true
                ),
                'transactionalEmail should not have been deleted a second time'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
        });

        it('Should delete the transactionalEmail that SFMC kept after deleting its transactional journey', async () => {
            // GIVEN the transactionalEmail still exists after the journey delete (journey had been turned into a draft)
            // WHEN
            const { result, messages } = await testUtils.deleteCapturing(
                ['info', 'warn', 'error'],
                'journey',
                'testExisting_temail'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'delete should not have thrown an error');
            assert.equal(result, true, 'should have deleted the item');
            assert.include(
                messages,
                ' - transactionalEmail testExisting_temail was not deleted together with journey testExisting_temail and would block reusing its key. Deleting it as well.'
            );
            assert.include(messages, ' - deleted transactionalEmail: testExisting_temail');
            assert.isTrue(
                testUtils
                    .getAPIHistory()
                    .delete.some(
                        (call) => call.url === '/messaging/v1/email/definitions/testExisting_temail'
                    ),
                'orphaned transactionalEmail should have been deleted'
            );
        });
    });

    describe('ReplaceContentBlockByX ================', () => {
        it('Should replace references with ContentBlockByName w/o deploy', async () => {
            handler.setOptions({ skipDeploy: true });

            // WHEN
            const replace = await handler.replaceCbReference(
                'testInstance/testBU',
                {
                    journey: null,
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

            // check if conversions happened
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-name'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                39,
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

            // check if conversions happened
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-id'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                39,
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

            // check if conversions happened
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_journey_Quicksend', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-quicksend-rcb-key'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                39,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Publish ================', () => {
        it(`Should not publish a transactional journey by key that is already published but instead trigger a refresh`, async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_temail']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');

            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_temail'],
                'should not have published any journey but instead triggered a refresh'
            );

            // get callouts
            const pauseCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/transactional/pause'
            );
            const resumeCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/transactional/resume'
            );
            const pauseResumeResponse = {
                definitionId: 'dsfdsafdsa-922c-4568-85a5-e5cc77efc3be',
            };
            // confirm responses
            assert.deepEqual(
                pauseCallout,
                pauseResumeResponse,
                'pause-payload JSON was not equal expected'
            );
            assert.deepEqual(
                resumeCallout,
                pauseResumeResponse,
                'resume-payload JSON was not equal expected'
            );

            // confirm transactionalEmail was downloaded
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-transactionalEmail'),
                'returned JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail', 'transactionalEmail'),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'get'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                40,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a transactional journey by key', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_temail_notPublished']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_temail_notPublished'],
                'should have published the right journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/transactional/create'
            );
            // confirm callouts
            assert.deepEqual(
                publishCallout,
                {
                    definitionId: 'd4a900fe-3a8f-4cc5-9a49-81286e3e2cd2',
                },
                'publish-payload JSON was not equal expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_temail_notPublished', 'journey'),
                await testUtils.getExpectedJson('9999999', 'journey', 'get-published'),
                'returned JSON was not equal expected'
            );

            // confirm transactionalEmail was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_temail_notPublished',
                    'transactionalEmail'
                ),
                await testUtils.getExpectedJson('9999999', 'transactionalEmail', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                38,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by key (auto-picks latest version)', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have published the right journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );
            // confirm event was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by id w/ version', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const { result: publish, messages: warns } = await testUtils.runCapturing('warn', () =>
                handler.publish(
                    'testInstance/testBU',
                    ['journey'],
                    ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // the skipStatusCheck warning names the resolved journey instead of the lookup id
            assert.include(
                warns,
                ' - Skipping status check for publishing journey testExisting_journey_Multistep (testExisting_journey_Multistep/1) due to --skipStatusCheck flag',
                'skipStatusCheck warning should show name, key and version of the journey'
            );
            // retrieve result: the journey key, not the id/version input
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have returned the journey key of the published journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );
            // confirm event was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by key w/ version and return the journey key', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep/1']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result: the journey key, not the key/version input
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have returned the journey key of the published journey'
            );
            // the requested version is published, not the latest one (3)
            const publishUrls = testUtils
                .getWriteRequests()
                .map((call) => call.url)
                .filter((url) => url.startsWith('/interaction/v1/interactions/publishAsync/'));
            assert.deepEqual(
                publishUrls,
                [
                    '/interaction/v1/interactions/publishAsync/0175b971-71a3-4d8e-98ac-48121f3fbf4f?versionNumber=1',
                ],
                'should have published version 1 of the journey'
            );
            // confirm event was downloaded by the re-retrieve
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not publish a multi-step journey by id w/ version that is already published and name it by key and name', async () => {
            testUtils.mockRESTError(
                '/interaction/v1/interactions/publishAsync/',
                400,
                { message: 'Cannot publish interaction in Published status.' },
                'post'
            );
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const { result: publish, messages: infos } = await testUtils.runCapturing('info', () =>
                handler.publish(
                    'testInstance/testBU',
                    ['journey'],
                    ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                [],
                'should not have published any journey'
            );
            // the message names the resolved journey instead of repeating the lookup id and version
            const publishedMessage = infos.find((message) =>
                message.includes('is already published.')
            );
            assert.equal(
                publishedMessage,
                ' - journey testExisting_journey_Multistep (testExisting_journey_Multistep/1) is already published.',
                'already-published message should show name, key and version of the journey'
            );
            assert.notInclude(
                publishedMessage,
                '0175b971-71a3-4d8e-98ac-48121f3fbf4f',
                'already-published message should not show the journey id'
            );
            assert.notInclude(publishedMessage, '/1/1', 'version should not be doubled');
            return;
        });

        it('Should name a multi-step journey by key and name if publishing it by id w/ version fails', async () => {
            testUtils.mockRESTError(
                '/interaction/v1/interactions/publishAsync/',
                400,
                { message: 'Some unexpected error' },
                'post'
            );
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const { result: publish, messages: errors } = await testUtils.runCapturing(
                'error',
                () =>
                    handler.publish(
                        'testInstance/testBU',
                        ['journey'],
                        ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                    )
            );
            // THEN
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                [],
                'should not have published any journey'
            );
            assert.include(
                errors,
                'Failed to publish journey testExisting_journey_Multistep (testExisting_journey_Multistep): Some unexpected error',
                'failure message should show name and key of the journey'
            );
            assert.isFalse(
                errors.some((message) => message.includes('0175b971-71a3-4d8e-98ac-48121f3fbf4f')),
                'failure message should not show the journey id'
            );
            return;
        });

        it('Should publish a journey by id but w/o version (auto-picks latest version)', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result: the journey key, not the id input
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have returned the journey key of the published journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                33,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by id w/ version with failing status check', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-failed.json',
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );

            handler.setOptions({ skipStatusCheck: false, _runningTest: true });
            // WHEN
            /** @type {string[]} */
            let infos = [];
            const { result: publish, messages: warns } = await testUtils.runCapturing(
                'warn',
                async () => {
                    const captured = await testUtils.runCapturing('info', () =>
                        handler.publish(
                            'testInstance/testBU',
                            ['journey'],
                            ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                        )
                    );
                    infos = captured.messages;
                    return captured.result;
                }
            );
            // THEN
            assert.equal(process.exitCode, 1, 'publish should have thrown an error');
            // a failed publish keeps showing the API's warnings as warnings
            assert.include(warns, '    Warnings:', 'warnings header should be logged as warn');
            assert.include(
                warns,
                '      #1: Last modified date for email activity is more then 6 months ago. Please review the content or use path optimizer to test it.',
                'warning text should be logged as warn without gray'
            );
            assert.isFalse(
                infos.some((message) => message.includes('Suggestions from Salesforce')),
                'failed publish should not show suggestions'
            );
            // retrieve result
            assert.equal(
                publish['testInstance/testBU']?.journey.length,
                0,
                'should have not published the journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by id w/ version with successful status check but with warnings', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-successWarnings.json',
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );

            handler.setOptions({ skipStatusCheck: false, _runningTest: true });
            // WHEN
            /** @type {string[]} */
            let infos = [];
            const { result: publish, messages: warns } = await testUtils.runCapturing(
                'warn',
                async () => {
                    const captured = await testUtils.runCapturing('info', () =>
                        handler.publish(
                            'testInstance/testBU',
                            ['journey'],
                            ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                        )
                    );
                    infos = captured.messages;
                    return captured.result;
                }
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            assertSuggestionsLoggedAsGrayInfo(infos, warns);
            // retrieve result
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have published the journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );
            // confirm event was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                34,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should publish a journey by id w/ version with successful status check', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-success.json',
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );

            handler.setOptions({ skipStatusCheck: false, _runningTest: true });
            // WHEN
            const publish = await handler.publish(
                'testInstance/testBU',
                ['journey'],
                ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'publish should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                publish['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have published the journey'
            );

            // get callouts
            const publishCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/publishAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                publishCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'publish-callout'),
                'publish-payload JSON was not equal expected'
            );
            // confirm event was downloaded
            assert.deepEqual(
                await testUtils.getActualJson(
                    'DEAudience-2e3c73b6-48cc-2ec0-5522-48636e1a236e',
                    'event'
                ),
                await testUtils.getExpectedJson('9999999', 'event', 'get-published'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                34,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Validate ================', () => {
        it('Should not validate a transactional journey by key', async () => {
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const validate = await handler.validate(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_temail_notPublished']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                [],
                'should not have validated any journey'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                1,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not validate a transactional journey by id w/ version and name it by key and name', async () => {
            handler.setOptions({ skipStatusCheck: true });
            const infos = [];
            const originalInfo = Util.logger.info;
            Util.logger.info = (message) => {
                infos.push(String(message));
                return originalInfo.call(Util.logger, message);
            };
            // WHEN
            let validate;
            try {
                validate = await handler.validate(
                    'testInstance/testBU',
                    ['journey'],
                    ['id:d4a900fe-3a8f-4cc5-9a49-81286e3e2cd2/1']
                );
            } finally {
                Util.logger.info = originalInfo;
            }
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                [],
                'should not have validated any journey'
            );
            // the skip message names the resolved journey instead of repeating the lookup id
            const skipMessage = infos.find((message) => message.includes('☇ skipping journey'));
            assert.include(
                skipMessage,
                'skipping journey testExisting_temail_notPublished (testExisting_temail_notPublished): type Transactional not supported yet by validate method',
                'skip message should show name and key of the journey'
            );
            assert.notInclude(
                skipMessage,
                'd4a900fe-3a8f-4cc5-9a49-81286e3e2cd2',
                'skip message should not show the journey id'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                1,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should validate a multi-step journey but not the transactional journey by key', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-success.json',
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const validate = await handler.validate(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_temail_notPublished', 'testExisting_journey_Multistep']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should not have validated any journey'
            );
            // without a version the latest version (3) is validated
            const validateUrls = testUtils
                .getWriteRequests()
                .map((call) => call.url)
                .filter((url) => url.startsWith('/interaction/v1/interactions/validateAsync/'));
            assert.deepEqual(
                validateUrls,
                [
                    '/interaction/v1/interactions/validateAsync/0175b971-71a3-4d8e-98ac-48121f3fbf4f?versionNumber=3',
                ],
                'should have validated the latest version of the journey'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should validate a journey by key w/ version and return the journey key', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-success.json',
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );
            handler.setOptions({ skipStatusCheck: true });
            // WHEN
            const validate = await handler.validate(
                'testInstance/testBU',
                ['journey'],
                ['testExisting_journey_Multistep/1']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            // retrieve result: the journey key, not the key/version input
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have returned the journey key of the validated journey'
            );
            // the requested version is validated, not the latest one (3)
            const validateUrls = testUtils
                .getWriteRequests()
                .map((call) => call.url)
                .filter((url) => url.startsWith('/interaction/v1/interactions/validateAsync/'));
            assert.deepEqual(
                validateUrls,
                [
                    '/interaction/v1/interactions/validateAsync/0175b971-71a3-4d8e-98ac-48121f3fbf4f?versionNumber=1',
                ],
                'should have validated version 1 of the journey'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should validate a journey by id but w/o version (auto-picks latest version)', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-success.json',
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );
            // WHEN
            const validate = await handler.validate(
                'testInstance/testBU',
                ['journey'],
                ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            // retrieve result
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have validateed the right journey'
            );

            // get callouts
            const validateCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/validateAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                validateCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'validate-callout'),
                'validate-payload JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should validate a journey by id w/ version with successful status check but with warnings', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-successWarnings.json',
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );

            handler.setOptions({ _runningTest: true });
            // WHEN
            /** @type {string[]} */
            let infos = [];
            const { result: validate, messages: warns } = await testUtils.runCapturing(
                'warn',
                async () => {
                    const captured = await testUtils.runCapturing('info', () =>
                        handler.validate(
                            'testInstance/testBU',
                            ['journey'],
                            ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
                        )
                    );
                    infos = captured.messages;
                    return captured.result;
                }
            );
            // THEN
            assert.equal(process.exitCode, 0, 'validate should not have thrown an error');
            assertSuggestionsLoggedAsGrayInfo(infos, warns);
            // retrieve result
            assert.deepEqual(
                validate['testInstance/testBU']?.journey,
                ['testExisting_journey_Multistep'],
                'should have validated the journey'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should validate a journey by id w/ version with failing status check', async () => {
            await testUtils.copyFile(
                'interaction/v1/interactions/publishStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response-failed.json',
                'interaction/v1/interactions/validateStatus/45f06c0a-3ed2-48b2-a6a8-b5119253f01c/get-response.json'
            );

            handler.setOptions({ _runningTest: true });
            // WHEN
            const validate = await handler.validate(
                'testInstance/testBU',
                ['journey'],
                ['id:0175b971-71a3-4d8e-98ac-48121f3fbf4f/1']
            );
            // THEN
            assert.equal(process.exitCode, 1, 'validate should have thrown an error');
            // retrieve result
            assert.equal(
                validate['testInstance/testBU']?.journey.length,
                0,
                'should have not validated the journey'
            );

            // get callouts
            const validateCallout = testUtils.getRestCallout(
                'post',
                '/interaction/v1/interactions/validateAsync/%'
            );
            // confirm created item
            assert.deepEqual(
                validateCallout,
                await testUtils.getExpectedJson('9999999', 'journey', 'validate-callout'),
                'validate-payload JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Refresh ================', () => {
        it('Should refresh all active journeys');

        it('Should refresh a specifc multi-step journey by key', async () => {
            // WHEN
            const replace = await handler.refresh('testInstance/testBU', {
                journey: ['testExisting_journey_Multistep'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'refresh should not have thrown an error');
            // retrieve result

            assert.deepEqual(
                replace['testInstance/testBU'].journey,
                ['testExisting_journey_Multistep'],
                'should have found the right journeys that need updating'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should refresh a specifc transactional send journey by key', async () => {
            // WHEN
            const replace = await handler.refresh('testInstance/testBU', {
                journey: ['testExisting_temail'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'refresh should not have thrown an error');
            // retrieve result

            assert.deepEqual(
                replace['testInstance/testBU'].journey,
                ['testExisting_temail'],
                'should have found the right journeys that need updating'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                39,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should refresh a specifc cross type journeys by key', async () => {
            // WHEN
            const replace = await handler.refresh('testInstance/testBU', {
                journey: ['testExisting_temail', 'testExisting_journey_Multistep'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'refresh should not have thrown an error');
            // retrieve result

            assert.deepEqual(
                replace['testInstance/testBU'].journey,
                ['testExisting_temail', 'testExisting_journey_Multistep'],
                'should have found the right journeys that need updating'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                44,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Audit ================', () => {
        it('Should show audit log of a transactional journey and version', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_temail/2'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'audit should not have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                ['testExisting_temail'],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                2,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });

        it('Should show audit log of a transactional journey with all its versions', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_temail'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'audit should not have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                ['testExisting_temail'],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                3,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });

        it('Should not show audit log of a transactional journey with a too high version', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_temail/99'],
            });
            // THEN
            assert.equal(process.exitCode, 404, 'audit should have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                [],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                2,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });

        it('Should show audit log of a multi-step journey and version', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_journey_Multistep/1'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'audit should not have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                ['testExisting_journey_Multistep'],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                2,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });

        it('Should show audit log of a multi-step journey with all its versions', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_journey_Multistep'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'audit should not have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                ['testExisting_journey_Multistep'],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });

        it('Should show audit log of a multi-step journey with all its versions via /*', async () => {
            const audit = await handler.audit('testInstance/testBU', {
                journey: ['testExisting_journey_Multistep'],
            });
            // THEN
            assert.equal(process.exitCode, 0, 'audit should not have thrown an error');

            assert.deepEqual(
                audit['testInstance/testBU'].journey,
                ['testExisting_journey_Multistep'],
                'should have returned the right journeys'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            return;
        });
    });

    describe('Several keys with different versions in one call ================', () => {
        /** @type {{client: typeof Journey.client, retrieveForCache: typeof Journey.retrieveForCache, info: typeof Util.logger.info}} */
        let original;
        /** @type {string[]} */
        let infos;
        /** @type {string[]} */
        let requests;

        /**
         * the request of keyA resolves after the one of keyB, so keyB's callback runs while keyA is still waiting
         *
         * @param {string} uri requested uri
         * @returns {Promise.<object>} empty API response or one audit log entry
         */
        const delayedResponse = async (uri) => {
            requests.push(uri);
            await new Promise((resolve) => setTimeout(resolve, uri.includes('id-A') ? 50 : 0));
            const versionNumber = uri.split('versionNumber=', 2)[1];
            return {
                items: [
                    {
                        action: 'Publish',
                        versionNumber,
                        timeStamp: '2026-12-08T10:00:00.000',
                        user: { name: 'tester' },
                        key: uri.includes('id-A') ? 'keyA' : 'keyB',
                        name: uri.includes('id-A') ? 'Journey A' : 'Journey B',
                    },
                ],
            };
        };

        beforeEach(() => {
            original = {
                client: Journey.client,
                retrieveForCache: Journey.retrieveForCache,
                info: Util.logger.info,
            };
            infos = [];
            requests = [];
            Journey.client = /** @type {typeof Journey.client} */ (
                /** @type {unknown} */ ({
                    rest: { post: delayedResponse, getBulk: delayedResponse },
                })
            );
            Util.logger.info = /** @type {typeof Util.logger.info} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        infos.push(message);
                    }
                )
            );
        });

        afterEach(() => {
            Journey.client = original.client;
            Journey.retrieveForCache = original.retrieveForCache;
            Util.logger.info = original.info;
        });

        it('Should pause each journey with its own version', async () => {
            const paused = await Journey.pause(['keyA/1', 'keyB/3'], getJourneyCache('Published'));

            assert.sameMembers(paused, ['keyA', 'keyB'], 'both journeys should be paused');
            assert.sameMembers(requests, [
                '/interaction/v1/interactions/pause/id-A?versionNumber=1',
                '/interaction/v1/interactions/pause/id-B?versionNumber=3',
            ]);
            assert.include(infos, ' - 🛑 paused journey keyA/1 / Journey A');
            assert.include(infos, ' - 🛑 paused journey keyB/3 / Journey B');
        });

        it('Should resume each journey with its own version', async () => {
            const resumed = await Journey.execute(['keyA/1', 'keyB/3'], getJourneyCache('Paused'));

            assert.sameMembers(resumed, ['keyA', 'keyB'], 'both journeys should be resumed');
            assert.sameMembers(requests, [
                '/interaction/v1/interactions/resume/id-A?versionNumber=1',
                '/interaction/v1/interactions/resume/id-B?versionNumber=3',
            ]);
            assert.include(infos, ' - ✅ resumed journey keyA/1');
            assert.include(infos, ' - ✅ resumed journey keyB/3');
        });

        it('Should show error code and text of SFMC if a multi-step journey cannot be resumed', async () => {
            // GIVEN SFMC refuses to resume keyA with a reason and the request for keyB fails without a response
            Journey.client = /** @type {typeof Journey.client} */ (
                /** @type {unknown} */ ({
                    rest: {
                        post: async (/** @type {string} */ uri) => {
                            const ex = new Error('Request failed with status code 400');
                            if (uri.includes('id-A')) {
                                Object.assign(ex, {
                                    response: {
                                        status: 400,
                                        data: {
                                            message: 'Journey cannot be resumed',
                                            errorcode: 30000,
                                        },
                                    },
                                });
                            }
                            throw ex;
                        },
                    },
                })
            );
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const originalError = Util.logger.error;
            Util.logger.error = /** @type {typeof Util.logger.error} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let resumed;
            try {
                resumed = await Journey.execute(['keyA/1', 'keyB/3'], getJourneyCache('Paused'));
            } finally {
                Util.logger.error = originalError;
            }
            // THEN
            assert.deepEqual(resumed, [], 'no journey should be resumed');
            assert.include(
                messages,
                ' - Resuming journey keyA / Journey A failed: Request failed with status code 400: Journey cannot be resumed (Code 30000)'
            );
            assert.include(
                messages,
                ' - Resuming journey keyB / Journey B failed: Request failed with status code 400'
            );
        });

        it('Should show error code and text of SFMC if a multi-step journey cannot be paused', async () => {
            // GIVEN SFMC refuses to pause keyA with a reason and the request for keyB fails without a response
            Journey.client = /** @type {typeof Journey.client} */ (
                /** @type {unknown} */ ({
                    rest: {
                        post: async (/** @type {string} */ uri) => {
                            const ex = new Error('Request failed with status code 400');
                            if (uri.includes('id-A')) {
                                Object.assign(ex, {
                                    response: {
                                        status: 400,
                                        data: {
                                            message: 'Journey cannot be paused',
                                            errorcode: 30000,
                                        },
                                    },
                                });
                            }
                            throw ex;
                        },
                    },
                })
            );
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const originalError = Util.logger.error;
            Util.logger.error = /** @type {typeof Util.logger.error} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let paused;
            try {
                paused = await Journey.pause(['keyA/1', 'keyB/3'], getJourneyCache('Published'));
            } finally {
                Util.logger.error = originalError;
            }
            // THEN
            assert.deepEqual(paused, [], 'no journey should be paused');
            assert.include(
                messages,
                ' - Pausing journey keyA / Journey A failed: Request failed with status code 400: Journey cannot be paused (Code 30000)'
            );
            assert.include(
                messages,
                ' - Pausing journey keyB / Journey B failed: Request failed with status code 400'
            );
        });

        it('Should show error code and text of SFMC if a transactional journey cannot be paused', async () => {
            // GIVEN keyA is a transactional journey and SFMC refuses to pause it with a reason
            const journeyCache = getJourneyCache('Published');
            journeyCache.metadata.keyA.definitionType = 'Transactional';
            Journey.client = /** @type {typeof Journey.client} */ (
                /** @type {unknown} */ ({
                    rest: {
                        post: async () => {
                            throw Object.assign(new Error('Request failed with status code 400'), {
                                response: {
                                    status: 400,
                                    data: {
                                        errors: [
                                            {
                                                errorCode: '30000',
                                                developerMessage: 'Definition cannot be paused',
                                                additionalInfo: {},
                                            },
                                        ],
                                    },
                                },
                            });
                        },
                    },
                })
            );
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const originalError = Util.logger.error;
            Util.logger.error = /** @type {typeof Util.logger.error} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let paused;
            try {
                paused = await Journey.pause(['keyA'], journeyCache);
            } finally {
                Util.logger.error = originalError;
            }
            // THEN
            assert.deepEqual(paused, [], 'the journey should not be paused');
            assert.include(
                messages,
                ' - Pausing journey keyA / Journey A failed: Request failed with status code 400: Definition cannot be paused (Code 30000)'
            );
        });

        it('Should skip a journey that is already running on resume and return its key', async () => {
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const original = Util.logger.info;
            Util.logger.info = /** @type {typeof Util.logger.info} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let resumed;
            try {
                resumed = await Journey.execute(['keyA'], getJourneyCache('Published'));
            } finally {
                Util.logger.info = original;
            }
            // THEN
            assert.deepEqual(
                resumed,
                ['keyA'],
                'the running journey should be returned as resumed'
            );
            assert.deepEqual(requests, [], 'no request should be sent');
            assert.include(
                messages,
                ' - Skipping journey keyA / Journey A: it is already running, nothing to resume.'
            );
        });

        it('Should refuse to resume a journey that is neither paused nor running', async () => {
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const original = Util.logger.error;
            Util.logger.error = /** @type {typeof Util.logger.error} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let resumed;
            try {
                resumed = await Journey.execute(['keyA'], getJourneyCache('Draft'));
            } finally {
                Util.logger.error = original;
            }
            // THEN
            assert.deepEqual(resumed, [], 'the journey should not be resumed');
            assert.deepEqual(requests, [], 'no request should be sent');
            assert.include(
                messages,
                ' - Resuming journey keyA / Journey A failed: only paused journeys can be resumed (status: Draft).'
            );
        });

        it('Should skip a journey that is already paused on pause and return its key', async () => {
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const original = Util.logger.info;
            Util.logger.info = /** @type {typeof Util.logger.info} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let paused;
            try {
                paused = await Journey.pause(['keyA'], getJourneyCache('Paused'));
            } finally {
                Util.logger.info = original;
            }
            // THEN
            assert.deepEqual(paused, ['keyA'], 'the paused journey should be returned as paused');
            assert.deepEqual(requests, [], 'no request should be sent');
            assert.include(messages, ' - Skipping journey keyA / Journey A: it is already paused.');
        });

        it('Should refuse to pause a journey that is neither published nor paused', async () => {
            // WHEN
            /** @type {string[]} */
            const messages = [];
            const original = Util.logger.error;
            Util.logger.error = /** @type {typeof Util.logger.error} */ (
                /** @type {unknown} */ (
                    (/** @type {string} */ message) => {
                        messages.push(message);
                    }
                )
            );
            let paused;
            try {
                paused = await Journey.pause(['keyA'], getJourneyCache('Draft'));
            } finally {
                Util.logger.error = original;
            }
            // THEN
            assert.deepEqual(paused, [], 'the journey should not be paused');
            assert.deepEqual(requests, [], 'no request should be sent');
            assert.include(
                messages,
                ' - Pausing journey keyA / Journey A failed: only published journeys can be paused (status: Draft).'
            );
        });

        it('Should stop each journey with its own version', async () => {
            Journey.retrieveForCache = async () => getJourneyCache('Published');

            const stopped = await Journey.stop(['keyA/1', 'keyB/3']);

            assert.sameMembers(stopped, ['keyA', 'keyB'], 'both journeys should be stopped');
            assert.sameMembers(requests, [
                '/interaction/v1/interactions/stop/id-A?versionNumber=1',
                '/interaction/v1/interactions/stop/id-B?versionNumber=3',
            ]);
            assert.include(infos, ' - ⛔ stopped journey keyA / Journey A - Version 1');
            assert.include(infos, ' - ⛔ stopped journey keyB / Journey B - Version 3');
        });

        it('Should audit each journey with its own version', async () => {
            Journey.retrieveForCache = async () => getJourneyCache('Published');

            const audited = await Journey.audit(['keyA/1', 'keyB/3']);

            assert.sameMembers(audited, ['keyA', 'keyB'], 'both journeys should be audited');
            assert.sameMembers(requests, [
                '/interaction/v1/interactions/id-A/audit/all?versionNumber=1',
                '/interaction/v1/interactions/id-B/audit/all?versionNumber=3',
            ]);
            assert.isTrue(
                infos.some((message) => message.startsWith(' - Version 1:\n  - Publish version 1')),
                'keyA should log version 1'
            );
            assert.isTrue(
                infos.some((message) => message.startsWith(' - Version 3:\n  - Publish version 3')),
                'keyB should log version 3'
            );
        });

        it('Should audit journeys one after another so that each header is followed by its own versions', async () => {
            Journey.retrieveForCache = async () => getJourneyCache('Published');

            // keyA's responses arrive later than keyB's would; all 5 versions of keyA are audited
            const audited = await Journey.audit(['keyA', 'keyB/3']);

            assert.deepEqual(audited, ['keyA', 'keyB'], 'both journeys should be audited');
            assert.deepEqual(
                infos.map((message) => message.split('\n', 2)[0]),
                [
                    ' - Audit log for journey keyA / Journey A',
                    ' - Version 5:',
                    ' - Version 4:',
                    ' - Version 3:',
                    ' - Version 2:',
                    ' - Version 1:',
                    ' - Audit log for journey keyB / Journey B',
                    ' - Version 3:',
                ],
                'header of each journey should be directly followed by its own version blocks'
            );
            assert.deepEqual(
                requests,
                [
                    '/interaction/v1/interactions/id-A/audit/all?versionNumber=5',
                    '/interaction/v1/interactions/id-A/audit/all?versionNumber=4',
                    '/interaction/v1/interactions/id-A/audit/all?versionNumber=3',
                    '/interaction/v1/interactions/id-A/audit/all?versionNumber=2',
                    '/interaction/v1/interactions/id-A/audit/all?versionNumber=1',
                    '/interaction/v1/interactions/id-B/audit/all?versionNumber=3',
                ],
                'keyB should only be requested after keyA is done'
            );
        });

        it('Should print the name of an audit entry if it differs from the current journey name', async () => {
            Journey.retrieveForCache = async () => getJourneyCache('Published');
            Journey.client.rest.getBulk = /** @type {typeof Journey.client.rest.getBulk} */ (
                /** @type {unknown} */ (
                    async (/** @type {string} */ uri) => {
                        const response = await delayedResponse(uri);
                        if (uri.includes('id-A')) {
                            response.items[0].name = 'Journey A old name';
                        }
                        return response;
                    }
                )
            );

            await Journey.audit(['keyA/1', 'keyB/3']);

            assert.deepEqual(
                infos.filter((message) => message.startsWith(' - Version')),
                [
                    ' - Version 1:\n  - Publish version 1 - ' +
                        Util.getGrayMsg('2026-12-08 10:00:00') +
                        ': tester\n    Name: Journey A old name\n',
                    ' - Version 3:\n  - Publish version 3 - ' +
                        Util.getGrayMsg('2026-12-08 10:00:00') +
                        ': tester\n',
                ],
                'only the entry with a different name should print its name, and no key'
            );
        });
    });
});
