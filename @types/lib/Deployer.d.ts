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
 * @typedef {import('../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../types/mcdev.d.js').TemplateMap} TemplateMap
 * @typedef {import('../types/mcdev.d.js').MultiMetadataTypeMap} MultiMetadataTypeMap
 * @typedef {import('../types/mcdev.d.js').TypeKeyCombo} TypeKeyCombo
 *
 * @typedef {import('../types/mcdev.d.js').ListMap} ListMap
 */
/**
 * Reads metadata from local directory and deploys it to specified target business unit.
 * Source and target business units are also compared before the deployment to apply metadata specific patches.
 */
export default class Deployer {
    /**
     * state of the deploy run that is currently executed for one BU; null outside of a deploy run.
     * - failed: keys per type that could not be deployed in this run
     * - references: per type and key, the keys of other items that the item references via its r__<type>_key fields
     * - items: the items being deployed, per type and key in the deploy package; deploy writes the final key into them (--keySuffix, --changeKeyField, --changeKeyValue)
     *
     * @type {{buPath: string, failed: Object.<string, Set.<string>>, references: Object.<string, Object.<string, {type: string, key: string}[]>>, items: MultiMetadataTypeMap} | null}
     */
    static deployRun: {
        buPath: string;
        failed: {
            [x: string]: Set<string>;
        };
        references: {
            [x: string]: {
                [x: string]: {
                    type: string;
                    key: string;
                }[];
            };
        };
        items: MultiMetadataTypeMap;
    } | null;
    /**
     * Deploys all metadata located in the 'deploy' directory to the specified business unit
     *
     * @param {string} businessUnit references credentials from properties.json
     * @param {string[] | TypeKeyCombo} [selectedTypesArr] limit deployment to given metadata type
     * @param {string[]} [keyArr] limit deployment to given metadata keys
     * @returns {Promise.<Object.<string, MultiMetadataTypeMap>>} deployed metadata per BU (first key: bu name, second key: metadata type)
     */
    static deploy(businessUnit: string, selectedTypesArr?: string[] | TypeKeyCombo, keyArr?: string[]): Promise<{
        [x: string]: MultiMetadataTypeMap;
    }>;
    /**
     * helper for {@link Deployer.deploy}
     *
     * @param {string} cred name of Credential
     * @param {string} bu name of BU
     * @param {Mcdevrc} properties General configuration to be used in retrieve
     * @param {string[] | TypeKeyCombo} [typeArr] limit deployment to given metadata type
     * @param {string[]} [keyArr] limit deployment to given metadata keys
     * @returns {Promise.<MultiMetadataTypeMap>} ensure that BUs are worked on sequentially
     */
    static _deployBU(cred: string, bu: string, properties: Mcdevrc, typeArr?: string[] | TypeKeyCombo, keyArr?: string[]): Promise<MultiMetadataTypeMap>;
    /**
     * helper for {@link Deployer._deploy} that lists, per item, the keys of other items it references via r__<type>_key fields or r__type + r__key pairs (automation activities)
     *
     * @param {MultiMetadataTypeMap} metadata items to deploy
     * @returns {Object.<string, Object.<string, {type: string, key: string}[]>>} references per type and key
     */
    static _collectReferences(metadata: MultiMetadataTypeMap): {
        [x: string]: {
            [x: string]: {
                type: string;
                key: string;
            }[];
        };
    };
    /**
     * helper for {@link Deployer._deploy} that records which items of a type were not deployed after errors were logged for that type
     *
     * @param {string} type metadata type
     * @param {string[]} keysToDeploy keys of the items that were meant to be deployed
     * @param {MetadataTypeMap} result items returned by the deploy of that type
     * @returns {void}
     */
    static _registerFailedItems(type: string, keysToDeploy: string[], result: MetadataTypeMap): void;
    /**
     * Returns the items that failed in the current deploy run and that the given item depends on,
     * either directly or through other items of the same deploy run.
     * Used to skip post-deploy actions like publishing journeys or scheduling automations.
     *
     * @param {string} type metadata type of the item
     * @param {string} key key of the item as found in the deploy package
     * @returns {string[]} failed items in the form type:"key"; empty if nothing failed or no deploy run is active
     */
    static getFailedDependencies(type: string, key: string): string[];
    /**
     * helper for {@link Deployer._registerFailedItems} that returns the key an item got during deploy (--keySuffix, --changeKeyField, --changeKeyValue)
     *
     * @param {string} type metadata type of the item
     * @param {string} packageKey key of the item in the deploy package
     * @returns {string} key of the item after deploy
     */
    static _getDeployedKey(type: string, packageKey: string): string;
    /**
     * helper for {@link Deployer.getFailedDependencies} that maps the key an item got during deploy (--keySuffix, --changeKeyField, --changeKeyValue) back to its key in the deploy package
     *
     * @param {string} type metadata type of the item
     * @param {string} key key of the item after deploy or in the deploy package
     * @returns {string} key of the item in the deploy package
     */
    static _getPackageKey(type: string, key: string): string;
    /**
     * Logs items whose post-deploy action was skipped because items they depend on failed in this deploy run,
     * followed by the command to run once the failed items were fixed. Sets a non-zero exit code.
     *
     * @param {string} type metadata type of the skipped items
     * @param {'publish'|'schedule'|'execute'} action skipped action, matching the mcdev command to run it later
     * @param {Object.<string, string[]>} skipped failed dependencies per skipped key (see {@link Deployer.getFailedDependencies})
     * @returns {void}
     */
    static logSkippedItems(type: string, action: "publish" | "schedule" | "execute", skipped: {
        [x: string]: string[];
    }): void;
    /**
     * Filters out items whose dependencies failed in the current deploy run, logs them via {@link Deployer.logSkippedItems},
     * and returns the remaining keys.
     *
     * @param {string} type metadata type of the items
     * @param {'publish'|'schedule'|'execute'} action skipped action, matching the mcdev command to run it later
     * @param {string[]} keys keys to check
     * @returns {string[]} keys without failed dependencies
     */
    static filterSkippedItems(type: string, action: "publish" | "schedule" | "execute", keys: string[]): string[];
    /**
     * Returns metadata of a business unit that is saved locally
     *
     * @param {string} deployDir root directory of metadata.
     * @param {string[]} [typeArr] limit deployment to given metadata type
     * @param {boolean} [listBadKeys] do not print errors, used for badKeys()
     * @returns {Promise.<MultiMetadataTypeMap>} Metadata of BU in local directory
     */
    static readBUMetadata(deployDir: string, typeArr?: string[], listBadKeys?: boolean): Promise<MultiMetadataTypeMap>;
    /**
     * parses asset metadata to auto-create folders in target folder
     *
     * @param {string} deployDir root directory of metadata.
     * @param {MultiMetadataTypeMap} metadata list of metadata
     * @param {string[]} metadataTypeArr list of metadata types
     * @returns {Promise.<object>} folder metadata
     */
    static createFolderDefinitions(deployDir: string, metadata: MultiMetadataTypeMap, metadataTypeArr: string[]): Promise<object>;
    /**
     * Creates a Deployer, uses v2 auth if v2AuthOptions are passed.
     *
     * @param {Mcdevrc} properties General configuration to be used in retrieve
     * @param {BuObject} buObject properties for auth
     */
    constructor(properties: Mcdevrc, buObject: BuObject);
    buObject: import("../types/mcdev.d.js").BuObject;
    properties: import("../types/mcdev.d.js").Mcdevrc;
    deployDir: string;
    retrieveDir: string;
    /**
     * Deploy all metadata that is located in the deployDir
     *
     * @param {string[] | TypeKeyCombo} [types] limit deployment to given metadata type (can include subtype)
     * @param {string[]} [keyArr] limit deployment to given metadata keys
     * @returns {Promise.<MultiMetadataTypeMap>} Promise of all deployed metadata
     */
    _deploy(types?: string[] | TypeKeyCombo, keyArr?: string[]): Promise<MultiMetadataTypeMap>;
    /** @type {MultiMetadataTypeMap} */
    metadata: MultiMetadataTypeMap;
    /**
     * helper for {@link Deployer._deploy} that adds needed asset subtypes to the cache that were not loaded yet:
     * those of to-be-deployed assets and those that other to-be-deployed types depend on.
     * Existing assets that are missing in the cache would be created again instead of updated
     *
     * @param {string[] | null} cachedSubTypes already cached subtypes; null for Asset's default
     * @param {string[]} deployTypes list of metadata types to deploy; can include subtypes!
     * @returns {Promise.<void>} -
     */
    _cacheMissingAssetSubTypes(cachedSubTypes: string[] | null, deployTypes: string[]): Promise<void>;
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
export type SoapRequestParams = import("../types/mcdev.d.js").SoapRequestParams;
export type TemplateMap = import("../types/mcdev.d.js").TemplateMap;
export type MultiMetadataTypeMap = import("../types/mcdev.d.js").MultiMetadataTypeMap;
export type TypeKeyCombo = import("../types/mcdev.d.js").TypeKeyCombo;
export type ListMap = import("../types/mcdev.d.js").ListMap;
//# sourceMappingURL=Deployer.d.ts.map