'use strict';

import MetadataType from './MetadataType.js';
import { Util } from '../util/util.js';
import cache from '../util/cache.js';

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
 * TransactionalMessage MetadataType
 *
 * @augments MetadataType
 */
class TransactionalMessage extends MetadataType {
    // define this.subType as string here for intellisense; requires to be redefined in child class
    static subType;

    /**
     * Retrieves Metadata
     *
     * @param {string} [retrieveDir] Directory where retrieved metadata directory will be saved
     * @param {void | string[]} [_] unused parameter
     * @param {void | string[]} [__] unused parameter
     * @param {string} [key] customer key of single item to retrieve
     * @returns {Promise.<MetadataTypeMapObj>} Promise of metadata
     */
    static async retrieve(retrieveDir, _, __, key) {
        let keyList;
        let listedItems;
        const baseUri = '/messaging/v1/' + this.subType + '/definitions/';
        if (key) {
            // Retrieve single
            keyList = [key];
        } else {
            // Retrieve all
            // * keep deleted items for caching (and to decide on update vs create)
            listedItems = (
                await this.retrieveREST(
                    null,
                    baseUri + (retrieveDir ? '?$filter=status%20neq%20deleted' : '')
                )
            ).metadata;
            keyList = Object.keys(listedItems);
        }
        // get all transactionalX items with additional details not given by the list endpoint
        const failedReads = [];
        const details = (
            await Promise.all(
                keyList.map(async (key) => {
                    try {
                        return await this.client.rest.get(baseUri + (key || ''));
                    } catch (ex) {
                        failedReads.push({ key, ex });
                        return null;
                    }
                })
            )
        ).filter(Boolean);
        const parsed = this.parseResponseBody({ definitions: details });
        const unreadableKeys = [];
        if (failedReads.length) {
            // single-key retrieves did not load the list yet
            listedItems ||= await this._retrieveListedItems();
            for (const { key, ex } of failedReads) {
                const listedItem = listedItems[key];
                if (!listedItem || listedItem.status?.toLowerCase() === 'deleted') {
                    continue;
                }
                unreadableKeys.push(key);
                Util.logger.warn(
                    ` - ${this.definition.type} ${key} (name: ${listedItem.name}, status: ${listedItem.status}) is listed on the server but could not be read: ${ex.message}` +
                        (ex.code ? ` (${ex.code})` : '')
                );
                if (!retrieveDir) {
                    // keep what the list gives us in the cache so that deploy does not try to create it again
                    parsed[key] = { ...listedItem, _isUnreadable: true };
                }
            }
        }
        let savedMetadata;
        if (retrieveDir) {
            // * retrieveDir is mandatory in this method as it is not used for caching (there is a seperate method for that)
            savedMetadata = await this.saveResults(parsed, retrieveDir);
            Util.logger.info(
                `Downloaded: ${this.definition.type} (${Object.keys(savedMetadata).length})` +
                    Util.getKeysString(key)
            );
            if (!Object.keys(savedMetadata).length && key && !unreadableKeys.includes(key)) {
                this.postDeleteTasks(key);
            }
        }

        return { metadata: savedMetadata || parsed, type: this.definition.type };
    }

    /**
     * Retrieves event definition metadata for caching
     *
     * @param {void | string[]} [_] parameter not used
     * @param {void | string[]} [__] parameter not used
     * @param {string} [key] customer key of single item to cache
     * @returns {Promise.<MetadataTypeMapObj>} Promise of metadata
     */
    static retrieveForCache(_, __, key) {
        // the call to /messaging/v1/email/definitions/ does not return definitionId
        // definitionId is required for resolving dependencies on interactions.
        // we should therefore use the already defined retrieve method
        return this.retrieve(undefined, undefined, undefined, key);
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
            '/messaging/v1/' + this.subType + '/definitions/' + metadata[this.definition.keyField]
        );
    }

    /**
     * Creates a single item
     *
     * @param {MetadataTypeItem} metadata a single item
     * @returns {Promise} Promise
     */
    static create(metadata) {
        return super.createREST(metadata, '/messaging/v1/' + this.subType + '/definitions');
    }

    /**
     * Delete a metadata item from the specified business unit
     *
     * @param {string} key Identifier of item
     * @returns {Promise.<boolean>} deletion success status
     */
    static deleteByKey(key) {
        return super.deleteByKeyREST(
            '/messaging/v1/' + this.subType + '/definitions/' + key,
            key,
            30003
        );
    }

    /**
     * helper for {@link deleteByKey}: the API answers 404 for definitions that are still listed but can no longer be read (e.g. because their message was deleted)
     *
     * @param {string} key Identifier of metadata
     */
    static async deleteNotFound(key) {
        const listedItem = (await this._retrieveListedItems())[key];
        if (listedItem && listedItem.status?.toLowerCase() !== 'deleted') {
            Util.logger.error(
                ` ☇ skipping deletion of ${this.definition.type} ${key}: still listed on server (name: ${listedItem.name}, status: ${listedItem.status}) but cannot be read or deleted`
            );
            return;
        }
        await super.deleteNotFound(key);
    }

    /**
     * helper for {@link retrieve} and {@link deleteNotFound}: returns the list of definitions, which also contains definitions that cannot be read by key
     *
     * @returns {Promise.<MetadataTypeMap>} listed definitions, empty if the list could not be retrieved
     */
    static async _retrieveListedItems() {
        try {
            return (
                await this.retrieveREST(null, '/messaging/v1/' + this.subType + '/definitions/')
            ).metadata;
        } catch {
            return {};
        }
    }

    /**
     * helper for {@link MetadataType.upsert}: definitions that are listed but cannot be read cannot be updated and would fail on create with a 409
     *
     * @param {MetadataTypeMap} metadataMap list of metadata
     * @param {string} metadataKey key of item we are looking at
     * @param {boolean} hasError error flag from previous code
     * @param {MetadataTypeItemDiff[]} metadataToUpdate list of items to update
     * @param {MetadataTypeItem[]} metadataToCreate list of items to create
     * @returns {Promise.<'create' | 'update' | 'skip'>} action to take
     */
    static async createOrUpdate(
        metadataMap,
        metadataKey,
        hasError,
        metadataToUpdate,
        metadataToCreate
    ) {
        const metadata = metadataMap[metadataKey];
        const unreadableItem = Object.values(cache.getCache()?.[this.definition.type] || {}).find(
            (cachedItem) =>
                cachedItem._isUnreadable &&
                (cachedItem[this.definition.keyField] === metadata[this.definition.keyField] ||
                    cachedItem[this.definition.nameField] === metadata[this.definition.nameField])
        );
        if (unreadableItem) {
            Util.logger.error(
                ` ☇ skipping ${this.definition.type} ${metadata[this.definition.keyField]}: ${this.definition.type} ${unreadableItem[this.definition.keyField]} (name: ${unreadableItem[this.definition.nameField]}, status: ${unreadableItem.status}) exists on the server but cannot be read or updated`
            );
            // keep the total counter correct
            metadataToCreate.push(null);
            return 'skip';
        }
        return super.createOrUpdate(
            metadataMap,
            metadataKey,
            hasError,
            metadataToUpdate,
            metadataToCreate
        );
    }
}

// Assign definition to static attributes
// ! using SMS definitions here as placeholder to have auto completion
import MetadataTypeDefinitions from '../MetadataTypeDefinitions.js';
TransactionalMessage.definition = MetadataTypeDefinitions.transactionalMessage;
TransactionalMessage.definition;
export default TransactionalMessage;
