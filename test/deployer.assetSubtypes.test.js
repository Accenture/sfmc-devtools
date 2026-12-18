import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import config from '../lib/util/config.js';
import { Util } from '../lib/util/util.js';
import handler from '../lib/index.js';
import Asset from '../lib/metadataTypes/Asset.js';
import * as testUtils from './utils.js';

const MID = '9999999';
const PARENT_MID = '1111111';
const BU = 'testInstance/testBU';
const PARENT_BU = 'testInstance/_ParentBU_';
/** own directory because the default one contains other assets */
const DEPLOY_DIR = 'deployAssetSubtypes/';
/** other files for the deployment package can be copied from here */
const MOCK_DEPLOY_DIR = './test/mockRoot/deploy/';
const ASSET_URL = '/asset/v1/content/assets/';
/** id of the folder "Content Builder" */
const FOLDER_ID = 89397;

/** existing assets; image & document are not part of the default subtypes */
const BLOCK = { id: 700001, key: 'testExisting_sub_block', typeName: 'htmlblock' };
const IMAGE = { id: 700002, key: 'testExisting_sub_image', typeName: 'png' };
const DOCUMENT = { id: 700003, key: 'testExisting_sub_document', typeName: 'pdf' };
/** assets that only exist in the deployment package */
const NEW_BLOCK = { id: 700011, key: 'testNew_sub_block', typeName: 'htmlblock' };
const NEW_IMAGE = { id: 700012, key: 'testNew_sub_image', typeName: 'png' };

const { typeRetrieveByDefault } = Asset.definition;
const defaultSubTypes = [...typeRetrieveByDefault];

/**
 * @typedef {object} TestAsset
 * @property {number} id asset id
 * @property {string} key customerKey
 * @property {string} typeName name of the asset type
 * @property {string} [name] name; default: same as key
 */

/**
 * creates the fields that are the same in the API response and the local file
 *
 * @param {TestAsset} asset test asset
 * @returns {object} asset metadata
 */
function getBaseFields({ key, typeName, name = key }) {
    return {
        customerKey: key,
        assetType: { name: typeName, displayName: typeName },
        name,
        memberId: Number(MID),
        status: { name: 'Draft' },
        modelVersion: 2,
    };
}

/**
 * creates an asset as it is returned by the API
 *
 * @param {TestAsset} asset test asset
 * @returns {object} asset metadata
 */
function getApiItem(asset) {
    const item = getBaseFields(asset);
    item.id = asset.id;
    item.objectID = `objectID-${asset.id}`;
    item.assetType.id = Asset.definition.typeMapping[asset.typeName];
    item.category = { id: FOLDER_ID };
    return item;
}

/**
 * adds assets to the mocked BU which are then found by queries for their subtype and can be updated
 *
 * @param {TestAsset[]} assets test assets
 * @returns {Promise.<void>} -
 */
async function addToBU(...assets) {
    const dir = `test/resources/${MID}${ASSET_URL}`;
    const pool = await File.readJSON(`${dir}assets-pool.json`);
    for (const asset of assets) {
        const body = getApiItem(asset);
        pool[asset.id] = { body };
        await File.outputJSON(`${dir}${asset.id}/patch-response.json`, body);
    }
    await File.writeJSON(`${dir}assets-pool.json`, pool);
}

/**
 * defines what the mocked API returns if one of the given assets is created
 *
 * @param {TestAsset[]} assets test assets
 * @returns {Promise.<void>} -
 */
async function mockCreate(...assets) {
    for (const asset of assets) {
        await File.outputJSON(
            `test/resources/${MID}${ASSET_URL}post-response-key=${asset.key}.json`,
            getApiItem(asset)
        );
    }
}

/**
 * adds assets to the deployment package
 *
 * @param {TestAsset[]} assets test assets
 * @param {string} [bu] credential/BU
 * @param {string} [dir] directory to save to
 * @returns {Promise.<void>} -
 */
async function addToPackage(assets, bu = BU, dir = DEPLOY_DIR) {
    for (const asset of assets) {
        const item = getBaseFields(asset);
        item.r__folder_Path = 'Content Builder';
        const subType = Asset.definition.subTypes.find((name) =>
            Asset.definition.extendedSubTypes[name].includes(asset.typeName)
        );
        const path = `./${dir}${bu}/asset/${subType}/${asset.key}`;
        if (Asset.definition.binarySubtypes.includes(subType)) {
            item.fileProperties = { extension: asset.typeName };
            await File.outputFile(`${path}.${asset.typeName}`, `file of ${asset.key}`);
        }
        await File.outputJSON(`${path}.asset-${subType}-meta.json`, item);
    }
}

/**
 * lists all requests that create or update something
 *
 * @param {string} [mid] limit to requests for this BU; only supported for REST
 * @returns {string[]} sorted list of requests: method, URL and for assets also their key
 */
function getWrites(mid) {
    return testUtils
        .getWriteRequests()
        .filter(
            ({ url, headers }) =>
                !url.startsWith(`${ASSET_URL}query`) &&
                (!mid || headers.Authorization === `Bearer ${mid}`)
        )
        .map(({ method, url, data }) =>
            url.startsWith(ASSET_URL)
                ? `${method} ${url} ${JSON.parse(data).customerKey}`
                : `${method} ${url}`
        )
        .toSorted();
}

/**
 * expected entry of {@link getWrites} for an update
 *
 * @param {TestAsset} asset test asset
 * @returns {string} expected request
 */
const update = ({ id, key }) => `patch ${ASSET_URL}${id} ${key}`;

/**
 * expected entry of {@link getWrites} for a create
 *
 * @param {TestAsset} asset test asset
 * @returns {string} expected request
 */
const create = ({ key }) => `post ${ASSET_URL} ${key}`;

/**
 * lists the asset types that were queried to fill the cache
 *
 * @param {string} [mid] limit to queries of this BU
 * @returns {number[][]} asset type ids per request
 */
function getQueries(mid) {
    const queries = testUtils
        .getAPIHistory()
        .post.filter(
            ({ url, headers }) =>
                url.startsWith(`${ASSET_URL}query`) &&
                (!mid || headers.Authorization === `Bearer ${mid}`)
        );
    for (const { url } of queries) {
        assert.equal(url, `${ASSET_URL}query`, 'assets shared by other BUs should not be loaded');
    }
    return queries.map(({ data }) => JSON.parse(data).query.value);
}

/**
 * expected result of {@link getQueries} if the subtypes are loaded together
 *
 * @param {string[]} subTypes asset subtypes
 * @returns {number[][]} asset type ids per request
 */
function queriesFor(subTypes) {
    return Util.chunk(
        subTypes
            .flatMap((subType) => Asset.definition.extendedSubTypes[subType])
            .map((typeName) => Asset.definition.typeMapping[typeName])
            .toSorted((a, b) => a - b),
        50
    );
}

const DEFAULT_QUERIES = queriesFor(defaultSubTypes);

describe('Deployer: cached asset subtypes', function () {
    // file-system heavy suite: keep it green on slow/loaded machines
    this.timeout(30_000);

    let properties;
    let deployDirBackup;
    let configuredTypesBackup;

    beforeEach(async () => {
        testUtils.mockSetup();
        properties = await config.getProperties();
        deployDirBackup = properties.directories.deploy;
        configuredTypesBackup = properties.metaDataTypes.retrieve;
        properties.directories.deploy = DEPLOY_DIR;
        await addToBU(BLOCK, IMAGE, DOCUMENT);
        await mockCreate(NEW_BLOCK, NEW_IMAGE);
    });

    afterEach(() => {
        properties.directories.deploy = deployDirBackup;
        properties.metaDataTypes.retrieve = configuredTypesBackup;
        testUtils.mockReset();
        assert.deepEqual(
            typeRetrieveByDefault,
            defaultSubTypes,
            'default subtypes should never be changed'
        );
    });

    describe('subtypes outside of the default list', () => {
        for (const [title, types] of /** @type {[string, string[] | Object.<string, null>][]} */ ([
            ['no type', undefined],
            ['asset', ['asset']],
            ['-m asset', { asset: null }],
        ])) {
            it(`should update existing assets and create new ones once for ${title}`, async () => {
                await addToPackage([BLOCK, IMAGE, DOCUMENT, NEW_BLOCK, NEW_IMAGE]);

                const result = await handler.deploy(BU, types);

                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                assert.deepEqual(getWrites(), [
                    update(BLOCK),
                    update(IMAGE),
                    update(DOCUMENT),
                    create(NEW_BLOCK),
                    create(NEW_IMAGE),
                ]);
                assert.sameMembers(
                    Object.keys(result[BU].asset),
                    [BLOCK, IMAGE, DOCUMENT, NEW_BLOCK, NEW_IMAGE].map(({ key }) => key)
                );
                assert.sameDeepMembers(getQueries(), [
                    ...DEFAULT_QUERIES,
                    ...queriesFor(['image', 'document']),
                ]);
            });
        }

        for (const [
            title,
            types,
            keys,
            isDefault,
        ] of /** @type {[string, string[] | Object.<string, string[]>, string[], boolean][]} */ ([
            ['asset + key', ['asset'], [IMAGE.key], true],
            ['-m asset:key', { asset: [IMAGE.key] }, undefined, true],
            ['asset-image + key', ['asset-image'], [IMAGE.key], false],
            ['-m asset-image:key', { 'asset-image': [IMAGE.key] }, undefined, false],
        ])) {
            for (const fromRetrieve of [false, true]) {
                it(`should only update the selected image for ${title}${fromRetrieve ? ' --fromRetrieve' : ''}`, async () => {
                    handler.setOptions({ fromRetrieve });
                    await addToPackage(
                        [BLOCK, IMAGE, DOCUMENT, NEW_IMAGE],
                        BU,
                        fromRetrieve ? properties.directories.retrieve : DEPLOY_DIR
                    );

                    const result = await handler.deploy(BU, types, keys);

                    assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                    assert.deepEqual(getWrites(), [update(IMAGE)]);
                    const callout = testUtils.getRestCallout('patch', ASSET_URL + IMAGE.id);
                    assert.equal(callout.id, IMAGE.id);
                    assert.equal(
                        Buffer.from(callout.file, 'base64').toString(),
                        `file of ${IMAGE.key}`
                    );
                    assert.deepEqual(Object.keys(result[BU].asset), [IMAGE.key]);
                    assert.sameDeepMembers(getQueries(), [
                        // only image and not document because that is not selected
                        ...(isDefault ? DEFAULT_QUERIES : []),
                        ...queriesFor(['image']),
                    ]);
                });
            }
        }

        for (const types of [
            ['asset-block', 'asset-image', 'asset-document'],
            ['asset-document', 'asset-image', 'asset-block'],
            ['asset', 'asset-image'],
            ['asset-image', 'asset'],
        ]) {
            for (const asObject of [false, true]) {
                it(`should update assets of all subtypes for ${types.join(' + ')}${asObject ? ' via -m' : ''}`, async () => {
                    await addToPackage([BLOCK, IMAGE, DOCUMENT, NEW_IMAGE]);

                    await handler.deploy(
                        BU,
                        asObject ? Object.fromEntries(types.map((type) => [type, null])) : types
                    );

                    assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                    assert.deepEqual(getWrites(), [
                        update(BLOCK),
                        update(IMAGE),
                        update(DOCUMENT),
                        create(NEW_IMAGE),
                    ]);
                });
            }
        }

        it('should update assets with the given keys for several subtypes', async () => {
            await addToPackage([BLOCK, IMAGE, DOCUMENT, NEW_IMAGE]);

            await handler.deploy(BU, ['asset-block', 'asset-image'], [BLOCK.key, IMAGE.key]);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [update(BLOCK), update(IMAGE)]);
            assert.deepEqual(getQueries(), [...queriesFor(['block']), ...queriesFor(['image'])]);
        });

        it('should update assets of default subtypes that are missing in the config', async () => {
            properties.metaDataTypes.retrieve = ['asset-image', 'journey'];
            await addToPackage([BLOCK, IMAGE, NEW_BLOCK]);

            await handler.deploy(BU, ['asset']);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [update(BLOCK), update(IMAGE), create(NEW_BLOCK)]);
            assert.deepEqual(getQueries(), [...queriesFor(['image']), ...queriesFor(['block'])]);
        });

        it('should not update existing assets with --noUpdate', async () => {
            handler.setOptions({ noUpdate: true });
            await addToPackage([BLOCK, IMAGE, NEW_IMAGE]);

            const { messages } = await testUtils.runCapturing('info', () =>
                handler.deploy(BU, ['asset'])
            );

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [create(NEW_IMAGE)]);
            assert.deepEqual(
                messages.filter((message) => message.includes('--noUpdate flag is set')),
                [' ☇ skipping update of 2 assets: --noUpdate flag is set']
            );
            assert.include(messages, 'asset upsert: 1 of 1 created / 0 of 2 updated');
        });

        for (const [title, failing, expected] of /** @type {[string, TestAsset[], string[]][]} */ ([
            [
                'only count the assets that --noUpdate really skipped',
                [IMAGE],
                [' ☇ skipping update of 1 asset: --noUpdate flag is set'],
            ],
            ['not log --noUpdate if it skipped nothing', [BLOCK, IMAGE], []],
        ])) {
            it(`should ${title}`, async () => {
                handler.setOptions({ noUpdate: true });
                await addToPackage([BLOCK, IMAGE]);
                const { preDeployTasks } = Asset;
                Asset.preDeployTasks = async (metadata, deployDir) => {
                    if (failing.some(({ key }) => key === metadata.customerKey)) {
                        throw new Error('could not prepare asset');
                    }
                    return preDeployTasks.call(Asset, metadata, deployDir);
                };
                let messages;
                try {
                    ({ messages } = await testUtils.runCapturing('info', () =>
                        handler.deploy(BU, ['asset'])
                    ));
                } finally {
                    Asset.preDeployTasks = preDeployTasks;
                }

                assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
                assert.deepEqual(getWrites(), []);
                assert.deepEqual(
                    messages.filter((message) => message.includes('--noUpdate flag is set')),
                    expected
                );
                assert.include(messages, 'asset upsert: 0 of 0 created / 0 of 2 updated');
            });
        }

        it('should not deploy anything if the missing subtypes cannot be loaded', async () => {
            await addToPackage([BLOCK, IMAGE]);
            const { retrieveForCache } = Asset;
            Asset.retrieveForCache = async (_, subTypes, ...args) => {
                if (subTypes?.includes('image')) {
                    throw new Error('image query failed');
                }
                return retrieveForCache.call(Asset, _, subTypes, ...args);
            };
            let messages;
            try {
                ({ messages } = await testUtils.runCapturing('error', () =>
                    handler.deploy(BU, ['asset'])
                ));
            } finally {
                Asset.retrieveForCache = retrieveForCache;
            }

            assert.equal(process.exitCode, 1, 'deploy should have thrown an error');
            assert.include(messages, 'mcdev.deploy failed: image query failed');
            assert.deepEqual(getWrites(), []);
        });
    });

    describe('keys and names that are changed during deploy', () => {
        const SOURCE = { id: 700021, key: 'test_sub_source', typeName: 'png' };
        const withKey = (key, id = SOURCE.id) => ({ ...SOURCE, id, key });

        beforeEach(async () => {
            await addToPackage([SOURCE]);
        });

        describe('--autoMidSuffix', () => {
            const target = withKey(`${SOURCE.key}-${MID}`);

            beforeEach(async () => {
                handler.setOptions({ autoMidSuffix: true });
                // same file but retrieved from another BU
                const path = `./${DEPLOY_DIR}${BU}/asset/image/${SOURCE.key}.asset-image-meta.json`;
                const item = await File.readJSON(path);
                await File.writeJSON(path, { ...item, memberId: Number(PARENT_MID) });
            });

            it('should update the asset that has the MID in its key', async () => {
                await addToBU(target, withKey('test_sub_other', 700022));
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [update(target)]);
            });

            it('should create the asset once if there is none with the MID in its key', async () => {
                await mockCreate(target);
                // same key but without the MID
                await addToBU({ ...SOURCE, id: 700022, name: 'other name' });
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [create(target)]);
            });
        });

        describe('--keySuffix', () => {
            const target = withKey(`${SOURCE.key}_DEV`);

            beforeEach(() => {
                handler.setOptions({ keySuffix: '_DEV' });
            });

            it('should update the asset that has the suffix in its key', async () => {
                await addToBU(target);
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [update(target)]);
            });

            it('should update the asset without the suffix and change its key', async () => {
                await addToBU(SOURCE);
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [update(target)]);
            });

            it('should create the asset once if there is none with or without the suffix', async () => {
                await mockCreate(target);
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [create(target)]);
            });
        });

        for (const options of [
            { changeKeyValue: 'test_sub_changed' },
            { changeKeyField: 'description' },
        ]) {
            it(`should update the asset and change its key via --${Object.keys(options)[0]}`, async () => {
                handler.setOptions(options);
                const path = `./${DEPLOY_DIR}${BU}/asset/image/${SOURCE.key}.asset-image-meta.json`;
                const item = await File.readJSON(path);
                await File.writeJSON(path, { ...item, description: 'test_sub_changed' });
                await addToBU(SOURCE);
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [update(withKey('test_sub_changed'))]);
            });
        }

        describe('--matchName', () => {
            const named = { ...withKey('test_sub_target'), name: SOURCE.key };

            beforeEach(() => {
                handler.setOptions({ matchName: true });
            });

            it('should update the asset with the same name, folder and type', async () => {
                await addToBU(named);
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [`patch ${ASSET_URL}${named.id} ${SOURCE.key}`]);
            });

            it('should prefer the asset with the same key', async () => {
                await addToBU(named, withKey(SOURCE.key, 700022));
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [`patch ${ASSET_URL}700022 ${SOURCE.key}`]);
            });

            it('should create the asset once if only the type is different', async () => {
                await mockCreate(SOURCE);
                await addToBU({ ...named, typeName: 'jpg' });
                await handler.deploy(BU, ['asset']);
                assert.deepEqual(getWrites(), [create(SOURCE)]);
            });

            it('should not deploy the asset if multiple assets match', async () => {
                await addToBU(named, { ...named, id: 700022, key: 'test_sub_target2' });
                await handler.deploy(BU, ['asset']);
                assert.equal(process.exitCode, 1, 'deploy should have logged an error');
                assert.deepEqual(getWrites(), []);
            });
        });
    });

    describe('unchanged', () => {
        it('should not load anything else for default subtypes', async () => {
            await addToPackage([BLOCK, NEW_BLOCK]);

            const result = await handler.deploy(BU, ['asset']);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [update(BLOCK), create(NEW_BLOCK)]);
            assert.sameMembers(Object.keys(result[BU].asset), [BLOCK.key, NEW_BLOCK.key]);
            assert.deepEqual(getQueries(), DEFAULT_QUERIES);
            assert.isUndefined(cache.getByKey('asset', IMAGE.key), 'image should not be cached');
        });

        for (const asset of [BLOCK, IMAGE]) {
            const subType = asset === BLOCK ? 'block' : 'image';
            it(`should only load the selected subtype ${subType}`, async () => {
                await addToPackage([BLOCK, IMAGE, DOCUMENT]);

                await handler.deploy(BU, [`asset-${subType}`]);

                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                assert.deepEqual(getWrites(), [update(asset)]);
                assert.deepEqual(getQueries(), queriesFor([subType]));
            });
        }

        it('should load configured subtypes only once', async () => {
            properties.metaDataTypes.retrieve = ['asset-block', 'asset-image'];
            await addToPackage([BLOCK, IMAGE, NEW_IMAGE]);

            await handler.deploy(BU, ['asset']);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [update(BLOCK), update(IMAGE), create(NEW_IMAGE)]);
            assert.deepEqual(getQueries(), queriesFor(['block', 'image']));
        });

        it('should not load subtypes for types without items', async () => {
            properties.metaDataTypes.retrieve = ['asset-block'];
            await addToPackage([BLOCK]);
            await File.ensureDir(`./${DEPLOY_DIR}${BU}/emailSend`);

            await handler.deploy(BU);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), [update(BLOCK)]);
            assert.deepEqual(getQueries(), queriesFor(['block']));
        });

        for (const asset of [NEW_BLOCK, NEW_IMAGE]) {
            it(`should create ${asset.key} once if it was shared by another BU`, async () => {
                // not returned by queries because it is not owned by this BU
                await addToPackage([asset]);
                const [subType] = await File.readdir(`./${DEPLOY_DIR}${BU}/asset`);
                const path = `./${DEPLOY_DIR}${BU}/asset/${subType}/${asset.key}.asset-${subType}-meta.json`;
                const item = await File.readJSON(path);
                await File.writeJSON(path, { ...item, memberId: Number(PARENT_MID) });

                await handler.deploy(BU, ['asset']);

                assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
                assert.deepEqual(getWrites(), [create(asset)]);
                // getQueries() also ensures that shared assets are not loaded
                assert.deepEqual(getQueries().slice(0, DEFAULT_QUERIES.length), DEFAULT_QUERIES);
            });
        }

        for (const item of [{}, { assetType: {} }, { assetType: { name: 'unknown' } }]) {
            it(`should ignore the subtype of an asset with ${JSON.stringify(item)}`, async () => {
                await addToPackage([BLOCK]);
                const key = 'testNew_sub_invalid';
                await File.writeJSON(
                    `./${DEPLOY_DIR}${BU}/asset/block/${key}.asset-block-meta.json`,
                    { customerKey: key, name: key, r__folder_Path: 'Content Builder', ...item }
                );

                await handler.deploy(BU, ['asset']);

                assert.deepEqual(getWrites(), [
                    update(BLOCK),
                    ...(item.assetType ? [create({ ...NEW_BLOCK, key })] : []),
                ]);
                assert.deepEqual(getQueries(), DEFAULT_QUERIES);
            });
        }
    });

    describe('other types in the same deployment', () => {
        const EMAIL_SEND = 'testExisting_emailSend';
        const EMAIL_SEND_ID = '9b1c7bf9-4964-ed11-b849-48df37d1de8b';

        beforeEach(async () => {
            // combine the responses to find the folders of assets and emailSends
            const folders = `test/resources/${MID}/dataFolder/retrieve-ContentType`;
            const assetFolders = 'INasset,asset-shared,cloudpages';
            const assetXml = await File.readFile(`${folders}${assetFolders}-response.xml`, 'utf8');
            const sendXml = await File.readFile(
                `${folders}=userinitiatedsends-response.xml`,
                'utf8'
            );
            const sendResults = sendXml.slice(
                sendXml.indexOf('<Results '),
                sendXml.indexOf('</RetrieveResponseMsg>')
            );
            const position = assetXml.indexOf('<Results ');
            await File.writeFile(
                `${folders}${assetFolders},userinitiatedsends-response.xml`,
                assetXml.slice(0, position) + sendResults + assetXml.slice(position)
            );
            const path = `${BU}/emailSend/${EMAIL_SEND}.emailSend-meta.json`;
            await File.outputJSON(
                `./${DEPLOY_DIR}${path}`,
                await File.readJSON(`${MOCK_DEPLOY_DIR}${path}`)
            );
            await addToPackage([BLOCK, IMAGE, NEW_IMAGE]);
        });

        /**
         * checks that only the given assets and the emailSend were deployed
         *
         * @param {string[]} assetWrites expected requests for assets
         * @returns {void}
         */
        function assertDeployed(assetWrites = [update(BLOCK), update(IMAGE), create(NEW_IMAGE)]) {
            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(), ['post /Service.asmx', ...assetWrites].toSorted());
            const emailSends = testUtils.getSoapCallouts('Update', 'EmailSendDefinition');
            assert.lengthOf(emailSends, 1);
            assert.include(emailSends[0], `<CustomerKey>${EMAIL_SEND}</CustomerKey>`);
            assert.include(emailSends[0], `<ObjectID>${EMAIL_SEND_ID}</ObjectID>`);
        }

        for (const types of [undefined, ['asset', 'emailSend'], ['emailSend', 'asset']]) {
            it(`should deploy assets and emailSend for ${types?.join(' + ') || 'no type'}`, async () => {
                await handler.deploy(BU, types);

                assertDeployed();
                assert.deepEqual(getQueries(), [...DEFAULT_QUERIES, ...queriesFor(['image'])]);
            });
        }

        it('should load subtypes that other types depend on if the config does not list them', async () => {
            properties.metaDataTypes.retrieve = ['asset-block'];

            await handler.deploy(BU, ['asset', 'emailSend']);

            assertDeployed();
            assert.deepEqual(getQueries(), [
                ...queriesFor(['block']),
                ...queriesFor(['image', 'email']),
            ]);
        });

        it('should load subtypes that other types depend on together with the selected subtype', async () => {
            await handler.deploy(BU, ['asset-block', 'emailSend']);

            assertDeployed([update(BLOCK)]);
            assert.deepEqual(getQueries(), queriesFor(['block', 'email']));
        });

        it('should only load dependent subtypes if no asset is deployed', async () => {
            await handler.deploy(BU, ['emailSend']);

            assertDeployed([]);
            assert.deepEqual(getQueries(), queriesFor(['email']));
        });

        it('should load the subtypes for journeys and assets', async () => {
            const key = 'testExisting_journey_Multistep';
            const path = `${BU}/journey/${key}.journey-meta.json`;
            await File.outputJSON(
                `./${DEPLOY_DIR}${path}`,
                await File.readJSON(`${MOCK_DEPLOY_DIR}${path}`)
            );
            properties.metaDataTypes.retrieve = ['asset-block'];

            const result = await handler.deploy(BU, {
                journey: [key],
                asset: [IMAGE.key, NEW_IMAGE.key],
            });

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(Object.keys(result[BU].journey), [key]);
            const journeyUrl = `/interaction/v1/interactions/key:${key}`;
            assert.deepEqual(
                getWrites(),
                [update(IMAGE), create(NEW_IMAGE), `put ${journeyUrl}`].toSorted()
            );
            const journey = testUtils.getRestCallout('put', journeyUrl);
            assert.equal(journey.key, key);
            const [blockQuery, ...otherQueries] = getQueries();
            assert.deepEqual([blockQuery], queriesFor(['block']));
            assert.deepEqual(otherQueries, queriesFor(['image', 'mobile', 'email']));
        });
    });

    describe('several BUs', () => {
        const PARENT_IMAGE = { ...IMAGE, id: 800002 };
        const PARENT_ONLY = { id: 800003, key: 'testExisting_sub_parent', typeName: 'png' };
        const PARENT_DIR = `test/resources/${PARENT_MID}`;

        beforeEach(async () => {
            const folders = 'retrieve-ContentTypeINasset,asset-shared,cloudpages-response.xml';
            await File.copy(
                `test/resources/${MID}/dataFolder/${folders}`,
                `${PARENT_DIR}/dataFolder/${folders}`
            );
            // all other queries return the same assets on both BUs
            const items = [PARENT_IMAGE, PARENT_ONLY].map((asset) => getApiItem(asset));
            await File.outputJSON(
                `${PARENT_DIR}${ASSET_URL}query/post-response-assetType.idIN${queriesFor(['image'])[0].join(',')}.json`,
                { count: items.length, page: 1, pageSize: 50, items }
            );
            for (const item of items) {
                await File.outputJSON(
                    `${PARENT_DIR}${ASSET_URL}${item.id}/patch-response.json`,
                    item
                );
            }
        });

        it('should use the ids of the BU that is deployed to', async () => {
            await mockCreate(PARENT_ONLY);
            await addToPackage([IMAGE, PARENT_ONLY], PARENT_BU);
            await addToPackage([IMAGE, PARENT_ONLY], BU);

            await handler.deploy('testInstance/*', ['asset']);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(PARENT_MID), [update(PARENT_IMAGE), update(PARENT_ONLY)]);
            assert.deepEqual(getWrites(MID), [update(IMAGE), create(PARENT_ONLY)]);
            assert.lengthOf(getWrites(), 4);
        });

        it('should only load the subtypes that the package of the BU needs', async () => {
            await addToPackage([PARENT_IMAGE], PARENT_BU);
            await addToPackage([BLOCK, DOCUMENT], BU);

            await handler.deploy('testInstance/*', ['asset']);

            assert.equal(process.exitCode, 0, 'deploy should not have thrown an error');
            assert.deepEqual(getWrites(PARENT_MID), [update(PARENT_IMAGE)]);
            assert.deepEqual(getWrites(MID), [update(BLOCK), update(DOCUMENT)]);
            assert.deepEqual(getQueries(PARENT_MID), [
                ...DEFAULT_QUERIES,
                ...queriesFor(['image']),
            ]);
            assert.deepEqual(getQueries(MID), [...DEFAULT_QUERIES, ...queriesFor(['document'])]);
        });
    });
});
