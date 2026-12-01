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
    constructor(properties: Mcdevrc, buObject: BuObject);
    buObject: import("../types/mcdev.d.js").BuObject;
    properties: import("../types/mcdev.d.js").Mcdevrc;
    retrieveDir: string;
    savePath: string;
    /**
     * Retrieve metadata of specified types into local file system and Retriever.metadata
     *
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @param {string[] | TypeKeyCombo} [namesOrKeys] list of keys or type-key map for retrieval
     * @param {boolean} [changelogOnly] skip saving, only create json in memory
     * @returns {Promise.<MultiMetadataTypeList>} Promise of a list of retrieved items grouped by type {automation:[...], query:[...]}
     */
    retrieve(metadataTypes: string[], namesOrKeys?: string[] | TypeKeyCombo, changelogOnly?: boolean): Promise<MultiMetadataTypeList>;
    /**
     * helper for Retriever.retrieve that retrieves assets by key and by subtype.
     * A failed retrieve does not stop the others unless the authentication failed
     *
     * @param {{subTypes: string[] | null, subTypesWithoutKeys: string[] | null, keys: string[]}} assetPlan result of _getAssetPlan
     * @returns {Promise.<{result: {metadata: MetadataTypeMap, type: string}[], retrieveError: Error | null}>} results in the order of the keys, undefined if failed; retrieveError: authentication error or else the first error
     */
    _retrieveAssets({ subTypes, subTypesWithoutKeys, keys }: {
        subTypes: string[] | null;
        subTypesWithoutKeys: string[] | null;
        keys: string[];
    }): Promise<{
        result: {
            metadata: MetadataTypeMap;
            type: string;
        }[];
        retrieveError: Error | null;
    }>;
    /**
     * helper for Retriever.retrieve to find out if we should stop because the authentication failed
     *
     * @param {Error & {code?: string}} ex error
     * @returns {boolean} true if the authentication failed
     */
    _isAuthError(ex: Error & {
        code?: string;
    }): boolean;
    /**
     * helper for Retriever.retrieve to ensure that folders are cached before assets are retrieved.
     * Types are sorted by their first subtype, which can be one that is only cached and hence does not need folders
     *
     * @param {Object.<string, string[]>} deployOrder sorted types with their subtypes
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {string[]} sorted types
     */
    _getRetrieveOrder(deployOrder: {
        [x: string]: string[];
    }, metadataTypes: string[]): string[];
    /**
     * helper for Retriever.retrieve to find out if a type is only a dependency of the types that shall be retrieved
     *
     * @param {string} type metadata type
     * @param {string[] | null} subTypeArr requested and dependent subtypes; null for the whole type
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {boolean} false if the type or at least one of its subtypes was requested
     */
    _isDependencyOnly(type: string, subTypeArr: string[] | null, metadataTypes: string[]): boolean;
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
    _getAssetPlan(metadataTypes: string[], typeKeyMap: TypeKeyCombo): {
        subTypes: string[] | null;
        subTypesWithoutKeys: string[] | null;
        keys: string[];
        cacheSubTypes: string[];
    };
    /**
     * helper for Retriever.retrieve to get all dependencies of the given types
     *
     * @param {string[]} metadataTypes list of metadata types to retrieve; can include subtypes!
     * @returns {string[]} unique list dependent metadata types
     */
    _getTypeDependencies(metadataTypes: string[]): string[];
}
export type BuObject = import("../types/mcdev.d.js").BuObject;
export type CodeExtract = import("../types/mcdev.d.js").CodeExtract;
export type CodeExtractItem = import("../types/mcdev.d.js").CodeExtractItem;
export type Mcdevrc = import("../types/mcdev.d.js").Mcdevrc;
export type MetadataTypeItem = import("../types/mcdev.d.js").MetadataTypeItem;
export type MetadataTypeItemDiff = import("../types/mcdev.d.js").MetadataTypeItemDiff;
export type MetadataTypeItemObj = import("../types/mcdev.d.js").MetadataTypeItemObj;
export type MetadataTypeMap = import("../types/mcdev.d.js").MetadataTypeMap;
export type MetadataTypeMapObj = import("../types/mcdev.d.js").MetadataTypeMapObj;
export type MultiMetadataTypeList = import("../types/mcdev.d.js").MultiMetadataTypeList;
export type MultiMetadataTypeMap = import("../types/mcdev.d.js").MultiMetadataTypeMap;
export type SoapRequestParams = import("../types/mcdev.d.js").SoapRequestParams;
export type TypeKeyCombo = import("../types/mcdev.d.js").TypeKeyCombo;
//# sourceMappingURL=Retriever.d.ts.map