import * as chai from 'chai';
const assert = chai.assert;

import chaiFiles from 'chai-files';
import cache from '../lib/util/cache.js';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import DataFilter from '../lib/metadataTypes/DataFilter.js';
import DataExtensionField from '../lib/metadataTypes/DataExtensionField.js';
chai.use(chaiFiles);

describe('type: dataFilter', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('XML conversion ================', () => {
        it('Should preserve filter behavior across XML parsing and building', async () => {
            const input = /** @type {import('../types/mcdev.d.js').DataFilterItem} */ ({
                key: 'round-trip',
                derivedFromType: 1,
                filterDefinitionXml:
                    '<FilterDefinition Source="SubscriberAttribute"><ConditionSet Operator="AND"><Condition ID="123" Operator="Equal"><Value><![CDATA[active]]></Value></Condition></ConditionSet></FilterDefinition>',
            });
            const retrieved = await DataFilter.postRetrieveTasks(input);
            assert.equal(retrieved.c__filterDefinition['@_Source'], 'SubscriberAttribute');

            const folderIdField = DataFilter.definition.folderIdField;
            DataFilter.definition.folderIdField = null;
            let deployed;
            try {
                deployed = await DataFilter.preDeployTasks(structuredClone(retrieved));
            } finally {
                DataFilter.definition.folderIdField = folderIdField;
            }
            assert.equal(
                deployed.filterDefinitionXml,
                '<FilterDefinition Source="SubscriberAttribute"><ConditionSet Operator="AND"><Condition ID="123" Operator="Equal"><Value>active</Value></Condition></ConditionSet></FilterDefinition>'
            );
        });
    });

    describe('shared dataExtension source ================', () => {
        it('Should not throw if the field cache of the source DE is missing', () => {
            DataFilter.buObject = { mid: 9001, eid: 9001 };
            DataFilter.cache = {};
            const metadata = /** @type {*} */ ({
                key: 'x',
                r__source_dataExtension_key: 'missing',
                c__filterDefinition: {
                    ConditionSet: { Condition: { '@_ID': '1', '@_Operator': 'Equal' } },
                },
            });
            assert.doesNotThrow(() => DataFilter._resolveFields(metadata, 'postRetrieve'));
            assert.equal(metadata.c__filterDefinition.ConditionSet.Condition['@_ID'], '1');
        });
        it('Should fetch fields of shared DEs from the parent BU', async () => {
            const origIsShared = DataExtensionField.isSharedDe;
            const origShared = DataExtensionField.retrieveFieldsForSingleSharedDe;
            const origCacheDE = DataExtensionField.retrieveForCacheDE;
            const sharedCalls = [];
            DataFilter.buObject = { mid: 9002, eid: 9003 };
            DataFilter.cache = {};
            DataExtensionField.isSharedDe = (key) => key === 'sharedDe';
            DataExtensionField.retrieveFieldsForSingleSharedDe = async (key) => {
                sharedCalls.push(key);
                return {
                    f1: { Name: 'Field1', ObjectID: 'id-1', DataExtension: { CustomerKey: key } },
                };
            };
            DataExtensionField.retrieveForCacheDE = async () => ({ metadata: {}, type: 'x' });
            const origSearch = cache.searchForField;
            try {
                // @ts-ignore
                cache.searchForField = () => 'sharedDe';
                await DataFilter._cacheDeFields(
                    /** @type {*} */ ({
                        a: {
                            derivedFromObjectTypeName: 'DataExtension',
                            derivedFromObjectId: 'some-id',
                        },
                    }),
                    'retrieve'
                );
            } finally {
                cache.searchForField = origSearch;
                DataExtensionField.isSharedDe = origIsShared;
                DataExtensionField.retrieveFieldsForSingleSharedDe = origShared;
                DataExtensionField.retrieveForCacheDE = origCacheDE;
            }
            assert.deepEqual(sharedCalls, ['sharedDe']);
            assert.equal(DataFilter.cache[9002].dataExtensionField.sharedDe[0].Name, 'Field1');
            DataFilter.cache = {};
        });
    });

    describe('Retrieve ================', () => {
        it('Should retrieve a dataFilter', async () => {
            // WHEN
            await handler.retrieve('testInstance/testBU', ['dataFilter']);
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataFilter ? Object.keys(result.dataFilter).length : 0,
                1,
                'unexpected number of items retrieved'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'get'),
                'returned JSON was not equal expected'
            );

            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });

        it('Should retrieve a dataFilter by key', async () => {
            // WHEN
            await handler.retrieve(
                'testInstance/testBU',
                ['dataFilter'],
                ['testExisting_dataFilter']
            );
            // THEN
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataFilter ? Object.keys(result.dataFilter).length : 0,
                1,
                'only one dataFilter expected'
            );
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'get'),
                'returned JSON was not equal expected'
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

        it('Should create & upsert a dataFilter', async () => {
            // WHEN

            const deployed = await handler.deploy('testInstance/testBU', ['dataFilter']);
            // THEN
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            // get results from cache
            const result = cache.getCache();
            assert.equal(
                result.dataFilter ? Object.keys(result.dataFilter).length : 0,
                2,
                'unexpected number of dataFilters in cache'
            );
            assert.equal(
                deployed?.['testInstance/testBU']?.dataFilter
                    ? Object.keys(deployed['testInstance/testBU'].dataFilter).length
                    : 0,
                2,
                'unexpected number of dataFilters deployed'
            );

            // confirm created item
            assert.deepEqual(
                await testUtils.getActualJson('testNew_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'post'),
                'returned new-JSON was not equal expected for insert dataFilter'
            );
            // confirm updated item
            assert.deepEqual(
                await testUtils.getActualJson('testExisting_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'patch'),
                'returned existing-JSON was not equal expected for update dataFilter'
            );
            // check number of API calls
            assert.equal(
                testUtils.getAPIHistoryLength(),
                8,
                'Unexpected number of requests made. Run testUtils.logAPIHistoryDebug() to see the requests'
            );
            return;
        });
    });

    describe('Templating ================', () => {
        it('Should create a dataFilter template via buildTemplate and build it', async () => {
            // download first before we test buildTemplate
            await handler.retrieve('testInstance/testBU', ['dataFilter']);
            // buildTemplate
            const result = await handler.buildTemplate(
                'testInstance/testBU',
                'dataFilter',
                ['testExisting_dataFilter'],
                ['testSourceMarket']
            );
            assert.equal(process.exitCode, 0, 'buildTemplate should not have thrown an error');
            assert.equal(
                result.dataFilter ? Object.keys(result.dataFilter).length : 0,
                1,
                'only one dataFilter expected'
            );
            assert.deepEqual(
                await testUtils.getActualTemplateJson('testExisting_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'template'),
                'returned template JSON was not equal expected'
            );
            // buildDefinition
            await handler.buildDefinition(
                'testInstance/testBU',
                'dataFilter',
                ['testExisting_dataFilter'],
                ['testTargetMarket']
            );
            assert.equal(process.exitCode, 0, 'buildDefinition should not have thrown an error');
            assert.deepEqual(
                await testUtils.getActualDeployJson('testTemplated_dataFilter', 'dataFilter'),
                await testUtils.getExpectedJson('9999999', 'dataFilter', 'build'),
                'returned deployment JSON was not equal expected'
            );
            assert.equal(
                testUtils.getAPIHistoryLength(),
                6,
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
                'dataFilter',
                'testExisting_dataFilter'
            );
            // THEN
            assert.equal(process.exitCode, 0, 'deleteByKey should not have thrown an error');
            assert.equal(isDeleted, true, 'deleteByKey should have returned true');
            return;
        });
    });
});
