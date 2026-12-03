export default Asset;
export type BuObject = import("../../types/mcdev.d.js").BuObject;
export type CodeExtract = import("../../types/mcdev.d.js").CodeExtract;
export type CodeExtractItem = import("../../types/mcdev.d.js").CodeExtractItem;
export type MetadataTypeItem = import("../../types/mcdev.d.js").MetadataTypeItem;
export type MetadataTypeItemDiff = import("../../types/mcdev.d.js").MetadataTypeItemDiff;
export type MetadataTypeItemObj = import("../../types/mcdev.d.js").MetadataTypeItemObj;
export type MetadataTypeMap = import("../../types/mcdev.d.js").MetadataTypeMap;
export type SoapRequestParams = import("../../types/mcdev.d.js").SoapRequestParams;
export type TemplateMap = import("../../types/mcdev.d.js").TemplateMap;
export type TypeKeyCombo = import("../../types/mcdev.d.js").TypeKeyCombo;
export type AssetSubType = import("../../types/mcdev.d.js").AssetSubType;
export type AssetMap = import("../../types/mcdev.d.js").AssetMap;
export type AssetItem = import("../../types/mcdev.d.js").AssetItem;
export type AssetRequestParams = import("../../types/mcdev.d.js").AssetRequestParams;
export type ContentBlockConversionTypes = import("../../types/mcdev.d.js").ContentBlockConversionTypes;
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
declare class Asset extends MetadataType {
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
    static retrieve(retrieveDir: string, _: void | string[], subTypeArr?: string[], key?: string, loadShared?: boolean): Promise<{
        metadata: AssetMap;
        type: string;
    }>;
    /**
     * Retrieves asset metadata for caching
     *
     * @param {void | string[]} [_] parameter not used
     * @param {string[]} [subTypeArr] optionally limit to a single subtype
     * @param {void | string} [__] parameter not used
     * @param {boolean} [loadShared] optionally retrieve assets from other BUs that were shared with the current
     * @returns {Promise.<{metadata: AssetMap, type: string}>} Promise
     */
    static retrieveForCache(_?: void | string[], subTypeArr?: string[], __?: void | string, loadShared?: boolean): Promise<{
        metadata: AssetMap;
        type: string;
    }>;
    /**
     * helper for {@link Asset.retrieve} and Retriever.retrieve
     *
     * @returns {string[]} AssetSubType array
     */
    static _getSubTypes(): string[];
    /**
     * Returns Order in which metadata needs to be retrieved/deployed and skips components with missing components
     *
     * @param {AssetMap} metadataMap metadata thats about to be deployed
     * @param {string} deployDir directory where deploy metadata are saved
     * @returns {Promise.<AssetMap>} keyField => metadata map but sorted to ensure dependencies are deployed in correct order
     */
    static _getUpsertOrderAndSkipMissing(metadataMap: AssetMap, deployDir: string): Promise<AssetMap>;
    /**
     * MetadataType upsert, after retrieving from target and comparing to check if create or update operation is needed.
     *
     * @param {AssetMap} metadataMap metadata mapped by their keyField
     * @param {string} deployDir directory where deploy metadata are saved
     * @returns {Promise.<AssetMap>} keyField => metadata map
     */
    static upsert(metadataMap: AssetMap, deployDir: string): Promise<AssetMap>;
    /**
     * helper for {@link MetadataType.updateREST} and {@link MetadataType.updateSOAP}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @param {AssetItem} [metadata] like metadataEntry but before non-updateable fields were stripped
     * @returns {Promise.<object>} apiResponse, potentially modified
     */
    static postUpdateTasks(metadataEntry: MetadataTypeItem, apiResponse: object, metadata?: AssetItem): Promise<object>;
    /**
     * keys (prefixed with the BU's retrieve path) of assets that were updated and whose old files still need to be cleaned up
     *
     * @type {Set.<string>}
     */
    static _cleanupOnSave: Set<string>;
    /**
     * returns the retrieve path of the current BU
     *
     * @private
     * @returns {string} path to the retrieve folder of the current BU
     */
    private static _getBasePath;
    /**
     * Creates a single asset
     *
     * @param {AssetItem} metadata a single asset
     * @returns {Promise} Promise
     */
    static create(metadata: AssetItem): Promise<any>;
    /**
     * helper for {@link MetadataType.createREST}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @returns {Promise.<object>} apiResponse, potentially modified
     */
    static postCreateTasks(metadataEntry: MetadataTypeItem, apiResponse: object): Promise<object>;
    /**
     * Updates a single asset
     *
     * @param {AssetItem} metadata a single asset
     * @returns {Promise} Promise
     */
    static update(metadata: AssetItem): Promise<any>;
    /**
     * Retrieves Metadata of a specific asset type
     *
     * @param {string|string[]} subType group of similar assets to put in a folder (ie. images)
     * @param {string} [retrieveDir] target directory for saving assets
     * @param {string} [key] key/id/name to filter by
     * @param {boolean} [loadShared] optionally retrieve assets from other BUs that were shared with the current
     * @returns {Promise.<object[]>} Promise
     */
    static requestSubType(subType: string | string[], retrieveDir?: string, key?: string, loadShared?: boolean): Promise<object[]>;
    /**
     * Retrieves extended metadata (files or extended content) of asset
     *
     * @param {Array} items array of items to retrieve
     * @param {string} subType group of similar assets to put in a folder (ie. images)
     * @param {string} retrieveDir target directory for saving assets
     * @returns {Promise.<MetadataTypeMap>} Promise
     */
    static requestAndSaveExtended(items: any[], subType: string, retrieveDir: string): Promise<MetadataTypeMap>;
    /**
     * helper that reset the log level and prints errors
     *
     * @private
     * @param {'info'|'verbose'|'debug'|'error'} loggerLevelBak original logger level
     * @param {object[]} failed array of failed items
     */
    private static _resetLogLevel;
    /**
     * Some metadata types store their actual content as a separate file, e.g. images
     * This method retrieves these and saves them alongside the metadata json
     *
     * @param {AssetItem} metadata a single asset
     * @param {string} subType group of similar assets to put in a folder (ie. images)
     * @param {string} retrieveDir target directory for saving assets
     * @returns {Promise.<void>} -
     */
    static _retrieveExtendedFile(metadata: AssetItem, subType: string, retrieveDir: string): Promise<void>;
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
    static _readExtendedFileFromFS(metadata: AssetItem, subType: string, deployDir: string, pathOnly?: boolean): Promise<string>;
    /**
     * manages post retrieve steps
     *
     * @param {AssetItem} metadata a single asset
     * @returns {CodeExtractItem} metadata
     */
    static postRetrieveTasks(metadata: AssetItem): CodeExtractItem;
    /**
     * helper for {@link Asset}. finds active emails that reference the updated block
     *
     * @private
     * @param {AssetMap[]} blocks block metadata
     * @param {AssetMap} _foundEmails map of found emails
     * @param {Set} _searchedKeys set of searched block keys
     * @returns {Promise.<AssetMap[]>} - map of assets keyed by their keyField
     */
    private static _findEmailsUsingBlock;
    /**
     * helper for {@link Asset.postDeployTasks}. triggers a refresh of active triggerredSendDefinitions associated with the updated asset-email items. Gets executed if refresh option has been set.
     *
     * @private
     * @param {MetadataTypeMap} metadata metadata mapped by their keyField
     * @returns {Promise.<string[]>} Returns list of keys that were refreshed
     */
    private static _refreshTriggeredSend;
    /**
     * find the subType matching the extendedSubType
     *
     * @param {string} extendedSubType webpage, htmlblock, etc
     * @returns {string} subType: block, email, other, etc
     */
    static "__#private@#getMainSubtype"(extendedSubType: string): string;
    /**
     * determines the subtype of the current asset
     *
     * @private
     * @param {AssetItem} metadata a single asset
     * @returns {string} subtype
     */
    private static _getSubtype;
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
    static buildDefinitionForNested(templateDir: string, targetDir: string, metadata: AssetItem, templateVariables: TemplateMap, templateName: string): Promise<string[][]>;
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
    static _buildForNested(templateDir: string, targetDir: string | string[], metadata: AssetItem, templateVariables: TemplateMap, templateName: string, mode: "definition" | "template"): Promise<string[][]>;
    /**
     * generic script that retrieves the folder path from cache and updates the given metadata with it after retrieve
     *
     * @param {MetadataTypeItem} metadata a single script activity definition
     * @param {boolean} [hideWarning] when checking content blocks we do want to set the folder path but if we cant, lets not cludder the log with warnings about it
     */
    static setFolderPath(metadata: MetadataTypeItem, hideWarning?: boolean): void;
    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {Promise.<void>} fileList for templating (disregarded during deployment)
     */
    static _preDeployTasksBocks(metadata: AssetItem): Promise<void>;
    /**
     * helper for {@link Asset.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {object} metadataSlots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @returns {Promise.<void>} -
     */
    static _preDeployTasksBocks_slots(metadataSlots: object): Promise<void>;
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
    static _mergeCode(metadata: AssetItem, deployDir: string, subType: string, templateName?: string, fileListOnly?: boolean): Promise<CodeExtract[]>;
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
    static _mergeCode_slots(prefix: string, metadataSlots: object, readDirArr: string[], subtypeExtension: string, subDirArr: string[], fileList: object[], customerKey: string, templateName?: string, fileListOnly?: boolean): Promise<void>;
    /**
     * helper for {@link Asset.postRetrieveTasks} that finds code content in JSON and extracts it
     * to allow saving that separately and formatted
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {{channel: 'push' | 'sms' | 'inApp', field: 'display:title' | 'display:message', companion: 'display:title:display' | 'display:message:display', data: object}[]} editable mobile fields
     */
    static _getMobileCodeFields(metadata: AssetItem): {
        channel: "push" | "sms" | "inApp";
        field: "display:title" | "display:message";
        companion: "display:title:display" | "display:message:display";
        data: object;
    }[];
    /**
     * Escape literal mobile source for an existing HTML text slot, without rendering it.
     *
     * @param {string} value source text
     * @returns {string} escaped text
     */
    static _escapeMobilePreview(value: string): string;
    /**
     * Escape a URL for the generated unquoted CSS url slot, including HTML style boundaries.
     *
     * @param {string} value source URL
     * @returns {string} escaped CSS URL
     */
    static _escapeMobilePreviewUrl(value: string): string;
    /**
     * Tokenize only known, source-equal mobile preview text slots before extracting source.
     *
     * @param {AssetItem} metadata asset with inline source
     * @returns {void} -
     */
    static _tokenizeMobilePreview(metadata: AssetItem): void;
    /**
     * Replace an exact source value with whitespace allowed only outside that value.
     *
     * @param {string} slot complete preview slot
     * @param {string} source escaped source or field token
     * @param {string} replacement updated slot value
     * @returns {string} slot with external padding preserved
     */
    static _replaceMobilePreviewPadding(slot: string, source: string, replacement: string): string;
    /**
     * Replace text only in recognized mobile preview slots, preserving wrapper bytes.
     *
     * @param {string} content preview HTML
     * @param {'push' | 'sms' | 'inApp'} channel mobile view
     * @param {(text: string, field: 'display:title' | 'display:subtitle' | 'display:message' | 'button1:title' | 'button2:title' | 'display:media:url', context?: 'url' | 'padded') => string} replaceSlot slot replacement
     * @returns {string} updated HTML
     */
    static _replaceMobilePreviewSlots(content: string, channel: "push" | "sms" | "inApp", replaceSlot: (text: string, field: "display:title" | "display:subtitle" | "display:message" | "button1:title" | "button2:title" | "display:media:url", context?: "url" | "padded") => string): string;
    /**
     * Restore mapped preview slots after final source merging, never during Mustache builds.
     *
     * @param {AssetItem} metadata asset with merged source
     * @returns {void} -
     */
    static _restoreMobilePreview(metadata: AssetItem): void;
    /**
     * Extract editable source into sidecars.
     *
     * @param {AssetItem} metadata a single asset definition
     * @returns {CodeExtractItem} extracted source and JSON
     */
    static _extractCode(metadata: AssetItem): CodeExtractItem;
    /**
     * helper for {@link Asset.postRetrieveTasks} via {@link Asset._extractCode}
     *
     * @param {string} prefix usually the customerkey
     * @param {object} metadataSlots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @param {object[]} codeArr to be extended array for extracted code
     * @returns {void}
     */
    static _extractCode_slots(prefix: string, metadataSlots: object, codeArr: object[]): void;
    /**
     * helper for {@link Asset.getJsonFromFS} that reads the file system for metadata files
     *
     * @param {string} currentdir directory to scan
     * @param {string} subtype single subtype of asset
     * @param {MetadataTypeMap} fileName2FileContent fileName => fileContent map
     */
    static _getJsonFromFS(currentdir: string, subtype: string, fileName2FileContent: MetadataTypeMap): Promise<void>;
    /**
     * optional method used for some types to try a different folder structure
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string[]} typeDirArr current subdir for this type
     * @param {string} templateName name of the metadata template
     * @param {string} fileName name of the metadata template file w/o extension
     * @returns {Promise.<string>} metadata in string form
     */
    static readSecondaryFolder(templateDir: string, typeDirArr: string[], templateName: string, fileName: string): Promise<string>;
    /**
     * helper for {@link Asset.getFilesToCommit}, {@link Asset.postDeleteTasks} and {@link Asset.saveToDisk}
     * finds all files of one asset in the retrieve folder
     *
     * @private
     * @param {string} key customerkey of the asset
     * @param {string} basePath retrieve path of the current BU
     * @returns {Promise.<{files: string[], codeFiles: string[], ownFolder?: string, binaryFile?: string}>} all files of the asset (json, extracted code and binary), only the extracted code files (incl. other extensions of the same name), the asset's own folder if it has one and the binary file if it has one
     */
    private static _getFilesOfKey;
    /**
     * helper to allow us to select single metadata entries via REST
     *
     * @private
     * @param {string} key customer key
     * @returns {Promise.<string>} id value or null
     */
    private static _getIdForSingleRetrieve;
    /**
     * helper to allow us to select single metadata entries via REST
     *
     * @private
     * @param {string} id id field
     * @returns {Promise.<string>} key value or null
     */
    private static _getKeyForSingleRetrieve;
    /**
     * clean up after deleting a metadata item
     * cannot use the generic method due to the complexity of how assets are saved to disk
     *
     * @param {string} key Identifier of metadata item
     * @returns {Promise.<void>} -
     */
    static postDeleteTasks(key: string): Promise<void>;
    /**
     * get name & key for provided id
     *
     * @param {string} id Identifier of metadata
     * @returns {Promise.<{key:string, name:string, path:string, folder:string, mid:number, error:string, isShared:boolean}>} key, name and path of metadata; null if not found
     */
    static resolveId(id: string): Promise<{
        key: string;
        name: string;
        path: string;
        folder: string;
        mid: number;
        error: string;
        isShared: boolean;
    }>;
    /**
     * helper for {@link Asset.resolveId} that finds the path to the asset's code
     *
     * @param {string} subType asset subtype
     * @param {object} item api response for metadata
     * @param {string} buName owner business unit name
     * @returns {Promise.<string>} path to the asset's code
     */
    static "__#private@#getPath"(subType: string, item: object, buName: string): Promise<string>;
    /**
     * helper for {@link Asset.resolveId} that loads the JSON file for the asset
     *
     * @param {string} subType asset subtype
     * @param {object} item api response for metadata
     * @returns {Promise.<object>} JS object of the asset we loaded from disk
     */
    static "__#private@#getJson"(subType: string, item: object): Promise<object>;
    /**
     *
     * @param {MetadataTypeItem} item single metadata item
     * @param {string} retrieveDir directory where metadata is saved
     * @param {Set.<string>} [findAssetKeys] list of keys that were found referenced via ContentBlockByX; if set, method only gets keys and runs no updates
     * @returns {Promise.<MetadataTypeItem>} key of the item that was updated
     */
    static replaceCbReference(item: MetadataTypeItem, retrieveDir: string, findAssetKeys?: Set<string>): Promise<MetadataTypeItem>;
    /**
     *
     * @param {string[]} keyArr limit retrieval to given metadata type
     * @param {string} retrieveDir retrieve dir including cred and bu
     * @param {Set.<string>} findAssetKeys list of keys that were found referenced via ContentBlockByX; if set, method only gets keys and runs no updates
     * @returns {Promise.<Set.<string>>} found asset keys
     */
    static getCbReferenceKeys(keyArr: string[], retrieveDir: string, findAssetKeys: Set<string>): Promise<Set<string>>;
    /**
     * @param {object} slots metadata.views.html.slots or deeper slots.<>.blocks.<>.slots
     * @param {string[]} dependentKeyArr list of found keys
     */
    static _getDependentFilesExtra(slots: object, dependentKeyArr: string[]): void;
    /**
     * Collect content strings from an asset and its nested views, slots and blocks.
     *
     * @param {object} item asset or nested content node
     * @returns {string[]} content strings available in the query response
     */
    static _getReferenceContents(item: object): string[];
    /**
     * Match literal first arguments only, without evaluating dynamic expressions.
     *
     * @param {string} content asset content
     * @param {{key: Set.<string>, id: Set.<string>, name: Set.<string>}} references target identifiers
     * @returns {boolean} whether the content references a target block
     */
    static _hasLiteralBlockReference(content: string, references: {
        key: Set<string>;
        id: Set<string>;
        name: Set<string>;
    }): boolean;
    /**
     * Finds emails in running journeys, filters out the ones that reference the block (if it's a block) and refreshes related TSDs
     *
     * @param {string[]} keyArr metadata keys
     * @returns {Promise.<string[]>} Returns list of keys that were refreshed
     */
    static refresh(keyArr: string[]): Promise<string[]>;
    /**
     * enables metadata definitions required for sharing assets
     *
     * @param {boolean} keepSharingInfo true to enable, false to disable
     * @returns {void}
     */
    static _toggleShareAssetTemplating(keepSharingInfo: boolean): void;
}
declare namespace Asset {
    let getJsonFromFSCache: {
        [x: string]: any;
    };
    let definition: {
        bodyIteratorField: string;
        dependencies: string[];
        dependencyGraph: {
            asset: string[];
        };
        folderType: string;
        hasExtended: boolean;
        idField: string;
        keyIsFixed: boolean;
        keyField: string;
        nameField: string;
        folderIdField: string;
        createdDateField: string;
        createdNameField: string;
        lastmodDateField: string;
        lastmodNameField: string;
        restPagination: boolean;
        maxKeyLength: number;
        type: string;
        typeDescription: string;
        typeRetrieveByDefault: string[];
        typeCdpByDefault: boolean;
        typeName: string;
        stringifyFieldsBeforeTemplate: string[];
        allowMatchingByName: boolean;
        fields: {
            activeDate: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            allowedBlocks: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            assetType: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'assetType.displayName': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'assetType.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'assetType.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            availableViews: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            modelVersion: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            blocks: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            businessUnitAvailability: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability.%': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability[].view': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability[].update': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability[].delete': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability[].memberId': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'businessUnitAvailability[].transferOwnership': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            sharingProperties: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'sharingProperties.localAssets': {
                skipValidation: boolean;
            };
            'sharingProperties.sharedWith': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'sharingProperties.sharedFrom': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'sharingProperties.sharedFromMID': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'sharingProperties.sharingType': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            category: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'category.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'category.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'category.parentId': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            channels: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            content: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'content.url': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            contentType: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'createdBy.email': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'createdBy.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'createdBy.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'createdBy.userId': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            createdDate: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            customerKey: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            customFields: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.campaigns': {
                skipValidation: boolean;
            };
            'data.approvals': {
                skipValidation: boolean;
            };
            'data.email': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.email.attributes': {
                skipValidation: boolean;
            };
            'data.email.legacy': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.email.options': {
                skipValidation: boolean;
            };
            'data.portfolio': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.site': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.site.content': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'data.site.content.url': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            description: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            design: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            enterpriseId: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            file: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.fileName': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.extension': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.externalUrl': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.fileSize': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.fileCreatedDate': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.width': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.height': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'fileProperties.publishedURL': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            id: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            legacyData: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            locked: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            maxBlocks: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            memberId: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            meta: {
                skipValidation: boolean;
            };
            minBlocks: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'modifiedBy.email': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'modifiedBy.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'modifiedBy.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'modifiedBy.userId': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            modifiedDate: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            name: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            objectID: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            owner: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'owner.email': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'owner.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'owner.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'owner.userId': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            slots: {
                skipValidation: boolean;
            };
            'status.id': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            'status.name': {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            superContent: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            tags: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            template: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            thumbnail: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            version: {
                isCreateable: boolean;
                isUpdateable: boolean;
                retrieving: boolean;
                template: boolean;
            };
            views: {
                skipValidation: boolean;
            };
            r__folder_Path: {
                skipValidation: boolean;
            };
        };
        subTypes: string[];
        crosslinkedSubTypes: string[];
        selflinkedSubTypes: string[];
        binarySubtypes: string[];
        extendedSubTypes: {
            archive: string[];
            asset: string[];
            package: string[];
            audio: string[];
            block: string[];
            webstudio: string[];
            code: string[];
            document: string[];
            image: string[];
            email: string[];
            mobile: string[];
            other: string[];
            rawimage: string[];
            template: string[];
            textfile: string[];
            video: string[];
        };
        typeMapping: {
            asset: number;
            file: number;
            block: number;
            template: number;
            message: number;
            custom: number;
            default: number;
            image: number;
            rawimage: number;
            video: number;
            document: number;
            audio: number;
            archive: number;
            code: number;
            textfile: number;
            ai: number;
            psd: number;
            pdd: number;
            eps: number;
            gif: number;
            jpe: number;
            jpeg: number;
            jpg: number;
            jp2: number;
            jpx: number;
            pict: number;
            pct: number;
            png: number;
            tif: number;
            tiff: number;
            tga: number;
            bmp: number;
            wmf: number;
            vsd: number;
            pnm: number;
            pgm: number;
            pbm: number;
            ppm: number;
            svg: number;
            '3fr': number;
            ari: number;
            arw: number;
            bay: number;
            cap: number;
            crw: number;
            cr2: number;
            dcr: number;
            dcs: number;
            dng: number;
            drf: number;
            eip: number;
            erf: number;
            fff: number;
            iiq: number;
            k25: number;
            kdc: number;
            mef: number;
            mos: number;
            mrw: number;
            nef: number;
            nrw: number;
            orf: number;
            pef: number;
            ptx: number;
            pxn: number;
            raf: number;
            raw: number;
            rw2: number;
            rwl: number;
            rwz: number;
            srf: number;
            sr2: number;
            srw: number;
            x3f: number;
            '3gp': number;
            '3gpp': number;
            '3g2': number;
            '3gp2': number;
            asf: number;
            avi: number;
            m2ts: number;
            mts: number;
            dif: number;
            dv: number;
            mkv: number;
            mpg: number;
            f4v: number;
            flv: number;
            mjpg: number;
            mjpeg: number;
            mxf: number;
            mpeg: number;
            mp4: number;
            m4v: number;
            mp4v: number;
            mov: number;
            swf: number;
            wmv: number;
            rm: number;
            ogv: number;
            indd: number;
            indt: number;
            incx: number;
            wwcx: number;
            doc: number;
            docx: number;
            dot: number;
            dotx: number;
            mdb: number;
            mpp: number;
            ics: number;
            xls: number;
            xlsx: number;
            xlk: number;
            xlsm: number;
            xlt: number;
            xltm: number;
            csv: number;
            tsv: number;
            tab: number;
            pps: number;
            ppsx: number;
            ppt: number;
            pptx: number;
            pot: number;
            thmx: number;
            pdf: number;
            ps: number;
            qxd: number;
            rtf: number;
            sxc: number;
            sxi: number;
            sxw: number;
            odt: number;
            ods: number;
            ots: number;
            odp: number;
            otp: number;
            epub: number;
            dvi: number;
            key: number;
            keynote: number;
            pez: number;
            aac: number;
            m4a: number;
            au: number;
            aif: number;
            aiff: number;
            aifc: number;
            mp3: number;
            wav: number;
            wma: number;
            midi: number;
            oga: number;
            ogg: number;
            ra: number;
            vox: number;
            voc: number;
            '7z': number;
            arj: number;
            bz2: number;
            cab: number;
            gz: number;
            gzip: number;
            iso: number;
            lha: number;
            sit: number;
            tgz: number;
            jar: number;
            rar: number;
            tar: number;
            zip: number;
            gpg: number;
            htm: number;
            html: number;
            xhtml: number;
            xht: number;
            css: number;
            less: number;
            sass: number;
            js: number;
            json: number;
            atom: number;
            rss: number;
            xml: number;
            xsl: number;
            xslt: number;
            md: number;
            markdown: number;
            as: number;
            fla: number;
            eml: number;
            text: number;
            txt: number;
            freeformblock: number;
            textblock: number;
            htmlblock: number;
            textplusimageblock: number;
            imageblock: number;
            abtestblock: number;
            dynamicblock: number;
            stylingblock: number;
            einsteincontentblock: number;
            webpage: number;
            webtemplate: number;
            templatebasedemail: number;
            htmlemail: number;
            textonlyemail: number;
            socialshareblock: number;
            socialfollowblock: number;
            buttonblock: number;
            layoutblock: number;
            defaulttemplate: number;
            smartcaptureblock: number;
            smartcaptureformfieldblock: number;
            smartcapturesubmitoptionsblock: number;
            slotpropertiesblock: number;
            externalcontentblock: number;
            codesnippetblock: number;
            rssfeedblock: number;
            formstylingblock: number;
            referenceblock: number;
            imagecarouselblock: number;
            customblock: number;
            liveimageblock: number;
            livesettingblock: number;
            contentmap: number;
            enhanceddynamicblock: number;
            jsonmessage: number;
            jbtemplate: number;
            icemailformblock: number;
            iccloudpageblock: number;
            einsteincontentselectionblock: number;
            jsonmessagetemplate: number;
            packagedefinition: number;
            packagedeployment: number;
            einsteincontenttesting: number;
            coderesource: number;
            jscoderesource: number;
            csscoderesource: number;
            jsoncoderesource: number;
            rsscoderesource: number;
            textcoderesource: number;
            xmlcoderesource: number;
            cloudpages: number;
            landingpage: number;
            microsite: number;
            interactivecontent: number;
        };
    };
}
import MetadataType from './MetadataType.js';
//# sourceMappingURL=Asset.d.ts.map