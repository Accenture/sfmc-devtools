import { mock } from 'node:test';
import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import File from '../lib/util/file.js';
import handler from '../lib/index.js';
import Automation from '../lib/metadataTypes/Automation.js';
import Query from '../lib/metadataTypes/Query.js';
import { Util } from '../lib/util/util.js';
chai.use(chaiFiles);

/**
 * helper that changes the legacy API response of an automation
 *
 * @param {string} legacyId id of the automation in the legacy API
 * @param {(response: object) => void} change modifies the response
 * @returns {Promise.<void>} -
 */
async function changeLegacyAutomation(legacyId, change) {
    // only changes the file in the mocked file system
    const path = `test/resources/9999999/legacy/v1/beta/bulk/automations/automation/definition/${legacyId}/get-response.json`;
    const response = JSON.parse(await File.readFile(path, 'utf8'));
    change(response);
    await File.writeFile(path, JSON.stringify(response));
}

/**
 * helper that turns the schedule of testExisting_automation into one that runs only once
 *
 * @param {string} startDate local start date without timezone
 * @param {string} [timeZone] name of the time zone; keeps the one of the test file if not set
 * @returns {Promise.<void>} -
 */
async function mockRunOnlyOnce(startDate, timeZone) {
    await changeLegacyAutomation('RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow', ({ scheduleObject }) => {
        scheduleObject.startDate = startDate;
        scheduleObject.iCalRecur = 'FREQ=DAILY;COUNT=1;INTERVAL=1';
        scheduleObject.timeZone = timeZone || scheduleObject.timeZone;
    });
}

describe('type: automation', function () {
    // file-system heavy suite: keep it green on slow/loaded machines
    this.timeout(30_000);

    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a automation', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['automation']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.automation ? Object.keys(result.automation).length : 0,
                6,
                'unexpected number of automations'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'retrieve'),

                'returned metadata was not equal expected'
            );
            // check if MD file was created and equals expectations
            expect(await testUtils.getActualDoc('testExisting_automation', 'automation')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'automation',
                    'retrieve-testExisting_automation',
                    'md'
                )
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation_wait', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'retrieve-wait'),

                'returned metadata was not equal expected'
            );
            expect(
                await testUtils.getActualDoc('testExisting_automation_wait', 'automation')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'automation', 'retrieve-wait', 'md')
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                34,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should warn when the notifications of an automation cannot be retrieved', async () => {
            // GIVEN the notification API fails for testExisting_automation
            testUtils.mockRESTError(
                '/legacy/v1/beta/automations/notifications/RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow',
                400,
                undefined,
                'get'
            );
            // WHEN
            const { messages } = await testUtils.runCapturing('warn', () =>
                handler.retrieve('testInstance/testBU', ['automation'], ['testExisting_automation'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(
                messages.some((message) =>
                    message.includes(
                        '☇ issue retrieving Notifications for automation testExisting_automation'
                    )
                ),
                true,
                'expected a warning about the failed notification retrieve. Got: ' +
                    JSON.stringify(messages)
            );
            const json = await testUtils.getActualJson('testExisting_automation', 'automation');
            assert.equal(json.notifications, undefined, 'no notifications could be retrieved');
            return;
        });

        it('Should retrieve an automation started by a trigger and document it', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_trigger']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation_trigger', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'retrieve-trigger'),
                'returned metadata was not equal expected'
            );
            expect(
                await testUtils.getActualDoc('testExisting_automation_trigger', 'automation')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'automation', 'retrieve-trigger', 'md')
            );
            return;
        });
    });

    describe('Document ================', () => {
        /** @type {function(object, object[][]): string} */
        const generateDocMd = Automation['_generateDocMd'].bind(Automation);
        const automation = {
            key: 'testExisting_automation_trigger',
            name: 'testExisting_automation_trigger',
            r__folder_Path: 'my automations',
            status: 'AwaitingTrigger',
        };

        it('Should show the operator name if the stored file still has its number', () => {
            const json = {
                ...automation,
                type: 'automationtriggered',
                automationTrigger: {
                    fileNamePattern: 'Individual',
                    fileNamePatternType: 2,
                    folderLocation: '',
                    sampleFileName: 'Individual2024092401.csv',
                    queueFiles: true,
                    status: 0,
                    r__fileLocation_name: 'testExisting_fileLocation_gcp_name',
                },
            };
            const original = structuredClone(json);
            const output = generateDocMd(json, []);

            expect(output).to.contain('**Started by:** Trigger\n');
            expect(output).to.contain(
                '**Trigger:**\n\n' +
                    '* Queue Files: true\n' +
                    '* Operator: Begins with\n' +
                    '* Pattern: Individual\n' +
                    '* Sample File Name: Individual2024092401.csv\n' +
                    '* File Location: testExisting_fileLocation_gcp_name\n' +
                    '* Folder: n/a\n\n'
            );
            assert.deepEqual(json, original, 'metadata should not have been changed');
        });

        it('Should show trigger values that could not be resolved or are missing', () => {
            const unresolved = generateDocMd(
                {
                    ...automation,
                    type: 'automationtriggered',
                    automationTrigger: {
                        fileNamePatternType: 99,
                        fileTransferLocationId: 'unknown-id',
                        folderLocation: 'my/folder',
                        queueFiles: false,
                    },
                },
                []
            );
            expect(unresolved).to.contain(
                '**Trigger:**\n\n' +
                    '* Queue Files: false\n' +
                    '* Operator: 99\n' +
                    '* Pattern: n/a\n' +
                    '* Sample File Name: n/a\n' +
                    '* File Location: _Could not find file location with ID unknown-id_\n' +
                    '* Folder: my/folder\n\n'
            );

            const missing = generateDocMd(
                {
                    ...automation,
                    type: 'automationtriggered',
                    automationTrigger: { fileNamePattern: 'Individual', queueFiles: true },
                },
                []
            );
            expect(missing).to.contain('* Operator: n/a\n');
            expect(missing).to.contain('* File Location: n/a\n');
        });

        it('Should keep the documentation of file drop automations', () => {
            const output = generateDocMd(
                {
                    ...automation,
                    type: 'triggered',
                    fileTrigger: {
                        fileNamingPattern: 'Individual',
                        folderLocationText: 'import',
                        isPublished: false,
                        queueFiles: true,
                    },
                },
                []
            );

            expect(output).to.contain('**Started by:** File Drop\n');
            expect(output).to.contain(
                '**File Trigger:**\n\n' +
                    '* Queue Files: true\n' +
                    '* Published: false\n' +
                    '* Pattern: Individual\n' +
                    '* Folder:  import\n\n'
            );
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & update a automation', async () => {
            // WHEN
            const deployResult = await handler.deploy(
                'testInstance/testBU',
                ['automation', 'verification'],
                ['testExisting_automation', 'testNew_automation', 'testNew_automation__s1.7']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // check how many items were deployed
            assert.equal(
                deployResult['testInstance/testBU']?.automation
                    ? Object.keys(deployResult['testInstance/testBU']?.automation).length
                    : 0,
                2,
                'two automations to be deployed'
            );

            // get results from cache
            const cacheResult = cache.getCache();
            assert.equal(
                cacheResult.automation ? Object.keys(cacheResult.automation).length : 0,
                7,
                'unexpected number of automations in cache'
            );
            // get what was sent to the server API
            const createCallout = testUtils.getRestCallout('post', '/automation/v1/automations/%');
            const updateCallout = testUtils.getRestCallout('patch', '/automation/v1/automations/%');

            // insert
            assert.deepEqual(
                createCallout,
                await testUtils.getExpectedJson('9999999', 'automation', 'create-callout'),
                'sent metadata was not equal expected for create'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testNew_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'create'),
                'returned metadata was not equal expected for create'
            );
            // update
            assert.deepEqual(
                updateCallout,
                await testUtils.getExpectedJson('9999999', 'automation', 'update-callout'),
                'sent metadata was not equal expected for create'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'update'),
                'returned metadata was not equal expected for update'
            );
            // check if MD file was created and equals expectations
            expect(await testUtils.getActualDoc('testExisting_automation', 'automation')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'automation',
                    'update-testExisting_automation',
                    'md'
                )
            );

            // check if MD file was created and equals expectations
            expect(await testUtils.getActualDoc('testNew_automation', 'automation')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'automation',
                    'create-testNew_automation',
                    'md'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                52,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should update notifications of an automation when its key is changed via --changeKeyValue', async () => {
            // GIVEN
            handler.setOptions({ changeKeyValue: 'testExisting_automation_renamed' });
            // SFMC answers the update with the new key; the shared fixture still holds the old one
            const originalUpdate = Automation.update;
            /**
             * wraps Automation.update for this test
             *
             * @param {object} metadata single metadata entry
             * @param {object} metadataBefore cached version of the entry
             * @returns {Promise.<object>} update response
             */
            Automation.update = async function (metadata, metadataBefore) {
                const response = await originalUpdate.call(this, metadata, metadataBefore);
                return response ? { ...response, key: metadata.key } : response;
            };
            // WHEN
            try {
                await handler.deploy(
                    'testInstance/testBU',
                    ['automation'],
                    ['testExisting_automation']
                );
            } finally {
                Automation.update = originalUpdate;
            }
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            const updateCallout = testUtils.getRestCallout('patch', '/automation/v1/automations/%');
            assert.equal(
                updateCallout?.key,
                'testExisting_automation_renamed',
                'key should have been changed'
            );
            const notificationCallout = testUtils.getRestCallout(
                'post',
                '/legacy/v1/beta/automations/notifications/RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow'
            );
            assert.deepEqual(
                notificationCallout?.workers?.map((worker) => ({
                    definition: worker.definition,
                    notificationType: worker.notificationType,
                    body: worker.body,
                })),
                [
                    {
                        definition: 'error-updated@test.accenture.com',
                        notificationType: 'Error',
                        body: 'test updated',
                    },
                    {
                        definition: 'error2-updated@test.accenture.com',
                        notificationType: 'Error',
                        body: 'test updated',
                    },
                ],
                'notifications of the deployment package should have been sent'
            );
            return;
        });

        it('Should warn when notifications cannot be updated because the legacyId is missing', async () => {
            // GIVEN an update response without legacyId
            const originalUpdate = Automation.update;
            /**
             * wraps Automation.update for this test
             *
             * @param {object} metadata single metadata entry
             * @param {object} metadataBefore cached version of the entry
             * @returns {Promise.<object>} update response
             */
            Automation.update = async function (metadata, metadataBefore) {
                const response = await originalUpdate.call(this, metadata, metadataBefore);
                if (response) {
                    delete response.legacyId;
                }
                return response;
            };
            // WHEN
            let messages;
            try {
                ({ messages } = await testUtils.deployCapturing('warn', 'automation', [
                    'testExisting_automation',
                ]));
            } finally {
                Automation.update = originalUpdate;
            }
            // THEN
            assert.equal(
                messages.some((message) =>
                    message.includes(
                        "☇ skipping notification update for automation 'testExisting_automation': legacyId not found"
                    )
                ),
                true,
                'expected a warning about the skipped notification update. Got: ' +
                    JSON.stringify(messages)
            );
            assert.equal(
                testUtils.getRestCallout(
                    'post',
                    '/legacy/v1/beta/automations/notifications/%',
                    false,
                    true
                ),
                null,
                'notifications should not have been sent'
            );
            return;
        });

        it('Should send one notification worker per email address', async () => {
            // WHEN
            const { messages } = await testUtils.runCapturing('info', () =>
                handler.deploy('testInstance/testBU', ['automation'], ['testExisting_automation'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            const notificationCallout = testUtils.getRestCallout(
                'post',
                '/legacy/v1/beta/automations/notifications/RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow'
            );
            assert.deepEqual(
                notificationCallout?.workers?.map((worker) => ({
                    definition: worker.definition,
                    notificationType: worker.notificationType,
                    body: worker.body,
                })),
                [
                    {
                        definition: 'error-updated@test.accenture.com',
                        notificationType: 'Error',
                        body: 'test updated',
                    },
                    {
                        definition: 'error2-updated@test.accenture.com',
                        notificationType: 'Error',
                        body: 'test updated',
                    },
                ],
                'SFMC needs one worker per email address'
            );
            assert.equal(
                messages.some((message) =>
                    message.includes(
                        " - updated notifications for automation 'testExisting_automation'"
                    )
                ),
                true,
                'expected the notification update to be logged. Got: ' + JSON.stringify(messages)
            );
            return;
        });

        it('Should remove notifications of an existing automation deployed without them, but not send any for a new one', async () => {
            // GIVEN the existing automation has no notifications in the deployment package
            const path =
                './deploy/testInstance/testBU/automation/testExisting_automation.automation-meta.json';
            const item = await File.readJSON(path);
            delete item.notifications;
            await File.writeJSON(path, item);
            // WHEN
            const { messages } = await testUtils.runCapturing('info', () =>
                handler.deploy(
                    'testInstance/testBU',
                    ['automation', 'verification'],
                    ['testExisting_automation', 'testNew_automation', 'testNew_automation__s1.7']
                )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            const notificationCallouts = testUtils.getRestCallout(
                'post',
                '/legacy/v1/beta/automations/notifications/%',
                true
            );
            assert.deepEqual(
                notificationCallouts?.map((callout) => ({
                    programId: callout.programId,
                    workers: callout.workers,
                })),
                [
                    {
                        programId: 'RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow',
                        workers: [],
                    },
                ],
                'only the existing automation should get an empty notification update'
            );
            assert.equal(
                messages.some((message) =>
                    message.includes(
                        " - removed notifications for automation 'testExisting_automation'"
                    )
                ),
                true,
                'expected the notification removal to be logged. Got: ' + JSON.stringify(messages)
            );
            return;
        });

        it('Should not log a notification update that failed', async () => {
            // GIVEN SFMC refuses the notification update
            testUtils.mockRESTError(
                '/legacy/v1/beta/automations/notifications/RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow',
                400,
                undefined,
                'post'
            );
            // WHEN
            const { messages } = await testUtils.runCapturing('info', () =>
                handler.deploy('testInstance/testBU', ['automation'], ['testExisting_automation'])
            );
            // THEN
            assert.equal(
                messages.some((message) => message.includes(' - updated notifications')),
                false,
                'a failed notification update must not be logged as updated. Got: ' +
                    JSON.stringify(messages)
            );
            return;
        });

        it('Should name the automation in the warning about a single run in the future', async () => {
            // GIVEN
            // only changes the file in the mocked file system
            const path =
                'deploy/testInstance/testBU/automation/testExisting_automation.automation-meta.json';
            const automation = JSON.parse(await File.readFile(path, 'utf8'));
            automation.schedule.startDate = `${new Date().getFullYear() + 2}-01-15T10:00:00`;
            await File.writeFile(path, JSON.stringify(automation));
            // WHEN
            const { messages } = await testUtils.deployCapturing('warn', 'automation', [
                'testExisting_automation',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(
                messages.filter((message) => message.includes('will run only once')),
                [
                    ' - automation testExisting_automation: will run only once. Please make sure this is intended and that the start date is in the future.',
                ],
                'expected one warning that names the automation'
            );
            return;
        });

        it('Should name the automation in the warning about a single run in the past', async () => {
            // WHEN
            const { messages } = await testUtils.deployCapturing('warn', 'automation', [
                'testExisting_automation',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(
                messages.filter((message) => message.includes('will run only once')),
                [
                    ' - automation testExisting_automation: will run only once but its start date is in the past. While this can be saved, it cannot be scheduled.',
                ],
                'expected one warning that names the automation'
            );
            return;
        });

        it('Should update & schedule an automation with --schedule option', async () => {
            // WHEN
            handler.setOptions({ schedule: true });
            const deployed = await handler.deploy(
                'testInstance/testBU',
                ['automation', 'verification'],
                ['testExisting_automation', 'testNew_automation', 'testNew_automation__s1.7']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy with --execute should not have thrown an error'
            );

            // get results from cache
            const cached = cache.getCache();
            assert.equal(
                cached.automation ? Object.keys(cached.automation).length : 0,
                7,
                'unexpected number of automations in cache'
            );

            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation).length
                    : 0,
                2,
                'two deployed automation expected'
            );
            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation)[0]
                    : null,
                'testNew_automation',
                'expected specific automation to have been deployed'
            );
            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation)[1]
                    : null,
                'testExisting_automation',
                'expected specific automation to have been deployed'
            );

            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'update'),
                'returned metadata was not equal expected for update'
            );
            // check if MD file was created and equals expectations
            expect(await testUtils.getActualDoc('testExisting_automation', 'automation')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'automation',
                    'update-testExisting_automation',
                    'md'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                56,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not schedule an automation with --schedule whose activity failed in the same deploy but schedule the others', async () => {
            // WHEN
            handler.setOptions({ schedule: true });
            // let the update of testExisting_query fail
            const originalQueryUpdate = Query.update;
            Query.update = async (metadata) => {
                Util.logger.error(` ☇ error updating query '${metadata.key}': simulated failure`);
                return null;
            };
            // only testExisting_automation uses testExisting_query in this deploy
            const originalGetJsonFromFS = Automation.getJsonFromFS;
            Automation.getJsonFromFS = async (...args) => {
                const metadata = await originalGetJsonFromFS.apply(Automation, args);
                for (const step of metadata.testNew_automation?.steps || []) {
                    step.activities = step.activities.filter(
                        (activity) => activity.r__type !== 'query'
                    );
                }
                return metadata;
            };
            let deployed;
            let messages;
            try {
                ({ result: deployed, messages } = await testUtils.runCapturing(
                    ['error', 'warn'],
                    () =>
                        handler.deploy('testInstance/testBU', {
                            query: ['testExisting_query'],
                            automation: ['testExisting_automation', 'testNew_automation'],
                            verification: ['testNew_automation__s1.7'],
                        })
                ));
            } finally {
                Query.update = originalQueryUpdate;
                Automation.getJsonFromFS = originalGetJsonFromFS;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped schedule should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deployed['testInstance/testBU']?.automation || {}).toSorted(),
                ['testExisting_automation', 'testNew_automation'],
                'both automations should still have been deployed'
            );
            const scheduleCalls = testUtils.getRestCallout(
                'post',
                '/legacy/v1/beta/bulk/automations/automation/definition/?action=schedule',
                true,
                true
            );
            assert.deepEqual(
                scheduleCalls.map((call) => call.id),
                [deployed['testInstance/testBU'].automation.testNew_automation.legacyId],
                'only the automation without failed activities should have been scheduled'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'post',
                    '/legacy/v1/beta/bulk/automations/automation/definition/?action=pauseSchedule',
                    false,
                    true
                ),
                'the skipped automation should not have been paused'
            );
            assert.include(
                messages,
                ' ☇ skipping schedule of automation testExisting_automation: depends on items that failed in this deploy: query:"testExisting_query"',
                'skipped automation should be logged with the failed activity'
            );
            assert.include(
                messages,
                'mcdev schedule testInstance/testBU -m "automation:testExisting_automation"',
                'schedule command for the skipped automation should be logged'
            );
            return;
        });

        it('Should update but not schedule a scheduled automation with --schedule when an activity failed in the same deploy', async () => {
            // WHEN
            handler.setOptions({ schedule: true });
            // let the update of testExisting_query fail
            const originalQueryUpdate = Query.update;
            Query.update = async (metadata) => {
                Util.logger.error(` ☇ error updating query '${metadata.key}': simulated failure`);
                return null;
            };
            // let the automation be scheduled on the server
            const originalAutomationUpdate = Automation.update;
            Automation.update = (metadata, metadataBefore) =>
                originalAutomationUpdate.call(Automation, metadata, {
                    ...metadataBefore,
                    status: 'Scheduled',
                });
            let deployed;
            let messages;
            try {
                ({ result: deployed, messages } = await testUtils.runCapturing(
                    ['error', 'warn'],
                    () =>
                        handler.deploy('testInstance/testBU', {
                            query: ['testExisting_query'],
                            automation: ['testExisting_automation'],
                        })
                ));
            } finally {
                Query.update = originalQueryUpdate;
                Automation.update = originalAutomationUpdate;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped schedule should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deployed['testInstance/testBU']?.automation || {}),
                ['testExisting_automation'],
                'automation should have been updated'
            );
            assert.isNotNull(
                testUtils.getRestCallout('patch', '/automation/v1/automations/%', false, true),
                'automation should have been updated'
            );
            assert.isNull(
                testUtils.getRestCallout(
                    'post',
                    '/legacy/v1/beta/bulk/automations/automation/definition/?action=schedule',
                    false,
                    true
                ),
                'automation should not have been scheduled'
            );
            assert.include(
                messages,
                ' ☇ skipping schedule of automation testExisting_automation: depends on items that failed in this deploy: query:"testExisting_query"',
                'skipped schedule should be logged with the failed activity'
            );
            assert.include(
                messages,
                'mcdev schedule testInstance/testBU -m "automation:testExisting_automation"',
                'schedule command for the skipped automation should be logged'
            );
            return;
        });

        it('Should update & runOnce an automation with --execute option', async () => {
            // WHEN
            handler.setOptions({ execute: true });
            const deployed = await handler.deploy(
                'testInstance/testBU',
                ['automation', 'verification'],
                ['testExisting_automation', 'testNew_automation', 'testNew_automation__s1.7']
            );
            // THEN
            assert.equal(
                process.exitCode,
                0,
                'deploy with --execute should not have thrown an error'
            );

            // get results from cache
            const cached = cache.getCache();
            assert.equal(
                cached.automation ? Object.keys(cached.automation).length : 0,
                7,
                'unexpected number of automations in cache'
            );
            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation).length
                    : 0,
                2,
                'two deployed automation expected'
            );
            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation)[0]
                    : null,
                'testNew_automation',
                'expected specific automation to have been deployed'
            );
            assert.equal(
                deployed['testInstance/testBU'].automation
                    ? Object.keys(deployed['testInstance/testBU'].automation)[1]
                    : null,
                'testExisting_automation',
                'expected specific automation to have been deployed'
            );
            // update
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'update'),
                'returned metadata was not equal expected for update'
            );
            // check if MD file was created and equals expectations
            expect(await testUtils.getActualDoc('testExisting_automation', 'automation')).to.equal(
                await testUtils.getExpectedFile(
                    '9999999',
                    'automation',
                    'update-testExisting_automation',
                    'md'
                )
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                56,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not execute an automation with --execute whose activity failed in the same deploy but execute the others', async () => {
            // WHEN
            handler.setOptions({ execute: true });
            // let the update of testExisting_query fail
            const originalQueryUpdate = Query.update;
            Query.update = async (metadata) => {
                Util.logger.error(` ☇ error updating query '${metadata.key}': simulated failure`);
                return null;
            };
            // only testExisting_automation uses testExisting_query in this deploy
            const originalGetJsonFromFS = Automation.getJsonFromFS;
            Automation.getJsonFromFS = async (...args) => {
                const metadata = await originalGetJsonFromFS.apply(Automation, args);
                for (const step of metadata.testNew_automation?.steps || []) {
                    step.activities = step.activities.filter(
                        (activity) => activity.r__type !== 'query'
                    );
                }
                return metadata;
            };
            const executedBatches = [];
            const originalAutomationExecute = Automation.execute;
            Automation.execute = async (keyArr) => {
                executedBatches.push(keyArr);
                return originalAutomationExecute.call(Automation, keyArr);
            };
            let deployed;
            let messages;
            try {
                ({ result: deployed, messages } = await testUtils.runCapturing(
                    ['error', 'warn'],
                    () =>
                        handler.deploy('testInstance/testBU', {
                            query: ['testExisting_query'],
                            automation: ['testExisting_automation', 'testNew_automation'],
                            verification: ['testNew_automation__s1.7'],
                        })
                ));
            } finally {
                Query.update = originalQueryUpdate;
                Automation.getJsonFromFS = originalGetJsonFromFS;
                Automation.execute = originalAutomationExecute;
            }
            // THEN
            assert.equal(process.exitCode, 1, 'skipped execute should set a non-zero exit code');
            assert.deepEqual(
                Object.keys(deployed['testInstance/testBU']?.automation || {}).toSorted(),
                ['testExisting_automation', 'testNew_automation'],
                'both automations should still have been deployed'
            );
            assert.deepEqual(
                executedBatches,
                [['testNew_automation']],
                'only the automation without failed activities should have been executed'
            );
            assert.include(
                messages,
                ' ☇ skipping execute of automation testExisting_automation: depends on items that failed in this deploy: query:"testExisting_query"',
                'skipped automation should be logged with the failed activity'
            );
            assert.include(
                messages,
                'mcdev execute testInstance/testBU -m "automation:testExisting_automation"',
                'execute command for the skipped automation should be logged'
            );
            return;
        });
    });

    describe('FixKeys ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should run fixKeys but not find fixable keys and hence stop', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // check which keys were fixed
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                0,
                'expected to find no keys to be fixed'
            );

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.automation ? Object.keys(result.automation).length : 0,
                1,
                'one automation expected'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                28,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, auto-schedule', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_schedule', 'testExisting_automation']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_scheduled',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-schedule'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                75,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, auto-schedule and then --execute', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false }, execute: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_schedule', 'testExisting_automation']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_scheduled',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-schedule'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                77,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, auto-schedule and then --schedule', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false }, schedule: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_schedule', 'testExisting_automation']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_scheduled',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-schedule'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_scheduled',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                77,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, deploy paused', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false } });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_pause']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_paused',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-pause'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                70,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, deploy paused and then --execute', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false }, execute: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_pause', 'testExisting_automation']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_paused',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-pause'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                77,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should fixKeys by key w/o re-retrieving, deploy paused and then --schedule', async () => {
            // WHEN
            handler.setOptions({ skipInteraction: { fixKeysReretrieve: false }, schedule: true });
            const resultFixKeys = await handler.fixKeys(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_fixKey_pause', 'testExisting_automation']
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'].length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                resultFixKeys['testInstance/testBU']['automation'][0],
                'testExisting_automation_fixedKey_paused',
                'returned keys do not correspond to expected fixed keys'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'fixKeys should not have thrown an error');
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                ),
                await testUtils.getExpectedJson('9999999', 'automation', 'patch_fixKeys-pause'),
                'returned metadata was not equal expected for update automation'
            );
            expect(
                await testUtils.getActualDoc(
                    'testExisting_automation_fixedKey_paused',
                    'automation'
                )
            ).to.exist;
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                77,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a automation template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['automation']);
            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'automation',
                ['testExisting_automation'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            // WHEN
            assert.equal(
                result.automation ? Object.keys(result.automation).length : 0,
                1,
                'only one automation expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'template'),
                'returned template was not equal expected'
            );
            // THEN
            await handler.buildDefinition(
                'testInstance/testBU',
                'automation',
                ['testExisting_automation'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_automation', 'automation'),
                await testUtils.getExpectedJson('9999999', 'automation', 'build'),
                'returned deployment file was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                34,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should create a automation template via buildTemplate with --dependencies', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU');
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

            const expectedApiCallsRetrieve = 120;
            assert.equal(
                testUtils.getAPIHistoryLength(),
                expectedApiCallsRetrieve,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );

            // preparation
            // set skipInteraction to true to skip re-retrieving question
            handler.setOptions({ dependencies: true, skipInteraction: true });

            // GIVEN there is a template
            const templateResult = await handler.buildTemplate(
                'testInstance/testBU',
                'automation',
                ['testExisting_automation'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            // WHEN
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
            assert.equal(
                testUtils.getAPIHistoryLength() - expectedApiCallsRetrieve,
                4,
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
                'automation',
                'testExisting_automation'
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
            const fileList = await handler.getFilesToCommit('testInstance/testBU', 'automation', [
                'testExisting_automation',
            ]);
            // THEN
            assert.equal(process.exitCode, 0, 'getFilesToCommit should not have thrown an error');
            assert.equal(fileList.length, 2, 'expected only 2 file paths');

            assert.equal(
                fileList[0].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/automation/testExisting_automation.automation-meta.json',
                'wrong JSON path'
            );
            assert.equal(
                fileList[1].replaceAll('\\', '/'),
                'retrieve/testInstance/testBU/automation/testExisting_automation.automation-doc.md',
                'wrong MD path'
            );
            return;
        });
    });

    describe('Schedule ================', () => {
        it('Should schedule an automation by key', async () => {
            const scheduled = await handler.schedule(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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

        it('Should schedule an automation selected via --like', async () => {
            handler.setOptions({ like: { key: 'testExist%automation' } });
            const scheduled = await handler.schedule('testInstance/testBU', ['automation']);
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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

        it('Should not schedule executing an automation because key and --like was specified', async () => {
            handler.setOptions({ like: { key: 'testExisting%' } });
            const scheduled = await handler.schedule(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 1, 'execute should have thrown an error');
            assert.equal(
                Object.keys(scheduled).length,
                0,
                'automation was not supposed to be executed'
            );
            return;
        });

        it('Should schedule an automation that runs only once if its start date is in the future', async () => {
            // GIVEN
            await mockRunOnlyOnce(`${new Date().getFullYear() + 2}-01-15T10:00:00`);
            // WHEN
            const { result: scheduled, messages } = await testUtils.runCapturing('warn', () =>
                handler.schedule('testInstance/testBU', ['automation'], ['testExisting_automation'])
            );
            // THEN
            assert.equal(process.exitCode, 0, 'schedule should not have thrown an error');
            assert.deepEqual(
                scheduled['testInstance/testBU']?.automation,
                ['testExisting_automation'],
                'automation should have been scheduled'
            );
            assert.lengthOf(
                testUtils.getRestCallout(
                    'post',
                    '/legacy/v1/beta/bulk/automations/automation/definition/?action=schedule',
                    true
                ),
                1,
                'expected one schedule request'
            );
            assert.include(
                messages,
                ' - automation testExisting_automation: will run only once. Please make sure this is intended and that the start date is in the future.',
                'expected a warning about the single run'
            );
            return;
        });

        it('Should not schedule an automation that runs only once if its start date is in the past', async () => {
            // GIVEN
            await mockRunOnlyOnce('2022-07-30T00:00:00');
            // WHEN
            const { result: scheduled, messages } = await testUtils.runCapturing('error', () =>
                handler.schedule('testInstance/testBU', ['automation'], ['testExisting_automation'])
            );
            // THEN
            assert.equal(process.exitCode, 1, 'schedule should have logged an error');
            assert.isEmpty(
                scheduled['testInstance/testBU']?.automation || [],
                'automation should not have been scheduled'
            );
            assert.isEmpty(
                testUtils.getRestCallout(
                    'post',
                    '/legacy/v1/beta/bulk/automations/automation/definition/?action=schedule',
                    true,
                    true
                ) || [],
                'no schedule request expected'
            );
            assert.deepEqual(
                messages.filter((message) => message.includes('will run only once')),
                [
                    ' ☇ skipping automation testExisting_automation (Will run every hour, effective 5-3-2025 at 10:45  through Wednesday 7 June 2079): will run only once but its start date is in the past. While this can be saved, it cannot be scheduled.',
                ],
                'expected the automation to be skipped with an error that names it once'
            );
            return;
        });

        describe('start date of an automation that runs only once', () => {
            const scheduleUrl =
                '/legacy/v1/beta/bulk/automations/automation/definition/?action=schedule';
            const summerStart = '2026-07-15T10:00:00';
            const winterStart = '2026-01-15T10:00:00';
            /** @type {{title: string, timeZone: string, startDate: string, startUtc: string}[]} */
            const testCases = [
                {
                    title: 'in summer in a time zone with daylight saving time',
                    timeZone: 'W. Europe Standard Time',
                    startDate: summerStart,
                    startUtc: '2026-07-15T08:00:00Z',
                },
                {
                    title: 'in winter in a time zone with daylight saving time',
                    timeZone: 'W. Europe Standard Time',
                    startDate: winterStart,
                    startUtc: '2026-01-15T09:00:00Z',
                },
                {
                    title: 'in summer on the southern hemisphere',
                    timeZone: 'AUS Eastern Standard Time',
                    startDate: winterStart,
                    startUtc: '2026-01-14T23:00:00Z',
                },
                {
                    title: 'in winter on the southern hemisphere',
                    timeZone: 'AUS Eastern Standard Time',
                    startDate: summerStart,
                    startUtc: '2026-07-15T00:00:00Z',
                },
                {
                    title: 'in a time zone without daylight saving time',
                    timeZone: 'India Standard Time',
                    startDate: summerStart,
                    startUtc: '2026-07-15T04:30:00Z',
                },
                {
                    title: 'in a time zone for which timeZoneDifference lists another offset',
                    timeZone: 'SA Western Standard Time',
                    startDate: winterStart,
                    startUtc: '2026-01-15T14:00:00Z',
                },
                {
                    title: 'in the time zone that is only known to Marketing Cloud',
                    timeZone: 'Central Standard Time (no DST)',
                    startDate: summerStart,
                    startUtc: '2026-07-15T16:00:00Z',
                },
                {
                    title: 'a few hours before daylight saving time starts',
                    timeZone: 'Eastern Standard Time',
                    startDate: '2026-03-07T23:00:00',
                    startUtc: '2026-03-08T04:00:00Z',
                },
                {
                    title: 'a few hours after daylight saving time started',
                    timeZone: 'Eastern Standard Time',
                    startDate: '2026-03-08T04:00:00',
                    startUtc: '2026-03-08T08:00:00Z',
                },
            ];

            afterEach(() => {
                mock.timers.reset();
            });

            for (const { title, timeZone, startDate, startUtc } of testCases) {
                it(`Should skip a start date 30 minutes in the past ${title}`, async () => {
                    // GIVEN
                    await mockRunOnlyOnce(startDate, timeZone);
                    mock.timers.enable({ apis: ['Date'], now: Date.parse(startUtc) + 1_800_000 });
                    // WHEN
                    const { result: scheduled, messages } = await testUtils.runCapturing(
                        'error',
                        () =>
                            handler.schedule(
                                'testInstance/testBU',
                                ['automation'],
                                ['testExisting_automation']
                            )
                    );
                    // THEN
                    assert.equal(process.exitCode, 1, 'schedule should have logged an error');
                    assert.isEmpty(scheduled['testInstance/testBU']?.automation || []);
                    assert.isEmpty(
                        testUtils.getRestCallout('post', scheduleUrl, true, true) || [],
                        'no schedule request expected'
                    );
                    assert.lengthOf(
                        messages.filter((message) =>
                            message.includes('its start date is in the past')
                        ),
                        1,
                        'expected the automation to be skipped. Got: ' + JSON.stringify(messages)
                    );
                });

                it(`Should schedule a start date 30 minutes in the future ${title}`, async () => {
                    // GIVEN
                    await mockRunOnlyOnce(startDate, timeZone);
                    mock.timers.enable({ apis: ['Date'], now: Date.parse(startUtc) - 1_800_000 });
                    // WHEN
                    const scheduled = await handler.schedule(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation']
                    );
                    // THEN
                    assert.equal(process.exitCode, 0, 'schedule should not have thrown an error');
                    assert.deepEqual(scheduled['testInstance/testBU']?.automation, [
                        'testExisting_automation',
                    ]);
                    assert.lengthOf(
                        testUtils.getRestCallout('post', scheduleUrl, true),
                        1,
                        'expected one schedule request'
                    );
                });
            }

            it('Should skip a start date that is not a date', async () => {
                // GIVEN
                await mockRunOnlyOnce('tomorrow');
                // WHEN
                const { messages } = await testUtils.runCapturing('error', () =>
                    handler.schedule(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation']
                    )
                );
                // THEN
                assert.lengthOf(
                    messages.filter((message) => message.includes('its start date is in the past')),
                    1,
                    'expected the automation to be skipped. Got: ' + JSON.stringify(messages)
                );
            });

            it('Should know the UTC offset of every supported time zone', () => {
                const { timeZoneMapping, timeZoneIana } = Automation.definition;
                assert.sameMembers(
                    Object.keys(timeZoneIana).map(Number),
                    Object.values(timeZoneMapping),
                    'timeZoneIana and timeZoneMapping need to list the same ids'
                );
                for (const [name, id] of Object.entries(timeZoneMapping)) {
                    assert.doesNotThrow(
                        () => new Intl.DateTimeFormat('en-US', { timeZone: timeZoneIana[id] }),
                        undefined,
                        undefined,
                        `time zone of ${name} is not known to Node.js`
                    );
                }
            });
        });

        for (const { title, change } of [
            {
                title: 'without schedule',
                change: (response) => {
                    delete response.scheduleObject;
                },
            },
            {
                title: 'whose schedule has no recurrence',
                change: (response) => {
                    delete response.scheduleObject.iCalRecur;
                },
            },
        ]) {
            it(`Should skip an automation ${title} with a clear message and schedule the others`, async () => {
                // GIVEN
                await changeLegacyAutomation(
                    'RkpOcE9qSVh2VUdnYTVJbWFfWW14dzoyNTow-PAUSED',
                    (response) => {
                        response.status = 'PausedSchedule';
                        change(response);
                    }
                );
                // WHEN
                const { result: scheduled, messages } = await testUtils.runCapturing('error', () =>
                    handler.schedule(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation_pause', 'testExisting_automation']
                    )
                );
                // THEN
                assert.equal(process.exitCode, 1, 'schedule should have logged an error');
                assert.deepEqual(
                    messages,
                    [
                        ' ☇ skipping automation testExisting_automation_pause: no valid schedule settings found.',
                    ],
                    'expected one clear message'
                );
                assert.deepEqual(
                    scheduled['testInstance/testBU']?.automation,
                    ['testExisting_automation'],
                    'the other automation should have been scheduled'
                );
                return;
            });
        }
    });

    describe('Execute ================', () => {
        it('Should execute --schedule an automation by key', async () => {
            handler.setOptions({ schedule: true });
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
            assert.equal(
                executedKeys['testInstance/testBU']?.automation?.length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                executedKeys['testInstance/testBU']?.automation[0],
                'testExisting_automation',
                'returned keys do not correspond to expected fixed keys'
            );
            return;
        });

        it('Should execute --schedule an automation selected via --like', async () => {
            handler.setOptions({ like: { key: 'testExist%automation' }, schedule: true });
            const executedKeys = await handler.execute('testInstance/testBU', ['automation']);
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
            assert.equal(
                executedKeys['testInstance/testBU']?.automation?.length,
                1,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            assert.equal(
                executedKeys['testInstance/testBU']?.automation[0],
                'testExisting_automation',
                'returned keys do not correspond to expected fixed keys'
            );
            return;
        });

        it('Should not execute --schedule executing an automation because key and --like was specified', async () => {
            handler.setOptions({ like: { key: 'testExisting%' }, schedule: true });
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 1, 'execute should have thrown an error');
            assert.equal(
                Object.keys(executedKeys).length,
                0,
                'automation was not supposed to be executed'
            );
            return;
        });

        it('Should runOnce an automation by key', async () => {
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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

        it('Should runOnce an automation selected via --like', async () => {
            handler.setOptions({ like: { key: 'testExist%automation' } });
            const executedKeys = await handler.execute('testInstance/testBU', ['automation']);
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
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

        it('Should log the automation as executed when Marketing Cloud started a run', async () => {
            // WHEN
            const { result: executedKeys, messages } = await testUtils.runCapturing(
                ['info', 'warn'],
                () =>
                    handler.execute(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation']
                    )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
            assert.deepEqual(
                executedKeys['testInstance/testBU']?.automation,
                ['testExisting_automation'],
                'automation was supposed to be executed'
            );
            assert.ok(
                messages.includes(' - executed automation: testExisting_automation'),
                'started run should be logged as executed'
            );
            assert.ok(
                messages.includes('Executed 1 of 1 items'),
                'summary should count the started run'
            );
            assert.ok(
                messages.every((msg) => !msg.includes('was not executed')),
                'a started run should not be reported as not executed'
            );
            return;
        });

        it('Should not report an automation as executed if Marketing Cloud accepted the start request without starting a run', async () => {
            // WHEN
            const { result: executedKeys, messages } = await testUtils.runCapturing(
                ['info', 'warn'],
                () =>
                    handler.execute(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation_notStarted']
                    )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
            assert.deepEqual(
                executedKeys['testInstance/testBU']?.automation ?? [],
                [],
                'automation was not supposed to be returned as executed'
            );
            assert.ok(
                messages.includes(
                    ' ☇ automation: testExisting_automation_notStarted was not executed: Marketing Cloud accepted the start request but did not start a run. Seen for automations whose schedule is paused and that were never started with "Run Once" in Automation Studio. Start it once there or activate its schedule (mcdev schedule), then execute it again.'
                ),
                'warning about the ignored start request should be logged'
            );
            assert.ok(
                messages.every((msg) => !msg.startsWith(' - executed')),
                'automation should not be logged as executed'
            );
            assert.ok(
                messages.includes('Executed 0 of 1 items'),
                'summary should not count the ignored start request'
            );
            return;
        });

        it('Should report an automation as already running if Marketing Cloud skipped the start request, and still execute the others', async () => {
            // WHEN
            const { result: executedKeys, messages } = await testUtils.runCapturing(
                ['info', 'warn'],
                () =>
                    handler.execute(
                        'testInstance/testBU',
                        ['automation'],
                        ['testExisting_automation_running', 'testExisting_automation']
                    )
            );
            // THEN
            assert.equal(process.exitCode, 0, 'execute should not have thrown an error');
            assert.deepEqual(
                executedKeys['testInstance/testBU']?.automation,
                ['testExisting_automation'],
                'only the automation whose run was started should be returned'
            );
            assert.ok(
                messages.includes(
                    ' ☇ automation: testExisting_automation_running was not executed: it is already running and Marketing Cloud skipped this start request.'
                ),
                'warning about the running automation should be logged'
            );
            assert.ok(
                messages.every((msg) => !msg.includes('did not start a run')),
                'a running automation should not be reported as not started'
            );
            assert.ok(
                messages.includes(' - executed automation: testExisting_automation'),
                'the other automation should be logged as executed'
            );
            assert.ok(
                messages.includes('Executed 1 of 2 items'),
                'summary should only count the started run'
            );
            return;
        });

        it('Should not runOnce executing an automation because key and --like was specified', async () => {
            handler.setOptions({ like: { key: 'testExisting%' } });
            const executedKeys = await handler.execute(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation']
            );
            assert.equal(process.exitCode, 1, 'execute should have thrown an error');
            assert.equal(
                Object.keys(executedKeys).length,
                0,
                'automation was not supposed to be executed'
            );

            return;
        });
    });

    describe('Pause ================', () => {
        it('Should pause a automation by key', async () => {
            const pausedKeys = await handler.pause(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_pause']
            );
            assert.equal(process.exitCode, 0, 'pause should not have thrown an error');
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

        it('Should pause a automation selected via --like', async () => {
            handler.setOptions({ like: { key: 'testExisting_a%n_pause' } });
            const pausedKeys = await handler.pause('testInstance/testBU', ['automation']);
            assert.equal(process.exitCode, 0, 'pause should not have thrown an error');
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

        it('Should not pause automation because key and --like was specified', async () => {
            handler.setOptions({ like: { key: 'testExisting_a%n_pause' } });
            const pausedKeys = await handler.pause(
                'testInstance/testBU',
                ['automation'],
                ['testExisting_automation_pause']
            );
            assert.equal(process.exitCode, 1, 'pause should have thrown an error');
            assert.equal(
                Object.keys(pausedKeys).length,
                0,
                'returned number of keys does not correspond to number of expected fixed keys'
            );
            return;
        });
    });
});
