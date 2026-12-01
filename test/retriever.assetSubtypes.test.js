import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import config from '../lib/util/config.js';
import { Util } from '../lib/util/util.js';
import handler from '../lib/index.js';
import Asset from '../lib/metadataTypes/Asset.js';
import DataExtension from '../lib/metadataTypes/DataExtension.js';
import Folder from '../lib/metadataTypes/Folder.js';
import Journey from '../lib/metadataTypes/Journey.js';
import MobilePush from '../lib/metadataTypes/MobilePush.js';
import Retriever from '../lib/Retriever.js';
import * as testUtils from './utils.js';

const BU = 'testInstance/testBU';
const ASSET_DIR = './retrieve/testInstance/testBU/asset';

const BLOCK_KEY = 'testExisting_asset_htmlblock';
const EMAIL_KEY = 'testExisting_asset_message';
const MOBILE_KEY = 'mobileMessage_test';
const MOBILE_KEYS = [MOBILE_KEY, 'testExisting_mobilePush_asset_DEV'];

/**
 * lists the subtypes for which files were saved
 *
 * @returns {Promise.<string[]>} sorted list of subtypes
 */
async function getSavedSubTypes() {
    if (!(await File.pathExists(ASSET_DIR))) {
        return [];
    }
    const folders = await File.readdir(ASSET_DIR);
    return folders.toSorted();
}

/**
 * finds the subtypes for a list of asset type ids
 *
 * @param {number[]} typeIds asset type ids
 * @returns {string} sorted list of subtypes
 */
function getSubTypes(typeIds) {
    return Asset.definition.subTypes
        .filter((subType) =>
            Asset.definition.extendedSubTypes[subType].some((name) =>
                typeIds.includes(Asset.definition.typeMapping[name])
            )
        )
        .toSorted()
        .join(',');
}

/**
 * turns the asset queries that were sent to the API into a readable list
 *
 * @returns {string[]} one entry per query: subtypes or key, prefixed with "full" (retrieve), "light" (cache) or "shared" (cache shared)
 */
function getAssetQueries() {
    return testUtils
        .getAPIHistory()
        .post.filter((item) => item.url.startsWith('/asset/v1/content/assets/query'))
        .map((item) => {
            const payload = JSON.parse(item.data);
            const { property, value } = payload.query;
            let mode = payload.fields.includes('content') ? 'full' : 'light';
            if (item.url.endsWith('scope=shared')) {
                mode = 'shared';
            }
            return `${mode} ${property === 'assetType.id' ? getSubTypes(value) : property + '=' + value}`;
        });
}

/** the API only allows 50 asset types per query */
const selflinkedChunks = Util.chunk(
    Asset.definition.selflinkedSubTypes
        .flatMap((subType) => Asset.definition.extendedSubTypes[subType])
        .map((name) => Asset.definition.typeMapping[name])
        .toSorted((a, b) => a - b),
    50
).map((typeIds) => getSubTypes(typeIds));
/** these are cached by Asset.retrieve() itself before it saves anything */
const SELFLINKED_QUERIES = ['light', 'shared'].flatMap((mode) =>
    selflinkedChunks.map((chunk) => `${mode} ${chunk}`)
);

/**
 * runs the retrieve and returns the assets that it reported as retrieved
 *
 * @param {string[] | Object.<string, string[] | null>} types requested types; object if called with -m
 * @returns {Promise.<string[]>} sorted list of asset keys
 */
async function retrieveAssets(types) {
    const result = await handler.retrieve(BU, types);
    assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
    return Object.keys(result[BU].asset || {}).toSorted();
}

/**
 * ensures that the items of the subtypes used by journeys are in the cache
 *
 * @returns {void}
 */
function assertDependenciesCached() {
    assert.isDefined(cache.getByKey('asset', EMAIL_KEY), 'email should be cached');
    assert.isDefined(cache.getByKey('asset', MOBILE_KEY), 'mobile should be cached');
}

/**
 * replaces Asset.retrieve() to log when it is started and when it ended
 *
 * @param {function(): Promise.<object>} run code to execute
 * @param {object} [options] changes how retrieves behave
 * @param {Object.<string, string>} [options.errors] error message per failing key
 * @param {string[]} [options.failsBeforeCaching] failing keys that did not fill the cache
 * @param {Object.<string, number>} [options.delays] duration in ms per key; default: 5
 * @returns {Promise.<{result: object, calls: string[], messages: string[]}>} result of run, log of calls and errors
 */
async function captureAssetRetrieve(
    run,
    { errors = {}, failsBeforeCaching = [], delays = {} } = {}
) {
    const { retrieve } = Asset;
    const calls = [];
    Asset.retrieve = /** @type {typeof retrieve} */ (
        /** @type {unknown} */ (
            async (retrieveDir, _, subTypes, key) => {
                if (!retrieveDir) {
                    return { metadata: {}, type: 'asset' };
                }
                const id = key || subTypes.join(',');
                calls.push('start ' + id);
                await Util.sleep(delays[id] || 5);
                if (!failsBeforeCaching.includes(id)) {
                    cache.mergeMetadata('asset', {});
                }
                calls.push((errors[id] ? 'fail ' : 'end ') + id);
                if (errors[id]) {
                    throw new Error(errors[id]);
                }
                return { metadata: { [id]: { customerKey: id } }, type: 'asset' };
            }
        )
    );
    try {
        const { result, messages } = await testUtils.runCapturing('error', run);
        return { result, calls, messages };
    } finally {
        Asset.retrieve = retrieve;
    }
}

/**
 * prepares an empty cache and a retriever to call it directly
 *
 * @returns {Promise.<Retriever>} retriever for the test BU
 */
async function getRetriever() {
    const properties = await config.getProperties();
    const { eid, businessUnits } = properties.credentials.testInstance;
    const buObject = {
        eid,
        mid: businessUnits.testBU,
        businessUnit: 'testBU',
        credential: 'testInstance',
    };
    cache.initCache(buObject);
    return new Retriever(properties, buObject);
}

const retriever = new Retriever(
    /** @type {ConstructorParameters<typeof Retriever>[0]} */ (
        /** @type {unknown} */ ({ directories: { retrieve: 'retrieve/' } })
    ),
    /** @type {ConstructorParameters<typeof Retriever>[1]} */ (
        /** @type {unknown} */ ({ credential: 'testInstance', businessUnit: 'testBU' })
    )
);

describe('Retriever: requested and dependent asset subtypes', function () {
    // file-system heavy suite: keep it green on slow/loaded machines
    this.timeout(30_000);

    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        testUtils.mockReset();
    });

    describe('subtype requested together with a type that depends on other subtypes', () => {
        for (const types of [
            ['asset-mobile', 'journey'],
            ['journey', 'asset-mobile'],
        ]) {
            it(`should only save asset-mobile for ${types.join(' + ')}`, async () => {
                // GIVEN a previously saved email
                await File.writeToFile(`${ASSET_DIR}/email`, 'sentinel', 'txt', 'keep this');

                const { result, messages } = await testUtils.runCapturing('info', () =>
                    // same as -m asset-mobile -m journey
                    handler.retrieve(BU, Object.fromEntries(types.map((type) => [type, null])))
                );

                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.sameMembers(Object.keys(result[BU].asset), MOBILE_KEYS);
                assert.isTrue(
                    await File.pathExists(
                        `${ASSET_DIR}/mobile/${MOBILE_KEY}/${MOBILE_KEY}.asset-mobile-meta.json`
                    ),
                    'the requested subtype should have been saved'
                );
                assert.deepEqual(await File.readdir(`${ASSET_DIR}/email`), ['sentinel.txt']);
                assert.deepEqual(await getSavedSubTypes(), ['email', 'mobile']);
                assertDependenciesCached();
                assert.deepEqual(getAssetQueries(), [
                    'light email',
                    ...SELFLINKED_QUERIES,
                    'full mobile',
                ]);
                assert.include(messages, 'Caching dependent Metadata: asset');
                assert.include(messages, 'Retrieving: asset');
                assert.isTrue(messages.some((message) => message.includes('Subtype: email')));
                assert.isFalse(
                    messages.some((message) => message.includes('Downloaded asset-email'))
                );
                assert.lengthOf(Object.keys(result[BU].journey), 6);
            });
        }

        it('should only save asset-email when asset-mobile is the dependency', async () => {
            const retrieved = await retrieveAssets(['journey', 'asset-email']);

            assert.include(retrieved, EMAIL_KEY);
            assert.notInclude(retrieved, MOBILE_KEY);
            assert.deepEqual(await getSavedSubTypes(), ['email']);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light mobile',
                ...SELFLINKED_QUERIES,
                'full email',
            ]);
        });

        for (const types of [
            ['asset-block', 'asset-mobile', 'journey'],
            ['journey', 'asset-mobile', 'asset-block'],
        ]) {
            it(`should save all requested subtypes for ${types.join(' + ')}`, async () => {
                const retrieved = await retrieveAssets(types);

                assert.includeMembers(retrieved, [BLOCK_KEY, MOBILE_KEY]);
                assert.notInclude(retrieved, EMAIL_KEY);
                assert.deepEqual(await getSavedSubTypes(), ['block', 'mobile']);
                assertDependenciesCached();
                const queries = getAssetQueries();
                assert.deepEqual(queries.slice(0, -2), ['light email', ...SELFLINKED_QUERIES]);
                assert.sameMembers(queries.slice(-2), ['full block', 'full mobile']);
            });
        }

        it('should save a requested subtype that is no dependency and cache those that are', async () => {
            const retrieved = await retrieveAssets(['journey', 'asset-block']);

            assert.include(retrieved, BLOCK_KEY);
            assert.notInclude(retrieved, EMAIL_KEY);
            assert.notInclude(retrieved, MOBILE_KEY);
            assert.deepEqual(await getSavedSubTypes(), ['block']);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light email,mobile',
                ...SELFLINKED_QUERIES,
                'full block',
            ]);
        });

        it('should not cache anything extra if all dependent subtypes were requested', async () => {
            const retrieved = await retrieveAssets(['asset-mobile', 'asset-email', 'journey']);

            assert.includeMembers(retrieved, [EMAIL_KEY, MOBILE_KEY]);
            assert.deepEqual(await getSavedSubTypes(), ['email', 'mobile']);
            assertDependenciesCached();
            const queries = getAssetQueries();
            assert.deepEqual(queries.slice(0, -2), SELFLINKED_QUERIES);
            assert.sameMembers(queries.slice(-2), ['full email', 'full mobile']);
        });
    });

    describe('keys', () => {
        it('should save the key and cache all subtypes that journeys depend on', async () => {
            const retrieved = await retrieveAssets({
                'asset-block': [BLOCK_KEY],
                journey: null,
            });

            assert.deepEqual(retrieved, [BLOCK_KEY], 'cached assets were not retrieved');
            assert.deepEqual(await getSavedSubTypes(), ['block']);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light email,mobile',
                ...SELFLINKED_QUERIES,
                `full customerKey=${BLOCK_KEY}`,
            ]);
        });

        it('should cache the subtypes that journeys depend on for -m asset:key', async () => {
            const retrieved = await retrieveAssets({ asset: [BLOCK_KEY], journey: null });

            assert.deepEqual(retrieved, [BLOCK_KEY], 'cached assets were not retrieved');
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light email,mobile',
                ...SELFLINKED_QUERIES,
                `full customerKey=${BLOCK_KEY}`,
            ]);
        });

        it('should keep the retrieved version of an item in the cache if it was also cached', async () => {
            const { retrieve, retrieveForCache } = Asset;
            const retrieved = { customerKey: MOBILE_KEY, content: 'complete' };
            Asset.retrieve = async () => ({ metadata: { [MOBILE_KEY]: retrieved }, type: 'asset' });
            Asset.retrieveForCache = async () => ({
                metadata: { [MOBILE_KEY]: { customerKey: MOBILE_KEY }, other: {} },
                type: 'asset',
            });
            try {
                assert.deepEqual(
                    await retrieveAssets({ 'asset-mobile': [MOBILE_KEY], journey: null }),
                    [MOBILE_KEY]
                );
            } finally {
                Asset.retrieve = retrieve;
                Asset.retrieveForCache = retrieveForCache;
            }
            assert.deepEqual(cache.getByKey('asset', MOBILE_KEY), retrieved);
            assert.deepEqual(cache.getByKey('asset', 'other'), {});
        });

        for (const types of [
            { 'asset-block': [BLOCK_KEY], 'asset-mobile': null },
            { 'asset-mobile': null, 'asset-block': [BLOCK_KEY] },
        ]) {
            it(`should combine subtypes with and without keys: ${Object.keys(types).join(', ')}`, async () => {
                const retrieved = await retrieveAssets(types);

                assert.sameMembers(retrieved, [...MOBILE_KEYS, BLOCK_KEY]);
                assert.deepEqual(await getSavedSubTypes(), ['block', 'mobile']);
                assert.deepEqual(getAssetQueries(), [
                    ...SELFLINKED_QUERIES,
                    `full customerKey=${BLOCK_KEY}`,
                    'full mobile',
                ]);
            });
        }

        it('should still cache a subtype that other types depend on if only one of its keys was requested', async () => {
            const { messages } = await testUtils.runCapturing('info', () =>
                // the mocked API only knows the block's key; the subtype is not used when retrieving by key
                handler.retrieve(BU, {
                    'asset-mobile': [BLOCK_KEY],
                    'asset-email': null,
                    journey: null,
                })
            );

            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light mobile',
                ...SELFLINKED_QUERIES,
                `full customerKey=${BLOCK_KEY}`,
                'full email',
            ]);
            assert.include(
                messages,
                'Retrieving: asset' + Util.getKeysString([BLOCK_KEY]),
                'only actual keys should be listed'
            );
        });

        it('should retrieve the first key alone, then all other keys in parallel and then subtypes without keys', async () => {
            const { result, calls } = await captureAssetRetrieve(
                () =>
                    handler.retrieve(BU, {
                        'asset-mobile': null,
                        'asset-block': ['key1', 'key2'],
                        'asset-email': ['key3', 'key1'],
                    }),
                { delays: { key2: 100 } }
            );
            assert.deepEqual(calls, [
                'start key1',
                'end key1',
                'start key2',
                'start key3',
                'end key3',
                'end key2',
                'start mobile',
                'end mobile',
            ]);
            assert.deepEqual(
                Object.keys(result[BU].asset),
                ['key1', 'key2', 'key3', 'mobile'],
                'results should be in the order of the keys'
            );
        });

        it('should retrieve keys in parallel and load self-linked subtypes only once', async () => {
            const { requestSubType } = Asset;
            let started = 0;
            let running = 0;
            let maxRunning = 0;
            Asset.requestSubType = async (subType, retrieveDir, key, loadShared) => {
                if (!key) {
                    return requestSubType.call(Asset, subType, retrieveDir, key, loadShared);
                }
                started++;
                running++;
                maxRunning = Math.max(maxRunning, running);
                // hold all but the first key until all were started
                for (let i = 0; i < 100 && key !== 'key1' && started < 4; i++) {
                    await Util.sleep(20);
                }
                running--;
                return [];
            };
            try {
                await handler.retrieve(BU, { asset: ['key1', 'key2', 'key3', 'key4'] });
            } finally {
                Asset.requestSubType = requestSubType;
            }
            assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
            assert.equal(maxRunning, 3, 'all keys but the first one should run in parallel');
            assert.deepEqual(getAssetQueries(), SELFLINKED_QUERIES);
        });

        it('should also retrieve the first key alone if the cache already has assets', async () => {
            const { calls } = await captureAssetRetrieve(async () => {
                const direct = await getRetriever();
                cache.mergeMetadata('asset', { cached: { customerKey: 'cached' } });
                const result = await direct.retrieve(['asset'], ['key1', 'key2', 'key3']);
                assert.deepEqual(
                    result.asset.flatMap((item) => Object.keys(item)),
                    ['key1', 'key2', 'key3']
                );
                return result;
            });
            assert.deepEqual(calls, [
                'start key1',
                'end key1',
                'start key2',
                'start key3',
                'end key2',
                'end key3',
            ]);
            assert.isDefined(cache.getByKey('asset', 'cached'));
        });

        it('should not lose a file of a subtype without keys if one of its keys cannot be retrieved', async () => {
            const { requestSubType, postDeleteTasks } = Asset;
            const otherKey = 'testExisting_htmlblock1';
            const file = `${ASSET_DIR}/block/${otherKey}.asset-block-meta.json`;
            Asset.postDeleteTasks = async (key) => {
                if (key === otherKey) {
                    // clean up late: wait until something else saved the file
                    for (let i = 0; i < 100 && !(await File.pathExists(file)); i++) {
                        await Util.sleep(20);
                    }
                }
                return postDeleteTasks.call(Asset, key);
            };
            Asset.requestSubType = async (subType, retrieveDir, key, loadShared) => {
                if (key === otherKey) {
                    throw new Error('key not available');
                }
                return requestSubType.call(Asset, subType, retrieveDir, key, loadShared);
            };
            try {
                await handler.retrieve(BU, {
                    // keys are found independent of their subtype
                    'asset-mobile': [BLOCK_KEY, otherKey],
                    'asset-block': null,
                });
            } finally {
                Asset.requestSubType = requestSubType;
                Asset.postDeleteTasks = postDeleteTasks;
            }
            assert.isTrue(await File.pathExists(file));
        });

        it('should retrieve a key only once if it was set for multiple subtypes', async () => {
            const { calls } = await captureAssetRetrieve(() =>
                handler.retrieve(BU, ['asset-block', 'asset-mobile'], ['key1'])
            );
            assert.deepEqual(calls, ['start key1', 'end key1']);
        });
    });

    describe('unchanged without a dependency between the requested types', () => {
        it('should only cache the dependent subtypes if no asset was requested', async () => {
            const retrieved = await retrieveAssets(['journey']);

            assert.deepEqual(retrieved, []);
            assert.deepEqual(await getSavedSubTypes(), []);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), ['light email,mobile']);
        });

        it('should retrieve a single subtype without caching other subtypes', async () => {
            const retrieved = await retrieveAssets(['asset-mobile']);

            assert.sameMembers(retrieved, MOBILE_KEYS);
            assert.deepEqual(await getSavedSubTypes(), ['mobile']);
            assert.deepEqual(getAssetQueries(), [...SELFLINKED_QUERIES, 'full mobile']);
        });
    });

    describe('whole type', () => {
        const defaultQueries = Asset.definition.typeRetrieveByDefault.map(
            (subType) => `full ${subType}`
        );

        it('should retrieve the default subtypes and cache nothing else', async () => {
            const retrieved = await retrieveAssets(['asset', 'journey']);

            assert.includeMembers(retrieved, [EMAIL_KEY, MOBILE_KEY, BLOCK_KEY]);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [...SELFLINKED_QUERIES, ...defaultQueries]);
        });

        it('should cache dependent subtypes that are not part of the configured subtypes', async () => {
            const { metaDataTypes } = await config.getProperties();
            const configuredTypes = metaDataTypes.retrieve;
            metaDataTypes.retrieve = ['asset-block', 'journey'];
            let retrieved;
            try {
                retrieved = await retrieveAssets(['asset', 'journey']);
            } finally {
                metaDataTypes.retrieve = configuredTypes;
            }

            assert.include(retrieved, BLOCK_KEY);
            assert.notInclude(retrieved, EMAIL_KEY);
            assert.notInclude(retrieved, MOBILE_KEY);
            assert.deepEqual(await getSavedSubTypes(), ['block']);
            assertDependenciesCached();
            assert.deepEqual(getAssetQueries(), [
                'light email,mobile',
                ...SELFLINKED_QUERIES,
                'full block',
            ]);
        });
    });

    describe('changelogOnly', () => {
        for (const types of [
            ['asset-mobile', 'journey'],
            ['journey', 'asset-mobile'],
        ]) {
            it(`should only list asset-mobile for ${types.join(' + ')}`, async () => {
                // the list view of journeys is not part of this test
                Journey.retrieveChangelog = async () => ({ metadata: {}, type: 'journey' });
                try {
                    const result = await handler.retrieve(BU, types, undefined, true);
                    assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                    assert.sameMembers(Object.keys(result.asset), MOBILE_KEYS);
                } finally {
                    delete Journey.retrieveChangelog;
                }
                assert.deepEqual(getAssetQueries(), ['light mobile']);
                assert.deepEqual(await getSavedSubTypes(), []);
            });
        }
    });

    describe('other types', () => {
        it('should still return cached items first if requested by key and needed by another type', async () => {
            const { retrieve, retrieveForCache } = DataExtension;
            const cached = {
                found: { CustomerKey: 'found', Name: 'cached' },
                other: { CustomerKey: 'other' },
            };
            const found = { CustomerKey: 'found', Name: 'retrieved' };
            DataExtension.retrieveForCache = /** @type {typeof retrieveForCache} */ (
                /** @type {unknown} */ (async () => ({ metadata: cached, type: 'dataExtension' }))
            );
            DataExtension.retrieve = /** @type {typeof retrieve} */ (
                /** @type {unknown} */ (
                    async (_, __, ___, key) => ({
                        metadata: key === 'found' ? { found } : undefined,
                        type: 'dataExtension',
                    })
                )
            );
            try {
                const types = { dataExtension: ['missing', 'found'], query: null };
                const direct = await getRetriever();
                const { dataExtension } = await direct.retrieve(
                    Object.keys(types),
                    structuredClone(types)
                );
                assert.deepEqual(dataExtension, [cached, undefined, { found }]);
                assert.deepEqual(cache.getCache().dataExtension, { found, other: cached.other });
                assert.deepEqual(Object.keys(cache.getCache().dataExtension), ['found', 'other']);

                const result = await handler.retrieve(BU, types);
                assert.deepEqual(result[BU].dataExtension, { found, other: cached.other });
            } finally {
                DataExtension.retrieve = retrieve;
                DataExtension.retrieveForCache = retrieveForCache;
            }
        });
    });

    describe('failed key', () => {
        const authError = 'Client authentication failed. Test';

        for (const isCacheFilled of [true, false]) {
            it(`should not start anything else if the authentication failed for the first key; cache filled: ${isCacheFilled}`, async () => {
                const { result, calls, messages } = await captureAssetRetrieve(
                    () =>
                        handler.retrieve(BU, {
                            'asset-block': ['key1', 'key2', 'key3'],
                            'asset-mobile': null,
                            journey: null,
                        }),
                    {
                        errors: { key1: authError },
                        failsBeforeCaching: isCacheFilled ? [] : ['key1'],
                    }
                );
                assert.deepEqual(calls, ['start key1', 'fail key1']);
                assert.deepEqual(messages, [authError]);
                assert.notProperty(result[BU], 'asset');
                assert.notProperty(result[BU], 'journey');
            });
        }

        for (const errors of [
            { key2: authError },
            { key2: authError, key3: 'other error' },
            { key1: 'other error', key3: authError },
        ]) {
            it(`should wait for started keys and then stop if the authentication failed in parallel: ${Object.keys(errors).join(', ')}`, async () => {
                const { result, calls, messages } = await captureAssetRetrieve(
                    () =>
                        handler.retrieve(BU, {
                            'asset-block': ['key1', 'key2', 'key3', 'key4'],
                            'asset-mobile': null,
                            journey: null,
                        }),
                    { errors, delays: { key3: 50, key4: 100 } }
                );
                const getEnd = (key) => (errors[key] ? 'fail ' : 'end ') + key;
                assert.deepEqual(calls, [
                    'start key1',
                    getEnd('key1'),
                    'start key2',
                    'start key3',
                    'start key4',
                    getEnd('key2'),
                    getEnd('key3'),
                    'end key4',
                ]);
                assert.deepEqual(messages, [authError]);
                assert.notProperty(result[BU], 'asset');
                assert.notProperty(result[BU], 'journey');
                assert.sameMembers(
                    Object.keys(cache.getCache().asset),
                    ['key1', 'key2', 'key3', 'key4'].filter((key) => !errors[key]),
                    'successful results should be in the cache'
                );
            });
        }

        it('should retrieve all others if one key failed in parallel and log its error', async () => {
            const { result, calls, messages } = await captureAssetRetrieve(
                () =>
                    handler.retrieve(BU, {
                        'asset-block': ['key1', 'key2', 'key3'],
                        'asset-mobile': null,
                    }),
                { errors: { key2: 'key not available' }, delays: { key3: 50 } }
            );
            assert.deepEqual(calls, [
                'start key1',
                'end key1',
                'start key2',
                'start key3',
                'fail key2',
                'end key3',
                'start mobile',
                'end mobile',
            ]);
            assert.deepEqual(messages, [' - Retrieving asset failed: key not available']);
            assert.notProperty(result[BU], 'asset');
            assert.sameMembers(Object.keys(cache.getCache().asset), ['key1', 'key3', 'mobile']);
        });

        it('should retrieve the next key alone until one of them filled the cache', async () => {
            const { calls, messages } = await captureAssetRetrieve(
                () => handler.retrieve(BU, { asset: ['key1', 'key2', 'key3', 'key4', 'key5'] }),
                {
                    errors: { key1: 'first error', key2: 'second error', key3: 'third error' },
                    failsBeforeCaching: ['key1', 'key2'],
                }
            );
            assert.deepEqual(calls, [
                'start key1',
                'fail key1',
                'start key2',
                'fail key2',
                // failed but filled the cache
                'start key3',
                'fail key3',
                'start key4',
                'start key5',
                'end key4',
                'end key5',
            ]);
            assert.deepEqual(messages, [' - Retrieving asset failed: first error']);
        });

        it('should load all self-linked subtypes again if shared assets could not be cached', async () => {
            const { requestSubType } = Asset;
            let isFirstShared = true;
            Asset.requestSubType = async (subType, retrieveDir, key, loadShared) => {
                if (loadShared && isFirstShared) {
                    isFirstShared = false;
                    throw new Error('shared assets not available');
                }
                if (key && key !== BLOCK_KEY) {
                    return [];
                }
                return requestSubType.call(Asset, subType, retrieveDir, key, loadShared);
            };
            try {
                await handler.retrieve(BU, {
                    'asset-block': ['key1', BLOCK_KEY, 'key2', 'key3'],
                    'asset-mobile': null,
                });
            } finally {
                Asset.requestSubType = requestSubType;
            }
            assert.deepEqual(getAssetQueries(), [
                ...SELFLINKED_QUERIES.filter((query) => query.startsWith('light')),
                ...SELFLINKED_QUERIES,
                `full customerKey=${BLOCK_KEY}`,
                'full mobile',
            ]);
        });

        it('should still cache the dependencies and whatever could be retrieved', async () => {
            const { retrieve } = Asset;
            Asset.retrieve = /** @type {typeof retrieve} */ (
                async (retrieveDir, _, subTypes, key, loadShared) => {
                    if (key) {
                        throw new Error('key not available');
                    }
                    return retrieve.call(Asset, retrieveDir, _, subTypes, key, loadShared);
                }
            );
            let response;
            try {
                response = await testUtils.runCapturing('error', () =>
                    handler.retrieve(BU, {
                        'asset-block': [BLOCK_KEY],
                        'asset-mobile': null,
                        journey: null,
                    })
                );
            } finally {
                Asset.retrieve = retrieve;
            }
            assert.include(response.messages, ' - Retrieving asset failed: key not available');
            assert.deepEqual(await getSavedSubTypes(), ['mobile']);
            assertDependenciesCached();
            // other commands use the returned items to decide what to deploy and must not continue with an incomplete list
            assert.notProperty(response.result[BU], 'asset');
            assert.lengthOf(Object.keys(response.result[BU].journey), 6);
        });
    });

    describe('folder', () => {
        for (const type of ['mobilePush', 'transactionalPush', 'transactionalEmail']) {
            it(`should be cached before assets are saved for ${type} + asset-block`, async () => {
                const result = await handler.retrieve(BU, [type, 'asset-block']);

                assert.equal(process.exitCode, 0, 'retrieve should not have thrown an error');
                assert.match(result[BU].asset[BLOCK_KEY].r__folder_Path, /^Content Builder/);
                assert.notProperty(result[BU].asset[BLOCK_KEY], 'category');
            });
        }

        it('should be cached before assets are listed for changelogOnly', async () => {
            const { retrieveChangelog } = MobilePush;
            MobilePush.retrieveChangelog = async () => ({ metadata: {}, type: 'mobilePush' });
            try {
                const result = await handler.retrieve(
                    BU,
                    ['mobilePush', 'asset-block'],
                    undefined,
                    true
                );
                assert.match(result.asset[BLOCK_KEY].r__folder_Path, /^Content Builder/);
            } finally {
                MobilePush.retrieveChangelog = retrieveChangelog;
            }
        });

        it('should only be moved if it would be loaded after requested assets', () => {
            const { _getRetrieveOrder: getOrder } = retriever;
            /**
             * gets the order in which the requested types and their dependencies are loaded
             *
             * @param {string[]} types requested types
             * @returns {string[][]} default order and adapted order
             */
            const getOrders = (types) => {
                const order = Util.getMetadataHierachy(types);
                return [Object.keys(order), getOrder.call(retriever, order, types)];
            };
            for (const types of [
                ['mobilePush'],
                ['asset', 'mobilePush'],
                ['asset-block', 'mobilePush'],
                ['journey', 'asset-mobile'],
                ['query', 'automation'],
            ]) {
                const [before, after] = getOrders(types);
                assert.deepEqual(after, before, types.join(','));
            }
            const [before, after] = getOrders(['mobilePush', 'asset-block']);
            assert.isAbove(before.indexOf('folder'), before.indexOf('asset'));
            assert.equal(after.indexOf('asset'), after.indexOf('folder') + 1);
            assert.sameMembers(after, before);
        });

        it('should keep loading all subtypes together', async () => {
            const { retrieve } = Folder;
            const calls = [];
            Folder.retrieve = async (retrieveDir, _, subTypes) => {
                calls.push({ isSaved: !!retrieveDir, subTypes });
                return { metadata: {}, type: 'folder' };
            };
            try {
                await handler.retrieve(BU, ['folder-asset-shared', 'asset-mobile']);
                await handler.retrieve(BU, ['asset-mobile', 'folder-asset']);
            } finally {
                Folder.retrieve = retrieve;
            }
            const subTypes = ['asset', 'asset-shared', 'cloudpages'];
            assert.deepEqual(
                calls.map((call) => ({ ...call, subTypes: call.subTypes.toSorted() })),
                [
                    { isSaved: true, subTypes },
                    { isSaved: false, subTypes },
                ]
            );
        });

        it('should only check the first folder subtype', () => {
            const subTypes = ['asset', 'cloudpages'];
            assert.isFalse(retriever._isDependencyOnly('folder', subTypes, ['folder-asset']));
            assert.isTrue(retriever._isDependencyOnly('folder', subTypes, ['folder-cloudpages']));
            assert.isFalse(retriever._isDependencyOnly('folder', null, ['folder']));
            assert.isTrue(retriever._isDependencyOnly('folder', null, ['asset']));
        });
    });
});
