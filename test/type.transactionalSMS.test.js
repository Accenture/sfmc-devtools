import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import TransactionalSMS from '../lib/metadataTypes/TransactionalSMS.js';
chai.use(chaiFiles);

describe('type: transactionalSMS', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a transactionalSMS', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['transactionalSMS']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.transactionalSMS ? Object.keys(result.transactionalSMS).length : 0,
                1,
                'only one transactionalSMS expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_tsms', 'transactionalSMS'),
                await testUtils.getExpectedJson('9999999', 'transactionalSMS', 'get'),
                'returned JSON was not equal expected'
            );
            expect(
                await testUtils.getActualFile('testExisting_tsms', 'transactionalSMS', 'amp')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'transactionalSMS', 'get', 'amp')
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        describe('listed definition that cannot be read by key', () => {
            const notFoundBody = { message: 'Unable to find definition', errorcode: 30003 };
            const expectedWarning =
                ' ☇ skipping transactionalSMS testExisting_tsms / testExisting_tsms (status: Active): ' +
                'listed on the server but could not be read: Unable to find definition (30003)';

            it('Should warn on a full retrieve instead of dropping it silently', async () => {
                // GIVEN
                testUtils.mockRESTError(
                    'sms/definitions/testExisting_tsms',
                    404,
                    notFoundBody,
                    'get'
                );
                // WHEN
                const { messages } = await testUtils.runCapturing('warn', () =>
                    handler.retrieve('testInstance/testBU', ['transactionalSMS'])
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.include(messages, expectedWarning);
                const result = cache.getCache();
                assert.equal(
                    result.transactionalSMS ? Object.keys(result.transactionalSMS).length : 0,
                    0,
                    'no transactionalSMS expected'
                );
            });

            it('Should warn on a single-key retrieve', async () => {
                // GIVEN
                testUtils.mockRESTError(
                    'sms/definitions/testExisting_tsms',
                    404,
                    notFoundBody,
                    'get'
                );
                // WHEN
                const { messages } = await testUtils.runCapturing('warn', () =>
                    handler.retrieve(
                        'testInstance/testBU',
                        ['transactionalSMS'],
                        ['testExisting_tsms']
                    )
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.include(messages, expectedWarning);
            });

            it('Should NOT warn on a single-key retrieve if the listed definition is deleted', async () => {
                // GIVEN
                testUtils.mockRESTError(
                    'sms/definitions/testExisting_tsms',
                    404,
                    notFoundBody,
                    'get'
                );
                // the shared list fixture only holds an active definition; mark it deleted for this test
                const originalRetrieveREST = TransactionalSMS.retrieveREST;
                /**
                 * marks every listed definition as deleted
                 *
                 * @param {...string} args arguments of retrieveREST
                 * @returns {Promise.<{metadata: object, type: string}>} list with deleted items
                 */
                TransactionalSMS.retrieveREST = async function (...args) {
                    const response = await originalRetrieveREST.apply(this, args);
                    for (const item of Object.values(response.metadata)) {
                        item.status = 'Deleted';
                    }
                    return response;
                };
                let messages;
                try {
                    // WHEN
                    ({ messages } = await testUtils.runCapturing('warn', () =>
                        handler.retrieve(
                            'testInstance/testBU',
                            ['transactionalSMS'],
                            ['testExisting_tsms']
                        )
                    ));
                } finally {
                    TransactionalSMS.retrieveREST = originalRetrieveREST;
                }
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.isEmpty(
                    messages.filter((msg) => msg.includes('testExisting_tsms')),
                    'no warning expected for a deleted definition'
                );
            });

            it('Should still warn on a single-key retrieve if the list cannot be loaded', async () => {
                // GIVEN
                // the list endpoint fails as well (its path is part of the read-by-key path)
                testUtils.mockRESTError('sms/definitions/', 404, notFoundBody, 'get');
                // WHEN
                const { messages } = await testUtils.runCapturing('warn', () =>
                    handler.retrieve(
                        'testInstance/testBU',
                        ['transactionalSMS'],
                        ['testExisting_tsms']
                    )
                );
                // THEN
                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.include(
                    messages,
                    ' ☇ skipping transactionalSMS testExisting_tsms: could not be read: Unable to find definition (30003). ' +
                        'Checking the list of definitions failed as well: Unable to find definition'
                );
            });
        });
    });

    describe('Deploy ================', () => {
        beforeEach(() => {
            testUtils.mockSetup(true);
        });

        it('Should create & upsert a transactionalSMS', async () => {
            // WHEN
            await handler.deploy('testInstance/testBU', ['transactionalSMS']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.transactionalSMS ? Object.keys(result.transactionalSMS).length : 0,
                2,
                'two transactionalSMSs expected'
            );
            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_tsms', 'transactionalSMS'),
                await testUtils.getExpectedJson('9999999', 'transactionalSMS', 'post'),
                'returned JSON was not equal expected for insert transactionalSMS'
            );
            expect(
                await testUtils.getActualFile('testNew_tsms', 'transactionalSMS', 'amp')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'transactionalSMS', 'post', 'amp')
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_tsms', 'transactionalSMS'),
                await testUtils.getExpectedJson('9999999', 'transactionalSMS', 'patch'),
                'returned JSON was not equal expected for update transactionalSMS'
            );
            expect(
                await testUtils.getActualFile('testExisting_tsms', 'transactionalSMS', 'amp')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'transactionalSMS', 'patch', 'amp')
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should NOT change the key during update with --changeKeyValue and instead fail due to missing support', async () => {
            // WHEN
            handler.setOptions({ changeKeyValue: 'updatedKey' });
            await handler.deploy(
                'testInstance/testBU',
                ['transactionalSMS'],
                ['testExisting_tsms']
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
        it('Should create a transactionalSMS template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['transactionalSMS']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'transactionalSMS',
                ['testExisting_tsms'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');

            assert.equal(
                result.transactionalSMS ? Object.keys(result.transactionalSMS).length : 0,
                1,
                'only one transactionalSMS expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_tsms', 'transactionalSMS'),
                await testUtils.getExpectedJson('9999999', 'transactionalSMS', 'template'),
                'returned template JSON was not equal expected'
            );
            expect(
                await testUtils.getActualTemplateFile(
                    'testExisting_tsms',
                    'transactionalSMS',
                    'amp'
                )
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'transactionalSMS', 'template', 'amp')
            );
            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'transactionalSMS',
                ['testExisting_tsms'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');

            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_tsms', 'transactionalSMS'),
                await testUtils.getExpectedJson('9999999', 'transactionalSMS', 'build'),
                'returned deployment JSON was not equal expected'
            );
            expect(
                await testUtils.getActualDeployFile('testTemplated_tsms', 'transactionalSMS', 'amp')
            ).to.equal(
                await testUtils.getExpectedFile('9999999', 'transactionalSMS', 'build', 'amp')
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                4,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Delete ================', () => {
        // TODO: add this test
        it('Should delete the item'); // , async () => {
        //     // WHEN
        //     const isDeleted = await handler.deleteByKey('testInstance/testBU', 'mobileKeyword', 'testExisting_keyword');
        //     // THEN
        //     assert.equal(process.exitCode, 0, 'delete should not have thrown an error');

        //     assert.equal(isDeleted, true, 'should have deleted the item');
        //     return;
        // });
    });

    describe('CI/CD ================', () => {
        // TODO: add this test
        it('Should return a list of files based on their type and key'); // , async () => {
        //     // WHEN
        //     const fileList = await handler.getFilesToCommit(
        //         'testInstance/testBU',
        //         'mobileKeyword',
        //         ['testExisting_keyword']
        //     );
        //     // THEN
        //     assert.equal(
        //         process.exitCode,
        //         false,
        //         'getFilesToCommit should not have thrown an error'
        //     );
        //     assert.equal(fileList.length, 2, 'expected only 2 file paths');

        //     assert.equal(
        //         fileList[0].split('\\').join('/'),
        //         'retrieve/testInstance/testBU/mobileKeyword/testExisting_keyword.mobileKeyword-meta.json',
        //         'wrong JSON path'
        //     );
        //     assert.equal(
        //         fileList[1].split('\\').join('/'),
        //         'retrieve/testInstance/testBU/mobileKeyword/testExisting_keyword.mobileKeyword-meta.amp',
        //         'wrong AMP path'
        //     );
        //     return;
        // });
    });
});
