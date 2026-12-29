'use strict';

import MetadataType from './MetadataType.js';
import { Util } from '../util/util.js';
import File from '../util/file.js';
import Definitions from '../MetadataTypeDefinitions.js';
import cache from '../util/cache.js';
import pLimit from 'p-limit';
import Retriever from '../Retriever.js';
import Deployer from '../Deployer.js';

/**
 * @typedef {import('../../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../../types/mcdev.d.js').CodeExtract} CodeExtract
 * @typedef {import('../../types/mcdev.d.js').CodeExtractItem} CodeExtractItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItem} MetadataTypeItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemDiff} MetadataTypeItemDiff
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemObj} MetadataTypeItemObj
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMap} MetadataTypeMap
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMapObj} MetadataTypeMapObj
 * @typedef {import('../../types/mcdev.d.js').SDKError} SDKError
 * @typedef {import('../../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../../types/mcdev.d.js').TemplateMap} TemplateMap
 * @typedef {import('../../types/mcdev.d.js').TypeKeyCombo} TypeKeyCombo
 */

/**
 * @typedef {import('../../types/mcdev.d.js').AutomationItem} AutomationItem
 * @typedef {import('../../types/mcdev.d.js').AutomationItemObj} AutomationItemObj
 * @typedef {import('../../types/mcdev.d.js').AutomationMap} AutomationMap
 * @typedef {import('../../types/mcdev.d.js').AutomationMapObj} AutomationMapObj
 * @typedef {import('../../types/mcdev.d.js').AutomationSchedule} AutomationSchedule
 * @typedef {import('../../types/mcdev.d.js').AutomationScheduleSoap} AutomationScheduleSoap
 */

/**
 * Automation MetadataType
 *
 * @augments MetadataType
 */
class Automation extends MetadataType {
    static notificationUpdates = {};
    static createdKeyMap;
    static _skipNotificationRetrieve = false;
    /** @type {AutomationMap} */
    static _cachedMetadataMap;

    /**
     * Retrieves Metadata of Automation
     *
     * @param {string} [retrieveDir] Directory where retrieved metadata directory will be saved
     * @param {void | string[]} [_] unused parameter
     * @param {void | string[]} [__] unused parameter
     * @param {string} [key] customer key of single item to retrieve
     * @returns {Promise.<AutomationMapObj>} Promise of metadata
     */
    static async retrieve(retrieveDir, _, __, key) {
        let metadataMap;
        if (key && this._cachedMetadataMap?.[key]) {
            metadataMap = { [key]: this._cachedMetadataMap[key] };
            delete this._cachedMetadataMap;
        } else if (!key && this._cachedMetadataMap) {
            metadataMap = this._cachedMetadataMap;
            delete this._cachedMetadataMap;
        } else {
            /** @type {SoapRequestParams} */
            let requestParams = null;
            const objectIds = [];
            if (key?.startsWith('id:')) {
                objectIds.push(key.slice(3));
            } else if (key) {
                requestParams = {
                    filter: {
                        leftOperand: 'CustomerKey',
                        operator: 'equals',
                        rightOperand: key,
                    },
                };
            }
            const results = await this.client.soap.retrieveBulk(
                'Program',
                ['ObjectID'],
                requestParams
            );
            if (results?.Results?.length) {
                objectIds.push(...results.Results.map((item) => item.ObjectID));
            }

            // the API seems to handle 50 concurrent requests nicely
            const response = objectIds.length
                ? await this.retrieveRESTcollection(
                      objectIds.map((objectID) => ({
                          id: objectID,
                          uri: '/automation/v1/automations/' + objectID,
                      })),
                      10,
                      !key
                  )
                : null;
            metadataMap = response?.metadata || {};
        }

        if (!this._skipNotificationRetrieve && Object.keys(metadataMap).length) {
            // attach notification and wait timezone information to each automation that has any
            await this.#getAutomationLegacyREST(metadataMap);
        }

        // * retrieveDir can be empty when we use it in the context of postDeployTasks
        if (retrieveDir) {
            this.retrieveDir = retrieveDir;
            const savedMetadataMap = await this.saveResults(metadataMap, retrieveDir);
            Util.logger.info(
                `Downloaded: ${this.definition.type} (${Object.keys(savedMetadataMap).length})` +
                    Util.getKeysString(key)
            );
            if (Object.keys(savedMetadataMap).length) {
                await this.runDocumentOnRetrieve(key, savedMetadataMap);
            } else if (key) {
                this.postDeleteTasks(key);
            }
        }
        return { metadata: metadataMap, type: this.definition.type };
    }

    /**
     * helper for {@link this.retrieveRESTcollection}
     *
     * @param {SDKError} ex exception
     * @param {string} key id or key of item
     * @param {string} url url to call for retry
     * @returns {Promise.<object|null>} retry result or null when the request cannot be recovered
     */
    static async handleRESTErrors(ex, key, url) {
        try {
            if (ex.message == 'socket hang up' || ex.code == 'ERR_BAD_RESPONSE') {
                // one more retry; it's a rare case but retrying again should solve the issue gracefully
                Util.logger.info(
                    ` - Connection problem (Code: ${ex.code}). Retrying once
                    ${
                        ex.endpoint
                            ? Util.getGrayMsg(
                                  ' - ' + ex.endpoint.split('rest.marketingcloudapis.com', 2)[1]
                              )
                            : ''
                    }`
                );
                Util.logger.errorStack(ex);
                return await this.client.rest.get(url);
            }
        } catch {
            // no extra action needed, handled below
        }
        // if we do get here, we should log the error and continue instead of failing to download all automations
        Util.logger.error(` ☇ skipping ${this.definition.type} ${key}: ${ex.message} ${ex.code}`);
        return null;
    }

    /**
     * helper for {@link Automation.retrieve} to get Automation Notifications
     *
     * @param {MetadataTypeMap} metadataMap keyField => metadata map
     * @param {boolean} [skipNotification] skip notification retrieval
     * @returns {Promise.<object>} Promise of automation legacy api response
     */
    static async #getAutomationLegacyREST(metadataMap, skipNotification = false) {
        Util.logger.info(Util.getGrayMsg(` Retrieving additional automation details...`));

        // get list of keys that we retrieved so far
        const foundKeys = Object.keys(metadataMap);

        // get encodedAutomationID to retrieve notification information
        const iteratorBackup = this.definition.bodyIteratorField;
        this.definition.bodyIteratorField = 'entry';
        const automationLegacyMapObj = await super.retrieveREST(
            undefined,
            `/legacy/v1/beta/bulk/automations/automation/definition/`
        );
        this.definition.bodyIteratorField = iteratorBackup;
        // notification
        const notificationLegacyMap = Object.keys(automationLegacyMapObj.metadata)
            .filter((key) => foundKeys.includes(key))
            // ! using the `id` field to retrieve notifications does not work. instead one needs to use the URL in the `notifications` field
            .map((key) => ({
                id: automationLegacyMapObj.metadata[key].id,
                key,
            }));
        // created / modified / paused / wait activities
        const extendedDetailsLegacyMap = Object.keys(automationLegacyMapObj.metadata)
            .filter((key) => foundKeys.includes(key))
            .map((key) => ({
                id: automationLegacyMapObj.metadata[key].id,
                key,
            }));

        const rateLimit = pLimit(5);

        // get wait activities for automations using it
        await Promise.all(
            extendedDetailsLegacyMap.map((automationLegacy) =>
                // notifications
                rateLimit(async () => {
                    // this is a file so extended is at another endpoint
                    try {
                        /** @type {AutomationItem} */
                        const item = metadataMap[automationLegacy.key];
                        item.legacyId = automationLegacy.id;

                        const extended = await this.client.rest.get(
                            `/legacy/v1/beta/bulk/automations/automation/definition/` +
                                automationLegacy.id
                        );
                        // set those for {@link schedule}
                        item.type ||= extended.automationType;
                        item.status ||= extended.status;

                        // created
                        item.createdName = extended.createdBy?.name;
                        item.createdDate = extended.createdDate;

                        // last modified
                        item.modifiedName = extended.lastSavedBy?.name;
                        item.modifiedDate = extended.lastSaveDate;

                        // last paused
                        item.pausedName = extended.lastPausedBy?.name;
                        item.pausedDate = extended.lastPausedDate;

                        // schedule id for activating the schedule
                        if (extended?.scheduleObject?.id && item.schedule) {
                            // save schedule id in cached metadata for retrieval during scheduling
                            item.schedule.id = extended.scheduleObject.id;
                            item.schedule.description = extended.scheduleObject.description;
                            item.schedule.icalRecur ||= extended.scheduleObject.iCalRecur;
                            item.schedule.startDate ||= extended.scheduleObject.startDate;
                            item.schedule.timezoneName ||= extended.scheduleObject.timeZone;
                        }

                        // add timezone to wait activities
                        if (Array.isArray(extended?.processes)) {
                            for (const step of extended.processes) {
                                // steps
                                if (!Array.isArray(step?.workers)) {
                                    continue;
                                }
                                for (const activity of step.workers) {
                                    // activties
                                    if (!(
                                        activity.objectTypeId === 467 && activity.serializedObject
                                    )) {
                                        continue;
                                    }

                                    // wait activities
                                    const waitObj = JSON.parse(activity.serializedObject);
                                    if (waitObj.timeZone) {
                                        // add timezone to the wait activity
                                        item.steps[step.sequence].activities[
                                            activity.sequence
                                        ].timeZone = waitObj.timeZone;
                                    }
                                    // * wait activities are not supported in the new API
                                }
                            }
                        }
                    } catch (ex) {
                        Util.logger.debug(
                            ` ☇ issue retrieving extended details for automation ${automationLegacy.key}: ${ex.message} ${ex.code}`
                        );
                    }
                })
            )
        );

        if (skipNotification) {
            return;
        }
        // get notifications for each automation
        let found = 0;
        let skipped = 0;
        const notificationPromiseMap = await Promise.all(
            notificationLegacyMap.map((automationLegacy) =>
                // notifications
                rateLimit(async () => {
                    // this is a file so extended is at another endpoint
                    try {
                        const notificationsResult = await this.client.rest.get(
                            '/legacy/v1/beta/automations/notifications/' + automationLegacy.id
                        );
                        if (Array.isArray(notificationsResult?.workers)) {
                            // SFMC stores one worker per address; group them back into one entry per type and message
                            const notifications = [];
                            for (const n of notificationsResult.workers) {
                                const emails = n.definition.split(',').map((item) => item.trim());
                                const existing = notifications.find(
                                    (entry) =>
                                        entry.type === n.notificationType &&
                                        entry.message === n.body
                                );
                                if (existing) {
                                    existing.email.push(...emails);
                                } else {
                                    notifications.push({
                                        email: emails,
                                        message: n.body,
                                        type: n.notificationType,
                                    });
                                }
                            }
                            metadataMap[automationLegacy.key].notifications = notifications;
                            found++;
                        } else {
                            if (
                                !notificationsResult ||
                                typeof notificationsResult !== 'object' ||
                                Object.keys(notificationsResult).length !== 1 ||
                                !notificationsResult?.programId
                            ) {
                                throw new TypeError(JSON.stringify(notificationsResult));
                            }
                            // * if there are no automation notifications, the API returns a single object with the programId
                        }
                    } catch (ex) {
                        Util.logger.warn(
                            ` ☇ issue retrieving Notifications for automation ${automationLegacy.key}: ${ex.message} ${ex.code}`
                        );
                        skipped++;
                    }
                })
            )
        );
        Util.logger.info(
            Util.getGrayMsg(` Notifications found for ${found} automation${found === 1 ? '' : 's'}`)
        );
        Util.logger.debug(
            `Notifications not found for ${skipped} automation${skipped === 1 ? '' : 's'}`
        );
        return notificationPromiseMap;
    }

    /**
     * Retrieves Metadata of Automation
     *
     * @returns {Promise.<AutomationMapObj>} Promise of metadata
     */
    static async retrieveChangelog() {
        const results = await this.client.soap.retrieveBulk('Program', ['ObjectID']);
        const details = [];
        for (const item of results.Results
            ? await Promise.all(
                  results.Results.map((a) =>
                      this.client.soap.retrieveBulk(
                          'Automation',
                          [
                              'ProgramID',
                              'Name',
                              'CustomerKey',
                              'CategoryID',
                              'LastSaveDate',
                              'LastSavedBy',
                              'CreatedBy',
                              'CreatedDate',
                          ],
                          {
                              filter: {
                                  leftOperand: 'ProgramID',
                                  operator: 'equals',
                                  rightOperand: a.ObjectID,
                              },
                          }
                      )
                  )
              )
            : []) {
            details.push(...item.Results);
        }
        for (const item of details) {
            item.key = item.CustomerKey;
        }

        const parsed = this.parseResponseBody({ items: details });

        return { metadata: parsed, type: this.definition.type };
    }

    /**
     * Retrieves automation metadata for caching
     *
     * @returns {Promise.<AutomationMapObj>} Promise of metadata
     */
    static async retrieveForCache() {
        let results = {};
        if (this._cachedMetadataMap) {
            results.Results = Object.values(this._cachedMetadataMap);
            delete this._cachedMetadataMap;
        } else {
            // get automations for cache
            results = await this.client.soap.retrieveBulk('Program', [
                'ObjectID',
                'CustomerKey',
                'Name',
            ]);
        }
        /** @type {AutomationMap} */
        const resultsConverted = {};
        if (Array.isArray(results?.Results)) {
            // get encodedAutomationID to retrieve notification information
            const keyBackup = this.definition.keyField;
            const iteratorBackup = this.definition.bodyIteratorField;
            this.definition.keyField = 'key';
            this.definition.bodyIteratorField = 'entry';
            const automationsLegacy = await super.retrieveREST(
                undefined,
                `/legacy/v1/beta/bulk/automations/automation/definition/`
            );
            this.definition.keyField = keyBackup;
            this.definition.bodyIteratorField = iteratorBackup;

            // merge encodedAutomationID into results
            for (const m of results.Results) {
                const key = m.CustomerKey || m.key;
                resultsConverted[key] = {
                    id: m.ObjectID || m.id,
                    key: key,
                    name: m.Name || m.name,
                    programId: automationsLegacy.metadata[key]?.id,
                    status: automationsLegacy.metadata[key]?.status,
                };
            }
        }
        return { metadata: resultsConverted, type: this.definition.type };
    }

    /**
     * helper for {@link Automation.postRetrieveTasks} and {@link Automation.execute}
     *
     * @param {AutomationItem} metadata a single automation
     * @returns {boolean} true if the automation schedule is valid
     */
    static #isValidSchedule(metadata) {
        if (metadata.type === 'scheduled' && metadata.schedule?.startDate) {
            try {
                if (this.definition.timeZoneMapping[metadata.schedule.timezoneName]) {
                    // if we found the id in our list, remove the redundant data
                    delete metadata.schedule.timezoneId;
                }
            } catch {
                Util.logger.debug(
                    `- Schedule name '${metadata.schedule.timezoneName}' not found in definition.timeZoneMapping`
                );
            }
            return true;
        } else {
            return false;
        }
    }

    /**
     * manages post retrieve steps
     *
     * @param {AutomationItem} metadata a single automation
     * @returns {AutomationItem | void} parsed item
     */
    static postRetrieveTasks(metadata) {
        // folder
        this.setFolderPath(metadata);
        // automations are often skipped due to lack of support.
        if (metadata.type == 'automationtriggered' && metadata.automationTrigger) {
            const automationTrigger = metadata.automationTrigger;
            if (automationTrigger.fileTransferLocationId) {
                try {
                    automationTrigger.r__fileLocation_name = cache.searchForField(
                        'fileLocation',
                        automationTrigger.fileTransferLocationId,
                        'id',
                        'name'
                    );
                    delete automationTrigger.fileTransferLocationId;
                } catch (ex) {
                    Util.logger.warn(` - automation ${metadata.key}: ${ex.message}`);
                }
            }
            if (automationTrigger.fileNamePatternType) {
                try {
                    automationTrigger.fileNamePatternType = Util.inverseGet(
                        this.definition.fileNameOperatorMapping,
                        automationTrigger.fileNamePatternType
                    );
                } catch {
                    Util.logger.warn(
                        ` - Unknown File naming Pattern '${automationTrigger.fileNamePatternType}' in Automation '${metadata.name}'`
                    );
                }
            }
        }
        try {
            if (metadata.type === 'scheduled' && metadata.schedule?.startDate) {
                // Starting Source == 'Schedule'

                if (!this.#isValidSchedule(metadata)) {
                    return;
                }
                // type 'Running' is temporary status only, overwrite with Scheduled for storage.
                if (metadata.type === 'scheduled' && metadata.status === 'Running') {
                    metadata.status = 'Scheduled';
                }
            } else if (metadata.type === 'triggered' && metadata.fileTrigger) {
                // Starting Source == 'File Drop'
                // Do nothing for now
            }
            if (metadata.steps) {
                let i = 0;

                for (const step of metadata.steps) {
                    i++;

                    const stepNumber = step.stepNumber || step.step || i;
                    delete step.stepNumber;
                    delete step.step;

                    for (const activity of step.activities) {
                        try {
                            // get metadata type of activity
                            activity.r__type = Util.inverseGet(
                                this.definition.activityTypeMapping,
                                activity.objectTypeId
                            );
                            delete activity.objectTypeId;
                        } catch {
                            Util.logger.warn(
                                ` - Unknown activity type '${activity.objectTypeId}'` +
                                    ` in step ${stepNumber}.${activity.displayOrder}` +
                                    ` of Automation '${metadata.name}'`
                            );
                            continue;
                        }

                        // if no activityObjectId then either serialized activity
                        // (config in Automation ) or unconfigured so no further action to be taken
                        if (
                            activity.activityObjectId === '00000000-0000-0000-0000-000000000000' ||
                            activity.activityObjectId == null
                        ) {
                            Util.logger.debug(
                                ` - skipping ${
                                    metadata[this.definition.keyField]
                                } activity ${stepNumber}.${
                                    activity.displayOrder
                                } due to missing activityObjectId: ${JSON.stringify(activity)}`
                            );
                            // empty if block
                            continue;
                        } else if (this.definition.customDeployTypes.includes(activity.r__type)) {
                            if (activity.r__type === 'wait') {
                                // convert 12 to 24 hrs system
                                let waitTime24;
                                const [waitDuration, waitUnit] = activity.name.split(' ', 2);
                                if (waitUnit === 'AM' || waitUnit === 'PM') {
                                    waitTime24 = waitDuration;
                                    if (waitUnit === 'PM') {
                                        waitTime24 =
                                            (Number(waitTime24.split(':', 1)[0]) + 12).toString() +
                                            ':00';
                                    }
                                    activity.name = waitTime24;
                                }
                            }
                            continue;
                        } else if (!this.definition.dependencies.includes(activity.r__type)) {
                            Util.logger.debug(
                                ` - skipping ${
                                    metadata[this.definition.keyField]
                                } activity ${stepNumber}.${
                                    activity.displayOrder
                                } because the type ${
                                    activity.r__type
                                } is not set up as a dependency for ${this.definition.type}`
                            );
                            continue;
                        }
                        // / if managed by cache we can update references to support deployment
                        if (
                            Definitions[activity.r__type]?.['idField'] &&
                            cache.getCache()[activity.r__type]
                        ) {
                            try {
                                activity.r__key = cache.searchForField(
                                    activity.r__type,
                                    activity.activityObjectId,
                                    Definitions[activity.r__type].idField,
                                    Definitions[activity.r__type].keyField
                                );
                                delete activity.name;
                            } catch (ex) {
                                // getFromCache throws error where the dependent metadata is not found
                                Util.logger.warn(
                                    ` - Missing ${activity.r__type} activity '${activity.name}'` +
                                        ` in step ${stepNumber}.${activity.displayOrder}` +
                                        ` of Automation '${metadata.name}' (${ex.message})`
                                );
                            }
                        } else {
                            Util.logger.warn(
                                ` - Missing ${activity.r__type} activity '${activity.name}'` +
                                    ` in step ${stepNumber}.${activity.displayOrder}` +
                                    ` of Automation '${metadata.name}' (Not Found in Cache)`
                            );
                        }
                    }
                    // In some cases the displayOrder and array order are not equal which leads to a different order every time we retrieve & deployed the automation. To prevent that, we sort the activities by displayOrder on retrieve
                    step.activities.sort((a, b) => a.displayOrder - b.displayOrder);
                }
            }
            return structuredClone(metadata);
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.typeName} '${metadata[this.definition.nameField]}': ${
                    ex.message
                }`
            );
            return null;
        }
    }
    /**
     * a function to active the schedule of an automation
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} Returns list of keys that were executed
     */
    static async schedule(keyArr) {
        return this.#schedulePause('schedule', keyArr);
    }
    /**
     * a function to pause the schedule of an automation
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} Returns list of keys that were executed
     */
    static async pause(keyArr) {
        return this.#schedulePause('pause', keyArr);
    }
    /**
     * a function to active the schedule of an automation
     *
     * @param {'schedule'|'pause'} mode what to do
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} Returns list of keys that were executed
     */
    static async #schedulePause(mode, keyArr) {
        const metadataMap = {};
        for (const key of keyArr) {
            metadataMap[key] = { key, schedule: {} };
        }
        await this.#getAutomationLegacyREST(metadataMap, true);
        for (const key of keyArr) {
            const item = metadataMap[key];
            if (!item.type) {
                Util.logger.error(
                    ` ☇ skipping ${Util.getTypeKeyName(this.definition, item)}: automation not found.`
                );
                delete metadataMap[key];
            } else if (item.type !== 'scheduled') {
                Util.logger.error(
                    ` ☇ skipping ${Util.getTypeKeyName(this.definition, item)}: cannot ${mode} an automation of type '${item.type}'.`
                );
                delete metadataMap[key];
            }
        }
        if (!Object.keys(metadataMap).length) {
            Util.logger.error(`No ${this.definition.type} to ` + mode);
            return [];
        }
        Util.logger.info(`${mode === 'schedule' ? 'Activating' : 'Pausing'} automations`);
        const promiseResults = [];
        for (const key of Object.keys(metadataMap)) {
            /** @type {AutomationItem} */
            const item = metadataMap[key];
            if (item.status === (mode === 'schedule' ? 'Scheduled' : 'PausedSchedule')) {
                // schedule
                Util.logger.info(
                    ` ☇ skipping ${Util.getTypeKeyName(this.definition, item)}: already ${mode === 'schedule' ? 'activated' : 'paused'}.`
                );
                continue;
            }
            if (mode === 'schedule') {
                try {
                    this._checkSchedule(item.schedule, key, true);
                } catch (ex) {
                    // the description says nothing about an automation without schedule settings
                    const description = item.schedule.icalRecur
                        ? ` (${item.schedule.description})`
                        : '';
                    Util.logger.error(
                        ` ☇ skipping ${this.definition.type} ${key}${description}: ${ex.message}`
                    );
                    continue;
                }
            }

            // schedule
            promiseResults.push(
                this.#schedulePauseItem(
                    mode,
                    key,
                    item.legacyId,
                    item.schedule.id,
                    item.schedule.description
                )
            );
        }
        const results = await Promise.all(promiseResults);
        const updatedKeyArr = results
            .filter(Boolean)
            .filter((r) => r.response?.id)
            .map((r) => r.key);
        Util.logger.info(
            `${mode === 'schedule' ? 'Activated' : 'Paused'} ${updatedKeyArr.length} of ${keyArr.length} items`
        );

        if (updatedKeyArr.length) {
            Util.logger.info(
                Util.getGrayMsg(
                    `Caching ${this.definition.type} post-${mode === 'schedule' ? 'activation' : 'pausing'} to update local files.`
                )
            );
            // re-retrieve the items that were activated / paused
            const retriever = new Retriever(this.properties, this.buObject);
            try {
                await retriever.retrieve([this.definition.type], updatedKeyArr);
            } catch (ex) {
                Util.logger.warn(
                    `Could not re-retrieve ${mode === 'schedule' ? 'activated' : 'paused'} ${this.definition.type}s: ${ex.message}`
                );
            }
        }

        return updatedKeyArr;
    }

    /**
     * helper for {@link Automation.schedule}
     *
     * @param {'schedule'|'pause'} mode what to do
     * @param {string} key automation key
     * @param {string} automationLegacyId automation id
     * @param {string} [scheduleLegacyId] schedule id
     * @param {string} [description] schedule description
     * @returns {Promise.<{key:string, response:object}>} metadata key and API response
     */
    static async #schedulePauseItem(mode, key, automationLegacyId, scheduleLegacyId, description) {
        if (!scheduleLegacyId) {
            const extended = await this.client.rest.get(
                `/legacy/v1/beta/bulk/automations/automation/definition/` + automationLegacyId
            );
            /** @type {AutomationSchedule} */
            const scheduleObjectLegacy = extended.scheduleObject;
            if (scheduleObjectLegacy?.id) {
                scheduleLegacyId = scheduleObjectLegacy.id;
                if (mode === 'schedule') {
                    // convert legacy API schedule to new schedule
                    /** @type {AutomationSchedule} */
                    const scheduleObject = {
                        id: scheduleObjectLegacy.id,
                        typeId: null,
                        endDate: null,
                        startDate: scheduleObjectLegacy.startDate,
                        timezoneName: scheduleObjectLegacy.timeZone,
                        icalRecur: scheduleObjectLegacy.iCalRecur,
                    };
                    try {
                        this._checkSchedule(scheduleObject, key);
                    } catch (ex) {
                        Util.logger.error(
                            ` ☇ skipping ${this.definition.type} ${key}: ${ex.message}`
                        );
                        return null;
                    }
                }
                description = scheduleObjectLegacy.description;
            } else {
                Util.logger.error(
                    ` ☇ skipping ${this.definition.type} ${key}: no valid schedule settings found.`
                );
                return null;
            }
        }
        let response;
        try {
            response = await this.client.rest.post(
                '/legacy/v1/beta/bulk/automations/automation/definition/?action=' +
                    (mode === 'schedule' ? 'schedule' : 'pauseSchedule'),
                {
                    id: automationLegacyId,
                    scheduleObject: {
                        id: scheduleLegacyId,
                    },
                }
            );
            if (response?.id === automationLegacyId) {
                const item = { [this.definition.keyField]: key };
                Util.logger.info(
                    ` - ${mode === 'schedule' ? '✅ activated' : '🛑 paused'} scheduled ${Util.getTypeKeyName(this.definition, item)}${mode === 'schedule' ? ' (' + description + ')' : ''}`
                );
            }
        } catch (ex) {
            Util.logger.error(
                ` ☇ error ${mode === 'schedule' ? 'activating' : 'pausing'} ${this.definition.type} ${key} (${description}): ${ex.message}`
            );
        }

        return { key, response };
    }
    /**
     * a function to start query execution via API
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} Returns list of keys that were executed
     */
    static async execute(keyArr) {
        /** @type {AutomationMap} */
        const metadataMap = {};
        for (const key of keyArr) {
            // runOnce
            const objectId = await this.#getObjectIdForSingleRetrieve(key);
            /** @type {AutomationItem} */
            metadataMap[key] = { key, id: objectId };
        }
        if (!Object.keys(metadataMap).length) {
            Util.logger.error(`No ${this.definition.type} to execute`);
            return;
        }
        Util.logger.info(
            `Starting automations to run once (use --schedule to schedule instead): ${Object.keys(metadataMap).length}`
        );
        // schedule + runOnce
        const promiseResults = Object.keys(metadataMap).map((key) =>
            super.executeSOAP(metadataMap[key], true)
        );
        const results = await Promise.all(promiseResults);
        const executedKeyArr = [];
        for (const result of results) {
            if (result?.response.OverallStatus !== 'OK') {
                continue;
            }
            const typeKeyName = Util.getTypeKeyName(this.definition, metadataMap[result.key]);
            // OverallStatus and StatusCode are OK for every start request that was accepted, even if no run was started
            switch (this.#getStartOutcome(result.response)) {
                case 'notStarted': {
                    Util.logger.warn(
                        ` ☇ ${typeKeyName} was not executed: Marketing Cloud accepted the start request but did not start a run. Seen for automations whose schedule is paused and that were never started with "Run Once" in Automation Studio. Start it once there or activate its schedule (mcdev schedule), then execute it again.`
                    );
                    break;
                }
                case 'alreadyRunning': {
                    Util.logger.warn(
                        ` ☇ ${typeKeyName} was not executed: it is already running and Marketing Cloud skipped this start request.`
                    );
                    break;
                }
                default: {
                    Util.logger.info(` - executed ${typeKeyName}`);
                    executedKeyArr.push(result.key);
                }
            }
        }
        Util.logger.info(`Executed ${executedKeyArr.length} of ${keyArr.length} items`);
        return executedKeyArr;
    }

    /**
     * helper for {@link Automation.execute} that reads from the response of a start request whether a run was started
     *
     * @param {object} response SOAP Perform response with OverallStatus OK
     * @returns {'started'|'notStarted'|'alreadyRunning'} what Marketing Cloud did with the start request
     */
    static #getStartOutcome(response) {
        const result = response?.Results?.[0]?.Result;
        if (result?.StatusMessage === 'Automation Created.') {
            // a run is in progress; the run log gets an entry with status Skipped for this request
            return 'alreadyRunning';
        }
        if (result && !result.StatusMessage && !result.Object) {
            // a started run is answered with StatusMessage "Performed Activity" and the id of the run in Object.ObjectID
            return 'notStarted';
        }
        return 'started';
    }

    /**
     *  Standardizes a check for multiple messages but adds query specific filters to error texts
     *
     * @param {object} ex response payload from REST API
     * @returns {string[]} formatted Error Message
     */
    static getErrorsREST(ex) {
        const errors = super.getErrorsREST(ex);
        if (errors?.length > 0) {
            return errors.map((msg) =>
                msg.replaceAll(
                    '403 Forbidden',
                    '403 Forbidden: Please check if the automation is currently running.'
                )
            );
        }
        return errors;
    }

    /**
     * Creates a single automation
     *
     * @param {AutomationItem} metadata single metadata entry
     * @returns {Promise} Promise
     */
    static create(metadata) {
        const uri = '/automation/v1/automations/';
        return super.createREST(metadata, uri);
    }

    /**
     * Updates a single automation
     *
     * @param {AutomationItem} metadata single metadata entry
     * @param {AutomationItem} metadataBefore metadata mapped by their keyField
     * @returns {Promise} Promise
     */
    static update(metadata, metadataBefore) {
        if (metadataBefore.status === 'Running') {
            Util.logger.error(
                ` ☇ error updating ${this.definition.type} ${
                    metadata[this.definition.keyField] || metadata[this.definition.nameField]
                } / ${
                    metadata[this.definition.nameField]
                }: You cannot update an automation that's currently running. Please wait a bit and retry.`
            );
            return null;
        }
        const uri = '/automation/v1/automations/' + metadata.id;
        return super.updateREST(metadata, uri);
    }

    /**
     * helper for {@link Automation.preDeployTasks} and {@link Automation.execute}
     *
     * @param {AutomationItem} metadata metadata mapped by their keyField
     */
    static #preDeploySchedule(metadata) {
        delete metadata.schedule.rangeTypeId;
        delete metadata.schedule.pattern;
        delete metadata.schedule.scheduledTime;
        delete metadata.schedule.scheduledStatus;
        if (this.definition.timeZoneMapping[metadata.schedule.timezoneName]) {
            metadata.schedule.timezoneId =
                this.definition.timeZoneMapping[metadata.schedule.timezoneName];
        } else {
            Util.logger.error(
                `Could not find timezone ${metadata.schedule.timezoneName} in definition.timeZoneMapping`
            );
        }

        // the upsert API needs this to be named scheduleTypeId; the retrieve API returns it as typeId
        metadata.schedule.scheduleTypeId = metadata.schedule.typeId;
        delete metadata.schedule.typeId;

        // prep startSource
        metadata.startSource = { schedule: metadata.schedule, typeId: 1 };
    }

    /**
     * Gets executed before deploying metadata
     *
     * @param {AutomationItem} metadata metadata mapped by their keyField
     * @returns {Promise.<AutomationItem>} Promise
     */
    static async preDeployTasks(metadata) {
        if (metadata.notifications) {
            this.notificationUpdates[metadata.key] = metadata.notifications;
        } else {
            // the cache does not hold notifications; for an existing automation without notifications in the deployment package, run an empty update call to remove any that exist in SFMC
            if (cache.getByKey(this.definition.type, metadata.key)) {
                this.notificationUpdates[metadata.key] = [];
            }
        }
        if (metadata.type == 'automationtriggered' && metadata.automationTrigger) {
            const automationTrigger = metadata.automationTrigger;

            if (automationTrigger.r__fileLocation_name) {
                automationTrigger.fileTransferLocationId = cache.searchForField(
                    'fileLocation',
                    automationTrigger.r__fileLocation_name,
                    'name',
                    'id'
                );
                delete automationTrigger.r__fileLocation_name;
            }
            if (
                automationTrigger.fileNamePatternType &&
                typeof automationTrigger.fileNamePatternType === 'string'
            ) {
                automationTrigger.fileNamePatternType =
                    this.definition.fileNameOperatorMapping[automationTrigger.fileNamePatternType];
            }
        }
        if (this.validateDeployMetadata(metadata)) {
            // folder
            this.setFolderId(metadata);

            if (metadata.type === 'scheduled' && metadata?.schedule?.startDate) {
                // Starting Source == 'Schedule'

                this.#preDeploySchedule(metadata);
                // * run _buildSchedule here but only to check if things look ok - do not use the returned schedule object for deploy
                this._checkSchedule(metadata.schedule, metadata[this.definition.keyField]);

                delete metadata.schedule.timezoneName;
                delete metadata.startSource.schedule.timezoneName;
            } else if (metadata.type === 'triggered' && metadata.fileTrigger) {
                // Starting Source == 'File Drop'

                // prep startSource
                metadata.startSource = {
                    fileDrop: {
                        fileNamePattern: metadata.fileTrigger.fileNamingPattern,
                        fileNamePatternTypeId: metadata.fileTrigger.fileNamePatternTypeId,
                        folderLocation: metadata.fileTrigger.folderLocationText,
                        queueFiles: metadata.fileTrigger.queueFiles,
                    },
                    typeId: 2,
                };
                delete metadata.fileTrigger;
            }
            delete metadata.schedule;
            delete metadata.type;
            let i = 0;
            if (metadata.steps) {
                for (const step of metadata.steps) {
                    let displayOrder = 0;
                    for (const activity of step.activities) {
                        activity.displayOrder = ++displayOrder;
                        if (
                            activity.r__key &&
                            this.definition.dependencies.includes(activity.r__type)
                        ) {
                            // automations can have empty placeholder for activities with only their type defined
                            activity.activityObjectId = cache.searchForField(
                                activity.r__type,
                                activity.r__key,
                                Definitions[activity.r__type].keyField,
                                Definitions[activity.r__type].idField
                            );
                            activity.name = cache.searchForField(
                                activity.r__type,
                                activity.r__key,
                                Definitions[activity.r__type].keyField,
                                Definitions[activity.r__type].nameField
                            );
                        }
                        if (activity.r__type === 'wait') {
                            const [waitDuration, waitUnit] = activity.name.split(' ', 2);
                            const waitDurationNumber = Number(waitDuration);
                            const allowedWaitUnits = [
                                'Minutes',
                                'Hours',
                                'Days',
                                'Weeks',
                                'Months',
                                'Years',
                            ];
                            if (
                                waitDurationNumber &&
                                waitUnit &&
                                allowedWaitUnits.includes(waitUnit)
                            ) {
                                // @ts-expect-error - serializedObject is only used to create/update wait activities
                                activity.serializedObject = JSON.stringify({
                                    duration: waitDurationNumber,
                                    durationUnits: waitUnit,
                                });
                            } else if (!waitUnit) {
                                // // convert 24 hrs based time in waitDuration back into 12 hrs based time
                                // let waitTime12 = waitDuration;
                                // waitTime12 =
                                //     Number(waitTime12) > 12
                                //         ? (Number(waitTime12) - 12).toString() + ' AM'
                                //         : waitTime12 + ' PM';
                                // @ts-expect-error - serializedObject is only used to create/update wait activities
                                activity.serializedObject = JSON.stringify({
                                    specifiedTime: waitDuration,
                                    timeZone: activity.timeZone || 'GMT Standard Time',
                                });
                            }
                        }
                        activity.objectTypeId =
                            this.definition.activityTypeMapping[activity.r__type];
                        delete activity.r__key;
                        delete activity.r__type;
                    }
                    step.annotation = step.name;
                    step.stepNumber = i;
                    delete step.name;
                    delete step.step;
                    i++;
                }
            }

            if (!Util.OPTIONS.matchName) {
                // make sure the name is unique
                const thisCache = cache.getCache()[this.definition.type];
                const relevantNames = Object.keys(thisCache).map((key) => ({
                    type: null,
                    key: key,
                    name: thisCache[key][this.definition.nameField],
                }));
                // if the name is already in the folder for a different key, add a number to the end
                metadata[this.definition.nameField] = this.findUniqueName(
                    metadata[this.definition.keyField],
                    metadata[this.definition.nameField],
                    relevantNames
                );
            }

            return metadata;
        } else {
            return null;
        }
    }

    /**
     * Validates the automation to be sure it can be deployed.
     * Whitelisted Activites are deployed but require configuration
     *
     * @param {AutomationItem} metadata single automation record
     * @returns {boolean} result if automation can be deployed based on steps
     */
    static validateDeployMetadata(metadata) {
        let deployable = true;
        const errors = [];
        if (metadata.steps) {
            let stepNumber = 0;
            for (const step of metadata.steps) {
                stepNumber++;
                let displayOrder = 0;

                for (const activity of step.activities) {
                    displayOrder++;
                    // check if manual deploy required. if so then log warning
                    if (this.definition.manualDeployTypes.includes(activity.r__type)) {
                        Util.logger.warn(
                            `- ${this.definition.type} '${metadata.name}' requires additional manual configuration: '${activity.r__key || activity.name}' in step ${stepNumber}.${displayOrder}`
                        );
                    }
                    // cannot deploy because it is not supported
                    else if (
                        !this.definition.customDeployTypes.includes(activity.r__type) &&
                        !this.definition.dependencies.includes(activity.r__type)
                    ) {
                        errors.push(
                            `   • not supported ${activity.r__type} activity '${activity.r__key || activity.name}' in step ${stepNumber}.${displayOrder}`
                        );
                        deployable = false;
                    }
                }
            }
        }
        if (!deployable) {
            Util.logger.error(
                ` ☇ skipping ${this.definition.type} ${metadata[this.definition.keyField]} / ${
                    metadata[this.definition.nameField]
                }:`
            );
            for (const error of errors) {
                Util.logger.error(error);
            }
        }
        return deployable;
    }

    /**
     * helper for {@link MetadataType.updateREST} and {@link MetadataType.updateSOAP} that removes old files after the key was changed
     *
     * @param {MetadataTypeItem} metadataEntry a single metadata Entry
     * @returns {Promise.<void>} -
     */
    static async _postChangeKeyTasks(metadataEntry) {
        super._postChangeKeyTasks(metadataEntry, true);
    }

    /**
     * Gets executed after deployment of metadata type
     *
     * @param {AutomationMap} metadataMap metadata mapped by their keyField
     * @returns {Promise.<void>} -
     */
    static async postDeployTasks(metadataMap) {
        /** @type {Object.<string, string[]>} */
        const skippedSchedule = {};
        for (const key in metadataMap) {
            const item = metadataMap[key];

            const oldKey = Util.changedKeysMap?.[this.definition.type]?.[key] || key;
            delete Util.changedKeysMap?.[this.definition.type]?.[key];

            if (!item.type) {
                // create response does not return the type attribute
                if (item.startSource?.schedule) {
                    // rewrite upsert reponse into retrieve format
                    item.schedule = item.startSource.schedule;
                    delete item.startSource;
                }
                const scheduleHelper = item.schedule;

                // el.type
                item.type = scheduleHelper
                    ? 'scheduled'
                    : item.fileTrigger
                      ? 'triggered'
                      : undefined;

                // el.schedule.timezoneName
                if (item.type === 'scheduled') {
                    // not existing for triggered automations
                    scheduleHelper.timezoneName ||= Util.inverseGet(
                        this.definition.timeZoneMapping,
                        scheduleHelper.timezoneId
                    );
                }

                // @ts-expect-error - string vs enum
                item.status ||= Util.inverseGet(this.definition.statusMapping, item.statusId);
            }
            // need to put schedule on here if status is scheduled
            if (Util.OPTIONS.schedule) {
                // do not schedule automations that use items which failed in this deploy run; leave their schedule as it is
                const failedDependencies = Deployer.getFailedDependencies(
                    this.definition.type,
                    key
                );
                if (failedDependencies.length) {
                    skippedSchedule[key] = failedDependencies;
                } else {
                    await Automation.#schedulePauseItem(
                        'schedule',
                        oldKey || key,
                        metadataMap[key]?.legacyId
                    );
                }
            }

            // preDeployTasks stored the notifications under the key before --changeKeyField / --changeKeyValue
            if (oldKey !== key && this.notificationUpdates[oldKey]) {
                this.notificationUpdates[key] = this.notificationUpdates[oldKey];
                delete this.notificationUpdates[oldKey];
            }
            // need to update notifications separately if there are any
            await Automation.#updateNotificationInfoREST(metadataMap, key);

            // rewrite upsert to retrieve fields
            if (item.steps) {
                for (const step of item.steps) {
                    step.name = step.annotation;
                    delete step.annotation;
                }
            }
        }
        Deployer.logSkippedItems(this.definition.type, 'schedule', skippedSchedule);

        if (Util.OPTIONS.execute) {
            const executableKeys = Deployer.filterSkippedItems(
                this.definition.type,
                'execute',
                Object.keys(metadataMap)
            );
            if (executableKeys.length) {
                Util.logger.info(`Executing: ${this.definition.type}`);
                await this.execute(executableKeys);
            }
        }
        Util.logger.debug(
            `Caching all ${this.definition.type} post-deploy to ensure we have all fields`
        );

        // post-deploy re-retrieve
        // dont use retrieveForCache here because that is simplified for automations
        const typeCache = await this.retrieve();
        // update values in upsertResults with retrieved values before saving to disk
        for (const key of Object.keys(metadataMap)) {
            if (typeCache.metadata[key]) {
                metadataMap[key] = typeCache.metadata[key];
            }
        }
    }

    /**
     * helper for {@link Automation.postDeployTasks}
     *
     * @param {AutomationMap} metadataMap metadata mapped by their keyField
     * @param {string} key current customer key
     * @returns {Promise.<void>} -
     */
    static async #updateNotificationInfoREST(metadataMap, key) {
        if (!this.notificationUpdates[key]) {
            return;
        }

        // create & update automation calls return programId as 'legacyId'; retrieve does not return it
        const programId = metadataMap[key]?.legacyId;
        if (programId) {
            const notificationBody = {
                programId,
                // SFMC refuses several addresses in one worker; it needs one worker per address
                workers: this.notificationUpdates[key].flatMap((notification) =>
                    (Array.isArray(notification.email)
                        ? notification.email
                        : String(notification.email).split(',')
                    )
                        .map((email) => email.trim())
                        .map((email) => ({
                            programId,
                            notificationType: notification.type,
                            definition: email,
                            body: notification.message,
                            channelType: 'Account',
                        }))
                ),
            };
            try {
                const result = await this.client.rest.post(
                    '/legacy/v1/beta/automations/notifications/' + programId,
                    notificationBody
                );
                if (result) {
                    // should be empty if all OK
                    throw new Error(result);
                }
                Util.logger.info(
                    Util.getGrayMsg(
                        ` - ${notificationBody.workers.length ? 'updated' : 'removed'} notifications for automation '${metadataMap[key].name}'`
                    )
                );
            } catch (ex) {
                Util.logger.error(
                    `Error updating notifications for automation '${metadataMap[key].name}': ${ex.message} (${ex.code}))`
                );
            }
        } else {
            Util.logger.warn(
                ` ☇ skipping notification update for automation '${metadataMap[key]?.name || key}': legacyId not found`
            );
        }
    }

    /**
     * generic script that retrieves the folder path from cache and updates the given metadata with it after retrieve
     *
     * @param {MetadataTypeItem} metadata a single script activity definition
     */
    static setFolderPath(metadata) {
        const folderIdField = metadata[this.definition.folderIdField]
            ? this.definition.folderIdField
            : 'CategoryID';
        try {
            metadata.r__folder_Path = cache.searchForField(
                'folder',
                metadata[folderIdField],
                'ID',
                'Path'
            );
            delete metadata[folderIdField];
        } catch (ex) {
            Util.logger.warn(
                ` - ${this.definition.type} '${metadata[this.definition.nameField]}' (${
                    metadata[this.definition.keyField]
                }): Could not find folder (${ex.message})`
            );
        }
    }

    /**
     * Builds a schedule object to be used for scheduling an automation
     * based on combination of ical string and start/end dates.
     *
     * @param {AutomationSchedule} scheduleObject child of automation metadata used for scheduling
     * @param {string} key automation key, used to name the automation in warnings
     * @param {boolean} [errorOnNotSchedulable] used if run for schedule command
     * @returns {void} throws and error in case of problems
     */
    static _checkSchedule(scheduleObject, key, errorOnNotSchedulable = false) {
        if (!scheduleObject.icalRecur) {
            throw new Error('no valid schedule settings found.');
        }
        // build recurrence
        const recurHelper = {};
        // ical values are split by ; then have key values split by =
        for (const obj of scheduleObject.icalRecur.split(';')) {
            const a = obj.split('=');
            recurHelper[a[0]] = a[1];
        }
        if (recurHelper.INTERVAL) {
            recurHelper.INTERVAL = Number.parseInt(recurHelper.INTERVAL);
        }

        if (recurHelper.FREQ === 'MINUTELY' && recurHelper.INTERVAL && recurHelper.INTERVAL < 5) {
            throw new Error(
                'The smallest interval you can configure is 5 minutes. Please adjust your schedule.'
            );
        }
        if (this.definition.timeZoneMapping[scheduleObject.timezoneName]) {
            scheduleObject.timezoneId =
                this.definition.timeZoneMapping[scheduleObject.timezoneName];
        } else {
            throw new Error(
                `Could not find timezone ${scheduleObject.timezoneName} in definition.timeZoneMapping`
            );
        }

        if (recurHelper.COUNT == 1) {
            const startDate = this.#getStartDate(
                scheduleObject.startDate,
                this.definition.timeZoneIana[scheduleObject.timezoneId]
            );
            if (startDate > new Date()) {
                Util.logger.warn(
                    ` - ${this.definition.type} ${key}: will run only once. Please make sure this is intended and that the start date is in the future.`
                );
            } else {
                const msg =
                    'will run only once but its start date is in the past. While this can be saved, it cannot be scheduled.';
                if (errorOnNotSchedulable) {
                    // the caller adds type and key to the error
                    throw new Error(msg);
                } else {
                    Util.logger.warn(` - ${this.definition.type} ${key}: ${msg}`);
                }
            }
        }
    }

    /**
     * helper for {@link Automation._checkSchedule}
     *
     * @param {string} localDate start date without offset (2021-12-05T20:00:00)
     * @param {string} timeZone IANA time zone in which the start date is meant
     * @returns {Date} moment of the start date; Invalid Date if localDate is not a date
     */
    static #getStartDate(localDate, timeZone) {
        const format = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
        let startDate = new Date(localDate + 'Z');
        // the 1st round finds the offset for the local time read as UTC; the 2nd one corrects it if the clocks change in between
        // a time that does not exist or exists twice on the day of the change can be off by that hour
        for (let round = 0; round < 2 && !Number.isNaN(startDate.getTime()); round++) {
            // GMT+02:00, or GMT without offset
            const offset = format
                .formatToParts(startDate)
                .find((part) => part.type === 'timeZoneName')
                .value.slice(3);
            startDate = new Date(localDate + (offset || 'Z'));
        }
        return startDate;
    }

    /**
     * used to convert dates to the system timezone required for startDate
     *
     * @param {number} offsetServer stack4: US Mountain time (UTC-7); other stacks: US Central (UTC-6)
     * @param {string|Date} dateInput date in ISO format (2021-12-05T20:00:00.983)
     * @param {string} [offsetInput] timzone difference (+02:00)
     * @returns {string} date in server
     */
    static _calcTime(offsetServer, dateInput, offsetInput) {
        // get UTC time in msec
        const utc =
            'string' === typeof dateInput
                ? new Date(dateInput + offsetInput).getTime()
                : dateInput.getTime();

        // create new Date object reflecting SFMC's servertime
        const dateServer = new Date(utc + 3600000 * offsetServer);

        // return time as a string without trailing "Z" and without miliseconds (separated by .)
        return dateServer.toISOString().slice(0, -1).split('.', 1)[0];
    }

    /**
     * Experimental: Only working for DataExtensions:
     * Saves json content to a html table in the local file system. Will create the parent directory if it does not exist.
     * The json's first level of keys must represent the rows and the secend level the columns
     *
     * @private
     * @param {AutomationItem} json dataextension
     * @param {object[][]} tabled prepped array for output in tabular format
     * @returns {string} file content
     */
    static _generateDocMd(json, tabled) {
        let output = `## ${json.key}\n\n`;
        if (json.key !== json.name) {
            output += `**Name** (not equal to External Key)**:** ${json.name}\n\n`;
        }

        output +=
            `**Description:** ${json.description || 'n/a'}\n\n` +
            `**Folder:** ${
                json.r__folder_Path ||
                '_Hidden! Could not find folder with ID ' + json.categoryId + '_'
            }/\n\n`;
        const automationType = {
            scheduled: 'Schedule',
            triggered: 'File Drop',
            automationtriggered: 'Trigger',
        };
        output += `**Started by:** ${automationType[json.type] || 'Not defined'}\n\n`;
        output += `**Status:** ${json.status}\n\n`;
        if (json.type === 'automationtriggered' && json.automationTrigger) {
            // needs to be checked first because non-scheduled automations can have an empty schedule
            const trigger = json.automationTrigger;
            const operatorMapping = this.definition.fileNameOperatorMapping;
            // the operator is stored as number if it was unknown or retrieved with an older version
            const operator =
                Object.keys(operatorMapping).find(
                    (name) => operatorMapping[name] === trigger.fileNamePatternType
                ) ?? trigger.fileNamePatternType;
            const fileLocation =
                trigger.r__fileLocation_name ||
                (trigger.fileTransferLocationId
                    ? `_Could not find file location with ID ${trigger.fileTransferLocationId}_`
                    : 'n/a');
            output += `**Trigger:**\n\n`;
            output += `* Queue Files: ${trigger.queueFiles}\n`;
            output += `* Operator: ${operator ?? 'n/a'}\n`;
            output += `* Pattern: ${trigger.fileNamePattern || 'n/a'}\n`;
            output += `* Sample File Name: ${trigger.sampleFileName || 'n/a'}\n`;
            output += `* File Location: ${fileLocation}\n`;
            output += `* Folder: ${trigger.folderLocation || 'n/a'}\n`;
        } else if (json.type === 'scheduled' || json.schedule) {
            const tz =
                this.definition.timeZoneDifference[
                    this.definition.timeZoneMapping[json?.schedule?.timezoneName]
                ];

            if (json.schedule?.icalRecur) {
                output += `**Schedule:**\n\n`;
                output += `* Start: ${json.schedule.startDate.replaceAll('T', ' ')} ${tz}\n`;
                output += `* End: ${json.schedule.endDate.replaceAll('T', ' ')} ${tz}\n`;
                output += `* Timezone: ${json.schedule.timezoneName}\n`;

                const ical = {};
                for (const item of json.schedule.icalRecur.split(';')) {
                    const temp = item.split('=');
                    ical[temp[0]] = temp[1];
                }
                const frequency = ical.FREQ.slice(0, -2).toLowerCase();

                output += `* Recurrence: `;
                output +=
                    ical.COUNT == 1
                        ? 'run only once'
                        : `every${ical.INTERVAL > 1 ? ' ' + ical.INTERVAL : ''} ${
                              frequency === 'dai' ? 'day' : frequency
                          }${ical.INTERVAL > 1 ? 's' : ''}${
                              ical.COUNT
                                  ? ` for ${ical.COUNT} times`
                                  : ical.UNTIL
                                    ? ' until end date'
                                    : ''
                          }`;
                output += '\n';
            } else if (json.schedule) {
                output += `**Schedule:** Not defined\n`;
            }
        } else if (json.type === 'triggered' && json.fileTrigger) {
            output += `**File Trigger:**\n\n`;
            output += `* Queue Files: ${json.fileTrigger.queueFiles}\n`;
            output += `* Published: ${json.fileTrigger.isPublished}\n`;
            output += `* Pattern: ${json.fileTrigger.fileNamingPattern}\n`;
            output += `* Folder:  ${json.fileTrigger.folderLocationText}\n`;
        }
        // add empty line to ensure the following notifications are rendered properly
        output += '\n';
        if (json.notifications?.length) {
            output += `**Notifications:**\n\n`;
            // ensure notifications are sorted by type regardless of how the API returns it
            const notifications = {};
            for (const n of json.notifications) {
                notifications[n.type] =
                    (Array.isArray(n.email) ? n.email.join(', ') : n.email) +
                    (n.message ? ` ("${n.message}")` : '');
            }
            if (notifications.Complete) {
                output += `* Complete: ${notifications.Complete}\n`;
            }
            if (notifications.Error) {
                output += `* Error: ${notifications.Error}\n`;
            }
        } else {
            output += `**Notifications:** _none_\n\n`;
        }

        // show table with automation steps
        if (tabled && tabled.length) {
            // add empty line to ensure the following table is rendered properly
            output += '\n';
            let tableSeparator = '';
            const row1 = [];
            for (const column of tabled[0]) {
                row1.push(
                    `| ${column.title}${
                        column.description
                            ? `<br>_<small>${column.description.replaceAll('\n', '<br>')}</small>_`
                            : ''
                    } `
                );
                tableSeparator += '| --- ';
            }
            output += row1.join('') + `|\n${tableSeparator}|\n`;
            for (let i = 1; i < tabled.length; i++) {
                for (const activity of tabled[i]) {
                    output += activity
                        ? `| _${activity.i}: ${activity.type}_<br>${activity.key} `
                        : '| - ';
                }
                output += '|\n';
            }
        }
        return output;
    }

    /**
     * Saves json content to a html table in the local file system. Will create the parent directory if it does not exist.
     * The json's first level of keys must represent the rows and the secend level the columns
     *
     * @private
     * @param {string} directory directory the file will be written to
     * @param {string} filename name of the file without '.json' ending
     * @param {AutomationItem} json dataextension.columns
     * @param {'html'|'md'} mode html or md
     * @returns {Promise.<void>} Promise of success of saving the file
     */
    static async _writeDoc(directory, filename, json, mode) {
        await File.ensureDir(directory);

        const tabled = [];
        if (json.steps && json.steps.length) {
            tabled.push(
                json.steps.map((step, index) => ({
                    title: `Step ${index + 1}`,
                    description: step.name || '-',
                }))
            );
            let maxActivities = 0;
            for (const step of json.steps) {
                if (step.activities.length > maxActivities) {
                    maxActivities = step.activities.length;
                }
            }
            for (let activityIndex = 0; activityIndex < maxActivities; activityIndex++) {
                tabled.push(
                    json.steps.map((step, stepIndex) =>
                        step.activities[activityIndex]
                            ? {
                                  i: stepIndex + 1 + '.' + (activityIndex + 1),
                                  key:
                                      step.activities[activityIndex].r__key ||
                                      (step.activities[activityIndex].timeZone
                                          ? `${step.activities[activityIndex].name}<br>${step.activities[activityIndex].timeZone}`
                                          : step.activities[activityIndex].name),
                                  type: step.activities[activityIndex].r__type,
                              }
                            : null
                    )
                );
            }
        }
        if (mode === 'md') {
            const output = this._generateDocMd(json, tabled);
            try {
                // write to disk
                await File.writeToFile(directory, filename + '.automation-doc', mode, output);
            } catch (ex) {
                Util.logger.error(`Automation.writeDeToX(${mode}):: error | ` + ex.message);
            }
        }
    }

    /**
     * Parses metadata into a readable Markdown/HTML format then saves it
     *
     * @param {AutomationMap} [metadata] a list of dataExtension definitions
     * @returns {Promise.<void>} -
     */
    static async document(metadata) {
        if (!['md', 'both'].includes(this.properties.options.documentType)) {
            return;
        }

        if (!metadata) {
            metadata = (
                await this.readBUMetadataForType(
                    File.normalizePath([
                        this.properties.directories.retrieve,
                        this.buObject.credential,
                        this.buObject.businessUnit,
                    ]),
                    true
                )
            ).automation;
        }
        const docPath = File.normalizePath([
            this.properties.directories.retrieve,
            this.buObject.credential,
            this.buObject.businessUnit,
            this.definition.type,
        ]);
        if (!metadata || !Object.keys(metadata).length) {
            // as part of retrieve & manual execution we could face an empty folder
            return;
        }

        const docLimit = pLimit(100);
        await Promise.all(
            Object.keys(metadata).map((key) =>
                docLimit(() => this._writeDoc(docPath + '/', key, metadata[key], 'md'))
            )
        );
    }

    /**
     * should return only the json for all but asset, query and script that are saved as multiple files
     * additionally, the documentation for dataExtension and automation should be returned
     *
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} list of all files that need to be committed in a flat array ['path/file1.ext', 'path/file2.ext']
     */
    static async getFilesToCommit(keyArr) {
        if (this.properties.metaDataTypes.documentOnRetrieve.includes(this.definition.type)) {
            // document automation is active. assume we want to commit the MD file as well
            const path = File.normalizePath([
                this.properties.directories.retrieve,
                this.buObject.credential,
                this.buObject.businessUnit,
                this.definition.type,
            ]);

            const fileList = keyArr.flatMap((key) => [
                File.normalizePath([path, `${key}.${this.definition.type}-meta.json`]),
                File.normalizePath([path, `${key}.${this.definition.type}-doc.md`]),
            ]);
            return fileList;
        } else {
            // document automation is not active upon retrieve, run default method instead
            return super.getFilesToCommit(keyArr);
        }
    }

    /**
     * helper to allow us to select single metadata entries via REST
     *
     * @param {string} key customer key
     * @returns {Promise.<string>} objectId or enpty string
     */
    static async #getObjectIdForSingleRetrieve(key) {
        const response = await this.client.soap.retrieve('Program', ['ObjectID'], {
            filter: {
                leftOperand: 'CustomerKey',
                operator: 'equals',
                rightOperand: key,
            },
        });
        return response?.Results?.length ? response.Results[0].ObjectID : null;
    }

    /**
     * Delete a metadata item from the specified business unit
     *
     * @param {string} key Identifier of data extension
     * @returns {Promise.<boolean>} deletion success status
     */
    static async deleteByKey(key) {
        // the delete endpoint returns a general exception if the automation does not exist; handle it gracefully instead by adding a retrieve first
        const objectId = key ? await this.#getObjectIdForSingleRetrieve(key) : null;
        if (!objectId) {
            await this.deleteNotFound(key);
            return false;
        }
        return super.deleteByKeySOAP(key, 'CustomerKey');
    }

    /**
     * clean up after deleting a metadata item
     *
     * @param {string} customerKey Identifier of metadata item
     * @returns {Promise.<void>} -
     */
    static async postDeleteTasks(customerKey) {
        // delete local copy: retrieve/cred/bu/.../...-meta.json
        // delete local copy: retrieve/cred/bu/.../...-doc.md
        await super.postDeleteTasks(customerKey, [`${this.definition.type}-doc.md`]);
    }

    /**
     * helper for {@link MetadataType.getNestedValue} - adjusted for automation activities
     *
     * @param {ReturnType<JSON['parse']>} obj the metadataItem to search in (or the result)
     * @param {string[]} nestedKeyParts key in dot-notation split into parts
     * @param {string} dependentType used for types that need custom handling
     * @returns {(string) | (string)[]} result
     */
    static getNestedValueHelper(obj, nestedKeyParts, dependentType) {
        if (nestedKeyParts.length == 0) {
            // key was found; append '' to ensure we always return a string
            return obj + '';
        }
        // get most left key
        const key = nestedKeyParts.shift();
        if (!obj[key]) {
            // key was not found
            return;
        }
        if (Array.isArray(obj[key])) {
            return obj[key].flatMap((x) =>
                this.getNestedValueHelper(x, [...nestedKeyParts], dependentType)
            );
        } else {
            if (nestedKeyParts.length == 0) {
                // key was found if length is 0 and search field (r__type) is equal the current type, else, keep going
                return obj[key] === dependentType ? obj.r__key : undefined;
            } else {
                return this.getNestedValueHelper(obj[key], [...nestedKeyParts], dependentType);
            }
        }
    }
}

// Assign definition to static attributes
Automation.definition = Definitions.automation;

export default Automation;
