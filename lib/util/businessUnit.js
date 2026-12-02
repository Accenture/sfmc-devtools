'use strict';

import { Util } from './util.js';
import File from './file.js';
import auth from './auth.js';

/**
 * @typedef {import('../../types/mcdev.d.js').AuthObject} AuthObject
 * @typedef {import('../../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../../types/mcdev.d.js').CodeExtract} CodeExtract
 * @typedef {import('../../types/mcdev.d.js').CodeExtractItem} CodeExtractItem
 * @typedef {import('../../types/mcdev.d.js').DeltaPkgItem} DeltaPkgItem
 * @typedef {import('../../types/mcdev.d.js').Mcdevrc} Mcdevrc
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItem} MetadataTypeItem
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemDiff} MetadataTypeItemDiff
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeItemObj} MetadataTypeItemObj
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMap} MetadataTypeMap
 * @typedef {import('../../types/mcdev.d.js').MetadataTypeMapObj} MetadataTypeMapObj
 * @typedef {import('../../types/mcdev.d.js').MultiMetadataTypeList} MultiMetadataTypeList
 * @typedef {import('../../types/mcdev.d.js').MultiMetadataTypeMap} MultiMetadataTypeMap
 * @typedef {import('../../types/mcdev.d.js').SoapRequestParams} SoapRequestParams
 * @typedef {import('../../types/mcdev.d.js').TemplateMap} TemplateMap
 * @typedef {import('../../types/mcdev.d.js').TypeKeyCombo} TypeKeyCombo
 */

/**
 * Helper that handles retrieval of BU info
 */
const BusinessUnit = {
    /**
     * Refreshes BU names and ID's from MC instance
     *
     * @param {Mcdevrc} properties current properties that have to be refreshed
     * @param {string} credentialsName identifying name of the installed package / project
     * @returns {Promise.<boolean>} success of refresh
     */
    refreshBUProperties: async function (properties, credentialsName) {
        const currentCredentials = properties.credentials[credentialsName];
        Util.logger.info(`Loading BUs`);
        let client;
        let isReusedSession = false;
        const buObject = {
            mid: currentCredentials.eid,
            eid: currentCredentials.eid,
            credential: credentialsName,
            businessUnit: '_ParentBU_',
        };
        const retrieveBUs = () =>
            client.soap.retrieve(
                'BusinessUnit',
                ['Name', 'CustomerKey', 'Description', 'ID', 'ParentName', 'ParentID', 'IsActive'],
                { QueryAllAccounts: true }
            );
        try {
            client = auth.getSDK(buObject);
            // a token that exists before the first request comes from an earlier login (stored or already used in this run)
            isReusedSession = !!client.auth?.authObject?.access_token;
            let buResult;
            try {
                buResult = await retrieveBUs();
            } catch (ex) {
                if (!isReusedSession || !BusinessUnit._isPermissionError(ex)) {
                    throw ex;
                }
                // the reused session may have been issued before the installed package got its current permissions
                Util.logger.info(
                    ' - Permission error with a session from an earlier login. Retrying once with a new login.'
                );
                auth.dropSession(buObject);
                client = auth.getSDK(buObject);
                isReusedSession = false;
                buResult = await retrieveBUs();
            }
            if (buResult !== null && !buResult.Results) {
                Util.logger.error(`Credentials worked but no BUs found. Check access rights!`);
            } else if (buResult !== null) {
                Util.logger.info(`Found ${buResult.Results.length} BUs:`);
                // create shortcut and reset BU list at the same time. we don't want old entries clutter the new list
                const myBuList = (currentCredentials.businessUnits = {});
                // sort array by name for better display (wont affect object in settings)
                for (const element of buResult.Results.map((element) => {
                    element.ID = Number.parseInt(element.ID);
                    element.ParentID = Number.parseInt(element.ParentID);
                    return element;
                }).toSorted((a, b) => {
                    if (a.ParentID === 0) {
                        return -1;
                    }
                    if (b.ParentID === 0) {
                        return 1;
                    }
                    if (a.Name.toLowerCase() < b.Name.toLowerCase()) {
                        return -1;
                    }
                    if (a.Name.toLowerCase() > b.Name.toLowerCase()) {
                        return 1;
                    }
                    return 0;
                })) {
                    if (element.ParentID === 0) {
                        myBuList[Util.parentBuName] = element.ID;
                        currentCredentials.eid = element.ID;
                        Util.logger.info(` - ${Util.parentBuName} (${element.Name})`);
                    } else {
                        const equalizedName = element.Name.replaceAll(/[^\w\s]/gi, '') // remove special chars
                            .replaceAll(/ +/g, '_') // convert spaces to underscore
                            .replaceAll(/__+/g, '_'); // make sure we never have more than one underscore in a row
                        myBuList[equalizedName] = element.ID;
                        Util.logger.info(
                            ` - ${element.Name} ${
                                element.Name === equalizedName ? '' : `(${equalizedName})`
                            }`
                        );
                    }
                }
                Util.logger.debug(`EID: ${currentCredentials.eid}`);
                if (currentCredentials.eid === null) {
                    Util.logger.warn(
                        `It seems your 'installed package' was not created on the Parent BU of your instance.`
                    );
                    Util.logger.warn(
                        `While basic functionality will work, it is strongly recommended that you create a new 'installed package' there to enable support for shared Data Extensions and automatic retrieval of the BU list.`
                    );
                    Util.logger.warn(
                        `If you cannot create a package on the Parent BU, please open your ./.mcdevrc.json and update the list of BUs and their MIDs manually.`
                    );
                    // allow user to work by setting this to an obviously false value which nonetheless doesn't block execution
                    currentCredentials.eid = -1;
                }
                // store BU list for repo
                await File.writeJSONToFile(
                    properties.directories.businessUnits,
                    File.filterIllegalFilenames(credentialsName + '.businessUnits'),
                    buResult.Results
                );
                // update config
                await File.saveConfigFile(properties);
            }
        } catch (ex) {
            Util.logger.error(`Credentials failure. ${ex}`);
            if (BusinessUnit._isPermissionError(ex)) {
                BusinessUnit._logPermissionGuidance(client, isReusedSession, credentialsName);
            }
            return null;
        }
        return true;
    },

    /**
     * checks if SFMC refused the request for lack of permissions
     *
     * @param {Error} ex error thrown by sfmc-sdk
     * @returns {boolean} true for SOAP's "API Permission Failed"
     */
    _isPermissionError(ex) {
        return ex?.name === 'SOAPError' && /^API Permission Failed\.?$/.test(ex.message);
    },

    /**
     * explains what to do if loading the BUs failed with a permission error
     *
     * @param {import('sfmc-sdk').default} client SDK instance used for the failed request
     * @param {boolean} isReusedSession true if the token existed before the request
     * @param {string} credentialsName identifying name of the installed package / project
     * @returns {void}
     */
    _logPermissionGuidance(client, isReusedSession, credentialsName) {
        const otherReasons =
            'the installed package lacks a permission, it was not created on the Parent BU, or the MID configured for this credential is not the MID of the Parent BU.';
        const grantedScopes = client?.auth?.authObject?.scope;
        if (isReusedSession) {
            Util.logger.warn(
                'SFMC did not allow loading the list of BUs. mcdev reused a session from an earlier login for this request, which may have fewer permissions than your installed package has now. Other possible reasons: ' +
                    otherReasons
            );
        } else {
            Util.logger.warn(
                'SFMC did not allow loading the list of BUs. Possible reasons: ' + otherReasons
            );
        }
        if (!isReusedSession && Array.isArray(grantedScopes)) {
            const missingScopes = client.auth
                .getSupportedScopes()
                .filter((scope) => !grantedScopes.includes(scope));
            Util.logger.warn(
                missingScopes.length
                    ? 'Scopes known to mcdev that your installed package did not grant: ' +
                          missingScopes.join(', ') +
                          '. mcdev cannot tell which of them, if any, loading the BUs needs.'
                    : 'Your installed package granted all scopes known to mcdev.'
            );
        }
        Util.logger.warn(
            `If permissions are missing, update the API Integration of your installed package in SFMC (Setup > Apps > Installed Packages). Changed permissions can take about 10 minutes to take effect (this does not apply to newly created packages), so wait before you try again with 'mcdev reloadBUs ${credentialsName}'. If it still fails, run 'mcdev clearSessions' and try again.`
        );
    },
};

export default BusinessUnit;
