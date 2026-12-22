import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import { Util } from '../lib/util/util.js';
import handler from '../lib/index.js';
import MetadataTypeInfo from '../lib/MetadataTypeInfo.js';
import MetadataType from '../lib/metadataTypes/MetadataType.js';
import * as testUtils from './utils.js';

const BU = 'testInstance/testBU';
const RETRIEVE_DIR = './retrieve/testInstance/testBU';
const OLD = 'testExisting_old';
const OTHER = 'testExisting_other';
const NEW = 'testNew_changedKey';
const REST_ERROR = { message: 'key already exists' };

/** @type {Object.<string, object>} */
const originalStatics = {};

const originalPostChangeKeyTasks = MetadataType._postChangeKeyTasks;
/** @type {Promise.<void>[]} */
const cleanups = [];

/**
 * loads all files that were saved for the given key
 *
 * @param {string} dir directory to search, including its subdirectories
 * @param {string} key customer key
 * @returns {Promise.<Object.<string, string>>} file path => content
 */
async function getFiles(dir, key) {
    /** @type {Object.<string, string>} */
    const files = {};
    // readdir's "recursive" option looks for subdirectories on the real disk, even with mock-fs
    for (const entry of await File.readdir(dir, { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
            Object.assign(files, await getFiles(path, key));
        } else if (entry.name.startsWith(key + '.')) {
            files[path] = await File.readFile(path, 'utf8');
        }
    }
    return files;
}

/**
 * runs the original MetadataType._postChangeKeyTasks and remembers its promise
 *
 * @this {typeof MetadataType}
 * @param {object} metadataEntry updated item
 * @param {boolean} [keepMap] see original
 * @returns {Promise.<void>} -
 */
function trackCleanup(metadataEntry, keepMap) {
    const cleanup = originalPostChangeKeyTasks.call(this, metadataEntry, keepMap);
    cleanups.push(cleanup);
    return cleanup;
}

/**
 * waits for all cleanups, because Automation itself does not wait for them.
 * Every successful update has to start one, even if there is nothing to clean up.
 * If one never ends, the timeout of the test is reached
 *
 * @param {number} successfulUpdates expected number of successful updates
 * @returns {Promise.<void>} -
 */
async function waitForCleanups(successfulUpdates) {
    assert.lengthOf(cleanups, successfulUpdates, 'number of successful updates');
    await Promise.all(cleanups);
}

/**
 * path of the file that prepare() creates for an item
 *
 * @param {string} type metadata type
 * @param {string} key customer key
 * @returns {string} file path
 */
function getFile(type, key) {
    return type === 'asset'
        ? `${RETRIEVE_DIR}/asset/block/${key}.asset-block-meta.json`
        : `${RETRIEVE_DIR}/${type}/${key}.${type}-meta.json`;
}

/**
 * caches the items, saves them in the mocked retrieve folder and mocks the API for them
 *
 * @param {string} type metadata type
 * @param {string[][]} keys old and new key of each item in the order of the deploy package
 * @param {string} [failingKey] old key of the item for which the update fails
 * @returns {Promise.<{metadataMap: object, descriptionField: string}>} items that have their new key as description
 */
async function prepare(type, keys, failingKey) {
    const Type = MetadataTypeInfo[type];
    const { keyField, nameField, idField, bodyIteratorField } = Type.definition;
    const descriptionField = bodyIteratorField === 'Results' ? 'Description' : 'description';
    const metadataMap = {};
    const cached = {};
    for (const [key, newKey] of keys) {
        const item = { [nameField]: 'name of ' + key, [keyField]: key };
        cached[key] = { ...item, [idField]: 'id of ' + key };
        metadataMap[key] = { ...item, [descriptionField]: newKey };
        if (type === 'asset') {
            metadataMap[key].assetType = { name: 'htmlblock' };
        } else if (type === 'dataExtension') {
            metadataMap[key].Fields = [];
        }
        await File.outputFile(getFile(type, key), JSON.stringify(metadataMap[key]));
    }
    cache.setMetadata(type, cached);

    const update = async (_, payload) => {
        if (failingKey && payload[nameField] === 'name of ' + failingKey) {
            throw Object.assign(new Error(REST_ERROR.message), {
                response: { status: 400, data: REST_ERROR },
            });
        }
        return {};
    };
    originalStatics[type] = {
        client: Type.client,
        properties: Type.properties,
        buObject: Type.buObject,
        preDeployTasks: Type.preDeployTasks,
        postDeployTasks: Type.postDeployTasks,
    };
    Type.client = {
        rest: { get: async () => ({ count: 0 }), patch: update },
        soap: { retrieveBulk: async () => ({ Results: [] }), update },
    };
    Type.properties = { directories: { retrieve: 'retrieve' } };
    Type.buObject = { credential: 'testInstance', businessUnit: 'testBU' };
    return { metadataMap, descriptionField };
}

/**
 * runs the updates one after the other
 *
 * @param {string} type metadata type
 * @param {object} metadataMap items to be deployed
 * @param {string[]} order old keys of the items in the order of their updates
 * @param {string} [failingKey] old key of the item for which the update fails
 * @returns {Promise.<void>} -
 */
async function runUpdates(type, metadataMap, order, failingKey) {
    const Type = MetadataTypeInfo[type];
    const items = {};
    for (const key of Object.keys(metadataMap)) {
        const toUpdate = [];
        const action = await Type.createOrUpdate(metadataMap, key, false, toUpdate, []);
        assert.equal(action, 'update');
        items[key] = toUpdate[0];
    }
    for (const key of order) {
        // the 2nd parameter of DataExtension.update is not the cached item
        const response = await (type === 'dataExtension'
            ? Type.update(items[key].after)
            : Type.update(items[key].after, items[key].before));
        assert.equal(response === null, key === failingKey, 'response for ' + key);
    }
    await waitForCleanups(order.filter((key) => key !== failingKey).length);
}

/**
 * runs createOrUpdate for an item that is not cached under its key while capturing warnings
 *
 * @param {string} type metadata type
 * @param {string} cachedKey key of the item that exists on the BU
 * @param {object} options deploy options
 * @returns {Promise.<{action: string, messages: string[]}>} action of createOrUpdate and warnings
 */
async function createCapturing(type, cachedKey, options) {
    const Type = MetadataTypeInfo[type];
    const { keyField, nameField, idField, bodyIteratorField } = Type.definition;
    const descriptionField = bodyIteratorField === 'Results' ? 'Description' : 'description';
    cache.setMetadata(type, {
        [cachedKey]: { [nameField]: 'name', [keyField]: cachedKey, [idField]: 'id' },
    });
    /** @type {{Fields?: object[]} & Object.<string, string>} */
    const item = { [nameField]: 'name', [keyField]: OLD, [descriptionField]: NEW };
    if (type === 'dataExtension') {
        item.Fields = [];
    }
    const metadataMap = { [OLD]: item };
    handler.setOptions(
        options.changeKeyField ? { ...options, changeKeyField: descriptionField } : options
    );
    const toCreate = [];
    const { result, messages } = await testUtils.runCapturing('warn', () => {
        // the capture is applied when the logger starts, as it would at the start of a deploy
        Util.startLogger();
        return Type.createOrUpdate(metadataMap, OLD, false, [], toCreate);
    });
    assert.lengthOf(toCreate, 1, 'item should still be created');
    return { action: result, messages };
}

describe('MetadataType: change key', () => {
    beforeEach(() => {
        testUtils.mockSetup();
        Util.changedKeysMap = {};
        cleanups.length = 0;
        MetadataType._postChangeKeyTasks = trackCleanup;
    });

    afterEach(async () => {
        // a cleanup that is still running needs the mocks; otherwise it could reach the real file system
        await Promise.allSettled(cleanups);
        testUtils.mockReset();
        MetadataType._postChangeKeyTasks = originalPostChangeKeyTasks;
        for (const type of Object.keys(originalStatics)) {
            Object.assign(MetadataTypeInfo[type], originalStatics[type]);
            delete originalStatics[type];
        }
        Util.changedKeysMap = {};
    });

    describe('deploy', () => {
        for (const { type, key, dir, suffixes, patchUrl } of [
            {
                type: 'query',
                key: 'testExisting_query',
                dir: 'query',
                suffixes: ['.query-meta.json', '.query-meta.sql'],
                patchUrl: '/automation/v1/queries/',
            },
            {
                type: 'asset',
                key: 'testExisting_asset_htmlblock',
                dir: 'asset/block',
                suffixes: ['.asset-block-meta.html', '.asset-block-meta.json'],
                patchUrl: '/asset/v1/content/assets/',
            },
            {
                type: 'automation',
                key: 'testExisting_automation',
                dir: 'automation',
                suffixes: ['.automation-doc.md', '.automation-meta.json'],
                patchUrl: '/automation/v1/automations/',
            },
            {
                type: 'dataExtension',
                key: 'testExisting_dataExtension',
                dir: 'dataExtension',
                suffixes: ['.dataExtension-doc.md', '.dataExtension-meta.json'],
            },
            {
                type: 'senderProfile',
                key: 'testExisting_senderProfile',
                dir: 'senderProfile',
                suffixes: ['.senderProfile-meta.json'],
            },
        ]) {
            it(`${type}: Should keep old files and cache entry if the only update failed`, async () => {
                // GIVEN
                await handler.retrieve(BU, [type], [key]);
                const filesBefore = await getFiles(`${RETRIEVE_DIR}/${type}`, key);
                assert.sameMembers(
                    Object.keys(filesBefore),
                    suffixes.map((suffix) => `${RETRIEVE_DIR}/${dir}/${key}${suffix}`),
                    'files saved by retrieve'
                );
                if (patchUrl) {
                    testUtils.mockRESTError(patchUrl, 400, REST_ERROR, 'patch');
                } else {
                    // this only changes the mocked file system
                    const path = `./test/resources/9999999/${type}/update-response.xml`;
                    const xml = await File.readFile(path, 'utf8');
                    await File.writeFile(
                        path,
                        xml
                            .replace('<OverallStatus>OK', '<OverallStatus>Error')
                            .replace('<StatusCode>OK', '<StatusCode>Error')
                    );
                }
                // WHEN
                handler.setOptions({ changeKeyValue: NEW, fromRetrieve: true });
                const deployed = await handler.deploy(BU, [type], [key]);
                // THEN
                await waitForCleanups(0);
                assert.isEmpty(deployed[BU][type], 'update should have failed');
                assert.deepEqual(await getFiles(`${RETRIEVE_DIR}/${type}`, key), filesBefore);
                assert.exists(cache.getByKey(type, key), 'old key should still be cached');
                assert.notExists(cache.getByKey(type, NEW), 'new key should not be cached');
                assert.isEmpty(Util.changedKeysMap[type] || {});
            });
        }

        it('query: Should keep old files and cache entry if the update failed because another deployed item has the new key', async () => {
            // GIVEN
            const key = 'testExisting_query_fixKeys';
            const takenKey = 'testExisting_query';
            await handler.retrieve(BU, ['query'], [key, takenKey]);
            for (const queryKey of [key, takenKey]) {
                const path = `${RETRIEVE_DIR}/query/${queryKey}.query-meta.json`;
                const query = JSON.parse(await File.readFile(path, 'utf8'));
                query.description = takenKey;
                await File.writeFile(path, JSON.stringify(query));
            }
            const filesBefore = await getFiles(`${RETRIEVE_DIR}/query`, key);
            assert.lengthOf(Object.keys(filesBefore), 2, 'json and sql should have been saved');
            testUtils.mockRESTError('094dat_fixKeys', 400, REST_ERROR, 'patch');
            // WHEN
            handler.setOptions({ changeKeyField: 'description', fromRetrieve: true });
            const deployed = await handler.deploy(BU, ['query'], [key, takenKey]);
            // THEN
            await waitForCleanups(1);
            assert.deepEqual(Object.keys(deployed[BU].query), [takenKey]);
            assert.deepEqual(await getFiles(`${RETRIEVE_DIR}/query`, key), filesBefore);
            assert.equal(cache.getByKey('query', key)?.key, key);
            assert.equal(cache.getByKey('query', takenKey)?.key, takenKey);
        });
    });

    describe('create', () => {
        beforeEach(() => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
        });

        for (const type of ['dataExtension', 'query']) {
            for (const option of ['changeKeyField', 'changeKeyValue']) {
                it(`${type}: Should explain that the key was already changed if the old key is missing and the new key exists - ${option}`, async () => {
                    const { action, messages } = await createCapturing(type, NEW, {
                        [option]: option === 'changeKeyField' ? true : NEW,
                    });
                    assert.equal(action, 'create');
                    const hints = messages.filter((m) =>
                        m.includes(`new key ${NEW} already exists`)
                    );
                    assert.lengthOf(hints, 1, messages.join('\n'));
                    assert.include(hints[0], `${type} ${OLD} was not found`);
                    assert.include(hints[0], `--${option}`);
                });
            }

            it(`${type}: Should not warn about the key if neither the old nor the new key exist - changeKeyField`, async () => {
                const { action, messages } = await createCapturing(type, OTHER, {
                    changeKeyField: true,
                });
                assert.equal(action, 'create');
                assert.isEmpty(messages.filter((m) => m.includes('already exists')));
            });
        }

        it('dataExtension: Should check the new key including --keySuffix - changeKeyField', async () => {
            const { messages } = await createCapturing('dataExtension', NEW + '_DEV', {
                changeKeyField: true,
                keySuffix: '_DEV',
            });
            assert.lengthOf(
                messages.filter((m) => m.includes(`new key ${NEW}_DEV already exists`)),
                1,
                messages.join('\n')
            );
        });
    });

    describe('update', () => {
        beforeEach(() => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
        });

        for (const type of ['query', 'asset', 'automation', 'dataExtension', 'senderProfile']) {
            const { idField } = MetadataTypeInfo[type].definition;
            const keepsMap = ['automation', 'dataExtension'].includes(type);

            for (const option of ['changeKeyField', 'changeKeyValue']) {
                it(`${type}: Should remove old file and move cache entry if the update worked - ${option}`, async () => {
                    const { metadataMap, descriptionField } = await prepare(type, [[OLD, NEW]]);
                    handler.setOptions({
                        [option]: option === 'changeKeyField' ? descriptionField : NEW,
                    });
                    await runUpdates(type, metadataMap, [OLD]);

                    assert.isFalse(await File.pathExists(getFile(type, OLD)), 'old file');
                    assert.notExists(cache.getByKey(type, OLD));
                    assert.equal(cache.getByKey(type, NEW)?.[idField], 'id of ' + OLD);
                    assert.deepEqual(
                        Util.changedKeysMap[type] || {},
                        keepsMap ? { [NEW]: OLD } : {}
                    );
                });
            }

            for (const order of [
                [OLD, OTHER],
                [OTHER, OLD],
            ]) {
                it(`${type}: Should keep the failed item if another updated item has the new key - update of ${order[0]} first`, async () => {
                    const { metadataMap, descriptionField } = await prepare(
                        type,
                        [
                            [OLD, OTHER],
                            [OTHER, OTHER],
                        ],
                        OLD
                    );
                    handler.setOptions({ changeKeyField: descriptionField });
                    await runUpdates(type, metadataMap, order, OLD);

                    assert.isTrue(await File.pathExists(getFile(type, OLD)), 'file of OLD');
                    assert.equal(cache.getByKey(type, OLD)?.[idField], 'id of ' + OLD);
                    assert.equal(cache.getByKey(type, OTHER)?.[idField], 'id of ' + OTHER);
                    assert.isEmpty(Util.changedKeysMap[type] || {});
                });
            }

            for (const [worked, failed] of [
                [OLD, OTHER],
                [OTHER, OLD],
            ]) {
                it(`${type}: Should keep the failed item if another item was changed to the same new key - update of ${failed} failed`, async () => {
                    const { metadataMap, descriptionField } = await prepare(
                        type,
                        [
                            [OLD, NEW],
                            [OTHER, NEW],
                        ],
                        failed
                    );
                    handler.setOptions({ changeKeyField: descriptionField });
                    await runUpdates(type, metadataMap, [worked, failed], failed);

                    assert.isFalse(await File.pathExists(getFile(type, worked)), 'file of worked');
                    assert.isTrue(await File.pathExists(getFile(type, failed)), 'file of failed');
                    assert.notExists(cache.getByKey(type, worked));
                    assert.equal(cache.getByKey(type, failed)?.[idField], 'id of ' + failed);
                    assert.equal(cache.getByKey(type, NEW)?.[idField], 'id of ' + worked);
                    assert.deepEqual(
                        Util.changedKeysMap[type] || {},
                        keepsMap ? { [NEW]: worked } : {}
                    );
                });
            }
        }

        for (const type of ['automation', 'dataExtension']) {
            it(`${type}: Should only remember the old key if --keySuffix was used on its own`, async () => {
                const { keyField } = MetadataTypeInfo[type].definition;
                const cachedKey = OLD + '_DEV';
                const { metadataMap } = await prepare(type, [[cachedKey, '']]);
                handler.setOptions({ keySuffix: '_DEV' });
                await runUpdates(type, { [OLD]: { ...metadataMap[cachedKey], [keyField]: OLD } }, [
                    OLD,
                ]);

                assert.deepEqual(Util.changedKeysMap[type], { [cachedKey]: OLD });
                assert.isTrue(await File.pathExists(getFile(type, cachedKey)), 'file');
                assert.deepEqual(Object.keys(cache.getCache()[type]), [cachedKey]);
            });
        }

        it('fileLocation: Should refuse --keySuffix for an existing item with a fixed key', async () => {
            const type = 'fileLocation';
            const { keyField, nameField, idField } = MetadataTypeInfo[type].definition;
            cache.setMetadata(type, {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, [idField]: 'id' },
            });
            const metadataMap = {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, description: 'changed' },
            };
            handler.setOptions({ keySuffix: '_DEV' });
            const toUpdate = [];
            const { result, messages } = await testUtils.runCapturing('error', () => {
                Util.startLogger();
                return MetadataTypeInfo[type].createOrUpdate(metadataMap, OLD, false, toUpdate, []);
            });
            assert.equal(result, 'skip');
            assert.deepEqual(toUpdate, [null], 'item should be skipped, nothing sent');
            assert.equal(metadataMap[OLD][keyField], OLD, 'key should stay unchanged');
            assert.lengthOf(
                messages.filter((m) =>
                    m.includes(
                        `type ${type} does not support --keySuffix for existing items: ${OLD} exists on the BU`
                    )
                ),
                1,
                messages.join('\n')
            );
        });

        it('fileLocation: Should update an existing item whose key already has the suffix', async () => {
            const type = 'fileLocation';
            const { keyField, nameField, idField } = MetadataTypeInfo[type].definition;
            const cachedKey = OLD + '_DEV';
            cache.setMetadata(type, {
                [cachedKey]: { [nameField]: 'name', [keyField]: cachedKey, [idField]: 'id' },
            });
            const metadataMap = {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, description: 'changed' },
            };
            handler.setOptions({ keySuffix: '_DEV' });
            const toUpdate = [];
            const action = await MetadataTypeInfo[type].createOrUpdate(
                metadataMap,
                OLD,
                false,
                toUpdate,
                []
            );
            assert.equal(action, 'update');
            assert.equal(toUpdate[0].after[keyField], cachedKey);
        });

        it('fileLocation: Should still create a new item with --keySuffix', async () => {
            const type = 'fileLocation';
            const { keyField, nameField } = MetadataTypeInfo[type].definition;
            cache.setMetadata(type, {});
            const metadataMap = {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, description: 'new' },
            };
            handler.setOptions({ keySuffix: '_DEV' });
            const toCreate = [];
            const action = await MetadataTypeInfo[type].createOrUpdate(
                metadataMap,
                OLD,
                false,
                [],
                toCreate
            );
            assert.equal(action, 'create');
            assert.equal(toCreate[0][keyField], OLD + '_DEV');
        });

        it('query: Should still apply --keySuffix to an existing item with a changeable key', async () => {
            const type = 'query';
            const { keyField, nameField, idField } = MetadataTypeInfo[type].definition;
            cache.setMetadata(type, {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, [idField]: 'id' },
            });
            const metadataMap = {
                [OLD]: { [nameField]: 'name', [keyField]: OLD, description: 'changed' },
            };
            handler.setOptions({ keySuffix: '_DEV' });
            const toUpdate = [];
            const action = await MetadataTypeInfo[type].createOrUpdate(
                metadataMap,
                OLD,
                false,
                toUpdate,
                []
            );
            assert.equal(action, 'update');
            assert.equal(toUpdate[0].after[keyField], OLD + '_DEV');
        });

        it('mobileKeyword: Should still not clean up because its update does not include the key', async () => {
            const type = 'mobileKeyword';
            const { metadataMap } = await prepare(type, [[OLD, NEW]]);
            handler.setOptions({ changeKeyValue: NEW });
            const toUpdate = [];
            // the override only checks and splits the new key, which needs more fields
            await MetadataType.createOrUpdate.call(
                MetadataTypeInfo[type],
                metadataMap,
                OLD,
                false,
                toUpdate,
                []
            );
            assert.lengthOf(toUpdate, 1);
            MetadataTypeInfo[type].removeNotUpdateableFields(toUpdate[0].after);
            await MetadataTypeInfo[type]._postChangeKeyTasks(toUpdate[0].after);

            assert.isTrue(await File.pathExists(getFile(type, OLD)), 'file');
            assert.deepEqual(Object.keys(cache.getCache()[type]), [OLD]);
        });

        // each asset is updated before the next one is prepared
        for (const { title, keys, failingKey } of [
            {
                title: 'an item that was updated before has the new key',
                keys: [
                    [OTHER, OTHER],
                    [OLD, OTHER],
                ],
            },
            {
                title: 'an item that follows has the new key',
                keys: [
                    [OLD, OTHER],
                    [OTHER, OTHER],
                ],
                failingKey: OLD,
            },
            {
                title: 'another item was changed to the same new key',
                keys: [
                    [OTHER, NEW],
                    [OLD, NEW],
                ],
            },
        ]) {
            it(`asset: Should keep file and cache entry of an item whose key was not changed by upsert - ${title}`, async () => {
                const Asset = MetadataTypeInfo.asset;
                const { metadataMap, descriptionField } = await prepare('asset', keys, failingKey);
                Asset.preDeployTasks = async (item) => item;
                Asset.postDeployTasks = async () => {};
                handler.setOptions({ changeKeyField: descriptionField });
                await MetadataType.upsert.call(Asset, metadataMap, 'deploy', true);
                await Promise.all(cleanups);

                assert.isTrue(await File.pathExists(getFile('asset', OLD)), 'file of OLD');
                assert.equal(cache.getByKey('asset', OLD)?.id, 'id of ' + OLD);
            });
        }
    });
});
