import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
chai.use(chaiFiles);
const file = chaiFiles.file;
import File from '../lib/util/file.js';

/**
 * runs resolveId with --json and collects what was printed to stdout
 *
 * @param {string} id user id
 * @returns {Promise.<object>} parsed output
 */
async function getPrintedJson(id) {
    handler.setOptions({ json: true });
    const printed = [];
    const consoleLog = console.log; // eslint-disable-line no-console
    // eslint-disable-next-line no-console
    console.log = (msg) => {
        printed.push(msg);
    };
    try {
        await handler.resolveId('testInstance/testBU', 'user', id);
    } finally {
        console.log = consoleLog; // eslint-disable-line no-console
    }
    // the test framework also prints which files it loads
    return JSON.parse(printed.find((msg) => msg.startsWith('{')));
}

describe('type: user', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a user', async () => {
            // WHEN
            await handler.retrieve('testInstance/_ParentBU_', ['user']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.user ? Object.keys(result.user).length : 0,
                3,
                'only three users expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_user', 'user', '_ParentBU_'),
                await testUtils.getExpectedJson('1111111', 'user', 'retrieve'),

                'returned metadata was not equal expected'
            );
            // check if MD file was created and equals expectations
            // ! this test needs to update the lastLoginDate counter because it changes with every passing day
            const expectedFile = await testUtils.getExpectedFile(
                '1111111',
                'user',
                'retrieve',
                'md'
            );
            const regexFindDaysSinceLogin =
                /\| (\d*) (seconds|minutes|days|weeks|months|years){1} \|/g;
            // fetch expected time since last login
            const expectedDaysSinceLogin = expectedFile.match(regexFindDaysSinceLogin);
            // load actual file and replace days since last login with expected value
            const actualFile = (
                await File.readFile(`./docs/user/testInstance.users.md`, {
                    encoding: 'utf8',
                })
            ).replaceAll(regexFindDaysSinceLogin, expectedDaysSinceLogin[0]);
            expect(actualFile).to.equal(expectedFile);

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a specific user but not run document', async () => {
            // WHEN
            await handler.retrieve('testInstance/_ParentBU_', ['user'], ['testExisting_user']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');

            // because user is single-document-type we would not want to find an md file when we retrieve specific keys. only the generic retrieve updates it
            expect(file(`./docs/user/testInstance.users.md`)).to.not.exist;

            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a user', async () => {
            // WHEN
            const expectedCache = [
                'testExisting_user',
                'testExisting_user_inactive',
                '45372cbb-06e0-438e-88d8-008981f7a18b',
                'testNew_user',
            ];
            await handler.deploy('testInstance/_ParentBU_', ['user'], expectedCache);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.user ? Object.keys(result.user).length : 0,
                4,
                'four users expected'
            );
            // confirm if result.user only includes values from expectedCache
            assert.deepEqual(
                Object.keys(result.user),
                expectedCache,
                'returned user keys were not equal expected'
            );

            // insert
            assert.deepEqual(
                await testUtils.getActualJson('testNew_user', 'user', '_ParentBU_'),
                await testUtils.getExpectedJson('1111111', 'user', 'create'),
                'returned metadata was not equal expected for create'
            );
            // update
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_user', 'user', '_ParentBU_'),
                await testUtils.getExpectedJson('1111111', 'user', 'update'),
                'returned metadata was not equal expected for update'
            );
            // because user is single-document-type we would not want to find an md file getting created by deploy. only retrieve updates it
            expect(file(`./docs/user/testInstance.users.md`)).to.not.exist;

            assert.equal(
                testUtils.getAPIHistoryLength(),
                8,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should not deploy user with Marketing Cloud role', async () => {
            // WHEN
            const expectedCache = [
                'testExisting_user',
                'testExisting_user_inactive',
                '45372cbb-06e0-438e-88d8-008981f7a18b',
            ];
            await handler.deploy('testInstance/_ParentBU_', ['user'], ['testBlocked_user']);
            // THEN
            assert.equal(process.exitCode, 1, 'Deployment should have thrown an error');

            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.user ? Object.keys(result.user).length : 0,
                3,
                'three users expected'
            );
            // confirm if result.user only includes values from expectedCache
            assert.deepEqual(
                Object.keys(result.user),
                expectedCache,
                'returned user keys were not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                5,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a user template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/_ParentBU_', ['user']);
            // GIVEN there is a template
            const result = await handler.buildTemplate(
                'testInstance/_ParentBU_',
                'user',
                ['testExisting_user'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            // WHEN
            assert.equal(
                result.user ? Object.keys(result.user).length : 0,
                1,
                'only one user expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_user', 'user'),
                await testUtils.getExpectedJson('1111111', 'user', 'template'),
                'returned template was not equal expected'
            );
            // THEN
            await handler.buildDefinition(
                'testInstance/_ParentBU_',
                'user',
                ['testExisting_user'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_user', 'user', '_ParentBU_'),
                await testUtils.getExpectedJson('1111111', 'user', 'build'),
                'returned deployment file was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('ResolveID ================', () => {
        const user = {
            key: 'testExisting_user',
            name: 'Test User',
            type: 'User',
            email: 'test.user@example.com',
            isActive: true,
        };

        for (const { title, id, expected } of [
            { title: 'a user', id: '1001', expected: user },
            {
                title: 'an installed package',
                id: '1002',
                expected: {
                    key: 'testExisting_installedPackage',
                    name: 'testExisting_package app user',
                    type: 'Installed Package',
                    isActive: true,
                },
            },
            {
                title: 'an inactive user',
                id: '1003',
                expected: {
                    key: 'testExisting_userInactive',
                    name: 'Former User',
                    type: 'User',
                    email: 'former.user@example.com',
                    isActive: false,
                },
            },
        ]) {
            it(`Should resolve the id of ${title} on a child BU by only requesting that id`, async () => {
                // WHEN
                const result = await handler.resolveId('testInstance/testBU', 'user', id);
                // THEN
                assert.equal(process.exitCode, 0, 'resolveId should not have thrown an error');
                assert.deepEqual(result, expected, 'returned response was not equal expected');
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    1,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });
        }

        it('Should print the result as JSON with --json', async () => {
            assert.deepEqual(await getPrintedJson('1001'), user);
            assert.equal(process.exitCode, 0, 'resolveId should not have thrown an error');
            return;
        });

        it('Should print the error as JSON with --json', async () => {
            assert.deepEqual(await getPrintedJson('1004'), { error: 'id not found' });
            return;
        });

        for (const { title, id, requests } of [
            { title: 'an unknown id', id: '1004', requests: 1 },
            { title: 'text', id: 'testExisting_user', requests: 0 },
            { title: 'a number in another notation', id: '1e3', requests: 0 },
            { title: 'a number that is too large for a user id', id: '99999999999', requests: 0 },
        ]) {
            it(`Should NOT resolve ${title}`, async () => {
                // WHEN
                const result = await handler.resolveId('testInstance/testBU', 'user', id);
                // THEN
                assert.equal(process.exitCode, 1, 'resolveId should have logged an error');
                assert.deepEqual(result, { error: 'id not found' });
                assert.equal(
                    testUtils.getAPIHistoryLength(),
                    requests,
                    'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
                );
                return;
            });
        }

        for (const type of ['role', 'asset-block', 'user-block', 'nonsense']) {
            it(`Should show an error for the unsupported type ${type}`, async () => {
                // WHEN
                const result = await handler.resolveId('testInstance/testBU', type, '1001');
                // THEN
                assert.equal(process.exitCode, 1, 'resolveId should have logged an error');
                assert.equal(result, undefined);
                assert.equal(testUtils.getAPIHistoryLength(), 0, 'no requests expected');
                return;
            });
        }
    });
});
