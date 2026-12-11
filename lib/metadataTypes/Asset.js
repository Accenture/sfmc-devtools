'use strict';

import MetadataType from './MetadataType.js';
import { Util } from '../util/util.js';
import File from '../util/file.js';
import pLimit from 'p-limit';
import path from 'node:path';
import { ProgressBar } from '../util/progress.js';
import cache from '../util/cache.js';
import TriggeredSend from './TriggeredSend.js';
import Folder from './Folder.js';
import ReplaceCbReference from '../util/replaceContentBlockReference.js';
import { topologicalSort } from '../util/topological-sort.js';

/**
 * @typedef {import('../../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../../types/mcdev.d.js').CodeExtract} CodeExtract
 * @typedef {import('../../types/mcdev.d.js').CodeExtractItem} CodeExtractItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItem} MetadataTypeItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemDiff} MetadataTypeItemDiff
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemObj} MetadataTypeItemObj
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMap} MetadataTypeMap
 * @typedef {import('../../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../../types/mcdev.d.js').TemplateMap} TemplateMap
 * @typedef {import('../../types/mcdev.d.js').TypeKeyCombo} TypeKeyCombo
 */

/**
 * @typedef {import('../../types/mcdev.d.js').AssetSubType} AssetSubType
 * @typedef {import('../../types/mcdev.d.js').AssetMap} AssetMap
 * @typedef {import('../../types/mcdev.d.js').AssetItem} AssetItem
 * @typedef {import('../../types/mcdev.d.js').AssetRequestParams} AssetRequestParams
 * @typedef {import('../../types/mcdev.d.js').ContentBlockConversionTypes} ContentBlockConversionTypes
 */

/**
 * FileTransfer MetadataType
 *
 * @augments MetadataType
 */
class Asset extends MetadataType {
    /**
     * Retrieves Metadata of Asset
     *
     * @param {string} retrieveDir Directory where retrieved metadata directory will be saved
     * @param {void | string[]} _ unused parameter
     * @param {string[]} [subTypeArr] optionally limit to a single AssetSubType
     * @param {string} [key] customer key
     * @param {boolean} [loadShared] optionally retrieve assets from other BUs that were shared with the current
     * @returns {Promise.<{metadata: AssetMap, type: string}>} Promise
     */
    static async retrieve(retrieveDir, _, subTypeArr, key, loadShared = false) {
        const items = [];
        if (subTypeArr) {
            // check if elements in subTypeArr exist in this.definition.subTypes
            const invalidSubTypes = subTypeArr.filter(
                (subType) => !this.definition.subTypes.includes(subType)
            );
            if (invalidSubTypes.length) {
                throw new Error(`Invalid subType(s) found: ${invalidSubTypes.join(', ')}`);
            }
        }
        if (!subTypeArr) {
            subTypeArr = this._getSubTypes();
            if (!retrieveDir) {
                // callers that pass subtypes for caching log them themselves; only log the defaults chosen here
                Util.logSubtypes(subTypeArr);
            }
        }
        if (retrieveDir) {
            await File.initPrettier();
        }
        if (retrieveDir && !cache.getCache()?.asset) {
            // cache this for 3 reasons:
            //  1) subtypes asset, email and template reference other content blocks by id/key/objectId as part of their views
            //  2) subtype email references a template if it is template-based
            //  3) all non-binary subtypes support ampscript / ssjs which can load otherc content blocks via ContentBlockyByX()

            Util.logger.info(' - Caching dependent Metadata: asset');
            Util.logSubtypes(this.definition.selflinkedSubTypes);
            const resultLocal = await this.retrieveForCache(
                undefined,
                this.definition.selflinkedSubTypes,
                undefined,
                false
            );
            Util.logger.info(' - Caching dependent Metadata: shared asset');
            Util.logSubtypes(this.definition.selflinkedSubTypes);
            const resultShared = await this.retrieveForCache(
                undefined,
                this.definition.selflinkedSubTypes,
                undefined,
                true
            );
            // only fill the cache once we have both or else the next retrieve would not load what is missing
            cache.mergeMetadata('asset', resultLocal.metadata);
            cache.mergeMetadata('asset', resultShared.metadata);
        }
        if (retrieveDir) {
            if (key) {
                // running post-delete tasks to clean up potential old files
                try {
                    await this.postDeleteTasks(key);
                } catch (ex) {
                    Util.logger.warn(
                        ` - asset ${key}: cleanup failed: ${ex.message}; manual deletion of stale extracted code files may be necessary`
                    );
                }
                // retrieve by key/id/name
                items.push(...(await this.requestSubType(null, retrieveDir, key, loadShared)));
            } else {
                // retrieve all
                // loop through subtypes and return results of each subType for caching (saving is handled per subtype)
                for (const subType of subTypeArr) {
                    // each subtype contains multiple different specific types (images contains jpg and png for example)
                    // we use await here to limit the risk of too many concurrent api requests at time
                    items.push(
                        ...(await this.requestSubType(subType, retrieveDir, key, loadShared))
                    );
                }
            }
        } else {
            // caching
            items.push(...(await this.requestSubType(subTypeArr, null, null, loadShared)));
        }
        const metadata = this.parseResponseBody({ items: items });
        if (retrieveDir) {
            Util.logger.info(
                `Downloaded: ${this.definition.type} (${Object.keys(metadata).length})` +
                    Util.getKeysString(key)
            );
        }
        return { metadata: metadata, type: this.definition.type };
    }

    /**
     * Retrieves asset metadata for caching
     *
     * @param {void | string[]} [_] parameter not used
     * @param {string[]} [subTypeArr] optionally limit to a single subtype
     * @param {void | string} [__] parameter not used
     * @param {boolean} [loadShared] optionally retrieve assets from other BUs that were shared with the current
     * @returns {Promise.<{metadata: AssetMap, type: string}>} Promise
     */
    static retrieveForCache(_, subTypeArr, __, loadShared = false) {
        return this.retrieve(null, null, subTypeArr, undefined, loadShared);
    }

    /**
     * helper for {@link Asset.retrieve} and Retriever.retrieve
     *
     * @returns {string[]} AssetSubType array
     */
    static _getSubTypes() {
        const selectedSubTypeArr = this.properties.metaDataTypes.retrieve.filter((type) =>
            type.startsWith('asset-')
        );

        if (
            this.properties.metaDataTypes.retrieve.includes('asset') ||
            !selectedSubTypeArr.length
        ) {
            // if "asset" is found in config assume to download the default subtypes only
            return this.definition.typeRetrieveByDefault;
        } else {
            return selectedSubTypeArr.map((type) => type.replace('asset-', ''));
        }
    }

    /**
     * Returns Order in which metadata needs to be retrieved/deployed and skips components with missing components
     *
     * @param {AssetMap} metadataMap metadata thats about to be deployed
     * @param {string} deployDir directory where deploy metadata are saved
     * @returns {Promise.<AssetMap>} keyField => metadata map but sorted to ensure dependencies are deployed in correct order
     */
    static async _getUpsertOrderAndSkipMissing(metadataMap, deployDir) {
        /**
         * one entry for each dependency with the first item being the key thats required by the second item
         *
         * @type {string[][]}
         */
        const dependencies = [];
        /** @type {ContentBlockConversionTypes[]} */
        Util.OPTIONS.referenceFrom = ['key', 'name', 'id'];
        /** @type {ContentBlockConversionTypes} */
        Util.OPTIONS.referenceTo = 'key';
        // loop through all metadata types which are being retrieved/deployed
        for (const key in metadataMap) {
            const errors = [];
            const findAssetKeys = new Set();
            // find asset references in metadata
            const findAssetKeyMeta = Util.findLeafVals(metadataMap[key], 'r__asset_key');
            for (const metaKey of findAssetKeyMeta) {
                if (metadataMap[key] || cache.getByKey(this.definition.type, metaKey)) {
                    findAssetKeys.add(metaKey);
                } else {
                    errors.push(
                        `content block ${metaKey} that is referenced via r__asset_key was not found on BU nor in deployment package`
                    );
                }
            }
            try {
                // find asset references in code
                await this.replaceCbReference(metadataMap[key], deployDir, findAssetKeys);
            } catch (ex) {
                if (ex.code === 200) {
                    // no dependent keys found
                    // good from this perspective
                } else {
                    errors.push(
                        `content block ${ex.message} that is referenced via ContentBlockByX was not found on BU nor in deployment package`
                    );
                }
            }
            if (errors.length) {
                Util.logger.error(
                    ` ☇ skipping ${this.definition.type} ${key}:${errors.length > 1 ? '\n        ·' : ''} ${errors.join('\n        · ')}`
                );
            } else {
                const dependentKeys = [...findAssetKeys];
                if (dependentKeys.length > 0) {
                    dependencies.push(...dependentKeys.map((depKey) => [depKey, key]));
                } else {
                    Util.logger.debug('Asset._getUpsertOrder: no dependent keys found for ' + key);
                    dependencies.push([undefined, key]);
                }
            }
        }

        // sort list & remove the undefined dependencies
        const flatList = topologicalSort(dependencies).filter((a) => !!a);

        /** @type {AssetMap} */
        const metadataTypeMapSorted = {};
        // group subtypes per type
        for (const key of flatList) {
            if (metadataMap[key]) {
                metadataTypeMapSorted[key] = metadataMap[key];
            }
        }
        return metadataTypeMapSorted;
    }

    /**
     * MetadataType upsert, after retrieving from target and comparing to check if create or update operation is needed.
     *
     * @param {AssetMap} metadataMap metadata mapped by their keyField
     * @param {string} deployDir directory where deploy metadata are saved
     * @returns {Promise.<AssetMap>} keyField => metadata map
     */
    static async upsert(metadataMap, deployDir) {
        // add already existing, cached items to our cache map to ensure we can find them
        ReplaceCbReference.createCacheForMap(cache.getCache().asset);
        // await ReplaceCbReference.createCache(this.properties, this.buObject, true);
        // fill the cache map with our deployment package to ensure we can find
        ReplaceCbReference.createCacheForMap(metadataMap);
        // assets can link to other assets (via template, content block reference and SSJS/AMPscript) and deployment would fail if we did not sort this here
        metadataMap = await this._getUpsertOrderAndSkipMissing(metadataMap, deployDir);
        return super.upsert(metadataMap, deployDir, true);
    }

    /**
     * helper for {@link MetadataType.updateREST} and {@link MetadataType.updateSOAP}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @param {AssetItem} [metadata] like metadataEntry but before non-updateable fields were stripped
     * @returns {Promise.<object>} apiResponse, potentially modified
     */
    static async postUpdateTasks(metadataEntry, apiResponse, metadata = metadataEntry) {
        const key = metadataEntry[this.definition.keyField];
        // ensure we do not have any old files left after content blocks changed their type or got removed;
        // this is done in saveToDisk once we know which files the save writes again
        this._cleanupOnSave.add(File.normalizePath([this._getBasePath(), key]));
        // binary files are not part of the API response; save the deployed one again (it might have a new key)
        if (typeof metadata?.file === 'string' && metadata.fileProperties?.extension) {
            await File.writeToFile(
                [this._getBasePath(), this.definition.type, this._getSubtype(metadata)],
                key,
                metadata.fileProperties.extension.split(' ', 1)[0],
                metadata.file,
                'base64'
            );
        }
        return apiResponse;
    }

    /**
     * keys (prefixed with the BU's retrieve path) of assets that were updated and whose old files still need to be cleaned up
     *
     * @type {Set.<string>}
     */
    static _cleanupOnSave = new Set();

    /**
     * returns the retrieve path of the current BU
     *
     * @private
     * @returns {string} path to the retrieve folder of the current BU
     */
    static _getBasePath() {
        return File.normalizePath([
            this.properties.directories.retrieve,
            this.buObject.credential,
            this.buObject.businessUnit,
        ]);
    }

    /**
     * Saves the asset to disk. After an update, it also removes files of the old version that this save did not write
     * again, e.g. extracted code of a content block that changed its type or got removed.
     *
     * @param {AssetMap} results metadata results from deploy
     * @param {string} originalKey key of metadata
     * @param {string[]} baseDir [retrieveDir, ...overrideType.split('-')]
     * @param {string} [subtypeExtension] e.g. ".asset-block-meta"
     * @returns {Promise.<AssetItem>} saved metadata
     */
    static async saveToDisk(results, originalKey, baseDir, subtypeExtension) {
        const cleanupKey = File.normalizePath([this._getBasePath(), originalKey]);
        if (!this._cleanupOnSave.has(cleanupKey)) {
            return super.saveToDisk(results, originalKey, baseDir, subtypeExtension);
        }
        this._cleanupOnSave.delete(cleanupKey);
        let oldCodeFiles = [];
        try {
            // look in the folder this save writes to, so that both lists refer to the same files
            oldCodeFiles = (
                await this._getFilesOfKey(originalKey, File.normalizePath([baseDir[0]]))
            ).codeFiles;
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.type} ${originalKey}: cleanup failed: ${ex.message}; manual deletion of stale extracted code files may be necessary`
            );
        }
        // the code files this save writes, in the notation of getFilesToCommit
        const postRetrieveData = results[originalKey];
        const writtenFiles = new Set(
            (postRetrieveData?.codeArr || []).map((script) =>
                File.normalizePath([
                    ...baseDir,
                    ...(postRetrieveData.subFolder || []),
                    ...(script.subFolder || []),
                    File.filterIllegalFilenames(
                        `${script.fileName}${subtypeExtension}.${script.fileExt}`
                    ),
                ])
            )
        );
        const saved = await super.saveToDisk(results, originalKey, baseDir, subtypeExtension);
        if (saved) {
            for (const filePath of oldCodeFiles) {
                if (!writtenFiles.has(filePath)) {
                    await File.remove(filePath);
                }
            }
        }
        return saved;
    }

    /**
     * Creates a single asset
     *
     * @param {AssetItem} metadata a single asset
     * @returns {Promise} Promise
     */
    static create(metadata) {
        const uri = '/asset/v1/content/assets/';
        return super.createREST(metadata, uri);
    }

    /**
     * helper for {@link MetadataType.createREST}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @returns {Promise.<object>} apiResponse, potentially modified
     */
    static async postCreateTasks(metadataEntry, apiResponse) {
        if (apiResponse[this.definition.idField]) {
            // this also happens inside of MetadataType.upsert but we need it for createCacheMap()
            // ensure we have the ID in the cache
            metadataEntry[this.definition.idField] = apiResponse[this.definition.idField];
        }
        if (apiResponse.objectID) {
            // ensure we have the asset objectId in the cache
            metadataEntry.objectID = apiResponse.objectID;
        }

        // make this newly created item available in cache for other itmes that might reference it
        /** @type {MetadataTypeMap} */
        const newObject = { [metadataEntry[this.definition.keyField]]: metadataEntry };
        ReplaceCbReference.createCacheForMap(newObject);
        return apiResponse;
    }

    /**
     * Updates a single asset
     *
     * @param {AssetItem} metadata a single asset
     * @returns {Promise} Promise
     */
    static update(metadata) {
        const uri = '/asset/v1/content/assets/' + metadata.id;
        return super.updateREST(metadata, uri);
    }

    /**
     * helper for {@link MetadataType.buildTemplate}
     *
     * @param {string} retrieveDir Directory where retrieved metadata directory is stored
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string} key name of the metadata file
     * @param {TemplateMap} templateVariables variables to be replaced in the metadata
     * @returns {Promise.<MetadataTypeItemObj>} single metadata
     */
    static async buildTemplate(retrieveDir, templateDir, key, templateVariables) {
        if (Util.OPTIONS.shareAsset) {
            this._toggleShareAssetTemplating(true);
        }
        const result = await super.buildTemplate(retrieveDir, templateDir, key, templateVariables);
        if (Util.OPTIONS.shareAsset) {
            // return values to normal
            this._toggleShareAssetTemplating(false);
        }
        return result;
    }

    /**
     * Retrieves Metadata of a specific asset type
     *
     * @param {string|string[]} subType group of similar assets to put in a folder (ie. images)
     * @param {string} [retrieveDir] target directory for saving assets
     * @param {string} [key] key/id/name to filter by
     * @param {boolean} [loadShared] optionally retrieve assets from other BUs that were shared with the current
     * @returns {Promise.<object[]>} Promise
     */
    static async requestSubType(subType, retrieveDir, key, loadShared = false) {
        const subTypeArr = Array.isArray(subType) ? subType : [subType];
        if (retrieveDir) {
            if (Array.isArray(subType)) {
                throw new TypeError(
                    'requestSubType should not be called with multiple subtypes when retrieving to disk.'
                );
            } else if (!key) {
                Util.logger.info(`- Retrieving Subtype: ${subType}`);
            }
        }
        // in caching mode (no retrieveDir) we accept arrays because we only want the records; subtypes are logged by the callers
        /** @type {AssetSubType[]} */
        const extendedSubTypeArr = key
            ? [null]
            : subTypeArr.flatMap((subType) => this.definition.extendedSubTypes[subType]);
        // the API can only assetType.ids at a time or else will throw: "DbUtility.GetPagedCollection passing through non-timeout DB error (30001)"
        const subtypeIdsList = key
            ? [null]
            : Util.chunk(
                  extendedSubTypeArr
                      ?.map((subTypeItemName) => this.definition.typeMapping[subTypeItemName])
                      .toSorted((a, b) => a - b),
                  50
              );
        const uri = '/asset/v1/content/assets/query' + (loadShared ? '?scope=shared' : '');
        /** @type {AssetRequestParams} */
        const payload = {
            page: {
                page: 1,
                pageSize: 50,
            },
            query: null,
            fields: [
                'category',
                'createdDate',
                'createdBy',
                'modifiedDate',
                'modifiedBy',
                'objectID',
            ], // get folder to allow duplicate name check against cache
        };
        if (retrieveDir) {
            payload.fields = [
                'fileProperties',
                'status',
                'category',
                'createdDate',
                'createdBy',
                'modifiedDate',
                'modifiedBy',
                'availableViews',
                'data',
                'tags',

                'meta',
                'content',
            ];
        }

        let items = [];

        for (const subtypeIds of subtypeIdsList) {
            if (key) {
                if (key.startsWith('id:')) {
                    payload.query = {
                        property: this.definition.idField,
                        simpleOperator: 'equal',
                        value: key.slice(3),
                    };
                } else if (key.startsWith('name:')) {
                    payload.query = {
                        property: this.definition.nameField,
                        simpleOperator: 'equal',
                        value: key.slice(5),
                    };
                } else {
                    payload.query = {
                        property: this.definition.keyField,
                        simpleOperator: 'equal',
                        value: key,
                    };
                }
            } else {
                payload.query = {
                    property: 'assetType.id',
                    simpleOperator: 'in',
                    value: subtypeIds,
                };
                // payload.sort = [{ property: 'id', direction: 'ASC' }];
            }
            // for caching we do not need these fields
            /** @type {boolean} */
            let moreResults;
            let lastPage = 0;
            do {
                payload.page.page = lastPage + 1;
                const response = await this.client.rest.post(uri, payload);
                if (response?.items?.length) {
                    // sometimes the api will return a payload without items
                    // --> ensure we only add proper items-arrays here
                    items = items.concat(response.items);
                    if (key && subType === null) {
                        subType = this.#getMainSubtype(response?.items[0].assetType.name);
                    }
                }
                // check if any more records
                if (response?.message?.includes('all shards failed')) {
                    // When running certain filters, there is a limit of 10k on ElastiCache.
                    // Since we sort by ID, we can get the last ID then run new requests from there
                    payload.query = {
                        leftOperand: {
                            property: 'assetType.id',
                            simpleOperator: 'in',
                            value: subtypeIds,
                        },
                        logicalOperator: 'AND',
                        rightOperand: {
                            property: 'id',
                            simpleOperator: 'greaterThan',
                            value: items.at(-1).id,
                        },
                    };
                    lastPage = 0;
                    moreResults = true;
                } else if (response.page * response.pageSize < response.count) {
                    moreResults = true;
                    lastPage = Number(response.page);
                } else {
                    moreResults = false;
                }
            } while (moreResults);
        }

        // only when we save results do we need the complete metadata or files. caching can skip these
        if (retrieveDir && !Array.isArray(subType)) {
            let downloadedItemsMap = {};
            if (items.length > 0) {
                for (const item of items) {
                    if (item.customerKey.trim() !== item.customerKey) {
                        Util.logger.warn(
                            `  - ${this.definition.type} ${item[this.definition.nameField]} (${
                                item[this.definition.keyField]
                            }) has leading or trailing spaces in customerKey. Please remove them in SFMC.`
                        );
                    }
                }
                // we have to wait on execution or it potentially causes memory reference issues when changing between BUs
                downloadedItemsMap = await this.requestAndSaveExtended(items, subType, retrieveDir);
            }
            // always show the summary even if we already had the progress bar in the console
            Util.logger.info(
                `  Downloaded asset${subType ? '-' + subType : ''}: ${Object.keys(downloadedItemsMap).length}`
            );
            return Object.values(downloadedItemsMap);
        } else {
            return items;
        }
    }

    /**
     * Retrieves extended metadata (files or extended content) of asset
     *
     * @param {Array} items array of items to retrieve
     * @param {string} subType group of similar assets to put in a folder (ie. images)
     * @param {string} retrieveDir target directory for saving assets
     * @returns {Promise.<MetadataTypeMap>} Promise
     */
    static async requestAndSaveExtended(items, subType, retrieveDir) {
        // disable CLI logs other than error while retrieving subtype
        const loggerLevelBak = Util.logger.level;
        if (loggerLevelBak !== 'error') {
            // disable logging to cli other than Errors
            Util.setLoggingLevel({ silent: true });
        }
        const extendedBar = new ProgressBar({
            format:
                '                 Downloading [{bar}] {percentage}% | {value}/{total} | asset-' +
                subType,
        });

        const completed = [];
        const failed = [];
        const metadataMap = {};
        let filterCounter = 0;

        // put in do loop to manage issues with connection timeout
        do {
            // use promise execution limiting to avoid rate limits on api, but speed up execution
            // start the progress bar with a total value of 200 and start value of 0
            extendedBar.start(items.length - completed.length, 0);
            try {
                const rateLimit = pLimit(5);

                await Promise.all(
                    items.map((item, index) =>
                        rateLimit(async () => {
                            const metadataMapSaveSingle = {};

                            // this is a file so extended is at another endpoint
                            if (item?.fileProperties?.extension && !completed.includes(item.id)) {
                                try {
                                    // retrieving the extended file does not need to be awaited
                                    await this._retrieveExtendedFile(item, subType, retrieveDir);
                                } catch (ex) {
                                    failed.push({ item: item, error: ex });
                                }
                                // still return even if extended failed
                                metadataMap[item.customerKey] = item;
                                // even if the extended file failed, still save the metadata
                                metadataMapSaveSingle[item.customerKey] = item;
                            }
                            // this is a complex type which stores data in the asset itself
                            else if (!completed.includes(item.id)) {
                                try {
                                    const extendedItem = await this.client.rest.get(
                                        'asset/v1/content/assets/' + item.id
                                    );
                                    // only return the metadata if we have extended content
                                    metadataMap[item.customerKey] = extendedItem;
                                    // only save the metadata if we have extended content
                                    metadataMapSaveSingle[item.customerKey] = extendedItem;
                                    // overwrite the original item with the extended content to ensure retrieve() returns it
                                    items[index] = extendedItem;
                                } catch (ex) {
                                    failed.push({ item: item, error: ex });
                                }
                            }
                            completed.push(item.id);
                            if (metadataMapSaveSingle[item.customerKey]) {
                                const savedItem = await this.saveResults(
                                    metadataMapSaveSingle,
                                    retrieveDir,
                                    'asset-' + subType
                                );
                                if (!savedItem[item.customerKey]) {
                                    // filtered by like-option
                                    delete metadataMap[item.customerKey];
                                    filterCounter++;
                                }
                            }
                            // update the current value in your application..
                            extendedBar.increment();
                            if (metadataMap[item.customerKey]) {
                                return metadataMap[item.customerKey];
                            }
                        })
                    )
                );

                // stop the progress bar
                extendedBar.stop();
                Asset._resetLogLevel(loggerLevelBak, failed);
                if (filterCounter) {
                    Util.logger.info(
                        ` - Filtered ${this.definition.type}-${subType}: ${filterCounter} (downloaded but not saved to disk)`
                    );
                }
                return metadataMap;
            } catch (ex) {
                extendedBar.stop();
                Asset._resetLogLevel(loggerLevelBak, failed);
                // timeouts should be retried, others can be exited
                if (ex.code !== 'ETIMEDOUT') {
                    throw ex;
                }
            }
        } while (completed.length === items.length);
        return metadataMap;
    }

    /**
     * helper that reset the log level and prints errors
     *
     * @private
     * @param {'info'|'verbose'|'debug'|'error'} loggerLevelBak original logger level
     * @param {object[]} failed array of failed items
     */
    static _resetLogLevel(loggerLevelBak, failed) {
        // re-enable CLI logs
        // reset logging level
        let obj;
        switch (loggerLevelBak) {
            case 'info': {
                obj = {};
                break;
            }
            case 'verbose': {
                obj = { verbose: true };
                break;
            }
            case 'debug': {
                obj = { debug: true };
                break;
            }
            case 'error': {
                obj = { silent: true };
            }
        }
        Util.setLoggingLevel(obj);

        if (failed.length) {
            Util.logger.warn(
                ` - Failed to download ${failed.length} extended file${
                    failed.length > 1 ? 's' : ''
                }:`
            );
            for (const fail of failed) {
                Util.logger.warn(
                    `   - "${fail.item.name}" (${fail.item.customerKey}): ${fail.error.message} (${
                        fail.error.code
                    })${
                        fail.error.endpoint
                            ? Util.getGrayMsg(
                                  ' - ' +
                                      fail.error.endpoint.split('rest.marketingcloudapis.com', 2)[1]
                              )
                            : ''
                    }`
                );
            }
            Util.logger.info(
                ' - You will still find a JSON file for each of these in the download directory.'
            );
        }
    }

    /**
     * Some metadata types store their actual content as a separate file, e.g. images
     * This method retrieves these and saves them alongside the metadata json
     *
     * @param {AssetItem} metadata a single asset
     * @param {string} subType group of similar assets to put in a folder (ie. images)
     * @param {string} retrieveDir target directory for saving assets
     * @returns {Promise.<void>} -
     */
    static async _retrieveExtendedFile(metadata, subType, retrieveDir) {
        const file = await this.client.rest.get('asset/v1/content/assets/' + metadata.id + '/file');

        // to handle uploaded files that bear the same name, SFMC engineers decided to add a number after the fileName
        // however, their solution was not following standards: fileName="header.png (4) " and then extension="png (4) "
        const fileExt = metadata.fileProperties.extension.split(' ', 1)[0];

        File.writeToFile(
            [retrieveDir, this.definition.type, subType],
            metadata.customerKey,
            fileExt,
            file,
            'base64'
        );
    }

    /**
     * helper for {@link Asset.preDeployTasks}
     * Some metadata types store their actual content as a separate file, e.g. images
     * This method reads these from the local FS stores them in the metadata object allowing to deploy it
     *
     * @param {AssetItem} metadata a single asset
     * @param {string} subType group of similar assets to put in a folder (ie. images)
     * @param {string} deployDir directory of deploy files
     * @param {boolean} [pathOnly] used by getFilesToCommit which does not need the binary file to be actually read
     * @returns {Promise.<string>} if found will return the path of the binary file
     */
    static async _readExtendedFileFromFS(metadata, subType, deployDir, pathOnly = false) {
        // to handle uploaded files that bear the same name, SFMC engineers decided to add a number after the fileName
        // however, their solution was not following standards: fileName="header.png (4) " and then extension="png (4) "
        if (!metadata?.fileProperties?.extension) {
            return;
        }
        const fileExt = metadata.fileProperties.extension.split(' ', 1)[0];

        const path = File.normalizePath([
            deployDir,
            this.definition.type,
            subType,
            `${metadata.customerKey}.${fileExt}`,
        ]);
        if (await File.pathExists(path)) {
            if (!pathOnly) {
                metadata.file = await File.readFilteredFilename(
                    [deployDir, this.definition.type, subType],
                    metadata.customerKey,
                    fileExt,
                    'base64'
                );
            }
            return path;
        }
    }

    /**
     * manages post retrieve steps
     *
     * @param {AssetItem} metadata a single asset
     * @returns {CodeExtractItem} metadata
     */
    static postRetrieveTasks(metadata) {
        // folder
        this.setFolderPath(metadata);

        // template-based emails
        if (metadata.assetType.name === 'templatebasedemail') {
            // get template
            try {
                if (metadata.views?.html?.template?.id) {
                    metadata.views.html.template.r__asset_key = cache.searchForField(
                        'asset',
                        metadata.views?.html?.template?.id,
                        'id',
                        'customerKey'
                    );
                    delete metadata.views.html.template.id;
                    delete metadata.views.html.template.name;
                    delete metadata.views.html.template.assetType;
                    delete metadata.views.html.template.availableViews;
                    delete metadata.views.html.template.data;
                    delete metadata.views.html.template.modelVersion;
                }
            } catch {
                Util.logger.warn(
                    ` - ${this.definition.type} '${metadata[this.definition.nameField]}' (${
                        metadata[this.definition.keyField]
                    }): Could not find email template with id (${metadata.views.html.template.id})`
                );
            }
        }

        // get asset-asset
        try {
            if (metadata.meta?.thumbnailRefAssetId) {
                // cloudpages', 'landingpage', 'microsite', 'interactivecontent'
                metadata.meta.r__asset_key = cache.searchForField(
                    'asset',
                    metadata.meta?.thumbnailRefAssetId,
                    'id',
                    'customerKey'
                );
                delete metadata.meta.thumbnailRefAssetId;
            }
        } catch {
            Util.logger.warn(
                ` - ${this.definition.type} '${metadata[this.definition.nameField]}' (${
                    metadata[this.definition.keyField]
                }): Could not find associated cloudpage content with id (${metadata.meta.thumbnailRefAssetId})`
            );
        }
        if (
            ['landingpage', 'microsite', 'interactivecontent'].includes(metadata.assetType.name) &&
            typeof metadata.content === 'string'
        ) {
            // cloudpages', 'landingpage', 'microsite', 'interactivecontent'
            metadata.content = JSON.parse(metadata.content);
        }

        if (typeof metadata.data?.site?.content === 'string') {
            // for all xx-coderesource types
            metadata.data.site.content = JSON.parse(metadata.data.site.content);
        }

        if (metadata.meta?.cloudPages) {
            metadata.meta.cloudPages.c__published = metadata.meta.cloudPages.publishDate
                ? true
                : false;
        }

        // extract HTML for selected subtypes and convert payload for easier processing in MetadataType.saveResults()
        return this._extractCode(metadata);
    }

    /**
     * Gets executed after deployment of metadata type
     *
     * @param {MetadataTypeMap} metadata metadata mapped by their keyField
     * @param {MetadataTypeMap} _ originalMetadata to be updated (contains additioanl fields)
     * @param {{created: number, updated: number}} createdUpdated counter representing successful creates/updates
     * @returns {Promise.<void>} -
     */
    static async postDeployTasks(metadata, _, createdUpdated) {
        if (Util.OPTIONS.refresh) {
            if (createdUpdated.updated) {
                // only run this if assets were updated. for created assets we do not expect
                await this.refresh(Object.keys(metadata));
            } else {
                Util.logger.warn(
                    'You set the --refresh flag but no updated assets found. Skipping refresh of triggeredSendDefinitions.'
                );
            }
        }
    }
    /**
     * helper for {@link Asset}. finds active emails that reference the updated block
     *
     * @private
     * @param {AssetMap[]} blocks block metadata
     * @param {AssetMap} _foundEmails map of found emails
     * @param {Set} _searchedKeys set of searched block keys
     * @returns {Promise.<AssetMap[]>} - map of assets keyed by their keyField
     */
    static async _findEmailsUsingBlock(blocks, _foundEmails = {}, _searchedKeys = new Set()) {
        const uri = '/asset/v1/content/assets/query';

        // Mark all current blocks as searched
        for (const block of blocks) {
            _searchedKeys.add(block.customerKey);
        }

        /** @type {AssetRequestParams} */
        const payload = {
            page: { page: 1, pageSize: 50 },
            sort: [{ property: 'id', direction: 'ASC' }],
            // @ts-ignore
            query: ['Key', 'Id', 'Name']
                .map((by) => ({
                    property: 'content',
                    simpleOperator: 'mustContain',
                    value: `ContentBlockBy${by}`,
                }))
                .reduce((acc, condition, index) => {
                    if (index === 0) {
                        return condition;
                    }
                    return { leftOperand: acc, logicalOperator: 'OR', rightOperand: condition };
                }, null),
        };

        const dependencyQuery = payload.query;
        let items = [];
        let moreResults;
        let lastPage = 0;
        let cursor = 0;

        try {
            do {
                payload.page.page = lastPage + 1;
                const response = await this.client.rest.post(uri, payload);
                // sometimes the api will return a payload without items
                // --> ensure we only add proper items-arrays here
                if (response?.items?.length) {
                    items = items.concat(response.items);
                }
                // check if any more records
                if (response?.message?.includes('all shards failed')) {
                    // When running certain filters, there is a limit of 10k on ElastiCache.
                    // Since we sort by ID, we can get the last ID then run new requests from there
                    const lastId = Number(items.at(-1)?.id);
                    if (!Number.isSafeInteger(lastId) || lastId <= cursor) {
                        throw new Error(
                            'Asset dependency query failed: all shards failed without a usable ID cursor.'
                        );
                    }
                    cursor = lastId;
                    payload.query = {
                        leftOperand: dependencyQuery,
                        logicalOperator: 'AND',
                        rightOperand: {
                            property: 'id',
                            simpleOperator: 'greaterThan',
                            value: cursor,
                        },
                    };
                    lastPage = 0;
                    moreResults = true;
                } else if (response.page * response.pageSize < response.count) {
                    moreResults = true;
                    lastPage = Number(response.page);
                } else {
                    moreResults = false;
                }
            } while (moreResults);
        } catch (ex) {
            Util.logger.error(`An error occurred while attempting to query assets. ${ex.message}`);
            throw ex;
        }

        // The API filter finds candidates only; verify exact literal arguments locally.
        const references = { key: new Set(), id: new Set(), name: new Set() };
        for (const block of blocks) {
            references.key.add(block.customerKey);
            if (block.id) {
                references.id.add(String(block.id));
            }
            const namedBlock = structuredClone(block);
            if (!namedBlock.r__folder_Path) {
                this.setFolderPath(namedBlock, true);
            }
            if (namedBlock.r__folder_Path && namedBlock.name) {
                references.name.add(
                    namedBlock.r__folder_Path.replaceAll('/', '\\') + '\\' + namedBlock.name
                );
            }
        }
        const verifiedItems = [];
        for (let item of items) {
            let contents = this._getReferenceContents(item);
            if (!contents.length) {
                item = await this.client.rest.get('/asset/v1/content/assets/' + item.id);
                contents = this._getReferenceContents(item);
            }
            if (contents.some((content) => this._hasLiteralBlockReference(content, references))) {
                verifiedItems.push(item);
            }
        }
        items = verifiedItems;

        const emailTypes = this.definition.extendedSubTypes.email;
        const foundEmails = items.filter((item) => emailTypes.includes(item.assetType.name));
        const foundBlocks = items.filter((item) => !emailTypes.includes(item.assetType.name));

        for (const email of foundEmails) {
            _foundEmails[email.customerKey] = email;
        }

        // Recurse with all unsearched blocks in one call
        const unsearchedBlocks = foundBlocks.filter(
            (block) => !_searchedKeys.has(block.customerKey)
        );
        if (unsearchedBlocks.length) {
            await this._findEmailsUsingBlock(unsearchedBlocks, _foundEmails, _searchedKeys);
        }

        // @ts-ignore
        return _foundEmails;
    }

    /**
     * helper for {@link Asset.postDeployTasks}. triggers a refresh of active triggerredSendDefinitions associated with the updated asset-email items. Gets executed if refresh option has been set.
     *
     * @private
     * @param {MetadataTypeMap} metadata metadata mapped by their keyField
     * @returns {Promise.<string[]>} Returns list of keys that were refreshed
     */
    static async _refreshTriggeredSend(metadata) {
        // get legacyData.legacyId from assets to compare to TSD's metadata.Email.ID to
        const legacyIdArr = Object.keys(metadata)
            .map((key) => metadata[key]?.legacyData?.legacyId)
            .filter(Boolean);

        if (!legacyIdArr.length) {
            Util.logger.warn(
                'No legacyId found in updated emails. Skipping refresh of triggeredSendDefinitions.'
            );
            return [];
        }
        // prep triggeredSendDefinition class
        TriggeredSend.properties = this.properties;
        TriggeredSend.buObject = this.buObject;
        TriggeredSend.client = this.client;
        // find refreshable TSDs; discovery errors must reach the refresh/deploy handler
        const tsdObj = (await TriggeredSend.findRefreshableItems(true))?.metadata;

        const tsdCountInitial = Object.keys(tsdObj).length;
        const emailCount = legacyIdArr.length;
        // filter TSDs by legacyId
        for (const key in tsdObj) {
            if (!legacyIdArr.includes(tsdObj[key].Email.ID)) {
                delete tsdObj[key];
            }
        }
        const tsdCountFiltered = Object.keys(tsdObj).length;
        Util.logger.info(
            `Found ${tsdCountFiltered} out of ${tsdCountInitial} total triggeredSendDefinitions for ${emailCount} deployed emails. Commencing validation...`
        );

        // get keys of TSDs to refresh
        const keyArr = await TriggeredSend.getKeysForValidTSDs(tsdObj);

        // Never pass an empty selection to a refresh-all-capable method.
        return keyArr.length ? await TriggeredSend.refresh(keyArr) : [];
    }

    /**
     * prepares an asset definition for deployment
     *
     * @param {AssetItem} metadata a single asset
     * @param {string} deployDir directory of deploy files
     * @returns {Promise.<AssetItem>} Promise
     */
    static async preDeployTasks(metadata, deployDir) {
        // additonalattributes fail where the value is "" so we need to remove them from deploy
        if (metadata?.data?.email?.attributes?.length > 0) {
            metadata.data.email.attributes = metadata.data.email.attributes.filter(
                (attr) => attr.value
            );
        }

        // folder
        this.setFolderId(metadata);

        if (!cache.getByKey(this.definition.type, metadata[this.definition.keyField])) {
            if (metadata.assetType.name === 'webpage') {
                // we are attempting to CREATE a cloudpage asset which needs to be prevented.
                throw new Error(
                    'CloudPage content cannot be created via mcdev. Please create it via the UI first, then you can update the content or key.'
                );
            }
            if (this.definition.extendedSubTypes.webstudio.includes(metadata.assetType.name)) {
                // if we do create those, we get the error "Asset <id> not found" because the internal endpoint internal/v2/cloudpages/sites won't find it.
                throw new Error(
                    'CloudPage assets cannot be created via mcdev. Please create it via the UI first, then you can update the content or key.'
                );
            }
        }

        // template-based emails
        if (
            metadata.assetType.name === 'templatebasedemail' &&
            metadata.views?.html?.template?.r__asset_key
        ) {
            // template
            metadata.views.html.template.id = cache.searchForField(
                'asset',
                metadata.views.html.template.r__asset_key,
                'customerKey',
                'id'
            );
            metadata.views.html.template.name = cache.searchForField(
                'asset',
                metadata.views.html.template.r__asset_key,
                'customerKey',
                'name'
            );
            metadata.views.html.template.assetType = {
                id: 4,
                name: 'template',
                displayName: 'Template',
            };

            metadata.views.html.template.data = {
                email: { options: { generateFrom: null } },
            };

            metadata.views.html.template.availableViews = [];
            metadata.views.html.template.modelVersion = 2;
            delete metadata.views.html.template.r__asset_key;
        }

        if (metadata.meta?.r__asset_key) {
            // cloudpages: 'landingpage', 'microsite', 'interactivecontent'
            // get asset-asset
            metadata.meta.thumbnailRefAssetId = cache.searchForField(
                'asset',
                metadata.meta.r__asset_key,
                'customerKey',
                'id'
            );
            delete metadata.meta.r__asset_key;
        }
        if (metadata.meta?.cloudPages?.c__published) {
            // TODO: removal should be done via asset.definition instead
            delete metadata.meta.cloudPages.c__published;
        }
        if (
            ['landingpage', 'microsite', 'interactivecontent'].includes(metadata.assetType.name) &&
            typeof metadata.content === 'object'
        ) {
            // cloudpages: 'landingpage', 'microsite', 'interactivecontent'
            metadata.content = JSON.stringify(metadata.content);
        }
        if (typeof metadata.data?.site?.content === 'object') {
            // coderesource: for all xx-coderesource types
            metadata.data.site.content = JSON.stringify(metadata.data.site.content);
        }

        // restore asset type id which is needed for deploy
        metadata.assetType.id = this.definition.typeMapping[metadata.assetType.name];

        // define asset's subtype
        const subType = this._getSubtype(metadata);

        // #0 format blocks in slots for deployment
        await this._preDeployTasksBocks(metadata);

        // #1 get text extracts back into the JSON
        await this._mergeCode(metadata, deployDir, subType);
        // Keep preview tokens through Mustache builds; restore only the final deployment source.
        this._restoreMobilePreview(metadata);

        // #2 get file from local disk and insert as base64
        await this._readExtendedFileFromFS(metadata, subType, deployDir);

        // only execute #3 if we are deploying / copying from one BU to another, not while using mcdev as a developer tool
        if (
            Util.OPTIONS.autoMidSuffix &&
            this.buObject.mid &&
            metadata.memberId != this.buObject.mid && // soft comparison to accomodate for string-version of mid
            !metadata[this.definition.keyField].endsWith(this.buObject.mid)
        ) {
            // #3 make sure customer key is unique by suffixing it with target MID (unless we are deploying to the same MID)
            // check if this suffixed with the source MID
            const suffix = '-' + this.buObject.mid;
            // for customer key max is 36 chars
            metadata[this.definition.keyField] =
                metadata[this.definition.keyField].slice(0, Math.max(0, 36 - suffix.length)) +
                suffix;
        }
        if (!Util.OPTIONS.matchName) {
            // #4 make sure the name is unique
            const assetCache = cache.getCache()[this.definition.type];
            const namesInFolder = Object.keys(assetCache)
                .filter((key) => assetCache[key].category.id === metadata.category.id)
                .map((key) => ({
                    type: this.#getMainSubtype(assetCache[key].assetType.name),
                    key: key,
                    name: assetCache[key].name,
                }));
            // if the name is already in the folder for a different key, add a number to the end
            metadata[this.definition.nameField] = this.findUniqueName(
                metadata[this.definition.keyField],
                metadata[this.definition.nameField],
                namesInFolder,
                this.#getMainSubtype(metadata.assetType.name)
            );
        }
        return metadata;
    }

    /**
     * find the subType matching the extendedSubType
     *
     * @param {string} extendedSubType webpage, htmlblock, etc
     * @returns {string} subType: block, email, other, etc
     */
    static #getMainSubtype(extendedSubType) {
        return Object.keys(this.definition.extendedSubTypes).find((subType) =>
            this.definition.extendedSubTypes[subType].includes(extendedSubType)
        );
    }

    /**
     * determines the subtype of the current asset
     *
     * @private
     * @param {AssetItem} metadata a single asset
     * @returns {string} subtype
     */
    static _getSubtype(metadata) {
        for (const sub in this.definition.extendedSubTypes) {
            if (this.definition.extendedSubTypes[sub].includes(metadata.assetType.name)) {
                return sub;
            }
        }
        return;
    }

    /**
     * helper for {@link MetadataType.buildDefinition}
     * handles extracted code if any are found for complex types
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string} targetDir Directory where built definitions will be saved
     * @param {AssetItem} metadata main JSON file that was read from file system
     * @param {TemplateMap} templateVariables variables to be replaced in the metadata
     * @param {string} templateName name of the template to be built
     * @returns {Promise.<string[][]>} list of extracted files with path-parts provided as an array
     */
    static buildDefinitionForNested(
        templateDir,
        targetDir,
        metadata,
        templateVariables,
        templateName
    ) {
        return this._buildForNested(
            templateDir,
            targetDir,
            metadata,
            templateVariables,
            templateName,
            'definition'
        );
    }

    /**
     * helper for {@link MetadataType.buildTemplate}
     * handles extracted code if any are found for complex types
     *
     * @example assets of type codesnippetblock will result in 1 json and 1 amp/html file. both files need to be run through templating
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string|string[]} targetDir (List of) Directory where built definitions will be saved
     * @param {AssetItem} metadata main JSON file that was read from file system
     * @param {TemplateMap} templateVariables variables to be replaced in the metadata
     * @param {string} templateName name of the template to be built
     * @returns {Promise.<string[][]>} list of extracted files with path-parts provided as an array
     */
    static buildTemplateForNested(
        templateDir,
        targetDir,
        metadata,
        templateVariables,
        templateName
    ) {
        return this._buildForNested(
            templateDir,
            targetDir,
            metadata,
            templateVariables,
            templateName,
            'template'
        );
    }

    /**
     * helper for {@link MetadataType.buildDefinition}
     * handles extracted code if any are found for complex types
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string|string[]} targetDir (List of) Directory where built definitions will be saved
     * @param {AssetItem} metadata main JSON file that was read from file system
     * @param {TemplateMap} templateVariables variables to be replaced in the metadata
     * @param {string} templateName name of the template to be built
     * @param {'definition'|'template'} mode defines what we use this helper for
     * @returns {Promise.<string[][]>} list of extracted files with path-parts provided as an array
     */
    static async _buildForNested(
        templateDir,
        targetDir,
        metadata,
        templateVariables,
        templateName,
        mode
    ) {
        // * because asset's _mergeCode() is overwriting 'metadata', clone it to ensure the main file is not modified by what we do in here
        metadata = structuredClone(metadata);

        // #1 text extracts
        // define asset's subtype
        const subType = this._getSubtype(metadata);
        // get HTML from filesystem
        const fileList = await this._mergeCode(metadata, templateDir, subType, templateName);
        // replace template variables with their values
        for (const extractedFile of fileList) {
            try {
                if (mode === 'definition') {
                    // replace template variables with their values
                    extractedFile.content = this.applyTemplateValues(
                        extractedFile.content,
                        templateVariables
                    );
                } else if (mode === 'template') {
                    // replace template values with corresponding variable names
                    extractedFile.content = this.applyTemplateNames(
                        extractedFile.content,
                        templateVariables
                    );
                }
            } catch {
                throw new Error(
                    `${this.definition.type}:: Error applying template variables on ${
                        metadata[this.definition.keyField]
                    }: ${extractedFile.fileName}.${extractedFile.fileExt}.`
                );
            }

            // apply templating to subfolders
            extractedFile.subFolder = extractedFile.subFolder
                .map((el) => (el === templateName ? metadata[this.definition.keyField] : el))
                .map((el) => this.applyTemplateValues(el, templateVariables));

            // apply templating to filenames of extracted code
            extractedFile.fileName = extractedFile.fileName
                .split('.')
                .map((el) => (el === templateName ? metadata[this.definition.keyField] : el))
                .join('.');
        }

        // #2 binary extracts
        if (metadata?.fileProperties?.extension) {
            // to handle uploaded files that bear the same name, SFMC engineers decided to add a number after the fileName
            // however, their solution was not following standards: fileName="header.png (4) " and then extension="png (4) "
            const fileExt = metadata.fileProperties.extension.split(' ', 1)[0];

            const filecontent = await File.readFilteredFilename(
                [templateDir, this.definition.type, subType],
                templateName,
                fileExt,
                'base64'
            );

            // keep old name if creating templates, otherwise use new name
            const fileName =
                mode === 'definition' ? metadata[this.definition.keyField] : templateName;

            fileList.push({
                subFolder: [this.definition.type, subType],
                fileName: fileName,
                fileExt: fileExt,
                content: filecontent,
                encoding: 'base64',
            });
        }
        const nestedFilePaths = [];

        // write to file (#1 + #2)
        const targetDirArr = Array.isArray(targetDir) ? targetDir : [targetDir];
        for (const targetDir of targetDirArr) {
            for (const extractedFile of fileList) {
                if (extractedFile.fileExt === 'ssjs') {
                    const ssjs = Util.getSsjs(extractedFile?.content);
                    if (ssjs !== null) {
                        extractedFile.content = ssjs;
                    }
                }
                await File.writeToFile(
                    [targetDir, ...extractedFile.subFolder],
                    extractedFile.fileName,
                    extractedFile.fileExt,
                    extractedFile.content,
                    extractedFile.encoding || null
                );
                nestedFilePaths.push([
                    File.normalizePath([targetDir, ...extractedFile.subFolder]),
                    extractedFile.fileName +
                        '.' +
                        this.definition.type +
                        '-meta.' +
                        extractedFile.fileExt,
                ]);
            }
        }
        return nestedFilePaths;
    }

    /**
     * generic script that retrieves the folder path from cache and updates the given metadata with it after retrieve
     *
     * @param {MetadataTypeItem} metadata a single script activity definition
     * @param {boolean} [hideWarning] when checking content blocks we do want to set the folder path but if we cant, lets not cludder the log with warnings about it
     */
    static setFolderPath(metadata, hideWarning = false) {
        try {
            // we get folders type "asset" from EID and MID to accomodate for shared assets. That however is an issue if we are retrieving a local asset with the same folder.
            const folderId = metadata.category.id;
            const folderMap = cache.getCache().folder;
            if (!folderMap) {
                throw new Error('No folders found in cache');
            }
            const potentialFolders = [];
            for (const folder of Object.values(folderMap)) {
                if (folder.ID === folderId) {
                    if (
                        (metadata.memberId && metadata.memberId === folder?.Client?.ID) ||
                        folder?.Client?.ID === this.buObject.mid
                    ) {
                        metadata.r__folder_Path = folder.Path;
                        delete metadata.category;
                        return;
                    } else {
                        potentialFolders.push(folder);
                    }
                }
            }
            if (potentialFolders.length >= 1) {
                metadata.r__folder_Path = potentialFolders[0].Path;
                delete metadata.category;
            } else {
                throw new Error(`No folders found with ID ${folderId}`);
            }
        } catch (ex) {
            if (!hideWarning) {
                Util.logger.warn(
                    ` - ${this.definition.type} '${metadata[this.definition.nameField]}' (${
                        metadata[this.definition.keyField]
                    }): Could not find folder (${ex.message})`
                );
            }
        }
    }

    /**
     * Asset-specific script that retrieves the folder ID from cache and updates the given metadata with it before deploy
     *
     * @param {MetadataTypeItem} metadata a single item
     */
    static setFolderId(metadata) {
        if (!metadata.r__folder_Path) {
            throw new Error(
                `Dependent folder could not be found because r__folder_Path is not set`
            );
        }
        metadata.category = {
            id: cache.getFolderId(metadata.r__folder_Path),
        };
        delete metadata.r__folder_Path;
    }

    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {Promise.<void>} fileList for templating (disregarded during deployment)
     */
    static async _preDeployTasksBocks(metadata) {
        switch (metadata.assetType.name) {
            case 'templatebasedemail': // email
            case 'htmlemail':
            case 'webpage': {
                // metadata.views.html.slots.<>.blocks.<>.content (optional)
                if (metadata?.views?.html?.slots) {
                    await this._preDeployTasksBocks_slots(metadata.views.html.slots);
                }
                break;
            }
            case 'template': {
                // metadata.slots.<>.blocks.<>.content (optional)
                if (metadata?.slots) {
                    await this._preDeployTasksBocks_slots(metadata.slots);
                }

                break;
            }
        }
    }

    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {object} metadataSlots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @returns {Promise.<void>} -
     */
    static async _preDeployTasksBocks_slots(metadataSlots) {
        for (const slot in metadataSlots) {
            if (!Object.prototype.hasOwnProperty.call(metadataSlots, slot)) {
                continue;
            }

            const slotObj = metadataSlots[slot];
            // found slot
            if (slotObj.blocks) {
                for (const block in slotObj.blocks) {
                    if (!Object.prototype.hasOwnProperty.call(slotObj.blocks, block)) {
                        continue;
                    }

                    const asset = slotObj.blocks[block];
                    if (asset.r__asset_key) {
                        // by only running the following if r__asset_key was set, we simply skip anything that wasnt resolved during retrieve
                        asset.customerKey = asset.r__asset_key;
                        asset.id = cache.searchForField(
                            'asset',
                            asset.r__asset_key,
                            'customerKey',
                            'id'
                        );
                        asset.objectID = cache.searchForField(
                            'asset',
                            asset.r__asset_key,
                            'customerKey',
                            'objectID'
                        );
                        delete asset.r__asset_key;
                        asset.thumbnail = {
                            thumbnailUrl: '/v1/assets/' + asset.id + '/thumbnail',
                        };
                    }
                    if (asset.r__folder_Path) {
                        // if we convert this into a folder path then renamed folders might end up blocking deployments, therefore, we instead omit this detail from now on
                        delete asset.r__folder_Path;
                    }
                    await this._preDeployTasksBocks(asset);
                }
            }
        }
    }

    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {AssetItem} metadata a single asset definition
     * @param {string} deployDir directory of deploy files
     * @param {string} subType asset-subtype name; full list in AssetSubType
     * @param {string} [templateName] name of the template used to built defintion (prior applying templating)
     * @param {boolean} [fileListOnly] does not read file contents nor update metadata if true
     * @returns {Promise.<CodeExtract[]>} fileList for templating (disregarded during deployment)
     */
    static async _mergeCode(metadata, deployDir, subType, templateName, fileListOnly = false) {
        const subtypeExtension = `.${this.definition.type}-${subType}-meta`;
        const fileList = [];
        let subDirArr;
        let readDirArr;
        // unfortunately, asset's key can contain spaces at beginning/end which can break the file system when folders are created with it
        const customerKey = metadata.customerKey.trim();
        const templateFileName = templateName || customerKey;
        switch (metadata.assetType.name) {
            case 'jsonmessage': {
                subDirArr = [this.definition.type, subType, templateFileName.trim()];
                readDirArr = [deployDir, ...subDirArr];
                for (const { field, companion, data } of this._getMobileCodeFields(metadata)) {
                    const fileName = `${field.replaceAll(':', '_')}${subtypeExtension}`;
                    const path = File.normalizePath([
                        ...readDirArr,
                        File.filterIllegalFilenames(`${fileName}.amp`),
                    ]);
                    if (!(await File.pathExists(path))) {
                        if (!fileListOnly) {
                            // Missing source is not an explicitly empty sidecar.
                            delete data[field];
                            delete data[companion];
                        }
                        continue;
                    }

                    if (!fileListOnly) {
                        data[field] = await File.readFilteredFilename(readDirArr, fileName, 'amp');
                        // The sidecar is authoritative for both duplicate source fields.
                        data[companion] = data[field];
                    }
                    fileList.push({
                        subFolder: subDirArr,
                        fileName,
                        fileExt: 'amp',
                        content: data[field],
                    });
                }
                break;
            }
            case 'templatebasedemail': // email
            case 'htmlemail': {
                // email
                // this complex type always creates its own subdir per asset
                subDirArr = [this.definition.type, subType];
                readDirArr = [deployDir, ...subDirArr, templateFileName];

                // metadata.views.html.content (mandatory)
                // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                const fileName = 'views.html.content' + subtypeExtension;
                if (
                    (await File.pathExists(
                        File.normalizePath([...readDirArr, `${fileName}.html`])
                    )) &&
                    metadata.views.html
                ) {
                    if (!fileListOnly) {
                        metadata.views.html.content = await File.readFilteredFilename(
                            readDirArr,
                            fileName,
                            'html'
                        );
                    }

                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: [...subDirArr, templateFileName],
                            fileName: fileName,
                            fileExt: 'html',
                            content: metadata.views.html.content,
                        });
                    }
                }
                // metadata.views.html.content (optional)
                // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                const fileNamePreheader = 'views.preheader.content' + subtypeExtension;
                if (
                    (await File.pathExists(
                        File.normalizePath([...readDirArr, `${fileNamePreheader}.amp`])
                    )) &&
                    metadata.views.preheader
                ) {
                    if (!fileListOnly) {
                        metadata.views.preheader.content = await File.readFilteredFilename(
                            readDirArr,
                            fileNamePreheader,
                            'amp'
                        );
                    }

                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: [...subDirArr, templateFileName],
                            fileName: fileNamePreheader,
                            fileExt: 'amp',
                            content: metadata.views.preheader.content,
                        });
                    }
                }

                // metadata.views.text.content (optional)
                // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                const fileNameText = 'views.text.content' + subtypeExtension;
                if (
                    (await File.pathExists(
                        File.normalizePath([...readDirArr, `${fileNameText}.amp`])
                    )) &&
                    metadata.views.text
                ) {
                    if (!fileListOnly) {
                        metadata.views.text.content = await File.readFilteredFilename(
                            readDirArr,
                            fileNameText,
                            'amp'
                        );
                    }

                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: [...subDirArr, templateFileName],
                            fileName: fileNameText,
                            fileExt: 'amp',
                            content: metadata.views.text.content,
                        });
                    }
                } else if (metadata.views.text) {
                    // ensure the text version gets generated from html
                    metadata.views.text.data = {
                        email: {
                            options: {
                                generateFrom: 'html',
                            },
                        },
                    };
                    metadata.views.text.generateFrom = 'html';
                }

                // metadata.views.html.slots.<>.blocks.<>.content (optional)
                if (metadata?.views?.html?.slots) {
                    await this._mergeCode_slots(
                        'views.html.slots',
                        metadata.views.html.slots,
                        readDirArr,
                        subtypeExtension,
                        subDirArr,
                        fileList,
                        customerKey,
                        templateName,
                        fileListOnly
                    );
                }
                break;
            }
            case 'template': {
                // template-template
                // this complex type always creates its own subdir per asset
                subDirArr = [this.definition.type, subType];
                readDirArr = [deployDir, ...subDirArr, templateFileName];
                const fileName = 'content' + subtypeExtension;

                const fileExtArr = ['html'];
                for (const ext of fileExtArr) {
                    if (
                        await File.pathExists(
                            File.normalizePath([...readDirArr, `${fileName}.${ext}`])
                        )
                    ) {
                        // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                        if (!fileListOnly) {
                            metadata.content = await File.readFilteredFilename(
                                readDirArr,
                                fileName,
                                ext
                            );
                        }
                        if (templateName) {
                            // to use this method in templating, store a copy of the info in fileList
                            fileList.push({
                                subFolder: [...subDirArr, templateFileName],
                                fileName: fileName,
                                fileExt: ext,
                                content: metadata.content,
                            });
                        }
                        // break loop when found
                        break;
                    }
                }

                // metadata.slots.<>.blocks.<>.content (optional)
                if (metadata?.slots) {
                    await this._mergeCode_slots(
                        'slots',
                        metadata.slots,
                        readDirArr,
                        subtypeExtension,
                        subDirArr,
                        fileList,
                        customerKey,
                        templateName,
                        fileListOnly
                    );
                }

                break;
            }
            case 'textonlyemail': {
                // email
                // metadata.views.text.content
                subDirArr = [this.definition.type, subType];
                readDirArr = [deployDir, ...subDirArr];
                if (
                    await File.pathExists(
                        File.normalizePath([
                            ...readDirArr,
                            `${templateFileName}${subtypeExtension}.amp`,
                        ])
                    )
                ) {
                    // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                    if (!fileListOnly) {
                        metadata.views.text.content = await File.readFilteredFilename(
                            readDirArr,
                            templateFileName + subtypeExtension,
                            'amp'
                        );
                    }
                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: subDirArr,
                            fileName: templateFileName + subtypeExtension,
                            fileExt: 'amp',
                            content: metadata.views.text.content,
                        });
                    }
                }
                break;
            }
            case 'webpage': {
                // asset
                // this complex type always creates its own subdir per asset
                subDirArr = [this.definition.type, subType];
                readDirArr = [deployDir, ...subDirArr, templateFileName];

                // metadata.views.html.slots.<>.blocks.<>.content (optional)
                if (metadata?.views?.html?.slots) {
                    await this._mergeCode_slots(
                        'views.html.slots',
                        metadata.views.html.slots,
                        readDirArr,
                        subtypeExtension,
                        subDirArr,
                        fileList,
                        customerKey,
                        templateName,
                        fileListOnly
                    );
                }

                // Webpages with content under views.html.
                // metadata.views.html.content (mandatory)
                if (
                    (await File.pathExists(
                        File.normalizePath([
                            ...readDirArr,
                            `views.html.content${subtypeExtension}.html`,
                        ])
                    )) && // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                    metadata.views?.html
                ) {
                    if (!fileListOnly) {
                        metadata.views.html.content = await File.readFilteredFilename(
                            readDirArr,
                            'views.html.content' + subtypeExtension,
                            'html'
                        );
                    }
                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: [...subDirArr, templateFileName],
                            fileName: 'views.html.content' + subtypeExtension,
                            fileExt: 'html',
                            content: metadata.views.html.content,
                        });
                    }
                }

                // Webpages with top-level content; the layout can vary by BU.
                // metadata.content
                if (
                    await File.pathExists(
                        File.normalizePath([...readDirArr, `content${subtypeExtension}.html`])
                    )
                ) {
                    // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                    if (!fileListOnly) {
                        metadata.content = await File.readFilteredFilename(
                            readDirArr,
                            'content' + subtypeExtension,
                            'html'
                        );
                    }
                    if (templateName) {
                        // to use this method in templating, store a copy of the info in fileList
                        fileList.push({
                            subFolder: [...subDirArr, templateFileName],
                            fileName: 'content' + subtypeExtension,
                            fileExt: 'html',
                            content: metadata.content,
                        });
                    }
                }

                break;
            }
            case 'jscoderesource': // coderesource
            case 'csscoderesource': // coderesource
            case 'jsoncoderesource': // coderesource
            case 'rsscoderesource': // coderesource
            case 'textcoderesource': // coderesource
            case 'xmlcoderesource': // coderesource
            case 'buttonblock': // block - Button Block
            case 'freeformblock': // block
            case 'htmlblock': // block
            case 'icemailformblock': // block - Interactive Content Email Form
            case 'imageblock': // block - Image Block
            case 'textblock': // block
            case 'smartcaptureblock': // other
            case 'codesnippetblock': {
                // other
                // metadata.content
                subDirArr = [this.definition.type, subType];
                readDirArr = [deployDir, ...subDirArr];
                const fileExtArr = [
                    'html',
                    'ssjs',
                    'amp',
                    'js',
                    'css',
                    'rss',
                    'txt',
                    'xml',
                    'jsonc',
                ];
                for (const ext of fileExtArr) {
                    if (
                        await File.pathExists(
                            File.normalizePath([
                                ...readDirArr,
                                `${templateFileName}${subtypeExtension}.${ext}`,
                            ])
                        )
                    ) {
                        // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                        if (!fileListOnly) {
                            metadata.content = await File.readFilteredFilename(
                                readDirArr,
                                templateFileName + subtypeExtension,
                                ext
                            );
                            if (ext === 'ssjs') {
                                metadata.content = `<script runat="server">\n${metadata.content.trim()}\n</script>`;
                            }
                        }
                        if (templateName) {
                            // to use this method in templating, store a copy of the info in fileList
                            fileList.push({
                                subFolder: subDirArr,
                                fileName: templateFileName + subtypeExtension,
                                fileExt: ext,
                                content: metadata.content,
                            });
                        }
                        // break loop when found
                        break;
                    }
                }
                break;
            }
        }
        return fileList;
    }

    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {string} prefix usually the customerkey
     * @param {object} metadataSlots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @param {string[]} readDirArr directory of deploy files
     * @param {string} subtypeExtension asset-subtype name ending on -meta
     * @param {string[]} subDirArr directory of files w/o leading deploy dir
     * @param {object[]} fileList directory of files w/o leading deploy dir
     * @param {string} customerKey external key of template (could have been changed if used during templating)
     * @param {string} [templateName] name of the template used to built defintion (prior applying templating)
     * @param {boolean} [fileListOnly] does not read file contents nor update metadata if true
     * @returns {Promise.<void>} -
     */
    static async _mergeCode_slots(
        prefix,
        metadataSlots,
        readDirArr,
        subtypeExtension,
        subDirArr,
        fileList,
        customerKey,
        templateName,
        fileListOnly = false
    ) {
        const templateFileName = templateName || customerKey;

        for (const slot in metadataSlots) {
            if (!Object.prototype.hasOwnProperty.call(metadataSlots, slot)) {
                continue;
            }

            const slotObj = metadataSlots[slot];
            // found slot
            if (slotObj.blocks) {
                for (const block in slotObj.blocks) {
                    if (!Object.prototype.hasOwnProperty.call(slotObj.blocks, block)) {
                        continue;
                    }

                    const asset = slotObj.blocks[block];
                    const fileName = `${prefix}.[${slot}-${block}]${subtypeExtension}`;
                    if (
                        await File.pathExists(
                            File.normalizePath([...readDirArr, 'blocks', `${fileName}.html`])
                        )
                    ) {
                        // the main content can be empty (=not set up yet) hence check if we did extract sth or else readFile() will print error msgs
                        // if an extracted block was found, save it back into JSON
                        if (!fileListOnly) {
                            asset.content = await File.readFilteredFilename(
                                [...readDirArr, 'blocks'],
                                fileName,
                                'html'
                            );
                        }
                        if (templateName) {
                            // to use this method in templating, store a copy of the info in fileList
                            fileList.push({
                                subFolder: [...subDirArr, templateFileName, 'blocks'],
                                fileName: fileName,
                                fileExt: 'html',
                                content: asset.content,
                            });
                        }
                    }
                    if (asset.slots) {
                        // * recursion: each block can have slots of its own
                        await this._mergeCode_slots(
                            `${prefix}.[${slot}-${block}]`,
                            asset.slots,
                            readDirArr,
                            subtypeExtension,
                            subDirArr,
                            fileList,
                            customerKey,
                            templateName,
                            fileListOnly
                        );
                    } else if (asset?.views?.html?.slots) {
                        // * recursion: each block can have slots of its own
                        await this._mergeCode_slots(
                            `${prefix}.[${slot}-${block}]`,
                            asset.views.html.slots,
                            readDirArr,
                            subtypeExtension,
                            subDirArr,
                            fileList,
                            customerKey,
                            templateName,
                            fileListOnly
                        );
                    }
                }
            }
        }
    }

    /**
     * helper for {@link Asset.postRetrieveTasks} that finds code content in JSON and extracts it
     * to allow saving that separately and formatted
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {{channel: 'push' | 'sms' | 'inApp', field: 'display:title' | 'display:message', companion: 'display:title:display' | 'display:message:display', data: object}[]} editable mobile fields
     */
    static _getMobileCodeFields(metadata) {
        /** @type {{channel: 'push' | 'sms' | 'inApp', field: 'display:title' | 'display:message', companion: 'display:title:display' | 'display:message:display', data: object}[]} */
        const fields = [];
        // Only real message source is editable; views.<channel>.content is generated preview HTML.
        // Keep the allowlist narrow: push/inApp title/message and SMS message, not UI options.
        const channels = /** @type {const} */ (['push', 'sms', 'inApp']);
        if (
            channels.filter((channel) => metadata.views?.[channel]?.meta?.options?.customBlockData)
                .length > 1
        ) {
            throw new TypeError('Cannot process mobile source with multiple supported channels');
        }
        for (const channel of channels) {
            const data = metadata.views?.[channel]?.meta?.options?.customBlockData;
            if (data) {
                for (const field of channel === 'sms'
                    ? /** @type {const} */ (['display:message'])
                    : /** @type {const} */ (['display:title', 'display:message'])) {
                    fields.push({ channel, field, companion: `${field}:display`, data });
                }
            }
        }
        return fields;
    }

    /**
     * Escape literal mobile source for an existing HTML text slot, without rendering it.
     *
     * @param {string} value source text
     * @returns {string} escaped text
     */
    static _escapeMobilePreview(value) {
        return value
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#39;');
    }

    /**
     * Escape a URL for the generated unquoted CSS url slot, including HTML style boundaries.
     *
     * @param {string} value source URL
     * @returns {string} escaped CSS URL
     */
    static _escapeMobilePreviewUrl(value) {
        return value.replaceAll(
            /[\s()"'\\<>]/g,
            (char) => `\\${char.codePointAt(0).toString(16)} `
        );
    }

    /**
     * Tokenize only known, source-equal mobile preview text slots before extracting source.
     *
     * @param {AssetItem} metadata asset with inline source
     * @returns {void} -
     */
    static _tokenizeMobilePreview(metadata) {
        for (const channel of /** @type {const} */ (['push', 'sms', 'inApp'])) {
            const view = metadata.views?.[channel];
            const data = view?.meta?.options?.customBlockData;
            if (typeof view?.content !== 'string' || !data) {
                continue;
            }
            const replaceSlot = (slot, field, context) => {
                const value = data[field];
                if (typeof value !== 'string' || !value) {
                    return slot;
                }
                const escaped =
                    context === 'url'
                        ? this._escapeMobilePreviewUrl(value)
                        : this._escapeMobilePreview(value);
                // Field identity keeps equal title/message source independently editable.
                return context
                    ? this._replaceMobilePreviewPadding(slot, escaped, `[[[${field}]]]`)
                    : slot === escaped
                      ? `[[[${field}]]]`
                      : slot;
            };
            view.content = this._replaceMobilePreviewSlots(view.content, channel, replaceSlot);
        }
    }

    /**
     * Replace an exact source value with whitespace allowed only outside that value.
     *
     * @param {string} slot complete preview slot
     * @param {string} source escaped source or field token
     * @param {string} replacement updated slot value
     * @returns {string} slot with external padding preserved
     */
    static _replaceMobilePreviewPadding(slot, source, replacement) {
        const start = slot.indexOf(source);
        if (start === -1) {
            return slot;
        }
        const before = slot.slice(0, start);
        const after = slot.slice(start + source.length);
        return /^\s*$/.test(before) && /^\s*$/.test(after) ? before + replacement + after : slot;
    }

    /**
     * Replace text only in recognized mobile preview slots, preserving wrapper bytes.
     *
     * @param {string} content preview HTML
     * @param {'push' | 'sms' | 'inApp'} channel mobile view
     * @param {(text: string, field: 'display:title' | 'display:subtitle' | 'display:message' | 'button1:title' | 'button2:title' | 'display:media:url', context?: 'url' | 'padded') => string} replaceSlot slot replacement
     * @returns {string} updated HTML
     */
    static _replaceMobilePreviewSlots(content, channel, replaceSlot) {
        // Consume comments as opaque matches so apparent slots inside them remain untouched.
        if (channel === 'inApp') {
            // One pass over original wrappers: inserted source is never visited as another slot.
            return content.replaceAll(
                /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)|(<header\b(?:[^>"']|"[^"]*"|'[^']*')*>\s*<h1\b[^>]*>)([^<]*)(<\/h1\s*>\s*<\/header\s*>)|(<(?:p|button)\b(?:[^>"']|"[^"]*"|'[^']*')*>)([^<]*)(<\/(?:p|button)\s*>)|<(?:[^>"']|"[^"]*"|'[^']*')*>/gi,
                (
                    match,
                    styleOpen,
                    css,
                    styleClose,
                    header,
                    title,
                    headerClose,
                    open,
                    text,
                    close
                ) => {
                    if (styleOpen) {
                        return (
                            styleOpen +
                            css.replaceAll(
                                /((?:^|[{}])(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)*)(\.jmb-image\s*\{(?:[^{}/]|\/(?!\*)|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)*\})|(\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)/g,
                                (rule, prefix, block, comment) =>
                                    comment
                                        ? rule
                                        : prefix +
                                          block.replaceAll(
                                              /\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|([{;](?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)*background(?:-image)?\s*:\s*url\()([^()]*)(\))/g,
                                              (url, before, value, after) =>
                                                  before
                                                      ? before +
                                                        replaceSlot(
                                                            value,
                                                            'display:media:url',
                                                            'url'
                                                        ) +
                                                        after
                                                      : url
                                          )
                            ) +
                            styleClose
                        );
                    }
                    const attributes = [
                        ...(header || open || '').matchAll(/\s([\w:-]+)\s*=\s*(["'])(.*?)\2/gs),
                    ];
                    const classes =
                        attributes
                            .find((attribute) => attribute[1].toLowerCase() === 'class')?.[3]
                            .split(/\s+/) || [];
                    if (header) {
                        return classes.includes('jmb-header')
                            ? header + replaceSlot(title, 'display:title') + headerClose
                            : match;
                    }
                    if (!open) {
                        return match;
                    }
                    if (/^<p\b/i.test(open) && classes.includes('jmb-message')) {
                        return open + replaceSlot(text, 'display:message') + close;
                    }
                    const buttons = classes.filter((name) =>
                        ['jmb-button-1', 'jmb-button-2'].includes(name)
                    );
                    if (!/^<button\b/i.test(open) || buttons.length !== 1) {
                        return match;
                    }
                    const field = /** @type {'button1:title' | 'button2:title'} */ (
                        `button${buttons[0].at(-1)}:title`
                    );
                    return (
                        open.replaceAll(
                            /(\s([\w:-]+)\s*=\s*)(["'])(.*?)\3/gs,
                            (attribute, before, name, quote, value) =>
                                name.toLowerCase() === 'title'
                                    ? before + quote + replaceSlot(value, field) + quote
                                    : attribute
                        ) +
                        replaceSlot(text, field, 'padded') +
                        close
                    );
                }
            );
        }
        if (channel === 'push') {
            // Match text-only divs with an exact class-list member, retaining every wrapper byte.
            return content.replaceAll(
                /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|(<div\b(?:[^>"']|"[^"]*"|'[^']*')*?\sclass\s*=\s*(["'])([^"']*)\2(?:[^>"']|"[^"]*"|'[^']*')*>)([^<]*)(<\/div\s*>)|<(?:[^>"']|"[^"]*"|'[^']*')*>/gi,
                (match, open, quote, classes, text, close) => {
                    if (!open) {
                        return match;
                    }
                    const fields = classes
                        .split(/\s+/)
                        .filter((name) => ['title', 'subtitle', 'message'].includes(name));
                    return fields.length === 1
                        ? open +
                              replaceSlot(
                                  text,
                                  /** @type {'display:title' | 'display:subtitle' | 'display:message'} */ (
                                      `display:${fields[0]}`
                                  )
                              ) +
                              close
                        : match;
                }
            );
        }
        // SMS embeds its message in a span inside the generated text-bubble div.
        return content.replaceAll(
            /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|(<div\b(?:[^>"']|"[^"]*"|'[^']*')*?\sclass\s*=\s*(["'])([^"']*)\2(?:[^>"']|"[^"]*"|'[^']*')*>\s*<span\b(?:[^>"']|"[^"]*"|'[^']*')*>)([^<]*)(<\/span\s*>\s*<\/div\s*>)|<(?:[^>"']|"[^"]*"|'[^']*')*>/gi,
            (match, open, quote, classes, text, close) =>
                open && classes.split(/\s+/).includes('text-bubble')
                    ? open + replaceSlot(text, 'display:message') + close
                    : match
        );
    }

    /**
     * Restore mapped preview slots after final source merging, never during Mustache builds.
     *
     * @param {AssetItem} metadata asset with merged source
     * @returns {void} -
     */
    static _restoreMobilePreview(metadata) {
        if (metadata.assetType.name !== 'jsonmessage') {
            return;
        }
        for (const channel of /** @type {const} */ (['push', 'sms', 'inApp'])) {
            const view = metadata.views?.[channel];
            const data = view?.meta?.options?.customBlockData;
            if (typeof view?.content !== 'string' || !data) {
                continue;
            }
            // One slot pass cannot rescan placeholder-like source inserted by another slot.
            view.content = this._replaceMobilePreviewSlots(
                view.content,
                channel,
                (text, field, context) => {
                    const token = `[[[${field}]]]`;
                    if (
                        context
                            ? this._replaceMobilePreviewPadding(text, token, '') === text
                            : text !== token
                    ) {
                        return text;
                    }
                    let value = data[field];
                    if (typeof value !== 'string') {
                        // Only extracted title/message source can be absent after merging.
                        if (
                            this._getMobileCodeFields(metadata).every(
                                (source) => !(source.channel === channel && source.field === field)
                            )
                        ) {
                            throw new TypeError(
                                `Missing mobile preview source: ${channel}.${field}`
                            );
                        }
                        value = '';
                    }
                    const escaped =
                        context === 'url'
                            ? this._escapeMobilePreviewUrl(value)
                            : this._escapeMobilePreview(value);
                    return context
                        ? this._replaceMobilePreviewPadding(text, token, escaped)
                        : escaped;
                }
            );
        }
    }

    /**
     * Extract editable source into sidecars.
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {CodeExtractItem} extracted source and JSON
     */
    static _extractCode(metadata) {
        const codeArr = [];
        let subType;
        // unfortunately, asset's key can contain spaces at beginning/end which can break the file system when folders are created with it
        const customerKey = metadata.customerKey.trim();
        switch (metadata.assetType.name) {
            case 'jsonmessage': {
                const fields = this._getMobileCodeFields(metadata);
                this._tokenizeMobilePreview(metadata);
                for (const { field, companion, data } of fields) {
                    // Empty and plain strings are source too, matching the same editable file layout.
                    if (typeof data[field] !== 'string') {
                        continue;
                    }
                    codeArr.push({
                        subFolder: null,
                        fileName: `${field.replaceAll(':', '_')}`,
                        fileExt: 'amp',
                        content: data[field],
                    });
                    // Keep a single editable source; deployment normalizes the duplicate field.
                    delete data[companion];
                    delete data[field];
                }
                return {
                    json: metadata,
                    codeArr,
                    subFolder: codeArr.length ? [customerKey] : null,
                };
            }
            case 'templatebasedemail': // email-templatebasedemail
            case 'htmlemail': {
                // email-htmlemail
                // metadata.views.html.content (mandatory)
                if (metadata.views?.html?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'views.html.content',
                        fileExt: 'html',
                        content: metadata.views.html.content,
                    });
                    delete metadata.views.html.content;
                }
                // metadata.views.preheader.content (optional)
                if (metadata.views?.preheader?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'views.preheader.content',
                        fileExt: 'amp',
                        content: metadata.views.preheader.content,
                    });
                    delete metadata.views.preheader.content;
                }

                // metadata.views.text.content (optional)
                if (metadata.views?.text?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'views.text.content',
                        fileExt: 'amp',
                        content: metadata.views.text.content,
                    });
                    delete metadata.views.text.content;
                }

                // metadata.views.html.slots.<>.blocks.<>.content (optional)
                if (metadata.views?.html?.slots) {
                    this._extractCode_slots('views.html.slots', metadata.views.html.slots, codeArr);
                }

                return {
                    json: metadata,
                    codeArr: codeArr,
                    subFolder: [customerKey],
                };
            }
            case 'template': {
                // template-template
                // metadata.content
                const fileExt = 'html';
                if (metadata?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'content',
                        fileExt: fileExt,
                        content: metadata.content,
                    });
                    delete metadata.content;
                }
                // metadata.slots.<>.blocks.<>.content (optional)
                if (metadata.slots) {
                    this._extractCode_slots('slots', metadata.slots, codeArr);
                }

                return {
                    json: metadata,
                    codeArr: codeArr,
                    subFolder: [customerKey],
                };
            }
            case 'textonlyemail': {
                // email-textonlyemail
                // metadata.views.text.content
                if (metadata.views?.text?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: customerKey,
                        fileExt: 'amp',
                        content: metadata.views.text.content,
                    });
                    delete metadata.views.text.content;
                }
                return { json: metadata, codeArr: codeArr, subFolder: null };
            }
            case 'webpage': {
                // asset-webpage
                // metadata.views.html.content
                if (metadata.views?.html?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'views.html.content',
                        fileExt: 'html',
                        content: metadata.views.html.content,
                    });
                    delete metadata.views.html.content;
                }

                // Webpages with content under views.html.
                // metadata.views.html.slots.<>.blocks.<>.content (optional)
                if (metadata.views?.html?.slots) {
                    this._extractCode_slots('views.html.slots', metadata.views.html.slots, codeArr);
                }

                // Webpages with top-level content; the layout can vary by BU.
                // metadata.content
                if (metadata?.content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: 'content',
                        fileExt: 'html',
                        content: metadata.content,
                    });
                    delete metadata.content;
                }
                return {
                    json: metadata,
                    codeArr: codeArr,
                    subFolder: [customerKey],
                };
            }
            case 'jscoderesource': // coderesource
            case 'csscoderesource': // coderesource
            case 'jsoncoderesource': // coderesource
            case 'rsscoderesource': // coderesource
            case 'textcoderesource': // coderesource
            case 'xmlcoderesource': {
                // metadata.content
                const content = metadata?.content;
                const fileExt = metadata.assetType.name
                    .replace('coderesource', '')
                    .replace('text', 'txt')
                    .replace('json', 'jsonc');

                if (content?.length) {
                    codeArr.push({
                        subFolder: null,
                        fileName: customerKey,
                        fileExt: fileExt,
                        content: content,
                    });
                    delete metadata.content;
                }
                return { json: metadata, codeArr: codeArr, subFolder: null };
            }
            case 'buttonblock': // block-buttonblock
            case 'freeformblock': // block-freeformblock
            case 'htmlblock': // block-htmlblock
            case 'icemailformblock': // block-icemailformblock - Interactive Content Email Form
            case 'imageblock': // block-imageblock - Image Block
            case 'textblock': // block-textblock
            case 'smartcaptureblock': // other-smartcaptureblock
            case 'codesnippetblock': {
                // other-codesnippetblock
                // metadata.content
                let fileExt;
                let content = metadata?.content;
                const ssjs = Util.getSsjs(metadata?.content);

                if (ssjs !== null) {
                    fileExt = 'ssjs';
                    content = ssjs;
                } else if (
                    metadata.assetType.name === 'codesnippetblock' && // extracted code snippets should end on the right extension
                    content?.includes('%%[')
                ) {
                    fileExt = 'amp';
                } else {
                    fileExt = 'html';
                }
                if (content?.length || fileExt === 'ssjs') {
                    // an empty SSJS block is still saved as .ssjs file
                    codeArr.push({
                        subFolder: null,
                        fileName: customerKey,
                        fileExt: fileExt,
                        content: content,
                    });
                    delete metadata.content;
                }
                return { json: metadata, codeArr: codeArr, subFolder: null };
            }
            default: {
                subType = this._getSubtype(metadata);
                if (!this.definition.binarySubtypes.includes(subType)) {
                    Util.logger.debug(
                        'not processed metadata.assetType.name: ' + metadata.assetType.name
                    );
                }
                return { json: metadata, codeArr: codeArr, subFolder: null };
            }
        }
    }

    /**
     * helper for {@link Asset.postRetrieveTasks} via {@link Asset._extractCode}
     *
     * @param {string} prefix usually the customerkey
     * @param {object} metadataSlots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @param {object[]} codeArr to be extended array for extracted code
     * @returns {void}
     */
    static _extractCode_slots(prefix, metadataSlots, codeArr) {
        for (const slot in metadataSlots) {
            if (!Object.prototype.hasOwnProperty.call(metadataSlots, slot)) {
                continue;
            }

            const slotObj = metadataSlots[slot];
            // found slot
            for (const block in slotObj.blocks) {
                if (!Object.prototype.hasOwnProperty.call(slotObj.blocks, block)) {
                    continue;
                }

                const asset = slotObj.blocks[block];
                if (asset.content) {
                    // found content block
                    const code = asset.content;
                    codeArr.push({
                        subFolder: ['blocks'],
                        fileName: `${prefix}.[${slot}-${block}]`,
                        fileExt: 'html',
                        content: code,
                    });
                    delete asset.content;
                }
                // clean up fields from the other content block
                if (asset.id) {
                    try {
                        asset.r__asset_key = cache.searchForField(
                            'asset',
                            asset.id,
                            'id',
                            'customerKey'
                        );
                        // only delete this if we found the asset in cache, otherwise ignore
                        delete asset.id;
                        delete asset.objectID;
                        delete asset.customerKey;
                        delete asset.thumbnail;
                    } catch {
                        Util.logger.debug(
                            ` - asset id:${asset.id} / key:${asset.customerKey} / name:${asset.name} not found in cache`
                        );
                    }
                }
                if (asset.category?.id) {
                    // if we convert this into a folder path then renamed folders might end up blocking deployments, therefore, we instead omit this detail from now on
                    delete asset.category;
                }

                if (asset.slots) {
                    // * recursion: each block can have slots of its own
                    this._extractCode_slots(`${prefix}.[${slot}-${block}]`, asset.slots, codeArr);
                }
            }
        }
    }

    /**
     * Returns file contents mapped to their fileName without '.json' ending
     *
     * @param {string} dir directory with json files, e.g. /retrieve/cred/bu/asset, /deploy/cred/bu/asset, /template/asset
     * @param {boolean} [_] unused parameter
     * @param {string[]} [selectedSubType] asset, email, ...
     * @returns {Promise.<MetadataTypeMap>} fileName => fileContent map
     */
    static async getJsonFromFS(dir, _, selectedSubType) {
        const fileName2FileContent = {};
        try {
            for (const subtype of this.definition.subTypes) {
                if (
                    selectedSubType &&
                    !selectedSubType.includes('asset-' + subtype) &&
                    !selectedSubType.includes('asset')
                ) {
                    continue;
                }
                const currentdir = File.normalizePath([dir, subtype]);
                await this._getJsonFromFS(currentdir, subtype, fileName2FileContent);
            }
        } catch (ex) {
            // this will catch issues with readdir
            Util.metadataLogger('debug', this.definition.type, 'getJsonFromFS', ex);
            throw ex;
        }
        return fileName2FileContent;
    }

    /**
     * helper for {@link Asset.getJsonFromFS} that reads the file system for metadata files
     *
     * @param {string} currentdir directory to scan
     * @param {string} subtype single subtype of asset
     * @param {MetadataTypeMap} fileName2FileContent fileName => fileContent map
     */
    static async _getJsonFromFS(currentdir, subtype, fileName2FileContent) {
        if (!(await File.pathExists(currentdir))) {
            return;
        }

        const fileEnding = `.asset-${subtype}-meta.json`;
        const fileEndingLength = fileEnding.length;
        const files = await File.readdir(currentdir, { withFileTypes: true });
        for (const dirent of files) {
            const fileName = dirent.name;
            try {
                if (dirent.isDirectory()) {
                    await this._getJsonFromFS(
                        File.normalizePath([currentdir, fileName]),
                        subtype,
                        fileName2FileContent
                    );
                } else if (fileName.endsWith('.json')) {
                    const errorDir = currentdir.replaceAll('\\', '/');
                    const fileContent = await File.readJSONFile(currentdir, fileName, false);
                    // ! convert numbers to string to allow numeric keys to be checked properly
                    const key = Number.isInteger(fileContent[this.definition.keyField])
                        ? fileContent[this.definition.keyField].toString()
                        : fileContent[this.definition.keyField];
                    if (fileName.endsWith(fileEnding)) {
                        // subtype will change the metadata suffix length
                        const fileNameWithoutEnding = File.reverseFilterIllegalFilenames(
                            fileName.slice(0, -fileEndingLength)
                        );
                        if (key === fileNameWithoutEnding) {
                            fileName2FileContent[fileNameWithoutEnding] = fileContent;
                        } else {
                            Util.logger.error(
                                ` ☇ skipping ${this.definition.type} ${key}: Name of the metadata file and the JSON-key (${this.definition.keyField}) must match. Expected: ${key}${fileEnding}. Actual: ` +
                                    Util.getGrayMsg(`${errorDir}/`) +
                                    fileName
                            );
                        }
                    } else {
                        Util.logger.error(
                            ` ☇ skipping ${this.definition.type} ${key}: Name of the metadata file must end on the extended metadata suffix. Expected: ${key}${fileEnding}. Actual: ` +
                                Util.getGrayMsg(`${errorDir}/`) +
                                fileName
                        );
                    }
                }
            } catch (ex) {
                // by catching this in the loop we gracefully handle the issue and move on to the next file
                Util.metadataLogger('debug', this.definition.type, 'getJsonFromFS', ex);
            }
        }
    }

    /**
     * check template directory for complex types that open subfolders for their subtypes
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string} templateName name of the metadata file
     * @returns {Promise.<string>} AssetSubType name
     */
    static async findSubType(templateDir, templateName) {
        const typeDirArr = [this.definition.type];
        let subType;
        for (const st of this.definition.subTypes) {
            const fileNameFull = templateName + '.' + this.definition.type + `-${st}-meta.json`;
            if (
                (await File.pathExists(
                    File.normalizePath([templateDir, ...typeDirArr, st, fileNameFull])
                )) ||
                (await File.pathExists(
                    File.normalizePath([templateDir, ...typeDirArr, st, templateName, fileNameFull])
                ))
            ) {
                subType = st;
                break;
            }
        }
        return subType;
    }

    /**
     * optional method used for some types to try a different folder structure
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string[]} typeDirArr current subdir for this type
     * @param {string} templateName name of the metadata template
     * @param {string} fileName name of the metadata template file w/o extension
     * @returns {Promise.<string>} metadata in string form
     */
    static async readSecondaryFolder(templateDir, typeDirArr, templateName, fileName) {
        // handles subtypes that create 1 folder per asset -> currently causes the below File.ReadFile to error out
        typeDirArr.push(templateName);
        return await File.readFilteredFilename([templateDir, ...typeDirArr], fileName, 'json');
    }

    /**
     * should return only the json for all but asset, query and script that are saved as multiple files
     * additionally, the documentation for dataExtension and automation should be returned
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} list of all files that need to be committed in a flat array ['path/file1.ext', 'path/file2.ext']
     */
    static async getFilesToCommit(keyArr) {
        const basePath = this._getBasePath();

        const fileList = (
            await Promise.all(
                keyArr.map(async (key) => (await this._getFilesOfKey(key, basePath)).files)
            )
        ).flat();
        return fileList;
    }

    /**
     * helper for {@link Asset.getFilesToCommit}, {@link Asset.postDeleteTasks} and {@link Asset.saveToDisk}
     * finds all files of one asset in the retrieve folder
     *
     * @private
     * @param {string} key customerkey of the asset
     * @param {string} basePath retrieve path of the current BU
     * @returns {Promise.<{files: string[], codeFiles: string[], ownFolder?: string, binaryFile?: string}>} all files of the asset (json, extracted code and binary), only the extracted code files (incl. other extensions of the same name), the asset's own folder if it has one and the binary file if it has one
     */
    static async _getFilesOfKey(key, basePath) {
        // get subType, path an fileName by scanning the retrieve folder
        let subType;
        let filePath;
        let fileName;
        let ownFolder;
        for (const st of this.definition.subTypes) {
            fileName = `${key}.${this.definition.type}-${st}-meta.json`;
            if (
                await File.pathExists(
                    File.normalizePath([basePath, this.definition.type, st, fileName])
                )
            ) {
                subType = st;
                filePath = [basePath, this.definition.type, st];
                break;
            } else if (
                await File.pathExists(
                    File.normalizePath([basePath, this.definition.type, st, key, fileName])
                )
            ) {
                subType = st;
                filePath = [basePath, this.definition.type, st, key];
                // the asset sits in its own folder <type>/<subtype>/<key>
                ownFolder = File.normalizePath(filePath);
                break;
            }
        }
        if (
            !Array.isArray(filePath) ||
            !(await File.pathExists(File.normalizePath([...filePath, fileName])))
        ) {
            return { files: [], codeFiles: [] };
        }
        // #1 load json to be able to find extracted text files & binary files
        const metadata = await File.readJSONFile(filePath, fileName, false);
        if (!metadata) {
            throw new Error(
                `Cannot discover associated asset files: invalid JSON in ${File.normalizePath([...filePath, fileName])}`
            );
        }
        // #2 find all extracted text files
        const fileListNested = (
            await this._mergeCode(metadata, basePath, subType, metadata.customerKey, true)
        ).map((item) =>
            File.normalizePath([
                basePath,
                ...item.subFolder,
                File.filterIllegalFilenames(`${item.fileName}.${item.fileExt}`),
            ])
        );
        // ensure we dont overlook other versions when using this logic to auto-delete older files
        const fileListNestedSet = new Set(fileListNested);
        for (const filePath of fileListNested) {
            // allowed file extensions at this point are only html, ssjs and amp
            const baseFilePath = filePath.replace(/\.[^/.]+$/, '');
            fileListNestedSet.add(`${baseFilePath}.html`);
            fileListNestedSet.add(`${baseFilePath}.ssjs`);
            fileListNestedSet.add(`${baseFilePath}.amp`);
        }

        const files = [File.normalizePath([...filePath, fileName]), ...fileListNestedSet];
        // #3 get binary file
        const binaryFilePath = await this._readExtendedFileFromFS(
            metadata,
            subType,
            basePath,
            false
        );
        if (binaryFilePath) {
            files.push(binaryFilePath);
        }

        return {
            files,
            codeFiles: [...fileListNestedSet],
            ownFolder,
            binaryFile: binaryFilePath,
        };
    }

    /**
     * helper to allow us to select single metadata entries via REST
     *
     * @private
     * @param {string} key customer key
     * @returns {Promise.<string>} id value or null
     */
    static async _getIdForSingleRetrieve(key) {
        const name = key.startsWith('name:') ? key.slice(5) : null;
        const filter = name
            ? '?$filter=name%20eq%20' + encodeURIComponent(name)
            : '?$filter=customerKey%20eq%20' + encodeURIComponent(key);

        const results = await this.client.rest.get('/asset/v1/content/assets/' + filter);
        const items = results?.items || [];
        const found = items.find((item) =>
            name ? item[this.definition.nameField] === name : item[this.definition.keyField] === key
        );
        return found?.id || null;
    }

    /**
     * helper to allow us to select single metadata entries via REST
     *
     * @private
     * @param {string} id id field
     * @returns {Promise.<string>} key value or null
     */
    static async _getKeyForSingleRetrieve(id) {
        const results = await this.client.rest.get('/asset/v1/content/assets/' + id);
        return results?.customerKey || null;
    }

    /**
     * Delete a metadata item from the specified business unit
     *
     * @param {string} key Identifier of item
     * @returns {Promise.<boolean>} deletion success flag
     */
    static async deleteByKey(key) {
        // delete only works with the query's object id
        let id;
        if (key?.startsWith('id:')) {
            id = key.slice(3);
            // we need to get the actual key so that postDeletetTasks know what to do
            key = await this._getKeyForSingleRetrieve(id);
        } else {
            id = key ? await this._getIdForSingleRetrieve(key) : null;
        }
        if (!id) {
            await this.deleteNotFound(key);

            return false;
        }
        return super.deleteByKeyREST('/asset/v1/content/assets/' + id, key);
    }

    /**
     * clean up after deleting a metadata item
     * cannot use the generic method due to the complexity of how assets are saved to disk
     *
     * @param {string} key Identifier of metadata item
     * @returns {Promise.<void>} -
     */
    static async postDeleteTasks(key) {
        if (key?.startsWith('id:')) {
            // sad
        }
        const { files: fileArr, ownFolder } = await this._getFilesOfKey(key, this._getBasePath());
        if (fileArr.length === 0) {
            Util.logger.verbose(` - ${this.definition.type} ${key} does not exist on disk`);
            return;
        }

        // remove the asset's own folder <type>/<subtype>/<key> if it has one
        if (ownFolder) {
            fileArr.push(ownFolder);
        }

        for (const filePath of fileArr) {
            await File.remove(filePath);
        }
    }

    /**
     * helper for {@link MetadataType._postChangeKeyTasks} that removes the files of the old key after the key was changed.
     * The binary file (e.g. of an image) is kept and saved under the new key, because the deploy package might not include it.
     * If the deploy package does include it, {@link Asset.postUpdateTasks} overwrites it afterwards with the deployed one.
     *
     * @param {string} oldKey key before the update
     * @param {string} newKey key after the update
     * @returns {Promise.<void>} -
     */
    static async _deleteFilesOfOldKey(oldKey, newKey) {
        const { binaryFile } = await this._getFilesOfKey(oldKey, this._getBasePath());
        // read it before deleting, so that a key that only differs in case works on case-insensitive file systems
        const binary = binaryFile ? await File.readFile(binaryFile, 'base64') : null;

        await super._deleteFilesOfOldKey(oldKey, newKey);

        if (binary) {
            const fileExt = path.extname(binaryFile).slice(1);
            await File.writeToFile(path.dirname(binaryFile), newKey, fileExt, binary, 'base64');
        }
    }

    /**
     * get name & key for provided id
     *
     * @param {string} id Identifier of metadata
     * @returns {Promise.<{key:string, name:string, path:string, folder:string, mid:number, error:string, isShared:boolean}>} key, name and path of metadata; null if not found
     */
    static async resolveId(id) {
        let response;
        const json = {
            key: '',
            isShared: false,
            name: '',
            path: '',
            folder: '',
            mid: 0,
            legacyId: 0,
            error: '',
            sharedWith: [],
        };
        try {
            response = await this.client.rest.get(
                'asset/v1/content/assets/' +
                    id +
                    '?$fields=id,customerKey,name,memberId,legacyData,sharingProperties'
            );
        } catch (ex) {
            if (ex.response?.status !== 404) {
                throw ex;
            }
        }
        if (response?.id) {
            const item = response;
            const subType = this.#getMainSubtype(item.assetType.name);

            // prep response object
            json.key = item[this.definition.keyField];
            json.name = item[this.definition.nameField];
            json.mid = item.memberId;
            json.isShared = item.memberId != this.buObject.mid;
            json.sharedWith = item.sharingProperties?.sharedWith || null;
            json.legacyId = item.legacyData?.legacyId;

            const ownerBUName = json.isShared
                ? Util.inverseGet(
                      this.properties.credentials[this.buObject.credential].businessUnits,
                      json.mid
                  )
                : this.buObject.businessUnit;

            // find path for code of content block, fall back to json if not found; undefined if not even the json exists
            let path = await this.#getPath(subType, item, ownerBUName);

            if (!json.sharedWith) {
                delete json.sharedWith;
            }
            if (!json.isShared && !path) {
                // if not shared, we should have the file on disk; attempt download
                if (!cache.getCache()?.folder) {
                    // folders not cached yet but required to fill json.path
                    Folder.client = this.client;
                    Folder.buObject = this.buObject;
                    Folder.properties = this.properties;
                    const result = await Folder.retrieveForCache(null, ['asset', 'asset-shared']);
                    if (!cache.getCache()) {
                        cache.initCache(this.buObject);
                    }
                    cache.setMetadata('folder', result.metadata);
                }

                await this.retrieve(
                    File.normalizePath([
                        this.properties.directories.retrieve,
                        this.buObject.credential,
                        this.buObject.businessUnit,
                    ]),
                    null,
                    [subType],
                    json.key
                );
                // try again
                path = await this.#getPath(subType, item, this.buObject.businessUnit);
            }

            if (path) {
                json.path = path;
                delete json.error;
            } else {
                json.error = 'file not found on local disk';
                delete json.path;
            }
            const fileContent = await this.#getJson(subType, item);
            if (fileContent?.r__folder_Path) {
                json.folder = fileContent.r__folder_Path;
            }
            if (!json.legacyId) {
                delete json.legacyId;
            }

            if (Util.OPTIONS.json) {
                // for automated processing by VSCode extension, optionally print the json
                console.log(JSON.stringify(json, null, 2)); // eslint-disable-line no-console
            } else {
                Util.logger.info(` - ID: ${id}`);
                Util.logger.info(` - Key: ${item[this.definition.keyField]}`);
                Util.logger.info(` - Name: ${item[this.definition.nameField]}`);

                if (json.isShared) {
                    Util.logger.warn(' - Shared from: ' + ownerBUName + ' (' + json.mid + ')');
                }
                if (json.sharedWith && Array.isArray(json.sharedWith)) {
                    Util.logger.warn(
                        ` - Shared with: ${json.sharedWith
                            .map(
                                (mid) =>
                                    Util.inverseGet(
                                        this.properties.credentials[this.buObject.credential]
                                            .businessUnits,
                                        mid
                                    ) +
                                    ' (' +
                                    mid +
                                    ')'
                            )
                            .toSorted()
                            .join(', ')}`
                    );
                }
                if (json.legacyId) {
                    Util.logger.info(` - Legacy ID: ${json.legacyId}`);
                }
                Util.logger.info(` - How to use:`);
                Util.logger.info(`     %%= ContentBlockByKey("${json.key}") =%%`);

                if (json.folder) {
                    Util.logger.info(
                        `     %%= ContentBlockByName("${
                            json.folder
                                .split('/')
                                .map((s) => s.replaceAll(Util.folderNameSlashEscapeChar, '/'))
                                .join('\\') +
                            '\\' +
                            json.name
                        }") =%%`
                    );
                    if (json.folder.includes('&amp;') || json.name.includes('&amp;')) {
                        Util.logger.warn(
                            ` - ContentBlockByName will fail because your path or name contains the & or &amp; symbol. Please replace it with 'and' or remove it.`
                        );
                    }
                }
                Util.logger.info(
                    ' - local link: ' +
                        (path ||
                            `404. Try running mcdev r ${this.buObject.credential}/${ownerBUName} ${Util.convertTypeKeyToCli({ [`${this.definition.type}-${subType}`]: [item[this.definition.keyField]] })}`)
                );
            }
        } else {
            json.error = 'id not found';
            delete json.key;
            delete json.mid;
            delete json.name;
            delete json.path;
            delete json.folder;
            delete json.isShared;
            delete json.legacyId;
            delete json.sharedWith;
            if (Util.OPTIONS.json) {
                console.log(JSON.stringify(json, null, 2)); // eslint-disable-line no-console
                return json;
            }
            Util.logger.error(` - ${this.definition.type} with id ${id} not found on BU`);
        }
        return json;
    }

    /**
     * helper for {@link Asset.resolveId} that finds the path to the asset's code
     *
     * @param {string} subType asset subtype
     * @param {object} item api response for metadata
     * @param {string} buName owner business unit name
     * @returns {Promise.<string>} path to the asset's code
     */
    static async #getPath(subType, item, buName) {
        const pathBase1 = `./retrieve/${this.buObject.credential}/${buName}/${this.definition.type}/${subType}/${item[this.definition.keyField]}.${this.definition.type}-${subType}-meta.`;
        const pathBase2 = `./retrieve/${this.buObject.credential}/${buName}/${this.definition.type}/${subType}/${item[this.definition.keyField]}/${item[this.definition.keyField]}.${this.definition.type}-${subType}-meta.`;
        const paths = [];
        for (const ext of ['html', 'ssjs', 'amp', 'json']) {
            paths.push(pathBase1 + ext, pathBase2 + ext);
        }
        const path = await Util.findAsync(paths, async (p) => await File.pathExists(p));
        return path;
    }

    /**
     * helper for {@link Asset.resolveId} that loads the JSON file for the asset
     *
     * @param {string} subType asset subtype
     * @param {object} item api response for metadata
     * @returns {Promise.<object>} JS object of the asset we loaded from disk
     */
    static async #getJson(subType, item) {
        const mid = item.memberId;
        const buName =
            mid === this.buObject.mid
                ? this.buObject.businessUnit
                : Object.keys(
                      this.properties.credentials[this.buObject.credential].businessUnits
                  ).find(
                      (buName) =>
                          this.properties.credentials[this.buObject.credential].businessUnits[
                              buName
                          ] == mid
                  );
        const pathBase1 = `./retrieve/${this.buObject.credential}/${buName}/${this.definition.type}/${subType}/${item[this.definition.keyField]}.${this.definition.type}-${subType}-meta.`;
        const pathBase2 = `./retrieve/${this.buObject.credential}/${buName}/${this.definition.type}/${subType}/${item[this.definition.keyField]}/${item[this.definition.keyField]}.${this.definition.type}-${subType}-meta.`;
        const paths = [pathBase1 + 'json', pathBase2 + 'json'];

        const path = await Util.findAsync(paths, async (p) => await File.pathExists(p));
        const pathArr = path.split('/');
        const fileName = pathArr.pop().slice(0, -5);
        const fileContent = await File.readJSONFile(pathArr.join('/'), fileName, false);
        return fileContent;
    }

    /**
     *
     * @param {MetadataTypeItem} item single metadata item
     * @param {string} retrieveDir directory where metadata is saved
     * @param {Set.<string>} [findAssetKeys] list of keys that were found referenced via ContentBlockByX; if set, method only gets keys and runs no updates
     * @returns {Promise.<MetadataTypeItem>} key of the item that was updated
     */
    static async replaceCbReference(item, retrieveDir, findAssetKeys) {
        const responseItem = structuredClone(item);
        const parentName = `${this.definition.type} ${item[this.definition.keyField]}`;
        let changes = false;
        let error;

        // *** type specific logic ***
        const subType = this.#getMainSubtype(item.assetType.name);
        /** @type {CodeExtract[]} */
        const fileList = await this._mergeCode(
            structuredClone(item),
            retrieveDir,
            subType,
            item[this.definition.keyField],
            false
        );
        const fileListChanged = [];
        for (const file of fileList) {
            try {
                file.content = ReplaceCbReference.replaceReference(
                    file.content,
                    parentName,
                    findAssetKeys
                );
                changes = true;
                fileListChanged.push(file);
            } catch (ex) {
                if (ex.code !== 200) {
                    error = ex;
                }
            }
        }
        // Inline companions without a canonical sidecar still participate in reference replacement.
        let companionsChanged = false;
        if (item.assetType.name === 'jsonmessage') {
            for (const { field, companion: alias, data } of this._getMobileCodeFields(
                responseItem
            )) {
                if (
                    fileList.some((file) =>
                        file.fileName.startsWith(`${field.replaceAll(':', '_')}.`)
                    ) ||
                    typeof data[alias] !== 'string'
                ) {
                    continue;
                }
                try {
                    const content = ReplaceCbReference.replaceReference(
                        data[alias],
                        parentName,
                        findAssetKeys
                    );
                    if (!findAssetKeys) {
                        data[alias] = content;
                        companionsChanged = true;
                    }
                    changes = true;
                } catch (ex) {
                    if (ex.code !== 200) {
                        error = ex;
                    }
                }
            }
        }
        if (!findAssetKeys) {
            // save what was changed regardless of other errors
            for (const extractedFile of fileListChanged) {
                await File.writeToFile(
                    [retrieveDir, ...extractedFile.subFolder],
                    extractedFile.fileName,
                    extractedFile.fileExt,
                    extractedFile.content,
                    extractedFile.encoding || null
                );
            }
            if (companionsChanged) {
                // Asset's replacement loop deliberately skips saveToDisk to preserve extracts.
                const customerKey = item[this.definition.keyField].trim();
                const fileName = `${customerKey}.${this.definition.type}-${subType}-meta`;
                const baseDir = [retrieveDir, this.definition.type, subType];
                const jsonDir = (await File.pathExists(
                    File.normalizePath([...baseDir, customerKey, `${fileName}.json`])
                ))
                    ? [...baseDir, customerKey]
                    : baseDir;
                await File.writeJSONToFile(jsonDir, fileName, responseItem);
            }
        }

        if (error) {
            throw error;
        }

        if (!changes) {
            const ex = new Error('No changes made to the code.');
            // @ts-expect-error custom error object
            ex.code = 200;
            throw ex;
        }

        // *** finish ***
        // replaceReference will throw an error if nothing was updated which will end execution here
        // no error means we have a new item to deploy and need to update the item in our retrieve folder
        return responseItem;
    }

    /**
     * this iterates over all items found in the retrieve folder and executes the type-specific method for replacing references
     *
     * @param {MetadataTypeMap} metadataMap list of metadata (keyField => metadata)
     * @param {string} retrieveDir retrieve dir including cred and bu
     * @param {Set.<string>} [findAssetKeys] list of keys that were found referenced via ContentBlockByX; if set, method only gets keys and runs no updates
     * @returns {Promise.<string[]>} Returns list of keys for which references were replaced
     */
    static async replaceCbReferenceLoop(metadataMap, retrieveDir, findAssetKeys) {
        const keysForDeploy = [];
        if (!metadataMap) {
            // if a type was skipped e.g. because it shall only be looked at on the parent then we would expect metadataMap to be undefined
            return keysForDeploy;
        }

        const fromDescription = Util.OPTIONS.referenceFrom
            .map((from) => 'ContentBlockBy' + Util.capitalizeFirstLetter(from))
            .join(' and ');

        if (Object.keys(metadataMap).length) {
            Util.logger.debug(` - Searching in ${this.definition.type} `);
            const deployMap = {};

            for (const key in metadataMap) {
                const item = metadataMap[key];
                if (this.isFiltered(item, true) || this.isFiltered(item, false)) {
                    // we would not have saved these items to disk but they exist in the cache and hence need to be skipped here

                    continue;
                }

                try {
                    // add key but make sure to turn it into string or else numeric keys will be filtered later
                    deployMap[key] = await this.replaceCbReference(
                        item,
                        retrieveDir,
                        findAssetKeys
                    );

                    // ! this method is equal to the super version except that it does not run saveToDisk here
                    // await this.saveToDisk(deployMap, key, baseDir);
                    if (findAssetKeys) {
                        keysForDeploy.push(...[...findAssetKeys].map((key) => key + ''));
                    } else {
                        keysForDeploy.push(key + '');
                        Util.logger.info(
                            ` - added ${this.definition.type} to update queue: ${key}`
                        );
                    }
                } catch (ex) {
                    if (ex.code !== 200) {
                        // dont print error if we simply did not find relevant content blocks
                        Util.logger.errorStack(
                            ex,
                            'issue with ' + this.definition.type + ' ' + key
                        );
                    }
                    if (!findAssetKeys) {
                        Util.logger.info(
                            Util.getGrayMsg(
                                ` ☇ skipping ${this.definition.type} ${
                                    item[this.definition.keyField]
                                }: no ${fromDescription} found`
                            )
                        );
                    }
                }
            }
            if (!findAssetKeys) {
                Util.logger.info(
                    `Found ${keysForDeploy.length} ${this.definition.type}${keysForDeploy.length === 1 ? '' : 's'} to update`
                );
            }
        }
        return keysForDeploy;
    }

    /**
     *
     * @param {string[]} keyArr limit retrieval to given metadata type
     * @param {string} retrieveDir retrieve dir including cred and bu
     * @param {Set.<string>} findAssetKeys list of keys that were found referenced via ContentBlockByX; if set, method only gets keys and runs no updates
     * @returns {Promise.<Set.<string>>} found asset keys
     */
    static async getCbReferenceKeys(keyArr, retrieveDir, findAssetKeys) {
        if (!Object.prototype.hasOwnProperty.call(this, 'replaceCbReference')) {
            // only types that have a replaceCbReference method actually have ampscript/ssjs
            return;
        }
        if (!this.getJsonFromFSCache) {
            // avoid re-reading the same files in every recursive iteration
            this.getJsonFromFSCache = await this.getJsonFromFS(
                File.normalizePath([retrieveDir, this.definition.type])
            );
        }
        // get all metadata of the current type; then filter by keys in selectedTypes
        const metadataMap = Util.filterObjByKeys(this.getJsonFromFSCache, [...findAssetKeys]);
        const newKeysFound = new Set(
            await this.replaceCbReferenceLoop(metadataMap, retrieveDir, findAssetKeys)
        );
        if (newKeysFound.size) {
            const keysToCrawl = [];
            for (const value of newKeysFound) {
                if (keyArr.includes(value)) {
                    continue;
                }

                keyArr.push(value);
                keysToCrawl.push(value);
            }
            Util.logger.info(Util.getGrayMsg(` - asset: ${keysToCrawl.join(', ')}`));

            if (keysToCrawl.length) {
                findAssetKeys = new Set([
                    ...findAssetKeys,
                    ...(await this.getCbReferenceKeys(keyArr, retrieveDir, new Set(keysToCrawl))),
                ]);
            }
        }
        return findAssetKeys;
    }

    /**
     * optional helper for {@link this.getDependentTypes}
     *
     * @param {object} metadataItem metadata json read from filesystem
     * @param {TypeKeyCombo} dependentTypeKeyCombo list started in this.getDependentTypes
     */
    static getDependentFilesExtra(metadataItem, dependentTypeKeyCombo) {
        const dependentKeyArr = [];
        // search:
        // - metadata.views.html.slots
        // - metadata.slots
        if (metadataItem.views?.html?.slots) {
            this._getDependentFilesExtra(metadataItem.views.html.slots, dependentKeyArr);
        }
        if (metadataItem.slots) {
            this._getDependentFilesExtra(metadataItem.slots, dependentKeyArr);
        }
        if (dependentKeyArr.length) {
            dependentTypeKeyCombo.asset ||= [];
            dependentTypeKeyCombo.asset.push(...dependentKeyArr);
        }
    }

    /**
     * @param {object} slots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @param {string[]} dependentKeyArr list of found keys
     */
    static _getDependentFilesExtra(slots, dependentKeyArr) {
        for (const slot in slots) {
            for (const block in slots[slot].blocks) {
                const asset = slots[slot].blocks[block];
                if (asset.r__asset_key) {
                    dependentKeyArr.push(asset.r__asset_key);
                }
                if (asset.views?.html?.slots) {
                    // * recursion: each block can have slots of its own
                    this._getDependentFilesExtra(asset.views.html.slots, dependentKeyArr);
                }
                if (asset.slots) {
                    // * recursion: each block can have slots of its own
                    this._getDependentFilesExtra(asset.slots, dependentKeyArr);
                }
            }
        }
    }

    /**
     * Collect content strings from an asset and its nested views, slots and blocks.
     *
     * @param {object} item asset or nested content node
     * @returns {string[]} content strings available in the query response
     */
    static _getReferenceContents(item) {
        const contents = [];
        if (typeof item?.content === 'string') {
            contents.push(item.content);
        }
        for (const field of ['views', 'slots', 'blocks']) {
            for (const child of Object.values(item?.[field] || {})) {
                contents.push(...this._getReferenceContents(child));
            }
        }
        return contents;
    }

    /**
     * Match literal first arguments only, without evaluating dynamic expressions.
     *
     * @param {string} content asset content
     * @param {{key: Set.<string>, id: Set.<string>, name: Set.<string>}} references target identifiers
     * @returns {boolean} whether the content references a target block
     */
    static _hasLiteralBlockReference(content, references) {
        const regex =
            /(?<![\w.])(?<ssjs>Platform\.Function\.)?ContentBlockBy(?<by>Key|Id|Name)\s*\(\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<numeric>[0-9]+))\s*(?=[,)])/gim;
        for (const match of content.matchAll(regex)) {
            const { ssjs, by, double, single, numeric } = match.groups;
            const kind = by.toLowerCase();
            if (numeric !== undefined && kind !== 'id') {
                continue;
            }
            let identifier = double ?? single ?? numeric;
            if (kind === 'id' && !/^[0-9]+$/.test(identifier)) {
                continue;
            }
            if (kind === 'name' && ssjs) {
                identifier = identifier.replaceAll('\\\\', '\\');
            }
            if (references[kind].has(identifier)) {
                return true;
            }
        }
        return false;
    }

    /**
     * helper for {@link MetadataType.createOrUpdate}
     *
     * @param {MetadataTypeItem} metadataItem to be deployed item
     * @returns {MetadataTypeItem} cached item or undefined
     */
    static getCacheMatchedByName(metadataItem) {
        let cacheMatchedByName;

        if (Util.OPTIONS.matchName) {
            // make sure to run the search ONLY if OPTIONS.matchName is true and definition.allowMatchingByName signals support
            const assetCache = cache.getCache()?.asset;
            const potentials = [];
            for (const key in assetCache) {
                const cachedAsset = assetCache[key];
                if (
                    cachedAsset[this.definition.nameField] ===
                        metadataItem[this.definition.nameField] &&
                    cachedAsset.assetType.id === metadataItem.assetType.id
                ) {
                    potentials.push(cachedAsset);
                }
            }
            let deployFolderPath;
            if (potentials.length >= 1) {
                deployFolderPath = cache.searchForField(
                    'folder',
                    metadataItem.category.id,
                    'ID',
                    'Path'
                );
            }
            if (potentials.length > 1) {
                const potentialsWithMatchingFolder = potentials.filter(
                    (el) => el.category.id === metadataItem.category.id
                );
                throw new Error(
                    `found multiple name matches in cache. New folder: "${deployFolderPath}". Identified keys: ${potentials.map((p) => p[this.definition.keyField]).join(', ')}. ` +
                        (potentialsWithMatchingFolder.length
                            ? `Folder for ${potentialsWithMatchingFolder[0][this.definition.keyField]} matches the new folder. `
                            : '')
                );
            } else if (potentials.length === 1) {
                if (potentials[0].category.id === metadataItem.category.id) {
                    cacheMatchedByName = potentials[0];

                    Util.logger.info(
                        Util.getGrayMsg(
                            ` - found ${this.definition.type} ${metadataItem[this.definition.keyField]} in cache by name "${metadataItem[this.definition.nameField]}" and folder "${deployFolderPath}": ${cacheMatchedByName[this.definition.keyField]}`
                        )
                    );
                } else {
                    const cacheFolderPath = cache.searchForField(
                        'folder',
                        potentials[0].category.id,
                        'ID',
                        'Path'
                    );
                    throw new Error(
                        `found match in cache by name but folder is different. New folder: "${deployFolderPath}". Existing: "${cacheFolderPath}": Identified key: ${potentials[0][this.definition.keyField]}`
                    );
                }
            } else {
                Util.logger.debug(
                    ` - no name-match found for ${this.definition.type} ${metadataItem[this.definition.keyField]}. Creating new asset instead.`
                );
            }
        }
        return cacheMatchedByName;
    }
    /**
     * Finds emails in running journeys, filters out the ones that reference the block (if it's a block) and refreshes related TSDs
     *
     * @param {string[]} keyArr metadata keys
     * @returns {Promise.<string[]>} Returns list of keys that were refreshed
     */
    static async refresh(keyArr) {
        if (!Array.isArray(keyArr)) {
            throw new TypeError('Asset.refresh requires an explicit array of keys');
        }
        if (!keyArr.length) {
            return [];
        }
        const codeBlocks = [];
        const toPublish = [];

        Util.logger.info(' - Caching dependent Metadata: asset');
        const assets = await this.retrieveForCache(undefined, undefined, undefined, false);
        cache.mergeMetadata('asset', assets.metadata);

        Util.logger.info(' - Caching dependent Metadata: shared-asset');
        const sharedAssets = await this.retrieveForCache(undefined, undefined, undefined, true);
        cache.mergeMetadata('asset', sharedAssets.metadata);

        for (const key of keyArr) {
            const item = cache.getByKey(this.definition.type, key);
            if (!item) {
                Util.logger.warn(` - Could not find asset in cache for key: ${key}, skipping`);
                continue;
            }
            if (this.definition.extendedSubTypes.email.includes(item?.assetType?.name)) {
                toPublish.push(item);
                // refreshing code blocks referenced with ContentBlockBy
            } else if (
                this.definition.extendedSubTypes.block.includes(item?.assetType?.name) ||
                this.definition.extendedSubTypes.other.includes(item?.assetType?.name)
            ) {
                codeBlocks.push(item);
            }
        }
        if (codeBlocks.length > 0) {
            if (!cache.getCache().folder) {
                // Name-based block references require local and shared Content Builder paths.
                Folder.client = this.client;
                Folder.buObject = this.buObject;
                Folder.properties = this.properties;
                const folders = await Folder.retrieveForCache(null, ['asset', 'asset-shared']);
                cache.setMetadata('folder', folders.metadata);
            }
            toPublish.push(...Object.values(await this._findEmailsUsingBlock(codeBlocks)));
        }
        Util.logger.info(
            ` - Found ${toPublish.length} assets to publish. Looking up triggered sends for the following emails: ${toPublish.map((e) => e.name)}`
        );
        return toPublish.length ? await this._refreshTriggeredSend(toPublish) : [];
    }

    /**
     * enables metadata definitions required for sharing assets
     *
     * @param {boolean} keepSharingInfo true to enable, false to disable
     * @returns {void}
     */
    static _toggleShareAssetTemplating(keepSharingInfo) {
        const sharingProperties = [
            'businessUnitAvailability',
            'businessUnitAvailability.%',
            'businessUnitAvailability[].view',
            'businessUnitAvailability[].update',
            'businessUnitAvailability[].delete',
            'businessUnitAvailability[].memberId',
            'businessUnitAvailability[].transferOwnership',
            'sharingProperties',
            'sharingProperties.sharedWith',
            'sharingProperties.sharingType',
        ];

        // the above fields are already creatable, updateable and and retrievable - but they are filtered for templating which we seek to override
        for (const property of sharingProperties) {
            this.definition.fields[property] = {
                // isCreateable: true,
                // isUpdateable: true,
                // retrieving: true,
                template: keepSharingInfo,
            };
        }
    }

    /**
     * reads the extracted code of an item from disk for validation rules during deploy and buildDefinition
     *
     * @param {MetadataTypeItem} metadata a single item as stored in its json file; must not be modified
     * @param {string} dir folder that contains the type folder (deploy/cred/bu or the template folder)
     * @param {string} [templateName] name of the template file, if different from the key
     * @returns {Promise.<CodeExtract[] | null>} code of the item
     */
    static async getCodeForValidation(metadata, dir, templateName) {
        if (!metadata.assetType?.name || !metadata.customerKey) {
            return null;
        }
        const subType = this._getSubtype(metadata);
        const customerKey = metadata.customerKey.trim();
        const fileBaseName = templateName || customerKey;
        // _mergeCode() returns the list of code files only if a template name is set; it also writes into the item, hence the clone
        const fileList = await this._mergeCode(
            structuredClone(metadata),
            dir,
            subType,
            fileBaseName
        );
        // return the same shape as during retrieve: no type/subtype/key folders, no file suffix
        const subtypeExtension = `.${this.definition.type}-${subType}-meta`;
        return fileList.map((file) => {
            const subFolder = (file.subFolder || []).slice(2);
            if (subFolder[0] === fileBaseName) {
                subFolder.shift();
            }
            const fileName = file.fileName.endsWith(subtypeExtension)
                ? file.fileName.slice(0, -subtypeExtension.length)
                : file.fileName;
            return {
                ...file,
                subFolder: subFolder.length ? subFolder : null,
                fileName: fileName === fileBaseName ? customerKey : fileName,
            };
        });
    }
}

// Assign definition to static attributes
import MetadataTypeDefinitions from '../MetadataTypeDefinitions.js';
Asset.definition = MetadataTypeDefinitions.asset;

export default Asset;
