import { Util } from './util.js';
import File from './file.js';
import SDK from 'sfmc-sdk';
import defaultSessionStore from './sessionStore.js';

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
 * Create an authentication service with injectable session storage and SDK construction.
 *
 * @param {{sessionStore?: typeof defaultSessionStore, SDKConstructor?: typeof SDK}} [dependencies] dependencies
 * @returns {object} authentication service
 */
export function createAuth({ sessionStore = defaultSessionStore, SDKConstructor = SDK } = {}) {
    const initializedSDKs = {};
    /** @type {Record<string, AuthObject>} */
    const refreshedSessions = {};
    let authfile;

    return {
        /**
         * For each business unit, set up base credentials to be used.
         *
         * @param {AuthObject} authObject details for
         * @param {string} credential of the instance
         * @returns {Promise.<void>} -
         */
        async saveCredential(authObject, credential) {
            const sdk = setupSDK(
                credential,
                authObject,
                sessionStore,
                SDKConstructor,
                refreshedSessions
            );
            // check credentials to allow clear log output and stop execution
            const test = await sdk.auth.getAccessToken();
            if (test.error) {
                throw new Error(test.error_description);
            } else if (test.scope) {
                // find missing rights
                const missingAccess = sdk.auth
                    .getSupportedScopes()
                    .filter((element) => !test.scope.includes(element));

                if (missingAccess.length) {
                    Util.logger.warn(
                        'Installed package has insufficient access. You might encounter malfunctions!'
                    );
                    Util.logger.warn('Missing scope: ' + missingAccess.join(', '));
                    Util.logger.warn(
                        'Please update the permissions of your installed package in Marketing Cloud (Setup > Apps > Installed Packages) and wait ~10 minutes before retrying, because updated permissions take time to propagate to all servers. This does not apply to newly created packages.'
                    );
                }
                const existingAuth = (await File.pathExists(Util.authFileName))
                    ? await File.readJSON(Util.authFileName)
                    : {};
                existingAuth[credential] = authObject;
                await File.writeJSONToFile(
                    './',
                    Util.authFileName.split('.json', 1)[0],
                    existingAuth
                );
                authfile = existingAuth;
            }
        },

        /**
         * Returns an SDK instance to be used for API calls
         *
         * @param {BuObject} buObject information about current context
         * @returns {SDK} auth object
         */
        getSDK(buObject) {
            const credentialKey = `${buObject.credential}/${buObject.businessUnit}`;
            if (initializedSDKs[credentialKey]) {
                // return initialied SDK if available
                return initializedSDKs[credentialKey];
            } else {
                // check existing credentials cached
                authfile ||= File.readJsonSync(Util.authFileName);
                const newAuthObj = authfile[buObject.credential];
                // use client_id + MID to ensure a unique combination across instances
                const sessionKey = newAuthObj.client_id + '|' + buObject.mid;
                const existingAuthObj =
                    refreshedSessions[sessionKey] || sessionStore.get(sessionKey);
                if (!existingAuthObj) {
                    newAuthObj.account_id = buObject.mid;
                }
                initializedSDKs[credentialKey] = setupSDK(
                    sessionKey,
                    existingAuthObj || newAuthObj,
                    sessionStore,
                    SDKConstructor,
                    refreshedSessions
                );
                return initializedSDKs[credentialKey];
            }
        },

        /**
         * helper to clear all auth sessions
         *
         * @returns {void}
         */
        clearSessions() {
            sessionStore.clear();
            Util.logger.info(`Auth sessions cleared`);
        },
    };
}

/**
 * Returns an SDK instance to be used for API calls
 *
 * @param {string} sessionKey key for specific BU
 * @param {AuthObject} authObject credentials for specific BU
 * @param {typeof defaultSessionStore} sessionStore session persistence
 * @param {typeof SDK} SDKConstructor SDK implementation
 * @param {Record<string, AuthObject>} refreshedSessions in-process refreshed sessions
 * @returns {SDK} auth object
 */
function setupSDK(sessionKey, authObject, sessionStore, SDKConstructor, refreshedSessions) {
    // sfmc-sdk authenticates this payload before access_token exists, despite its stricter type.
    const sdkAuthObject = /** @type {ConstructorParameters<typeof SDK>[0]} */ (
        /** @type {unknown} */ (authObject)
    );
    return new SDKConstructor(sdkAuthObject, {
        eventHandlers: {
            onLoop: (_type, accumulator, context) => {
                if (context) {
                    Util.logger.info(
                        Util.getGrayMsg(
                            ` - Requesting batch ${context.nextPage} of ${context.totalPages} (${context.accumulatedCount} records so far)\n`
                        )
                    );
                } else {
                    Util.logger.info(
                        Util.getGrayMsg(
                            ` - Requesting next batch (currently ${accumulator?.length ?? 0} records)\n`
                        )
                    );
                }
            },
            onRefresh: (authObject) => {
                authObject.scope = authObject.scope.split(' '); // Scope is usually not an array, but we enforce conversion here for simplicity
                refreshedSessions[sessionKey] = authObject;
                try {
                    sessionStore.set(sessionKey, authObject);
                } catch (ex) {
                    Util.logger.debug(`Could not persist refreshed auth session: ${ex.message}`);
                }
            },
            onConnectionError: (ex, remainingAttempts) => {
                Util.logger.info(
                    ` - Connection problem (Code: ${ex.code}). Retrying ${remainingAttempts} time${
                        remainingAttempts > 1 ? 's' : ''
                    }${
                        ex.endpoint
                            ? Util.getGrayMsg(
                                  ' - ' + ex.endpoint.split('rest.marketingcloudapis.com', 2)[1]
                              )
                            : ''
                    }`
                );
                Util.logger.errorStack(ex);
            },
            logRequest: (req) => {
                const msg = structuredClone(req);
                if (msg.url === '/Service.asmx') {
                    msg.data = msg.data.replaceAll(
                        /<fueloauth(.*)<\/fueloauth>/gim,
                        '<fueloauth>*** TOKEN REMOVED ***</fueloauth>'
                    );
                } else if (msg.headers?.Authorization) {
                    msg.headers.Authorization = 'Bearer *** TOKEN REMOVED ***';
                }
                switch (Util.OPTIONS.api) {
                    case 'cli': {
                        /* eslint-disable no-console */
                        console.log(
                            `${Util.color.fgMagenta}API REQUEST >>${Util.color.reset}`,
                            msg
                        );
                        /* eslint-enable no-console */

                        break;
                    }
                    case 'log': {
                        let data;
                        if (msg.data) {
                            data = msg.data;
                            delete msg.data;
                        }
                        Util.logger.debug('API REQUEST >> ' + JSON.stringify(msg, null, 2));
                        if (data) {
                            // printing it separately leads to better formatting
                            Util.logger.debug(
                                'API REQUEST body >> \n  ' +
                                    (typeof data === 'string'
                                        ? data
                                        : JSON.stringify(data, null, 2))
                            );
                        }

                        break;
                    }
                    // No default
                }
            },
            logResponse: (res) => {
                const msg =
                    typeof res.data == 'string' ? res.data : JSON.stringify(res.data, null, 2);
                if (Util.OPTIONS.api === 'cli') {
                    console.log(`${Util.color.fgMagenta}API RESPONSE <<${Util.color.reset}`, msg); // eslint-disable-line no-console
                } else if (Util.OPTIONS.api === 'log') {
                    Util.logger.debug('API RESPONSE body << \n  ' + msg);
                }
            },
        },
        requestAttempts: 4,
        retryOnConnectionError: true,
    });
}

const Auth = createAuth();

export default Auth;
