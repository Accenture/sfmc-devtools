import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import MockAdapter from 'axios-mock-adapter';
import SDK from 'sfmc-sdk';
import { axiosInstance } from 'sfmc-sdk/util';
import handler from '../lib/index.js';
import auth, { createAuth } from '../lib/util/auth.js';
import BusinessUnit from '../lib/util/businessUnit.js';
import File from '../lib/util/file.js';
import Init from '../lib/util/init.js';
import Cli from '../lib/util/cli.js';
import config from '../lib/util/config.js';
import { Util } from '../lib/util/util.js';
import { runCapturing } from './utils.js';

const credentialName = 'testInstance';
const authUrl = 'https://mct0l7nxfq2r988t1kxfy8sc4xxx.auth.marketingcloudapis.com/';
const soapUrl = 'https://mct0l7nxfq2r988t1kxfy8sc4xxx.soap.marketingcloudapis.com/';
const clientId = 'client-id-791';
const clientSecret = 'client-secret-791';
const eid = 1111111;
const freshToken = 'fresh-token-791';
const storedToken = 'stored-token-791';
const permissionHint = 'SFMC did not allow loading the list of BUs';
const waitHint = 'about 10 minutes';

/**
 * builds a SOAP retrieve response
 *
 * @param {string} body inner xml of RetrieveResponseMsg
 * @returns {string} SOAP envelope
 */
function retrieveResponse(body) {
    return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><RetrieveResponseMsg xmlns="http://exacttarget.com/wsdl/partnerAPI">${body}</RetrieveResponseMsg></soap:Body></soap:Envelope>`;
}

/**
 * builds a SOAP fault response
 *
 * @param {string} faultstring fault message
 * @returns {string} SOAP envelope
 */
function faultResponse(faultstring) {
    return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>${faultstring}</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
}

const permissionStatus = retrieveResponse(
    '<OverallStatus>Error: API Permission Failed.</OverallStatus><RequestID>1</RequestID>'
);
const successResponse = retrieveResponse(
    '<OverallStatus>OK</OverallStatus><RequestID>2</RequestID>' +
        '<Results><Name>Parent</Name><ID>1111111</ID><ParentID>0</ParentID><IsActive>1</IsActive></Results>' +
        '<Results><Name>Child BU</Name><ID>2222222</ID><ParentID>1111111</ParentID><IsActive>1</IsActive></Results>'
);

/**
 * creates an in-memory session store
 *
 * @param {Record<string, unknown>} [initial] stored sessions
 * @returns {{get: (key: string) => unknown, set: (key: string, value: unknown) => void, remove: (predicate: (key: string) => boolean) => void, clear: () => void, values: Record<string, unknown>}} store
 */
function createFakeStore(initial = {}) {
    const values = { ...initial };
    return {
        values,
        get: (key) => values[key],
        set: (key, value) => {
            values[key] = value;
        },
        remove: (predicate) => {
            for (const key of Object.keys(values)) {
                if (predicate(key)) {
                    delete values[key];
                }
            }
        },
        clear: () => {
            for (const key of Object.keys(values)) {
                delete values[key];
            }
        },
    };
}

/**
 * swaps the methods of the shared auth for those of an isolated one
 *
 * @param {Record<string, unknown>} [storedSessions] initial session store content
 * @returns {ReturnType<typeof createFakeStore>} the isolated session store
 */
function useIsolatedAuth(storedSessions) {
    const store = createFakeStore(storedSessions);
    const isolated = createAuth({
        sessionStore: store,
        SDKConstructor: SDK,
    });
    auth.getSDK = isolated.getSDK;
    auth.saveCredential = isolated.saveCredential;
    auth.clearSessions = isolated.clearSessions;
    auth.dropSession = isolated.dropSession;
    return store;
}

/**
 * a session as sfmc-sdk 4.0.3 returns it, stored by an earlier run
 *
 * @returns {Record<string, unknown>} stored session
 */
function storedSession() {
    return {
        client_id: clientId,
        client_secret: clientSecret,
        auth_url: authUrl,
        account_id: eid,
        access_token: storedToken,
        expiration: Date.now() + 1_000_000,
        scope: ['email_read'],
        requested_scope: [],
        soap_instance_url: soapUrl,
    };
}

/**
 * runs code while capturing warn and error messages
 *
 * @param {function(): Promise.<unknown>} run code to run
 * @returns {Promise.<{result: unknown, warnings: string[], errors: string[]}>} result and messages
 */
async function capture(run) {
    const outer = await runCapturing('error', () =>
        runCapturing('warn', async () => {
            Util.startLogger();
            return /** @type {Promise.<boolean>} */ (run());
        })
    );
    const inner = /** @type {{result: unknown, messages: string[]}} */ (
        /** @type {unknown} */ (outer.result)
    );
    return { result: inner.result, warnings: inner.messages, errors: outer.messages };
}

/**
 * runs refreshBUProperties in the current (temporary) project folder
 *
 * @returns {Promise.<{result: unknown, warnings: string[], errors: string[], businessUnits: object}>} result and messages
 */
async function refresh() {
    const properties = {
        credentials: { [credentialName]: { eid, businessUnits: {} } },
        directories: { businessUnits: 'businessUnits/' },
    };
    const response = await capture(() =>
        BusinessUnit.refreshBUProperties(
            /** @type {import('../types/mcdev.d.js').Mcdevrc} */ (
                /** @type {unknown} */ (properties)
            ),
            credentialName
        )
    );
    return { ...response, businessUnits: properties.credentials[credentialName].businessUnits };
}

/**
 * runs `mcdev init testInstance` without interaction in the current (temporary) project folder
 *
 * @returns {Promise.<{result: unknown, warnings: string[], errors: string[]}>} result and messages
 */
async function runInit() {
    await File.writeJSONToFile('./', '.mcdevrc', {
        credentials: { [credentialName]: { eid, businessUnits: { _ParentBU_: eid } } },
        directories: { businessUnits: 'businessUnits/' },
    });
    // avoid the prompt about cloud / user profile folders
    Init._checkPathForCloud = async () => true;
    Util.skipInteraction = {
        client_id: clientId,
        client_secret: clientSecret,
        auth_url: authUrl,
        account_id: eid,
        credentialName,
    };
    return capture(() => handler.initProject(credentialName));
}

/**
 * checks that no secret or token was logged
 *
 * @param {string[]} messages logged messages
 * @returns {void}
 */
function assertNoSecrets(messages) {
    for (const message of messages) {
        assert.ok(!message.includes(clientSecret), 'client secret must not be logged');
        assert.ok(!message.includes(freshToken), 'access token must not be logged');
        assert.ok(!message.includes(storedToken), 'access token must not be logged');
    }
}

describe('BUSINESS UNIT PERMISSION GUIDANCE', function () {
    this.timeout(20_000);
    const originalCwd = process.cwd();
    const originals = {
        getSDK: auth.getSDK,
        saveCredential: auth.saveCredential,
        clearSessions: auth.clearSessions,
        dropSession: auth.dropSession,
        cloud: Init._checkPathForCloud,
        skip: Util.skipInteraction,
    };
    let apiMock;
    let root;
    let originalExitCode;
    let originalProperties;
    let tokenScope;

    beforeEach(async () => {
        originalExitCode = process.exitCode;
        // config caches the project config of the process; use the temporary project's file instead
        originalProperties = config.properties;
        config.properties = null;
        process.exitCode = undefined;
        handler.setOptions({ noLogFile: true, silent: process.env.MCDEV_FULL_TEST_SUITE === '1' });
        root = await File.mkdtemp(path.join(os.tmpdir(), 'mcdev-bu-permission-'));
        process.chdir(root);
        await File.writeJSONToFile('./', '.mcdev-auth', {
            [credentialName]: {
                client_id: clientId,
                client_secret: clientSecret,
                auth_url: authUrl,
                account_id: eid,
            },
        });
        tokenScope = 'accounts_read email_read';
        apiMock = new MockAdapter(
            /** @type {ConstructorParameters<typeof MockAdapter>[0]} */ (
                /** @type {unknown} */ (axiosInstance)
            ),
            { onNoMatch: 'throwException' }
        );
        apiMock.onPost('/v2/token').reply(() => [
            200,
            {
                access_token: freshToken,
                expires_in: 1079,
                scope: tokenScope,
                soap_instance_url: soapUrl,
                rest_instance_url: soapUrl.replace('.soap.', '.rest.'),
            },
        ]);
        useIsolatedAuth();
    });

    afterEach(async () => {
        apiMock.restore();
        auth.getSDK = originals.getSDK;
        auth.saveCredential = originals.saveCredential;
        auth.clearSessions = originals.clearSessions;
        auth.dropSession = originals.dropSession;
        Init._checkPathForCloud = originals.cloud;
        Util.skipInteraction = originals.skip;
        config.properties = originalProperties;
        for (const key of Object.keys(Util.OPTIONS)) {
            delete Util.OPTIONS[key];
        }
        process.exitCode = originalExitCode;
        process.chdir(originalCwd);
        await File.remove(root);
    });

    describe('refreshBUProperties', () => {
        for (const { label, response } of [
            { label: 'OverallStatus', response: permissionStatus },
            { label: 'SOAP fault', response: faultResponse('API Permission Failed') },
        ]) {
            it(`explains a permission error (${label}) with the scopes the new token lacks`, async () => {
                apiMock.onPost('/Service.asmx').reply(200, response);

                const { result, warnings, errors } = await refresh();

                assert.equal(result, null);
                assert.ok(errors[0].startsWith('Credentials failure. SOAPError: API Permission'));
                assert.ok(warnings[0].startsWith(permissionHint));
                const scopeLine = warnings.find((w) => w.startsWith('Scopes known to mcdev'));
                assert.ok(scopeLine, 'lists missing scopes');
                assert.ok(scopeLine.includes('users_read'));
                assert.ok(!scopeLine.includes('accounts_read'), 'granted scope is not listed');
                assert.ok(scopeLine.includes('mcdev cannot tell which of them, if any'));
                assert.ok(warnings.at(-1).includes(waitHint));
                assertNoSecrets([...warnings, ...errors]);
            });
        }

        it('says so when the new token has all known scopes', async () => {
            tokenScope = new SDK(
                {
                    client_id: clientId,
                    client_secret: clientSecret,
                    auth_url: authUrl,
                    account_id: String(eid),
                    access_token: '',
                },
                {}
            ).auth
                .getSupportedScopes()
                .join(' ');
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);

            const { warnings } = await refresh();

            assert.ok(
                warnings.includes('Your installed package granted all scopes known to mcdev.')
            );
            assert.ok(warnings.every((w) => !w.startsWith('Scopes known to mcdev')));
            assert.ok(warnings.at(-1).includes(waitHint));
        });

        it('ignores a session stored by mcdev 10.3.0 (no requested_scope) and logs in fresh', async () => {
            const legacy = storedSession();
            delete legacy.requested_scope;
            const store = useIsolatedAuth({ [`${clientId}|${eid}`]: legacy });
            apiMock.onPost('/Service.asmx').reply(200, successResponse);

            const { result } = await refresh();

            assert.equal(result, true);
            assert.equal(apiMock.history.post.filter((r) => r.url === '/v2/token').length, 1);
            const soapCalls = apiMock.history.post.filter((r) => r.url === '/Service.asmx');
            assert.equal(soapCalls.length, 1);
            assert.ok(soapCalls[0].data.includes(freshToken));
            const replaced = /** @type {{access_token: string, requested_scope: string[]}} */ (
                store.values[`${clientId}|${eid}`]
            );
            assert.equal(replaced.access_token, freshToken);
            assert.deepEqual(replaced.requested_scope, []);
        });

        it('retries once with a new login when a stored session gets a permission error', async () => {
            const store = useIsolatedAuth({ [`${clientId}|${eid}`]: storedSession() });
            apiMock
                .onPost('/Service.asmx')
                .replyOnce(200, permissionStatus)
                .onPost('/Service.asmx')
                .replyOnce(200, successResponse);

            const { result, warnings, errors, businessUnits } = await refresh();

            assert.equal(result, true);
            assert.deepEqual(errors, []);
            assert.deepEqual(warnings, []);
            assert.deepEqual(businessUnits, { _ParentBU_: 1111111, Child_BU: 2222222 });
            assert.equal(apiMock.history.post.filter((r) => r.url === '/v2/token').length, 1);
            const soapCalls = apiMock.history.post.filter((r) => r.url === '/Service.asmx');
            assert.equal(soapCalls.length, 2);
            assert.ok(soapCalls[0].data.includes(storedToken));
            assert.ok(soapCalls[1].data.includes(freshToken));
            assert.equal(
                /** @type {{access_token: string}} */ (store.values[`${clientId}|${eid}`])
                    .access_token,
                freshToken
            );
        });

        it('retries only once and then explains the error of the new login', async () => {
            useIsolatedAuth({ [`${clientId}|${eid}`]: storedSession() });
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);

            const { result, warnings, errors } = await refresh();

            assert.equal(result, null);
            assert.equal(apiMock.history.post.filter((r) => r.url === '/v2/token').length, 1);
            const soapCalls = apiMock.history.post.filter((r) => r.url === '/Service.asmx');
            assert.equal(soapCalls.length, 2);
            assert.ok(soapCalls[1].data.includes(freshToken));
            assert.ok(errors[0].includes('API Permission Failed'));
            // the guidance is about the new login, not the reused session
            assert.ok(warnings[0].startsWith(permissionHint + '. Possible reasons'));
            assert.ok(warnings.some((w) => w.startsWith('Scopes known to mcdev')));
            assert.ok(warnings.at(-1).includes(`mcdev reloadBUs ${credentialName}`));
            assert.ok(warnings.at(-1).includes('mcdev clearSessions'));
            assertNoSecrets([...warnings, ...errors]);
        });

        it('does not retry a permission error of a new login', async () => {
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);

            await refresh();

            assert.equal(apiMock.history.post.filter((r) => r.url === '/Service.asmx').length, 1);
        });

        for (const { label, setup, expected } of [
            {
                label: 'a SOAP error that only mentions permissions',
                setup: () =>
                    apiMock
                        .onPost('/Service.asmx')
                        .reply(
                            200,
                            retrieveResponse(
                                '<OverallStatus>Error: API Permission Failed for QueryAllAccounts</OverallStatus>'
                            )
                        ),
                expected: 'API Permission Failed for QueryAllAccounts',
            },
            {
                label: 'a network error',
                setup: () => apiMock.onPost('/Service.asmx').networkError(),
                expected: 'Network Error',
            },
            {
                label: 'wrong credentials',
                setup: () =>
                    apiMock
                        .onPost('/v2/token')
                        .reply(401, { error: 'invalid_client', error_description: 'bad client' }),
                expected: 'bad client',
            },
        ]) {
            it(`keeps ${label} as it is, without permission guidance`, async () => {
                setup();

                const { result, warnings, errors } = await refresh();

                assert.equal(result, null);
                assert.ok(errors[0].startsWith('Credentials failure.'));
                assert.ok(errors[0].includes(expected));
                assert.deepEqual(warnings, []);
            });
        }

        it('loads the BUs without guidance on success', async () => {
            apiMock.onPost('/Service.asmx').reply(200, successResponse);

            const { result, warnings, errors, businessUnits } = await refresh();

            assert.equal(result, true);
            assert.deepEqual(errors, []);
            assert.deepEqual(warnings, []);
            assert.deepEqual(businessUnits, { _ParentBU_: 1111111, Child_BU: 2222222 });
        });
    });

    describe('mcdev init', () => {
        it('explains a permission error when loading the BUs', async () => {
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);

            const { result, warnings, errors } = await runInit();

            assert.equal(result, undefined);
            assert.ok(errors.some((e) => e.includes('Credentials failure. SOAPError')));
            assert.ok(warnings.some((w) => w.startsWith(permissionHint)));
            assert.ok(warnings.some((w) => w.startsWith('Scopes known to mcdev')));
            assert.ok(warnings.at(-1).includes(waitHint));
            assertNoSecrets([...warnings, ...errors]);
        });

        for (const { label, setup } of [
            {
                label: 'a SOAP error that only mentions permissions',
                setup: () =>
                    apiMock
                        .onPost('/Service.asmx')
                        .reply(200, faultResponse('API Permission Failed for this object')),
            },
            {
                label: 'a network error',
                setup: () => apiMock.onPost('/Service.asmx').networkError(),
            },
        ]) {
            it(`gives no permission guidance for ${label}`, async () => {
                setup();

                const { errors, warnings } = await runInit();

                assert.ok(errors.some((e) => e.startsWith('Credentials failure.')));
                assert.ok(warnings.every((w) => !w.startsWith(permissionHint)));
            });
        }

        it('writes .mcdevrc.json with the credential and _ParentBU_ when loading the BUs fails for a new project', async () => {
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);
            Util.skipInteraction = {
                client_id: clientId,
                client_secret: clientSecret,
                auth_url: authUrl,
                account_id: eid,
                credentialName,
            };

            const { result, warnings } = await capture(() => Cli.initMcdevConfig());

            assert.equal(result, null);
            const saved = await File.readJSON(Util.configFileName);
            assert.deepEqual(saved.credentials, {
                [credentialName]: { eid, businessUnits: { _ParentBU_: eid } },
            });
            assert.ok(
                warnings.at(-1).includes(`run 'mcdev reloadBUs ${credentialName}'`),
                'tells the user how to load the BUs later'
            );
            assertNoSecrets(warnings);
        });

        it('does not overwrite the config when updating a credential fails to load the BUs', async () => {
            apiMock.onPost('/Service.asmx').reply(200, permissionStatus);

            await runInit();

            const saved = await File.readJSON(Util.configFileName);
            assert.deepEqual(saved.credentials[credentialName].businessUnits, { _ParentBU_: eid });
            assert.equal(saved.version, undefined, 'config file was not rewritten');
        });

        it('gives no permission guidance on success', async () => {
            apiMock.onPost('/Service.asmx').reply(200, successResponse);

            const { errors, warnings } = await runInit();

            assert.ok(errors.every((e) => !e.startsWith('Credentials failure.')));
            assert.ok(warnings.every((w) => !w.startsWith(permissionHint)));
        });
    });

    describe('mcdev clearSessions', () => {
        it('clears the stored sessions', async () => {
            let calls = 0;
            // stub: the real method would empty the user's sessions file
            auth.clearSessions = () => {
                calls += 1;
            };

            await capture(async () => handler.clearSessions());

            assert.equal(calls, 1);
        });
    });
});
