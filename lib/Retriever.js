'use strict';

import MetadataTypeInfo from './MetadataTypeInfo.js';
import MetadataDefinitions from './MetadataTypeDefinitions.js';
import { Util } from './util/util.js';
import File from './util/file.js';
import cache from './util/cache.js';
import auth from './util/auth.js';

/**
 * @typedef {import('../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../types/mcdev.d.js').CodeExtract} CodeExtract
 * @typedef {import('../types/mcdev.d.js').CodeExtractItem} CodeExtractItem
 * @typedef {import('../types/mcdev.d.js').Mcdevrc} Mcdevrc
 * @typedef {import('../types/mcdev.d.js').MetadataTypeItem} MetadataTypeItem
 * @typedef {import('../types/mcdev.d.js').MetadataTypeItemDiff} MetadataTypeItemDiff
 * @typedef {import('../types/mcdev.d.js').MetadataTypeItemObj} MetadataTypeItemObj
 * @typedef {import('../types/mcdev.d.js').MetadataTypeMap} MetadataTypeMap
 * @typedef {import('../types/mcdev.d.js').MetadataTypeMapObj} MetadataTypeMapObj
 * @typedef {import('../types/mcdev.d.js').MultiMetadataTypeList} MultiMetadataTypeList
 * @typedef {import('../types/mcdev.d.js').MultiMetadataTypeMap} MultiMetadataTypeMap
 * @typedef {import('../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../types/mcdev.d.js').TypeKeyCombo} TypeKeyCombo
 */

/**
 * Retrieves metadata from a business unit and saves it to the local filesystem.
 */
export default class Retriever {
    /**
     * Creates a Retriever, uses v2 auth if v2AuthOptions are passed.
     *
     * @param {Mcdevrc} properties General configuration to be used in retrieve
     * @param {BuObject} buObject properties for auth
     */
    constructor(properties, buObject) {
        this.buObject = buObject;
        this.properties = properties;
        this.retrieveDir = properties.directories.retrieve;
        this.savePath = File.normalizePath([
            properties.directories.retrieve,
            buObject.credential,
            buObject.businessUnit,
        ]);
    }

    /**
     * Retrieve metadata of specified types into local file system and Retriever.metadata
     *
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @param {string[] | TypeKeyCombo} [namesOrKeys] list of keys or type-key map for retrieval
     * @param {boolean} [changelogOnly] skip saving, only create json in memory
     * @returns {Promise.<MultiMetadataTypeList>} Promise of a list of retrieved items grouped by type {automation:[...], query:[...]}
     */
    async retrieve(metadataTypes, namesOrKeys, changelogOnly) {
        /**
         * @type {MultiMetadataTypeList}
         */
        const retrieveChangelog = {};
        /** @type {TypeKeyCombo} */
        const typeKeyMap =
            !namesOrKeys || Array.isArray(namesOrKeys)
                ? Util.createTypeKeyCombo(
                      metadataTypes,
                      Array.isArray(namesOrKeys) ? namesOrKeys : undefined
                  )
                : namesOrKeys;
        // ensure we know which real dependencies we have to ensure we cache those completely
        const dependencies = this._getTypeDependencies(metadataTypes);
        const deployOrder = Util.getMetadataHierachy(metadataTypes);
        for (const type of this._getRetrieveOrder(deployOrder, metadataTypes)) {
            if (!MetadataTypeInfo[type]) {
                throw new Error(`invalid type "${type}" in dependencies.`);
            }
            const subTypeArr = deployOrder[type];
            // if types were added by getMetadataHierachy() for caching, make sure the key-list is set to [null] for them which will retrieve all
            // if we have a subtype, we need to find the correct key-list for it
            typeKeyMap[type] ||= typeKeyMap[
                Object.keys(typeKeyMap).find((k) => k.startsWith(type + '-'))
            ] || [null];

            // add client to metadata process class instead of passing every time
            MetadataTypeInfo[type].client = auth.getSDK(this.buObject);
            MetadataTypeInfo[type].properties = this.properties;
            MetadataTypeInfo[type].buObject = this.buObject;
            try {
                let result;
                let assetCacheResult = null;
                let retrieveError = null;
                if (this._isDependencyOnly(type, subTypeArr, metadataTypes)) {
                    // type not in list of types to retrieve, but is a dependency of one of them
                    if (changelogOnly && type !== 'folder') {
                        // no extra caching needed for list view except for folders
                        continue;
                    }
                    Util.logger.info(`Caching dependent Metadata: ${type}`);
                    Util.logSubtypes(subTypeArr);
                    result = await MetadataTypeInfo[type].retrieveForCache(null, subTypeArr);
                } else {
                    // type is in list of types to retrieve
                    let cacheResult = null;
                    const assetPlan =
                        type === 'asset' ? this._getAssetPlan(metadataTypes, typeKeyMap) : null;
                    if (assetPlan) {
                        if (assetPlan.cacheSubTypes.length && !changelogOnly) {
                            // cache subtypes that other types depend on unless we retrieve them completely
                            // ! this cannot be added to the cache before running retrieve() because that skips caching selflinkedSubTypes if it finds cached assets
                            Util.logger.info(`Caching dependent Metadata: ${type}`);
                            Util.logSubtypes(assetPlan.cacheSubTypes);
                            assetCacheResult = await MetadataTypeInfo[type].retrieveForCache(
                                null,
                                assetPlan.cacheSubTypes
                            );
                        }
                    } else if (
                        (typeKeyMap[type].length > 1 || typeKeyMap[type][0] !== null) &&
                        dependencies.includes(type)
                    ) {
                        // if we have a key-list and the type is a dependency, we need to cache the whole type
                        Util.logger.info(`Caching dependent Metadata: ${type}`);
                        Util.logSubtypes(subTypeArr);
                        cacheResult = await MetadataTypeInfo[type].retrieveForCache(
                            null,
                            subTypeArr
                        );
                    } else if (
                        dependencies.includes(type) &&
                        Object.prototype.hasOwnProperty.call(
                            MetadataTypeInfo[type],
                            'retrieveSharedForCache'
                        )
                    ) {
                        // some types exist locally and shared from other BUs (parent and siblings). those need to be put into the cache or else we wont find them when looking for dependencies
                        // note: retrieveSharedForCache() returns a plain metadata map, not a {metadata: ...} wrapper
                        const cacheSharedResult =
                            await MetadataTypeInfo[type].retrieveSharedForCache();
                        cache.mergeMetadata(type, cacheSharedResult);
                    }
                    const keys = assetPlan
                        ? assetPlan.keys.filter((key) => key !== null)
                        : typeKeyMap[type];
                    Util.logger.info(
                        `Retrieving: ${type}` + (keys[0] === null ? '' : Util.getKeysString(keys))
                    );
                    if (changelogOnly) {
                        if (assetPlan) {
                            Util.logSubtypes(assetPlan.subTypes);
                        }
                        result = await MetadataTypeInfo[type].retrieveChangelog(
                            null,
                            assetPlan ? assetPlan.subTypes : subTypeArr
                        );
                    } else if (assetPlan) {
                        ({ result, retrieveError } = await this._retrieveAssets(assetPlan));
                    } else {
                        result = await Promise.all(
                            typeKeyMap[type].map((key) =>
                                MetadataTypeInfo[type].retrieve(
                                    this.savePath,
                                    null,
                                    subTypeArr,
                                    key
                                )
                            )
                        );
                    }
                    if (Array.isArray(result) && cacheResult !== null) {
                        // if we have a key-list and the type is a dependency, we need to cache the whole type
                        result = [cacheResult, ...result];
                    }
                    if (changelogOnly) {
                        // add folder to changelog
                        for (const key of Object.keys(result.metadata)) {
                            MetadataTypeInfo[type].setFolderPath(result.metadata[key]);
                        }
                    }
                }
                if (assetCacheResult?.metadata) {
                    // needs to run before adding the more complete retrieved items to the cache. These items were not requested and are hence not returned
                    cache.mergeMetadata(type, assetCacheResult.metadata);
                }
                if (result) {
                    if (Array.isArray(result)) {
                        for (const result_i of result) {
                            if (result_i?.metadata && Object.keys(result_i.metadata).length) {
                                cache.mergeMetadata(type, result_i.metadata);
                            }
                        }
                        if (
                            !retrieveError &&
                            (metadataTypes.includes(type) ||
                                metadataTypes.some((el) => el.startsWith(type + '-')))
                        ) {
                            retrieveChangelog[type] = result
                                .filter((el) => !!el)
                                .map((element) => element.metadata);
                        }
                    } else {
                        cache.mergeMetadata(type, result.metadata);
                        if (
                            metadataTypes.includes(type) ||
                            metadataTypes.some((el) => el.startsWith(type + '-'))
                        ) {
                            retrieveChangelog[type] = result.metadata;
                        }
                    }
                }
                if (retrieveError) {
                    // only throw this after everything that we did get was added to the cache
                    throw retrieveError;
                }
            } catch (ex) {
                if (this._isAuthError(ex)) {
                    // do not continue retrieving if we logged an authentication issue
                    Util.logger.error(ex.message);
                    break;
                } else {
                    Util.logger.errorStack(ex, ` - Retrieving ${type} failed`);
                }
            }
        }
        return retrieveChangelog;
    }

    /**
     * helper for Retriever.retrieve that retrieves assets by key and by subtype.
     * A failed retrieve does not stop the others unless the authentication failed
     *
     * @param {{subTypes: string[] | null, subTypesWithoutKeys: string[] | null, keys: string[]}} assetPlan result of _getAssetPlan
     * @returns {Promise.<{result: {metadata: MetadataTypeMap, type: string}[], retrieveError: Error | null}>} results in the order of the keys, undefined if failed; retrieveError: authentication error or else the first error
     */
    async _retrieveAssets({ subTypes, subTypesWithoutKeys, keys }) {
        let retrieveError = null;
        const hasAuthError = () => !!retrieveError && this._isAuthError(retrieveError);
        const retrieve = async (key) => {
            try {
                return await MetadataTypeInfo.asset.retrieve(
                    this.savePath,
                    null,
                    key === null ? subTypesWithoutKeys : subTypes,
                    key
                );
            } catch (ex) {
                if (!retrieveError || this._isAuthError(ex)) {
                    retrieveError = ex;
                }
            }
        };

        const result = [];
        const remainingKeys = keys.filter((key) => key !== null);
        // the first one runs alone because it caches selflinkedSubTypes. If that failed, the next one has to do it
        while (
            remainingKeys.length &&
            !hasAuthError() &&
            (!result.length || !cache.getCache()?.asset)
        ) {
            result.push(await retrieve(remainingKeys.shift()));
        }
        if (!hasAuthError()) {
            result.push(...(await Promise.all(remainingKeys.map((key) => retrieve(key)))));
        }
        // keys can be part of these subtypes: if this ran in parallel, the cleanup for a key could delete what was just saved here
        if (keys.includes(null) && !hasAuthError()) {
            result.push(await retrieve(null));
        }
        return { result, retrieveError };
    }

    /**
     * helper for Retriever.retrieve to find out if we should stop because the authentication failed
     *
     * @param {Error & {code?: string}} ex error
     * @returns {boolean} true if the authentication failed
     */
    _isAuthError(ex) {
        return (
            ex.code === 'invalid_client' || ex.message.startsWith('Client authentication failed.')
        );
    }

    /**
     * helper for Retriever.retrieve to ensure that folders are cached before assets are retrieved.
     * Types are sorted by their first subtype, which can be one that is only cached and hence does not need folders
     *
     * @param {Object.<string, string[]>} deployOrder sorted types with their subtypes
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {string[]} sorted types
     */
    _getRetrieveOrder(deployOrder, metadataTypes) {
        const types = Object.keys(deployOrder);
        const assetIndex = types.indexOf('asset');
        const folderIndex = types.indexOf('folder');
        if (
            assetIndex !== -1 &&
            folderIndex > assetIndex &&
            !this._isDependencyOnly('asset', deployOrder.asset, metadataTypes)
        ) {
            types.splice(folderIndex, 1);
            types.splice(assetIndex, 0, 'folder');
        }
        return types;
    }

    /**
     * helper for Retriever.retrieve to find out if a type is only a dependency of the types that shall be retrieved
     *
     * @param {string} type metadata type
     * @param {string[] | null} subTypeArr requested and dependent subtypes; null for the whole type
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {boolean} false if the type or at least one of its subtypes was requested
     */
    _isDependencyOnly(type, subTypeArr, metadataTypes) {
        if (metadataTypes.includes(type)) {
            return false;
        }
        // folders can be stored in folders of another subtype. Their subtypes have to be loaded together and hence only the first one is checked
        const subTypes = type === 'folder' ? subTypeArr?.slice(0, 1) : subTypeArr;
        return !subTypes?.some((subType) => metadataTypes.includes(`${type}-${subType}`));
    }

    /**
     * helper for Retriever.retrieve to separate requested asset subtypes from those that other types depend on
     *
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @param {TypeKeyCombo} typeKeyMap list of keys per type / subtype
     * @returns {{subTypes: string[] | null, subTypesWithoutKeys: string[] | null, keys: string[], cacheSubTypes: string[]}}
     * subTypes: requested subtypes; null for Asset's default;
     * subTypesWithoutKeys: requested subtypes that shall be retrieved completely; null for Asset's default;
     * keys: unique list of keys, ends on null if something shall be retrieved completely;
     * cacheSubTypes: subtypes that need to be cached because they are not retrieved completely
     */
    _getAssetPlan(metadataTypes, typeKeyMap) {
        const isWholeType = metadataTypes.includes('asset');
        const requestedTypes = isWholeType
            ? ['asset']
            : [...new Set(metadataTypes.filter((type) => type.startsWith('asset-')))];
        const getKeys = (type) => typeKeyMap[type] || [null];

        // assets are found by key independent of their subtype
        const keys = new Set(
            requestedTypes.flatMap((type) => getKeys(type)).filter((key) => key !== null)
        );
        const typesWithoutKeys = requestedTypes.filter((type) => getKeys(type).includes(null));
        if (typesWithoutKeys.length) {
            keys.add(null);
        }

        /** @type {string[] | null} */
        let subTypes = null;
        /** @type {string[] | null} */
        let subTypesWithoutKeys = null;
        if (!isWholeType) {
            subTypes = requestedTypes.map((type) => Util.getTypeAndSubType(type).subType);
            subTypesWithoutKeys = typesWithoutKeys.map(
                (type) => Util.getTypeAndSubType(type).subType
            );
        }

        const retrievedSubTypes =
            subTypesWithoutKeys ||
            (typesWithoutKeys.length ? MetadataTypeInfo.asset._getSubTypes() : []);
        const dependentSubTypes = metadataTypes
            .flatMap((type) => MetadataDefinitions[type.split('-', 1)[0]].dependencies)
            .filter((dependency) => dependency.startsWith('asset-'))
            .map((dependency) => Util.getTypeAndSubType(dependency).subType);
        const cacheSubTypes = [...new Set(dependentSubTypes)].filter(
            (subType) => !retrievedSubTypes.includes(subType)
        );

        return { subTypes, subTypesWithoutKeys, keys: [...keys], cacheSubTypes };
    }

    /**
     * helper for Retriever.retrieve to get all dependencies of the given types
     *
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {string[]} unique list dependent metadata types
     */
    _getTypeDependencies(metadataTypes) {
        let dependencies = [];
        for (const metadataType of metadataTypes) {
            const type = metadataType.split('-', 1)[0];
            // if they have dependencies then add a dependency pair for each type
            if (MetadataDefinitions[type].dependencies.length > 0) {
                dependencies.push(
                    ...MetadataDefinitions[type].dependencies.map((dep) => dep.split('-', 1)[0])
                );
            }
        }
        dependencies = [...new Set(dependencies)];
        return dependencies;
    }
}
