import { assert } from 'chai';
import * as testUtils from './utils.js';
import Asset from '../lib/metadataTypes/Asset.js';
import File from '../lib/util/file.js';
import cache from '../lib/util/cache.js';
import handler from '../lib/index.js';

const root = 'retrieve/testInstance/testBU';
const sentinel = `${root}/sentinel.txt`;
const sibling = `${root}/asset/block/sibling.asset-block-meta.json`;

/**
 * Persist an asset the way a retrieve saves it (json + extracted code).
 *
 * @param {object} item synthetic asset
 * @param {string} subType asset subtype folder
 * @returns {Promise.<void>} -
 */
async function save(item, subType) {
    const extracted = Asset._extractCode(structuredClone(item));
    const dir = [root, 'asset', subType, ...(extracted.subFolder || [])];
    for (const code of extracted.codeArr) {
        await File.writeToFile(
            [...dir, ...(code.subFolder || [])],
            `${code.fileName}.asset-${subType}-meta`,
            code.fileExt,
            code.content
        );
    }
    await File.writeJSONToFile(dir, `${item.customerKey}.asset-${subType}-meta`, extracted.json);
}

/**
 * synthetic html block
 *
 * @param {string} key customer key
 * @param {string} [content] html content
 * @returns {object} asset
 */
function block(key, content = '<p>block</p>') {
    return {
        customerKey: key,
        name: key,
        assetType: { name: 'htmlblock', id: 197 },
        category: { id: 42 },
        content,
    };
}

/**
 * synthetic png image
 *
 * @param {string} key customer key
 * @returns {object} asset
 */
function image(key) {
    return {
        customerKey: key,
        name: key,
        assetType: { name: 'png', id: 28 },
        category: { id: 42 },
        fileProperties: { extension: 'png', fileName: key + '.png' },
    };
}

describe('type: asset cleanup of local files', () => {
    beforeEach(async () => {
        testUtils.mockSetup();
        cache.initCache({ mid: 9999999, eid: 9999999 });
        cache.setMetadata('folder', { cb: { ID: 42, Path: 'Content Builder' } });
        Asset.properties = {
            ...Asset.properties,
            directories: { ...Asset.properties?.directories, retrieve: 'retrieve' },
            options: { include: {}, exclude: {} },
        };
        Asset.buObject = { credential: 'testInstance', businessUnit: 'testBU', mid: 9999999 };
        Asset._cleanupOnSave?.clear();
        await File.writeToFile(root, 'sentinel', 'txt', 'keep me');
        await save(block('sibling'), 'block');
    });
    afterEach(() => {
        testUtils.mockReset();
    });

    for (const key of ['testBU', 'BU', 'U']) {
        it(`deletes only its own files if the key (${key}) is equal to or the end of a parent folder name`, async () => {
            await save(block(key), 'block');
            assert.isTrue(
                await File.pathExists(`${root}/asset/block/${key}.asset-block-meta.html`)
            );

            await Asset.postDeleteTasks(key);

            assert.isFalse(
                await File.pathExists(`${root}/asset/block/${key}.asset-block-meta.json`)
            );
            assert.isFalse(
                await File.pathExists(`${root}/asset/block/${key}.asset-block-meta.html`)
            );
            assert.isTrue(await File.pathExists(sentinel), 'BU folder must stay');
            assert.isTrue(await File.pathExists(sibling), 'subtype folder must stay');
        });
    }

    it('deletes the own folder of an asset that has one, and nothing above it', async () => {
        const item = {
            customerKey: 'mobile',
            name: 'mobile',
            assetType: { name: 'jsonmessage', id: 230 },
            views: {
                push: {
                    meta: { options: { customBlockData: { 'display:message': 'Hello' } } },
                },
            },
        };
        await save(item, 'mobile');
        await File.writeToFile(`${root}/asset/mobile`, 'other', 'txt', 'keep me');
        const ownFolder = `${root}/asset/mobile/mobile`;
        assert.isTrue(await File.pathExists(`${ownFolder}/mobile.asset-mobile-meta.json`));

        await Asset.postDeleteTasks('mobile');

        assert.isFalse(await File.pathExists(ownFolder));
        assert.isTrue(await File.pathExists(`${root}/asset/mobile/other.txt`));
        assert.isTrue(await File.pathExists(sentinel));
    });

    it('deletes json and binary file of a deleted image', async () => {
        await save(image('img'), 'image');
        await File.writeToFile(`${root}/asset/image`, 'img', 'png', 'binary');

        await Asset.postDeleteTasks('img');

        assert.isFalse(await File.pathExists(`${root}/asset/image/img.asset-image-meta.json`));
        assert.isFalse(await File.pathExists(`${root}/asset/image/img.png`));
        assert.isTrue(await File.pathExists(sentinel));
    });

    it('keeps the binary file after an image update', async () => {
        await save(image('img'), 'image');
        await File.writeToFile(`${root}/asset/image`, 'img', 'png', 'binary');

        // update without file content (only metadata changed)
        await Asset.postUpdateTasks(image('img'), {}, image('img'));
        await Asset.saveResults({ img: { ...image('img'), id: 1 } }, root);

        assert.isTrue(await File.pathExists(`${root}/asset/image/img.asset-image-meta.json`));
        assert.equal(await File.readFile(`${root}/asset/image/img.png`, 'utf8'), 'binary');
    });

    it('saves the deployed binary file again after an image update with a new key', async () => {
        const deployed = { ...image('imgNew'), file: Buffer.from('new binary').toString('base64') };

        await Asset.postUpdateTasks(image('imgNew'), {}, deployed);
        await Asset.saveResults({ imgNew: { ...image('imgNew'), id: 1 } }, root);

        assert.equal(await File.readFile(`${root}/asset/image/imgNew.png`, 'utf8'), 'new binary');
        assert.isTrue(await File.pathExists(`${root}/asset/image/imgNew.asset-image-meta.json`));
    });

    it('removes stale extracted code of an updated content block', async () => {
        await save(block('blk'), 'block');
        await File.writeToFile(`${root}/asset/block`, 'blk.asset-block-meta', 'ssjs', 'stale');

        await Asset.postUpdateTasks(block('blk'), {}, block('blk'));
        await Asset.saveResults({ blk: { ...block('blk', '<p>new</p>'), id: 1 } }, root);

        assert.isFalse(await File.pathExists(`${root}/asset/block/blk.asset-block-meta.ssjs`));
        assert.include(
            await File.readFile(`${root}/asset/block/blk.asset-block-meta.html`, 'utf8'),
            'new'
        );
        assert.isTrue(await File.pathExists(`${root}/asset/block/blk.asset-block-meta.json`));
        assert.isTrue(await File.pathExists(sibling));
    });

    it('removes nothing after an update if the asset is not saved again', async () => {
        await save(block('blk'), 'block');

        await Asset.postUpdateTasks(block('blk'), {}, block('blk'));

        assert.isTrue(await File.pathExists(`${root}/asset/block/blk.asset-block-meta.json`));
        assert.isTrue(await File.pathExists(`${root}/asset/block/blk.asset-block-meta.html`));
    });
    describe('key change', () => {
        const imageDir = `${root}/asset/image`;
        let originalClient;
        /** @type {string[]} */
        let patched;

        beforeEach(() => {
            originalClient = Asset.client;
            patched = [];
        });
        afterEach(() => {
            Asset.client = originalClient;
        });

        /**
         * updates the cached image with key img to the key imgNew via --changeKeyValue,
         * the way deploy does it after preDeployTasks, and saves the result
         *
         * @param {object} [options] -
         * @param {string} [options.file] base64 content of the binary file in the deploy package
         * @param {boolean} [options.fail] whether the update fails
         * @param {string} [options.newKey] key after the update; if equal to img, the key is not changed
         * @returns {Promise.<object>} response of update, null if it failed
         */
        async function updateImage({ file, fail, newKey = 'imgNew' } = {}) {
            cache.setMetadata('asset', { img: { ...image('img'), id: 1 } });
            Asset.client = /** @type {typeof Asset.client} */ (
                /** @type {unknown} */ ({
                    rest: {
                        patch: async (uri) => {
                            patched.push(uri);
                            if (fail) {
                                throw Object.assign(new Error('key already exists'), {
                                    response: {
                                        status: 400,
                                        data: { message: 'key already exists' },
                                    },
                                });
                            }
                            return {};
                        },
                    },
                })
            );
            if (newKey !== 'img') {
                handler.setOptions({ changeKeyValue: newKey });
            }
            // what preDeployTasks hands to createOrUpdate; a description makes it differ from the cache
            const item = { ...image('img'), description: 'changed' };
            if (file) {
                item.file = file;
            }
            const toUpdate = [];
            const action = await Asset.createOrUpdate({ img: item }, 'img', false, toUpdate, []);
            assert.equal(action, 'update');
            const response = await Asset.update(toUpdate[0].after);
            if (response) {
                await Asset.saveResults({ [newKey]: { ...image(newKey), id: 1 } }, root);
            }
            return response;
        }

        it('keeps the binary file under the new key if the deploy package has only the json', async () => {
            await save(image('img'), 'image');
            await File.writeToFile(imageDir, 'img', 'png', 'old binary');

            assert.exists(await updateImage());

            assert.equal(await File.readFile(`${imageDir}/imgNew.png`, 'utf8'), 'old binary');
            assert.isTrue(await File.pathExists(`${imageDir}/imgNew.asset-image-meta.json`));
            assert.isFalse(await File.pathExists(`${imageDir}/img.png`));
            assert.isFalse(await File.pathExists(`${imageDir}/img.asset-image-meta.json`));
            assert.isTrue(await File.pathExists(sentinel));
        });

        it('saves the deployed binary file under the new key if the deploy package has it', async () => {
            await save(image('img'), 'image');
            await File.writeToFile(imageDir, 'img', 'png', 'old binary');

            assert.exists(
                await updateImage({ file: Buffer.from('new binary').toString('base64') })
            );

            assert.equal(await File.readFile(`${imageDir}/imgNew.png`, 'utf8'), 'new binary');
            assert.isTrue(await File.pathExists(`${imageDir}/imgNew.asset-image-meta.json`));
            assert.isFalse(await File.pathExists(`${imageDir}/img.png`));
            assert.isFalse(await File.pathExists(`${imageDir}/img.asset-image-meta.json`));
        });

        it('keeps the binary file under the new key if the old json was in its own folder', async () => {
            await File.writeJSONToFile(`${imageDir}/img`, 'img.asset-image-meta', image('img'));
            await File.writeToFile(imageDir, 'img', 'png', 'old binary');
            await File.writeToFile(imageDir, 'other', 'txt', 'keep me');

            assert.exists(await updateImage());

            assert.equal(await File.readFile(`${imageDir}/imgNew.png`, 'utf8'), 'old binary');
            assert.isTrue(await File.pathExists(`${imageDir}/imgNew.asset-image-meta.json`));
            assert.isFalse(await File.pathExists(`${imageDir}/img`), 'old own folder');
            assert.isFalse(await File.pathExists(`${imageDir}/img.png`));
            assert.isTrue(await File.pathExists(`${imageDir}/other.txt`));
            assert.isTrue(await File.pathExists(sentinel));
        });

        it('removes nothing if the update with a new key failed', async () => {
            await save(image('img'), 'image');
            await File.writeToFile(imageDir, 'img', 'png', 'old binary');

            assert.isNull(await updateImage({ fail: true }));

            assert.lengthOf(patched, 1, 'update was sent');
            assert.equal(await File.readFile(`${imageDir}/img.png`, 'utf8'), 'old binary');
            assert.isTrue(await File.pathExists(`${imageDir}/img.asset-image-meta.json`));
            assert.isFalse(await File.pathExists(`${imageDir}/imgNew.png`));
            assert.isFalse(await File.pathExists(`${imageDir}/imgNew.asset-image-meta.json`));
        });

        it('keeps the binary file after an update without key change', async () => {
            await save(image('img'), 'image');
            await File.writeToFile(imageDir, 'img', 'png', 'old binary');

            assert.exists(await updateImage({ newKey: 'img' }));

            assert.equal(await File.readFile(`${imageDir}/img.png`, 'utf8'), 'old binary');
            assert.isTrue(await File.pathExists(`${imageDir}/img.asset-image-meta.json`));
            assert.isFalse(await File.pathExists(`${imageDir}/imgNew.png`));
        });
    });
});
