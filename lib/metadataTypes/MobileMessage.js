'use strict';

import MetadataType from './MetadataType.js';
import { Util } from '../util/util.js';
import File from '../util/file.js';
import cache from '../util/cache.js';
import TransactionalSMS from './TransactionalSMS.js';

/**
 * @typedef {import('../../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../../types/mcdev.d.js').CodeExtract} CodeExtract
 * @typedef {import('../../types/mcdev.d.js').CodeExtractItem} CodeExtractItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItem} MetadataTypeItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemDiff} MetadataTypeItemDiff
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemObj} MetadataTypeItemObj
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMap} MetadataTypeMap
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMapObj} MetadataTypeMapObj
 * @typedef {import('../../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../../types/mcdev.d.js').TemplateMap} TemplateMap
 */

/**
 * MobileMessage MetadataType
 *
 * @augments MetadataType
 */
class MobileMessage extends MetadataType {
    /** @type {Map.<string, string> | null} definitionId (lower case) => key of the transactionalSMS definitions that are not deleted; set by preDeleteTasks */
    static _transactionalSmsKeyById = null;
    /** @type {string | null} why the transactionalSMS definitions could not be loaded by preDeleteTasks */
    static _transactionalSmsError = null;

    /**
     * Retrieves Metadata of Mobile Keywords
     *
     * @param {string} retrieveDir Directory where retrieved metadata directory will be saved
     * @param {void | string[]} [_] unused parameter
     * @param {void | string[]} [__] unused parameter
     * @param {string} [key] customer key of single item to retrieve
     * @param {boolean} [warnOnDuplicateNames] enable duplicate-name diagnostics for non-file retrieval contexts
     * @returns {Promise.<MetadataTypeMapObj>} Promise of metadata
     */
    static async retrieve(retrieveDir, _, __, key, warnOnDuplicateNames = Boolean(retrieveDir)) {
        if (key && key.startsWith('id:')) {
            // if key starts with id: remove it to be compatible with other legacy API types (MetadataType.postCreateTasks_legacyApi)
            key = key.slice(3);
        }
        try {
            // ! retrieveREST is async; await so a rejected Promise is caught below
            const result = await super.retrieveREST(
                retrieveDir,
                '/legacy/v1/beta/mobile/message/' +
                    (key ||
                        '?view=details&version=3&$sort=lastUpdated%20DESC&$where=isTest%20eq%200%20and%20status%20neq%20%27Archive%27'),
                key
            );
            // Warn only for explicit retrieves. Cache-only retrieval during deploy must stay quiet;
            // the deploy path emits the blocking item-level ambiguity error instead.
            if (warnOnDuplicateNames) {
                this._warnOnDuplicateNames(result?.metadata);
            }
            return result;
        } catch (ex) {
            // if the mobileMessage does not exist, the API returns the error "Request failed with status code 400 (ERR_BAD_REQUEST)" which would otherwise bring execution to a hold
            if (key && ex.code === 'ERR_BAD_REQUEST') {
                Util.logger.info(
                    `Downloaded: ${this.definition.type} (0)${Util.getKeysString(key)}`
                );
                this.postDeleteTasks(key);
            } else {
                throw ex;
            }
        }
        return;
    }

    /**
     * Retrieves event definition metadata for caching
     *
     * @param {void | string[]} [_] parameter not used
     * @param {void | string[]} [__] parameter not used
     * @param {string} [key] customer key of single item to retrieve
     * @returns {Promise.<MetadataTypeMapObj>} Promise of metadata
     */
    static retrieveForCache(_, __, key) {
        return this.retrieve(null, null, null, key);
    }

    /**
     * Retrieves metadata without saving for an explicit changelog request.
     *
     * @returns {Promise.<MetadataTypeMapObj>} Promise of metadata
     */
    static retrieveChangelog() {
        return this.retrieve(null, null, null, null, true);
    }

    /**
     * helper for {@link MetadataType.createOrUpdate}: resolves a to-be-deployed mobileMessage to an
     * existing target-BU item by NAME when the id/key does not match (cross-BU deploy).
     * mobileMessage uses the server-generated id as its key, so the key differs per BU; matching by
     * the portable name lets createOrUpdate pick update-vs-create correctly across BUs.
     * ! Intentionally runs UNCONDITIONALLY — NOT gated on Util.OPTIONS.matchName (deliberate
     * ! divergence from the Asset precedent, per the approved plan). Do NOT re-add a flag gate:
     * ! the always-on name-fallback works around SFMC not allowing custom keys for this type.
     *
     * @param {MetadataTypeItem} metadataItem to be deployed item
     * @returns {MetadataTypeItem} cached item or undefined
     */
    static getCacheMatchedByName(metadataItem) {
        const deployedName = metadataItem[this.definition.nameField];
        if (deployedName === undefined || deployedName === null || deployedName === '') {
            return super.getCacheMatchedByName(metadataItem);
        }
        // scan the target cache for items whose name equals the deployed item's name
        const typeCache = cache.getCache()?.[this.definition.type];
        const potentials = [];
        for (const key in typeCache) {
            if (
                typeCache[key][this.definition.nameField] ===
                    metadataItem[this.definition.nameField] &&
                !this._isJourneyOwned(typeCache[key])
            ) {
                potentials.push(typeCache[key]);
            }
        }
        // >1 matches: throw so the standard upsert handler logs an item-level skipping error
        if (potentials.length > 1) {
            throw new Error(
                `name "${deployedName}" matches multiple target-BU ${this.definition.type} items. Matching IDs: ${potentials
                    .map((item) => item[this.definition.keyField])
                    .join(', ')}. Clean up the duplicate names on the target BU before deploying.`
            );
        } else if (potentials.length === 1) {
            // exactly 1 match: return it so createOrUpdate updates it
            Util.logger.info(
                Util.getGrayMsg(
                    ` - found ${this.definition.type} in cache by name "${metadataItem[this.definition.nameField]}": ${potentials[0][this.definition.keyField]}`
                )
            );
            return potentials[0];
        }
        // 0 matches: return the base-class default (null) so createOrUpdate CREATEs a new item
        return super.getCacheMatchedByName(metadataItem);
    }

    /**
     * mobileMessages with sendMethod INTERACTION are the copies Journey Builder creates when a journey is published
     *
     * @param {MetadataTypeItem} metadataItem a single mobileMessage
     * @returns {boolean} true if the item is owned by a journey
     */
    static _isJourneyOwned(metadataItem) {
        return metadataItem?.sendMethod === 'INTERACTION';
    }

    /**
     * warns (loudly, without dropping any item) when a retrieved metadata map contains multiple
     * items that share the same name. Duplicate names make cross-BU name-fallback deploys ambiguous.
     * Synchronous post-await group-by; a harmless no-op on single-key retrieve.
     *
     * @param {MetadataTypeMap} [metadata] the retrieved metadata map (id-keyed)
     * @returns {void}
     */
    static _warnOnDuplicateNames(metadata) {
        if (!metadata) {
            return;
        }
        // group ids + createdDates by name; journey-owned copies share names by design and are never deployed
        const byName = Object.groupBy(
            Object.values(metadata).filter((item) => !this._isJourneyOwned(item)),
            (item) => item[this.definition.nameField]
        );
        // emit a loud warn for any name used by >1 item
        for (const name in byName) {
            if (!(byName[name].length > 1)) {
                continue;
            }

            const details = byName[name]
                .map(
                    (item) =>
                        `${item[this.definition.keyField]} (createdDate: ${item.createdDate || 'n/a'})`
                )
                .join(', ');
            Util.logger.warn(
                ` - ${this.definition.type}: name "${name}" is used by ${byName[name].length} items: ${details}. Names must be unique within a BU for cross-BU deploys — clean these up.`
            );
        }
    }

    /**
     * Updates a single item
     *
     * @param {MetadataTypeItem} metadata a single item
     * @returns {Promise} Promise
     */
    static update(metadata) {
        return super.updateREST(
            metadata,
            '/legacy/v1/beta/mobile/message/' + metadata[this.definition.idField],
            'post' // upsert API, post for insert and update!
        );
    }

    /**
     * Creates a single item
     *
     * @param {MetadataTypeItem} metadata a single item
     * @returns {Promise} Promise
     */
    static create(metadata) {
        return super.createREST(metadata, '/legacy/v1/beta/mobile/message/');
    }

    /**
     * helper for {@link MobileMessage.preDeployTasks} that loads extracted code content back into JSON
     *
     * @param {MetadataTypeItem} metadata a single definition
     * @param {string} deployDir directory of deploy files
     * @param {string} [templateName] name of the template used to built defintion (prior applying templating)
     * @returns {Promise.<string>} code
     */
    static async _mergeCode(metadata, deployDir, templateName) {
        const fileExtension = 'amp';
        templateName ||= metadata[this.definition.keyField];
        const codePath = File.normalizePath([
            deployDir,
            this.definition.type,
            templateName + '.' + this.definition.type + '-meta',
        ]);

        if (await File.pathExists(codePath + '.' + fileExtension)) {
            return await File.readFilteredFilename(
                [deployDir, this.definition.type],
                templateName + '.' + this.definition.type + '-meta',
                fileExtension
            );
        } else {
            throw new Error(`Could not find ${codePath}.${fileExtension}`);
        }
    }

    /**
     * helper for {@link MobileMessage.postRetrieveTasks} and {@link MobileMessage._buildForNested}
     *
     * @param {string} code the code of the file
     * @returns {{fileExt:string,code:string}} returns found extension and file content
     */
    static prepExtractedCode(code) {
        const fileExt = 'amp';

        return { fileExt, code };
    }

    /**
     * should return only the json for all but asset, query and script that are saved as multiple files
     * additionally, the documentation for dataExtension and automation should be returned
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} list of all files that need to be committed in a flat array ['path/file1.ext', 'path/file2.ext']
     */
    static async getFilesToCommit(keyArr) {
        const path = File.normalizePath([
            this.properties.directories.retrieve,
            this.buObject.credential,
            this.buObject.businessUnit,
            this.definition.type,
        ]);

        const fileList = keyArr.flatMap((key) => [
            File.normalizePath([path, `${key}.${this.definition.type}-meta.json`]),
            File.normalizePath([path, `${key}.${this.definition.type}-meta.amp`]),
        ]);
        return fileList;
    }

    /**
     * manages post retrieve steps
     *
     * @param {MetadataTypeItem} metadata a single query
     * @returns {CodeExtractItem} Array with one metadata object and one query string
     */
    static postRetrieveTasks(metadata) {
        if (this._isJourneyOwned(metadata)) {
            // journey-owned copies are created and managed by Journey Builder on publish; the journey
            // keeps referencing them via r__mobileMessage_key, so they must stay resolvable in the cache
            // even though they are not written to disk (saveResults skips falsy results before caching)
            cache.mergeMetadata(this.definition.type, {
                [metadata[this.definition.keyField]]: metadata,
            });
            Util.logger.debug(
                ` ☇ skipping ${this.definition.type} ${Util.getKeyName(this.definition, metadata)}: owned by a journey`
            );
            return null;
        }
        // mobileCode
        try {
            metadata.r__mobileCode_key = cache.searchForField(
                'mobileCode',
                metadata.code.code,
                'code',
                'code'
            );
            delete metadata.code;
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.type} ${metadata[this.definition.nameField]} (${
                    metadata[this.definition.keyField]
                }): ${ex.message}.`
            );
        }

        // mobileKeyword

        try {
            for (const attr of ['keyword', 'subscriptionKeyword', 'nextKeyword']) {
                if (metadata[attr]?.id) {
                    metadata[attr] = {
                        r__mobileKeyword_key: cache.searchForField(
                            'mobileKeyword',
                            metadata[attr].id,
                            'id',
                            'c__codeKeyword'
                        ),
                    };
                }
            }
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.type} ${metadata[this.definition.nameField]} (${
                    metadata[this.definition.keyField]
                }): ${ex.message}.`
            );
        }
        // campaign
        try {
            if (Array.isArray(metadata.campaigns)) {
                metadata.r__campaign_key = [];

                for (const campaign of metadata.campaigns) {
                    try {
                        // test if exists
                        const test = cache.getByKey('campaign', campaign.name);
                        if (!test) {
                            throw new Error(`campaign ${campaign.name} not found in cache`);
                        }

                        metadata.r__campaign_key.push(campaign.name);
                    } catch (ex) {
                        Util.logger.warn(
                            ` - ${this.definition.type} ${metadata[this.definition.nameField]}: ${
                                ex.message
                            }`
                        );
                    }
                }
                delete metadata.campaigns;
            }
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.type} ${metadata[this.definition.nameField]} (${
                    metadata[this.definition.keyField]
                }): ${ex.message}.`
            );
        }

        if (metadata.smsTriggeredSendDefinitionId !== '00000000-0000-0000-0000-000000000000') {
            // TODO unknown type
        }

        if (metadata.triggeredSendName) {
            // TODO unknown type
        }

        if (metadata.messageObjectId) {
            // TODO unknown type
        }

        if (metadata.template?.id) {
            // TODO unknown type
        }

        // extract text/code
        const codeArr = [];
        // keep between tags
        const { fileExt, code } = this.prepExtractedCode(metadata.text);
        delete metadata.text;
        codeArr.push({
            subFolder: null,
            fileName: metadata[this.definition.keyField],
            fileExt: fileExt,
            content: code,
        });

        return { json: metadata, codeArr: codeArr, subFolder: null };
    }

    /**
     * prepares an event definition for deployment
     *
     * @param {MetadataTypeItem} metadata a single MobileMessage
     * @param {string} deployDir directory of deploy files
     * @returns {Promise.<MetadataTypeItem>} Promise
     */
    static async preDeployTasks(metadata, deployDir) {
        if (this._isJourneyOwned(metadata)) {
            Util.logger.info(
                ` ☇ skipping ${this.definition.type} ${Util.getKeyName(this.definition, metadata)}: owned by a journey. Deploy and publish the journey instead (mcdev publish).`
            );
            return null;
        }
        // mobileCode
        if (metadata.r__mobileCode_key) {
            metadata.code ||= {};
            const code = cache.getByKey('mobileCode', metadata.r__mobileCode_key);
            if (!code) {
                throw new Error(`mobileCode ${metadata.r__mobileCode_key} not found in cache`);
            }
            metadata.code = code;
            delete metadata.r__mobileCode_key;
        }

        // mobileKeyword
        for (const attr of ['keyword', 'subscriptionKeyword', 'nextKeyword']) {
            if (!metadata[attr]?.r__mobileKeyword_key) {
                continue;
            }

            const keywordObj = cache.getByKey('mobileKeyword', metadata[attr].r__mobileKeyword_key);
            if (!keywordObj) {
                throw new Error(
                    `mobileKeyword ${metadata[attr].r__mobileKeyword_key} not found in cache`
                );
            }
            metadata[attr] = keywordObj;
        }

        // campaign
        if (Array.isArray(metadata.r__campaign_key)) {
            metadata.campaigns = [];

            for (const campaignName of metadata.r__campaign_key) {
                const campaign = cache.getByKey('campaign', campaignName);
                if (!campaign) {
                    throw new Error(`campaign ${campaignName} not found in cache`);
                }
                metadata.campaigns.push({
                    id: campaign.id,
                    name: campaignName,
                    display: {
                        name: 'color',
                        value: campaign.color,
                    },
                });
            }
            delete metadata.r__campaign_key;
        }

        if (metadata.smsTriggeredSendDefinitionId !== '00000000-0000-0000-0000-000000000000') {
            // TODO unknown type
        }

        // code
        metadata.text = await this._mergeCode(metadata, deployDir);

        return metadata;
    }

    /**
     * helper for {@link MetadataType.createREST}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @returns {Promise.<object>} apiResponse
     */
    static async postCreateTasks(metadataEntry, apiResponse) {
        await super.postDeployTasks_legacyApi(metadataEntry, apiResponse);

        return apiResponse;
    }

    /**
     * helper for {@link MetadataType.updateREST}
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @param {object} apiResponse varies depending on the API call
     * @returns {Promise.<object>} apiResponse, potentially modified
     */
    static async postUpdateTasks(metadataEntry, apiResponse) {
        await super.postDeployTasks_legacyApi(metadataEntry, apiResponse);
        return apiResponse;
    }

    /**
     * helper for {@link MetadataType.buildDefinition}
     * handles extracted code if any are found for complex types
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string|string[]} targetDir (List of) Directory where built definitions will be saved
     * @param {MetadataTypeItem} metadata main JSON file that was read from file system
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
     * @example scripts are saved as 1 json and 1 ssjs file. both files need to be run through templating
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string|string[]} targetDir (List of) Directory where built definitions will be saved
     * @param {MetadataTypeItem} metadata main JSON file that was read from file system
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
     * helper for {@link MobileMessage.buildTemplateForNested} / {@link MobileMessage.buildDefinitionForNested}
     * handles extracted code if any are found for complex types
     *
     * @param {string} templateDir Directory where metadata templates are stored
     * @param {string|string[]} targetDir (List of) Directory where built definitions will be saved
     * @param {MetadataTypeItem} metadata main JSON file that was read from file system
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
        // get code from filesystem
        let code = await this._mergeCode(metadata, templateDir, templateName);
        // try to remove script tags and decide on file extension (html/ssjs)
        const file = this.prepExtractedCode(code);
        const fileExt = file.fileExt;
        code = file.code;
        // apply templating
        try {
            if (mode === 'definition') {
                // replace template variables with their values
                code = this.applyTemplateValues(code, templateVariables);
            } else if (mode === 'template') {
                // replace template values with corresponding variable names
                code = this.applyTemplateNames(code, templateVariables);
            }
        } catch {
            throw new Error(
                `${this.definition.type}:: Error applying template variables on ${
                    templateName + '.' + this.definition.type
                }-meta.amp.`
            );
        }

        // write to file
        const targetDirArr = Array.isArray(targetDir) ? targetDir : [targetDir];
        const nestedFilePaths = [];

        // keep old name if creating templates, otherwise use new name
        const fileName = mode === 'definition' ? metadata[this.definition.keyField] : templateName;

        for (const targetDir of targetDirArr) {
            File.writeToFile(
                [targetDir, this.definition.type],
                fileName + '.' + this.definition.type + '-meta',
                fileExt,
                code
            );
            nestedFilePaths.push([
                targetDir,
                this.definition.type,
                fileName + '.' + this.definition.type + '-meta.' + fileExt,
            ]);
        }
        return nestedFilePaths;
    }

    /**
     * loads the transactionalSMS definitions once before deleting, so that deleteByKey can refuse
     * to delete the mobileMessage behind one of them (deleting it would orphan the definition)
     *
     * @returns {Promise.<void>} -
     */
    static async preDeleteTasks() {
        this._transactionalSmsKeyById = null;
        this._transactionalSmsError = null;
        TransactionalSMS.client = this.client;
        TransactionalSMS.buObject = this.buObject;
        TransactionalSMS.properties = this.properties;
        try {
            const { metadata } = await TransactionalSMS.retrieveForCache();
            this._transactionalSmsKeyById = new Map();
            for (const definition of Object.values(metadata)) {
                // a deleted definition no longer needs its message, which stays with status Archive
                if (definition.definitionId && definition.status?.toLowerCase() !== 'deleted') {
                    this._transactionalSmsKeyById.set(
                        definition.definitionId.toLowerCase(),
                        definition[TransactionalSMS.definition.keyField]
                    );
                }
            }
        } catch (ex) {
            this._transactionalSmsError = ex.message;
        }
    }

    /**
     * Delete a metadata item from the specified business unit
     * ! the endpoint expects the ID and not a key but for mcdev in this case key==id
     *
     * @param {string} id Identifier of item
     * @returns {Promise.<boolean>} deletion success status
     */
    static async deleteByKey(id) {
        const url = '/legacy/v1/beta/mobile/message/' + id;
        let message;
        try {
            message = await this.client.rest.get(url);
        } catch (ex) {
            if (ex.response?.status === 400 || ex.code === 400) {
                // the API answers 400 for unknown ids
                await this.deleteNotFound(id);
            } else {
                Util.logger.error(
                    ` - Deleting ${this.definition.type} '${id}' failed: could not read it to check for a transactionalSMS: ${ex.message}`
                );
            }
            return false;
        }
        const definitionId = message?.smsTriggeredSendDefinitionId?.toLowerCase();
        if (definitionId && definitionId !== '00000000-0000-0000-0000-000000000000') {
            if (!this._transactionalSmsKeyById) {
                Util.logger.error(
                    ` - Deleting ${this.definition.type} '${id}' refused: it is API-triggered and the transactionalSMS definitions could not be checked: ${this._transactionalSmsError}`
                );
                return false;
            }
            const transactionalSmsKey = this._transactionalSmsKeyById.get(definitionId);
            if (transactionalSmsKey) {
                Util.logger.error(
                    ` - Deleting ${this.definition.type} '${id}' refused: it belongs to transactionalSMS '${transactionalSmsKey}', which would be left broken. Delete the transactionalSMS instead: mcdev delete ${this.buObject.credential}/${this.buObject.businessUnit} ${Util.convertTypeKeyToCli({ transactionalSMS: [transactionalSmsKey] })}`
                );
                return false;
            }
        }
        Util.logger.info(
            Util.getGrayMsg(
                ' - Note: As long as the provided API key once existed, you will not see an error even if the mobileMessage is already deleted.'
            )
        );
        return super.deleteByKeyREST(url, id, 400);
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
        return this._readCodeFileForValidation(metadata, dir, templateName, ['amp']);
    }
}

// Assign definition to static attributes
import MetadataTypeDefinitions from '../MetadataTypeDefinitions.js';
MobileMessage.definition = MetadataTypeDefinitions.mobileMessage;

export default MobileMessage;
