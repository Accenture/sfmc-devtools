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

/**
 * loads all files that were saved for the given key
 *
 * @param {string} type metadata type
 * @param {string} key customer key
 * @returns {Promise.<Object.<string, string>>} file path => content
 */
async function getFiles(type, key) {
    /** @type {Object.<string, string>} */
    const files = {};
    const dir = `${RETRIEVE_DIR}/${type}`;
    for (const entry of await File.readdir(dir, { recursive: true })) {
        const file = entry.toString();
        if (file.includes(key + '.')) {
            files[file] = await File.readFile(`${dir}/${file}`, 'utf8');
        }
    }
    return files;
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
    // Automation does not wait until its files are removed
    await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('MetadataType: change key', () => {
    beforeEach(() => {
        testUtils.mockSetup();
        Util.changedKeysMap = {};
    });

    afterEach(() => {
        testUtils.mockReset();
        Util.changedKeysMap = {};
    });

    describe('deploy', () => {
        for (const [type, key, patchUrl] of [
            ['query', 'testExisting_query', '/automation/v1/queries/'],
            ['asset', 'testExisting_asset_htmlblock', '/asset/v1/content/assets/'],
            ['automation', 'testExisting_automation', '/automation/v1/automations/'],
            ['dataExtension', 'testExisting_dataExtension'],
            ['senderProfile', 'testExisting_senderProfile'],
        ]) {
            it(`${type}: Should keep old files and cache entry if the only update failed`, async () => {
                // GIVEN
                await handler.retrieve(BU, [type], [key]);
                const filesBefore = await getFiles(type, key);
                assert.isNotEmpty(filesBefore, 'retrieve should have saved files');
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
                assert.isEmpty(deployed[BU][type], 'update should have failed');
                assert.deepEqual(await getFiles(type, key), filesBefore);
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
            const filesBefore = await getFiles('query', key);
            assert.lengthOf(Object.keys(filesBefore), 2, 'json and sql should have been saved');
            testUtils.mockRESTError('094dat_fixKeys', 400, REST_ERROR, 'patch');
            // WHEN
            handler.setOptions({ changeKeyField: 'description', fromRetrieve: true });
            const deployed = await handler.deploy(BU, ['query'], [key, takenKey]);
            // THEN
            assert.deepEqual(Object.keys(deployed[BU].query), [takenKey]);
            assert.deepEqual(await getFiles('query', key), filesBefore);
            assert.equal(cache.getByKey('query', key)?.key, key);
            assert.equal(cache.getByKey('query', takenKey)?.key, takenKey);
        });
    });

    describe('update', () => {
        beforeEach(() => {
            cache.initCache({ mid: 9999999, eid: 1111111 });
        });

        afterEach(() => {
            for (const type of Object.keys(originalStatics)) {
                Object.assign(MetadataTypeInfo[type], originalStatics[type]);
                delete originalStatics[type];
            }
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

                assert.isTrue(await File.pathExists(getFile('asset', OLD)), 'file of OLD');
                assert.equal(cache.getByKey('asset', OLD)?.id, 'id of ' + OLD);
            });
        }
    });
});
