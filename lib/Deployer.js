'use strict';

import MetadataTypeInfo from './MetadataTypeInfo.js';
import path from 'node:path';
import Cli from './util/cli.js';
import { Util } from './util/util.js';
import File from './util/file.js';
import config from './util/config.js';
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
    static deployRun = null;

    /**
     * Creates a Deployer, uses v2 auth if v2AuthOptions are passed.
     *
     * @param {Mcdevrc} properties General configuration to be used in retrieve
     * @param {BuObject} buObject properties for auth
     */
    constructor(properties, buObject) {
        this.buObject = buObject;
        this.properties = properties;
        this.deployDir = File.normalizePath([
            properties.directories.deploy,
            buObject.credential,
            buObject.businessUnit,
        ]);
        this.retrieveDir = File.normalizePath([
            properties.directories.retrieve,
            buObject.credential,
            buObject.businessUnit,
        ]);
        // prep folders for auto-creation
        MetadataTypeInfo.folder.client = auth.getSDK(buObject);
        MetadataTypeInfo.folder.buObject = buObject;
        MetadataTypeInfo.folder.properties = properties;
    }

    /**
     * Deploys all metadata located in the 'deploy' directory to the specified business unit
     *
     * @param {string} businessUnit references credentials from properties.json
     * @param {string[] | TypeKeyCombo} [selectedTypesArr] limit deployment to given metadata type
     * @param {string[]} [keyArr] limit deployment to given metadata keys
     * @returns {Promise.<Object.<string, MultiMetadataTypeMap>>} deployed metadata per BU (first key: bu name, second key: metadata type)
     */
    static async deploy(businessUnit, selectedTypesArr, keyArr) {
        Util.logger.info('mcdev:: Deploy');
        /** @type {Object.<string, MultiMetadataTypeMap>} */
        const buMultiMetadataTypeMap = {};
        const properties = await config.getProperties();
        if (!properties) {
            return;
        }
        const deployDirBak = properties.directories.deploy;
        if (Util.OPTIONS.fromRetrieve) {
            properties.directories.deploy = properties.directories.retrieve;
        }
        if (selectedTypesArr) {
            for (const selectedType of Array.isArray(selectedTypesArr)
                ? selectedTypesArr
                : Object.keys(selectedTypesArr)) {
                if (!Util._isValidType(selectedType)) {
                    return;
                }
            }
        }
        if (Util.OPTIONS.fromRetrieve) {
            // check if either type & key or typeKeyCombo including keys was supplied
            // we dont want to allow deploying without key from the retrieve dir for safety reasons
            let keysFound = false;
            if (
                Array.isArray(selectedTypesArr) &&
                selectedTypesArr.length &&
                Array.isArray(keyArr) &&
                keyArr.length
            ) {
                // check legacy way of passing in type(s) and key(s)
                keysFound = true;
            } else if (
                selectedTypesArr &&
                !Array.isArray(selectedTypesArr) &&
                Object.values(selectedTypesArr).length
            ) {
                // TypeKeyCombo - a single null value (== no keys for one type) should lead to the error
                keysFound = true;
                for (const keys of Object.values(selectedTypesArr)) {
                    if (keys === null) {
                        keysFound = false;
                        break;
                    }
                }
            }
            if (!keysFound) {
                Util.logger.error('type & key need to be defined to deploy from retrieve folder');
                return;
            }
        }
        let counter_credBu = 0;
        if (businessUnit === '*') {
            if (Util.OPTIONS.changeKeyValue) {
                Util.logger.error('--changeKeyValue is not supported for deployments to all BUs');
                return;
            }
            // all credentials and all BUs shall be deployed to
            const deployFolders = await File.readDirectories(
                properties.directories.deploy,
                2,
                false
            );

            for (const buPath of deployFolders.filter((r) => r.includes(path.sep))) {
                const [cred, bu] = buPath.split(path.sep);
                const multiMetadataTypeMap = await this._deployBU(
                    cred,
                    bu,
                    properties,
                    selectedTypesArr,
                    keyArr
                );
                buMultiMetadataTypeMap[cred + '/' + bu] = multiMetadataTypeMap;
                counter_credBu++;
                Util.logger.info('');
                Util.startLogger(true);
            }
        } else {
            // anything but "*" passed in
            let [cred, bu] = businessUnit ? businessUnit.split('/') : [null, null];

            // to allow all-BU via user selection we need to run this here already
            if (
                properties.credentials &&
                (!properties.credentials[cred] ||
                    (bu !== '*' && properties.credentials[cred].businessUnits[bu]))
            ) {
                const buObject = await Cli.getCredentialObject(
                    properties,
                    cred === null ? null : cred + '/' + bu,
                    null,
                    true
                );
                if (buObject === null) {
                    return;
                } else {
                    cred = buObject.credential;
                    bu = buObject.businessUnit;
                }
            }

            if (bu === '*' && properties.credentials && properties.credentials[cred]) {
                if (Util.OPTIONS.changeKeyValue) {
                    Util.logger.error(
                        '--changeKeyValue is not supported for deployments to all BUs'
                    );
                    return;
                }
                // valid credential given and -all- BUs targeted
                Util.logger.info(`:: Deploying all BUs for ${cred}`);
                let counter_credBu = 0;
                // for (const bu in properties.credentials[cred].businessUnits) {
                const deployFolders = await File.readDirectories(
                    File.normalizePath([properties.directories.deploy, cred]),
                    1,
                    false
                );
                for (const buPath of deployFolders) {
                    const multiMetadataTypeMap = await this._deployBU(
                        cred,
                        buPath,
                        properties,
                        selectedTypesArr,
                        keyArr
                    );
                    buMultiMetadataTypeMap[cred + '/' + buPath] = multiMetadataTypeMap;
                    counter_credBu++;
                    Util.logger.info('');
                    Util.startLogger(true);
                }
                Util.logger.info(` :: ${counter_credBu} BUs for ${cred}\n`);
            } else {
                // either bad credential or specific BU or no BU given
                const multiMetadataTypeMap = await this._deployBU(
                    cred,
                    bu,
                    properties,
                    selectedTypesArr,
                    keyArr
                );
                counter_credBu++;
                buMultiMetadataTypeMap[cred + '/' + bu] = multiMetadataTypeMap;
            }
        }
        if (Util.OPTIONS.fromRetrieve) {
            properties.directories.deploy = deployDirBak;
        }
        if (counter_credBu !== 0) {
            Util.logger.info(`:: Deployed ${counter_credBu} BUs\n`);
        }
        return buMultiMetadataTypeMap;
    }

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
    static async _deployBU(cred, bu, properties, typeArr, keyArr) {
        // ensure changes to the typeArr on one BU do not affect other BUs called in the same go
        typeArr = structuredClone(typeArr);

        const buPath = `${cred}/${bu}`;
        Util.logger.info(`:: Deploying to ${buPath}`);
        const buObject = await Cli.getCredentialObject(properties, buPath, null, true);
        let multiMetadataTypeMap;

        if (buObject !== null) {
            cache.initCache(buObject);
            const deployer = new Deployer(properties, buObject);
            try {
                // await is required or the calls end up conflicting
                multiMetadataTypeMap = await deployer._deploy(typeArr, keyArr);
            } catch (ex) {
                Util.logger.errorStack(ex, 'mcdev.deploy failed');
            }
        }
        return multiMetadataTypeMap;
    }

    /**
     * Deploy all metadata that is located in the deployDir
     *
     * @param {string[] | TypeKeyCombo} [types] limit deployment to given metadata type (can include subtype)
     * @param {string[]} [keyArr] limit deployment to given metadata keys
     * @returns {Promise.<MultiMetadataTypeMap>} Promise of all deployed metadata
     */
    async _deploy(types, keyArr) {
        const typeArr = types ? (Array.isArray(types) ? types : Object.keys(types)) : undefined;
        const typeKeyCombo = Array.isArray(types)
            ? Util.createTypeKeyCombo(typeArr, keyArr, true)
            : types;
        if (await File.pathExists(this.deployDir)) {
            /** @type {MultiMetadataTypeMap} */
            this.metadata = await Deployer.readBUMetadata(this.deployDir, typeArr);
            // filter found metadata by key if given
            if (typeArr && Array.isArray(typeArr)) {
                for (const selectedType of typeArr) {
                    const type = selectedType.split('-', 1)[0];
                    this.metadata[type] = Util.filterObjByKeys(
                        this.metadata[type],
                        typeKeyCombo[selectedType]
                    );
                    if (this.metadata[type] && Object.keys(this.metadata[type]).length) {
                        continue;
                    }

                    // the type array is not set if the folder wasnt there. it is set but empty if the folder was there but no metadata was found
                    Util.logger.warn(
                        `No deployable metadata found for type ${type} ${keyArr?.length ? 'with keys ' + keyArr.join(', ') : ''}`
                    );
                    delete this.metadata[type];
                }
            }
        } else {
            this.metadata = null;
            Util.logger.error(
                'Please create a directory called deploy and include your metadata in it: ' +
                    this.deployDir
            );
            return null;
        }
        if (this.metadata === null || !Object.keys(this.metadata).length) {
            Util.logger.error('No metadata found in deploy folder for selected BU');
            return null;
        }
        if (Util.OPTIONS.changeKeyValue && Object.keys(this.metadata).length) {
            if (Object.keys(this.metadata).length > 1) {
                Util.logger.error('--changeKeyValue expects a single type to be deployed');
                return null;
            } else if (Object.keys(Object.values(this.metadata)[0]).length > 1) {
                Util.logger.error('--changeKeyValue expects a single key to be deployed');
                return null;
            }
        }

        const foundDeployTypes = Object.keys(this.metadata)
            // remove empty types
            .filter((type) => Object.keys(this.metadata[type]).length)
            // make sure we keep the subtype in this list if that's what the user defined
            .map((type) =>
                type === 'asset' && Util.includesStartsWith(typeArr, type)
                    ? typeArr[Util.includesStartsWithIndex(typeArr, type)]
                    : type
            );
        if (!foundDeployTypes.length) {
            throw new Error('No metadata found for deployment');
        }
        const deployOrder = Util.getMetadataHierachy(foundDeployTypes);

        if (!Util.OPTIONS.fromRetrieve) {
            // remove auto-created folder-directory from previous deployments unless 'folder' was specifically listed as to-be-deployed type
            if (!typeArr || !typeArr.includes('folder')) {
                await File.remove(File.normalizePath([this.deployDir, 'folder']));
            }

            // run this AFTER identifying deployOrder or else ALL folders will be cached
            await Deployer.createFolderDefinitions(
                this.deployDir,
                this.metadata,
                Object.keys(this.metadata)
            );
        }
        // build cache, including all metadata types which will be deployed (Avoids retrieve later)
        for (const metadataType in deployOrder) {
            const type = metadataType;
            const subTypeArr = deployOrder[metadataType];
            // add metadata & client to metadata process class instead of passing cache/mapping every time
            MetadataTypeInfo[type].client = auth.getSDK(this.buObject);
            MetadataTypeInfo[type].properties = this.properties;
            MetadataTypeInfo[type].buObject = this.buObject;
            Util.logger.info(`Caching dependent Metadata: ${metadataType}`);
            Util.logSubtypes(subTypeArr);
            const result = await MetadataTypeInfo[type].retrieveForCache(null, subTypeArr);
            if (result?.metadata) {
                // in case of dataExtensionField retrieveForCache() will return undefined on purpose
                cache.setMetadata(type, result.metadata);
            }
            if (type === 'asset') {
                await this._cacheMissingAssetSubTypes(subTypeArr, foundDeployTypes);
            }
        }
        /** @type {MultiMetadataTypeMap} */
        const multiMetadataTypeMap = {};
        // collect references before deploying because preDeployTasks change the items in this.metadata
        Deployer.deployRun = {
            buPath: `${this.buObject.credential}/${this.buObject.businessUnit}`,
            failed: {},
            references: Deployer._collectReferences(this.metadata),
            items: this.metadata,
        };
        try {
            // deploy metadata files, extending cache once deploys
            for (const metadataType in deployOrder) {
                // TODO rewrite to allow deploying only a specific sub-type; currently, subtypes are ignored when executing deploy
                const type = metadataType;
                if (!this.metadata[type]) {
                    continue;
                }
                Util.logger.info(
                    'Deploying: ' +
                        metadataType +
                        (Util.OPTIONS.fromRetrieve ? ' (from retrieve folder)' : '')
                );
                const errorCountBefore = Util.errorCount;
                const keysToDeploy = Object.keys(this.metadata[type]);

                const result = await MetadataTypeInfo[type].deploy(
                    this.metadata[type],
                    this.deployDir,
                    type === 'folder' && (!typeArr || !typeArr.includes('folder'))
                        ? null
                        : this.retrieveDir
                );
                multiMetadataTypeMap[type] = result;
                cache.mergeMetadata(type, result);
                if (Util.errorCount > errorCountBefore) {
                    Deployer._registerFailedItems(type, keysToDeploy, result);
                }
            }
        } finally {
            Deployer.deployRun = null;
        }
        return multiMetadataTypeMap;
    }

    /**
     * helper for {@link Deployer._deploy} that lists, per item, the keys of other items it references via r__<type>_key fields or r__type + r__key pairs (automation activities)
     *
     * @param {MultiMetadataTypeMap} metadata items to deploy
     * @returns {Object.<string, Object.<string, {type: string, key: string}[]>>} references per type and key
     */
    static _collectReferences(metadata) {
        /** @type {Object.<string, Object.<string, {type: string, key: string}[]>>} */
        const references = {};
        /**
         * @param {object|string|number|boolean|null} value part of an item
         * @param {string} refType type named by the r__ field that contains this value
         * @param {{type: string, key: string}[]} list found references
         */
        const walk = (value, refType, list) => {
            if (typeof value === 'string' || typeof value === 'number') {
                if (refType) {
                    list.push({ type: refType, key: value + '' });
                }
            } else if (value && typeof value === 'object') {
                // automation activities name type and key in separate fields
                if (
                    typeof value.r__type === 'string' &&
                    (typeof value.r__key === 'string' || typeof value.r__key === 'number')
                ) {
                    list.push({ type: value.r__type, key: value.r__key + '' });
                }
                for (const [field, child] of Object.entries(value)) {
                    const match = /^r__([a-zA-Z]+)_key$/.exec(field);
                    walk(child, match ? match[1] : refType, list);
                }
            }
        };
        for (const type in metadata) {
            references[type] = {};
            for (const key in metadata[type]) {
                const list = [];
                walk(metadata[type][key], null, list);
                references[type][key] = list;
            }
        }
        return references;
    }

    /**
     * helper for {@link Deployer._deploy} that records which items of a type were not deployed after errors were logged for that type
     *
     * @param {string} type metadata type
     * @param {string[]} keysToDeploy keys of the items that were meant to be deployed
     * @param {MetadataTypeMap} result items returned by the deploy of that type
     * @returns {void}
     */
    static _registerFailedItems(type, keysToDeploy, result) {
        // items of this type that were left out on purpose (unchanged, filtered, --noUpdate) are counted as failed too; skipping too much is safer than publishing on top of a failure
        const failedKeys = keysToDeploy.filter(
            (key) => !result?.[key] && !result?.[Deployer._getDeployedKey(type, key)]
        );
        if (failedKeys.length) {
            Deployer.deployRun.failed[type] ||= new Set();
            for (const key of failedKeys) {
                Deployer.deployRun.failed[type].add(key);
            }
        }
    }

    /**
     * Returns the items that failed in the current deploy run and that the given item depends on,
     * either directly or through other items of the same deploy run.
     * Used to skip post-deploy actions like publishing journeys or scheduling automations.
     *
     * @param {string} type metadata type of the item
     * @param {string} key key of the item as found in the deploy package
     * @returns {string[]} failed items in the form type:"key"; empty if nothing failed or no deploy run is active
     */
    static getFailedDependencies(type, key) {
        const run = Deployer.deployRun;
        if (!run || !Object.keys(run.failed).length) {
            return [];
        }
        const failedDependencies = new Set();
        const visited = new Set();
        const check = (checkType, checkKey) => {
            const id = checkType + ':' + checkKey;
            if (visited.has(id)) {
                return;
            }
            visited.add(id);
            for (const ref of run.references[checkType]?.[checkKey] || []) {
                if (run.failed[ref.type]?.has(ref.key)) {
                    failedDependencies.add(`${ref.type}:"${ref.key}"`);
                } else {
                    // follow items of this deploy run that might depend on failed items themselves
                    check(ref.type, ref.key);
                }
            }
        };
        check(type, Deployer._getPackageKey(type, key));
        return [...failedDependencies];
    }

    /**
     * helper for {@link Deployer._registerFailedItems} that returns the key an item got during deploy (--keySuffix, --changeKeyField, --changeKeyValue)
     *
     * @param {string} type metadata type of the item
     * @param {string} packageKey key of the item in the deploy package
     * @returns {string} key of the item after deploy
     */
    static _getDeployedKey(type, packageKey) {
        const keyField = MetadataTypeInfo[type].definition.keyField;
        return Deployer.deployRun.items[type]?.[packageKey]?.[keyField] ?? packageKey;
    }

    /**
     * helper for {@link Deployer.getFailedDependencies} that maps the key an item got during deploy (--keySuffix, --changeKeyField, --changeKeyValue) back to its key in the deploy package
     *
     * @param {string} type metadata type of the item
     * @param {string} key key of the item after deploy or in the deploy package
     * @returns {string} key of the item in the deploy package
     */
    static _getPackageKey(type, key) {
        if (Deployer.deployRun.references[type]?.[key]) {
            return key;
        }
        return (
            Object.keys(Deployer.deployRun.items[type] || {}).find(
                (packageKey) => Deployer._getDeployedKey(type, packageKey) === key
            ) ?? key
        );
    }

    /**
     * Logs items whose post-deploy action was skipped because items they depend on failed in this deploy run,
     * followed by the command to run once the failed items were fixed. Sets a non-zero exit code.
     *
     * @param {string} type metadata type of the skipped items
     * @param {'publish'|'schedule'|'execute'} action skipped action, matching the mcdev command to run it later
     * @param {Object.<string, string[]>} skipped failed dependencies per skipped key (see {@link Deployer.getFailedDependencies})
     * @returns {void}
     */
    static logSkippedItems(type, action, skipped) {
        const keys = Object.keys(skipped);
        if (!keys.length) {
            return;
        }
        for (const key of keys) {
            Util.logger.error(
                ` ☇ skipping ${action} of ${type} ${key}: depends on items that failed in this deploy: ${skipped[key].join(', ')}`
            );
        }
        const buPath = Deployer.deployRun?.buPath || 'cred/bu';
        Util.logger.warn(
            `Fix the failed items and deploy them, then run the following to ${action} ${keys.length} skipped ${type}${keys.length === 1 ? '' : 's'}:`
        );
        Util.logger.warn(`mcdev ${action} ${buPath} ${Util.convertTypeKeyToCli({ [type]: keys })}`);
    }

    /**
     * Filters out items whose dependencies failed in the current deploy run, logs them via {@link Deployer.logSkippedItems},
     * and returns the remaining keys.
     *
     * @param {string} type metadata type of the items
     * @param {'publish'|'schedule'|'execute'} action skipped action, matching the mcdev command to run it later
     * @param {string[]} keys keys to check
     * @returns {string[]} keys without failed dependencies
     */
    static filterSkippedItems(type, action, keys) {
        /** @type {string[]} */
        const okKeys = [];
        /** @type {Object.<string, string[]>} */
        const skipped = {};
        for (const key of keys) {
            const failedDependencies = Deployer.getFailedDependencies(type, key);
            if (failedDependencies.length) {
                skipped[key] = failedDependencies;
            } else {
                okKeys.push(key);
            }
        }
        Deployer.logSkippedItems(type, action, skipped);
        return okKeys;
    }

    /**
     * helper for {@link Deployer._deploy} that adds needed asset subtypes to the cache that were not loaded yet:
     * those of to-be-deployed assets and those that other to-be-deployed types depend on.
     * Existing assets that are missing in the cache would be created again instead of updated
     *
     * @param {string[] | null} cachedSubTypes already cached subtypes; null for Asset's default
     * @param {string[]} deployTypes list of metadata types to deploy; can include subtypes!
     * @returns {Promise.<void>} -
     */
    async _cacheMissingAssetSubTypes(cachedSubTypes, deployTypes) {
        const { subTypes, extendedSubTypes } = MetadataTypeInfo.asset.definition;
        const cached = cachedSubTypes || MetadataTypeInfo.asset._getSubTypes();
        const dependencies = new Set(
            deployTypes.flatMap(
                (type) => MetadataTypeInfo[type.split('-', 1)[0]].definition.dependencies
            )
        );
        const assetTypeNames = new Set(
            Object.values(this.metadata.asset || {}).map((item) => item.assetType?.name)
        );
        const missingSubTypes = subTypes.filter(
            (subType) =>
                !cached.includes(subType) &&
                (dependencies.has('asset-' + subType) ||
                    extendedSubTypes[subType].some((name) => assetTypeNames.has(name)))
        );
        if (missingSubTypes.length) {
            // load these separately to not influence how the other subtypes are requested
            Util.logSubtypes(missingSubTypes);
            const result = await MetadataTypeInfo.asset.retrieveForCache(null, missingSubTypes);
            cache.mergeMetadata('asset', result.metadata);
        }
    }

    /**
     * Returns metadata of a business unit that is saved locally
     *
     * @param {string} deployDir root directory of metadata.
     * @param {string[]} [typeArr] limit deployment to given metadata type
     * @param {boolean} [listBadKeys] do not print errors, used for badKeys()
     * @returns {Promise.<MultiMetadataTypeMap>} Metadata of BU in local directory
     */
    static async readBUMetadata(deployDir, typeArr, listBadKeys) {
        /** @type {MultiMetadataTypeMap} */
        const buMetadata = {};
        try {
            await File.ensureDir(deployDir);
            const metadataTypes = await File.readdir(deployDir);
            for (const metadataType of metadataTypes) {
                if (
                    MetadataTypeInfo[metadataType] &&
                    (!typeArr ||
                        typeArr.includes(metadataType) ||
                        Util.includesStartsWith(typeArr, metadataType + '-'))
                ) {
                    // check if folder name is a valid metadataType, then check if the user limited to a certain type in the command params
                    buMetadata[metadataType] = await MetadataTypeInfo[metadataType].getJsonFromFS(
                        File.normalizePath([deployDir, metadataType]),
                        listBadKeys,
                        typeArr
                    );
                }
            }
            if (Object.keys(buMetadata).length === 0) {
                throw new Error('No metadata found in deploy folder for selected BU & type');
            }
            return buMetadata;
        } catch (ex) {
            throw new Error(ex.message, { cause: ex });
        }
    }

    /**
     * parses asset metadata to auto-create folders in target folder
     *
     * @param {string} deployDir root directory of metadata.
     * @param {MultiMetadataTypeMap} metadata list of metadata
     * @param {string[]} metadataTypeArr list of metadata types
     * @returns {Promise.<object>} folder metadata
     */
    static async createFolderDefinitions(deployDir, metadata, metadataTypeArr) {
        let i = 0;
        /** @type {ListMap} */
        const folderMetadata = {};
        const allowedDeFolderContentTypes = ['dataextension', 'shared_dataextension'];
        for (const metadataType of metadataTypeArr) {
            // check if folder or folder-like metadata type is in dependencies
            if (
                !MetadataTypeInfo[metadataType].definition.dependencies.includes('folder') &&
                MetadataTypeInfo[metadataType].definition.dependencies.every(
                    (dep) => !dep.startsWith('folder-')
                )
            ) {
                Util.logger.debug(` ☇ skipping ${metadataType} folders: folder not a dependency`);
                continue;
            }
            if (!MetadataTypeInfo[metadataType].definition.folderType) {
                Util.logger.debug(` ☇ skipping ${metadataType} folders: folderType not set`);
                continue;
            }
            if (
                !MetadataTypeInfo.folder.definition.deployFolderTypes.includes(
                    MetadataTypeInfo[metadataType].definition.folderType
                )
            ) {
                Util.logger.warn(
                    ` ☇ skipping ${metadataType} folders: folderType ${MetadataTypeInfo[metadataType].definition.folderType} not supported for deployment. Please consider creating folders for this type manually as a pre-deployment step, if you see errors about missing dependent folders for this type later in this log.`
                );
                continue;
            }
            Util.logger.debug(
                ` - create ${metadataType} folders: Creating relevant folders in deploy dir`
            );

            const allFolders = Object.keys(metadata[metadataType])
                .filter(
                    // filter out root folders (which would not have a slash in their path)
                    (key) => metadata[metadataType][key].r__folder_Path?.includes('/')
                )
                .filter(
                    // filter out dataExtension folders other than standard & shared (--> synchronized / salesforce are not allowed)
                    (key) =>
                        metadataType !== 'dataExtension' ||
                        allowedDeFolderContentTypes.includes(
                            metadata[metadataType][key].r__folder_ContentType
                        )
                )
                .map((key) => metadata[metadataType][key].r__folder_Path);

            // deduplicate
            const folderPathSet = new Set(allFolders);
            for (const item of [...folderPathSet].toSorted()) {
                let aggregatedPath = '';
                const parts = item.split('/');
                for (const pathElement of parts) {
                    if (aggregatedPath) {
                        aggregatedPath += '/';
                    }
                    aggregatedPath += pathElement;
                    folderPathSet.add(aggregatedPath);
                }
            }
            const folderPathArrExtended = [...folderPathSet]
                // strip root folders
                .filter((folderName) => folderName.includes('/'))
                .toSorted();

            for (const folder of folderPathArrExtended) {
                i++;
                let contentType = MetadataTypeInfo[metadataType].definition.folderType;
                if (
                    metadataType === 'dataExtension' &&
                    folder.startsWith('Shared Items/Shared Data Extensions')
                ) {
                    contentType = 'shared_dataextension';
                }
                if (
                    metadataType === 'triggeredSend' &&
                    folder.startsWith('Journey Builder Sends/')
                ) {
                    contentType = 'triggered_send_journeybuilder';
                }
                if (metadataType === 'asset' && folder.startsWith('CloudPages/')) {
                    contentType = 'cloudpages';
                }
                folderMetadata[`on-the-fly-${i}`] = {
                    Path: folder,
                    // unescape folder name slash escape chars to get the actual SFMC folder name
                    Name: folder.split('/').pop().replaceAll(Util.folderNameSlashEscapeChar, '/'),
                    Description: '', // required for Create, omitted for update via definition file
                    ContentType: contentType,
                    IsActive: true, // would be auto-updated for existing folders if needed
                    IsEditable: true, // would be auto-updated for existing folders if needed
                    AllowChildren: true, // would be auto-updated for existing folders if needed
                    _generated: true,
                };
            }
        }

        if (i > 0) {
            MetadataTypeInfo.folder.definition.fields._generated.retrieving = true; // ensure we keep that flag in deploy folder
            // await results to allow us to re-read it right after
            await MetadataTypeInfo.folder.saveResults(folderMetadata, deployDir);
            MetadataTypeInfo.folder.definition.fields._generated.retrieving = false; // reset flag
            Util.logger.info(`Created folders in deploy dir: ${i}`);

            // reload from file system to ensure we use the same logic for building the temporary JSON
            metadata.folder = await MetadataTypeInfo.folder.getJsonFromFS(
                File.normalizePath([deployDir, 'folder'])
            );
        }
        return folderMetadata;
    }
}
