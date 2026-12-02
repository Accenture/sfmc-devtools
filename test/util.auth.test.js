import assert from 'node:assert/strict';
import MockAdapter from 'axios-mock-adapter';
import SDK from 'sfmc-sdk';
import { axiosInstance } from 'sfmc-sdk/util';
import { createAuth } from '../lib/util/auth.js';
import File from '../lib/util/file.js';

const authUrl = 'https://mct0l7nxfq2r988t1kxfy8sc4xxx.auth.marketingcloudapis.com/';

/**
 * Create a synchronous in-memory session store for isolated auth tests.
 *
 * @param {Record<string, unknown>} [initial] initial values
 * @returns {{store: {get: (key: string) => unknown, set: (key: string, value: unknown) => void, remove: (predicate: (key: string) => boolean) => void, clear: () => void}, values: Record<string, unknown>, calls: {get: string[], set: string[], remove: string[], clear: number}}} fake store state
 */
function createFakeStore(initial = {}) {
    const values = { ...initial };
    const calls = { get: [], set: [], remove: [], clear: 0 };
    return {
        values,
        calls,
        store: {
            /**
             * Read a fake session value.
             *
             * @param {string} key session key
             * @returns {unknown} stored value
             */
            get(key) {
                calls.get.push(key);
                return values[key];
            },
            /**
             * Write a fake session value.
             *
             * @param {string} key session key
             * @param {unknown} value stored value
             * @returns {void}
             */
            set(key, value) {
                calls.set.push(key);
                values[key] = value;
            },
            /**
             * Remove matching fake session values.
             *
             * @param {(key: string) => boolean} predicate returns true for keys to remove
             * @returns {void}
             */
            remove(predicate) {
                for (const key of Object.keys(values)) {
                    if (!predicate(key)) {
                        continue;
                    }

                    calls.remove.push(key);
                    delete values[key];
                }
            },
            /**
             * Clear fake session values.
             *
             * @returns {void}
             */
            clear() {
                calls.clear += 1;
                for (const key of Object.keys(values)) {
                    delete values[key];
                }
            },
        },
    };
}

/**
 * wraps a SOAP body into an envelope
 *
 * @param {string} body inner xml of soap:Body
 * @returns {string} SOAP envelope
 */
function soapEnvelope(body) {
    return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;
}

/**
 * requests the API mock received for one url
 *
 * @param {MockAdapter} mock API mock
 * @param {'get'|'post'} method HTTP method
 * @param {string} url request url
 * @returns {object[]} received requests
 */
function callsTo(mock, method, url) {
    return mock.history[method].filter((request) => request.url === url);
}

describe('AUTH SDK V4 BOUNDARY', () => {
    let apiMock;
    let originalPathExists;
    let originalReadJsonSync;
    let originalWriteJSONToFile;

    beforeEach(() => {
        apiMock = new MockAdapter(
            /** @type {ConstructorParameters<typeof MockAdapter>[0]} */ (
                /** @type {unknown} */ (axiosInstance)
            ),
            { onNoMatch: 'throwException' }
        );
        originalPathExists = File.pathExists;
        originalReadJsonSync = File.readJsonSync;
        originalWriteJSONToFile = File.writeJSONToFile;
    });

    afterEach(() => {
        Object.defineProperties(File, {
            pathExists: { value: originalPathExists, writable: true },
            readJsonSync: { value: originalReadJsonSync, writable: true },
            writeJSONToFile: { value: originalWriteJSONToFile, writable: true },
        });
        apiMock.restore();
    });

    it('accepts fresh credentials without an access token and persists normalized scope', async () => {
        const credential = 'sdk-v4-fresh';
        const credentials = {
            client_id: 'client-id',
            client_secret: 'client-secret',
            account_id: 123456,
            auth_url: authUrl,
            scope: ['email_read', 'email_send'],
        };
        const fake = createFakeStore();
        const auth = createAuth({ sessionStore: fake.store, SDKConstructor: SDK });
        Object.defineProperties(File, {
            pathExists: { value: async () => false, writable: true },
            writeJSONToFile: { value: async () => {}, writable: true },
        });
        apiMock.onPost('/v2/token').reply((request) => {
            assert.deepEqual(JSON.parse(request.data), {
                grant_type: 'client_credentials',
                client_id: credentials.client_id,
                client_secret: credentials.client_secret,
                account_id: credentials.account_id,
                scope: 'email_read email_send',
            });
            return [
                200,
                {
                    access_token: 'fresh-token',
                    expires_in: 1200,
                    scope: 'email_read email_send',
                },
            ];
        });

        await auth.saveCredential(credentials, credential);

        const stored = /** @type {{access_token:string, scope:string[]}} */ (
            fake.values[credential]
        );
        assert.equal(stored.access_token, 'fresh-token');
        assert.deepEqual(stored.scope, ['email_read', 'email_send']);
        assert.deepEqual(fake.calls.set, [credential]);
        assert.equal(apiMock.history.post.length, 1);
    });

    it('accepts a cached token with array scope without refreshing it', async () => {
        const credential = 'sdk-v4-cached';
        const cachedSession = {
            client_id: 'cached-client-id',
            client_secret: 'client-secret',
            account_id: 123456,
            auth_url: authUrl,
            access_token: 'cached-token',
            expiration: Date.now() + 1_200_000,
            scope: ['email_read', 'email_send'],
        };
        const fake = createFakeStore();
        const auth = createAuth({ sessionStore: fake.store, SDKConstructor: SDK });
        Object.defineProperties(File, {
            pathExists: { value: async () => false, writable: true },
            writeJSONToFile: { value: async () => {}, writable: true },
        });

        await auth.saveCredential(cachedSession, credential);

        assert.equal(cachedSession.access_token, 'cached-token');
        assert.deepEqual(cachedSession.scope, ['email_read', 'email_send']);
        assert.equal(apiMock.history.post.length, 0);
        assert.deepEqual(fake.calls.set, []);
    });

    it('looks up client_id|mid sessions and writes refreshes synchronously to that key', () => {
        const session = {
            access_token: 'cached-token',
            scope: ['email_read'],
            requested_scope: [],
        };
        const fake = createFakeStore({ 'client-id|123456': session });
        const constructed = [];
        /**
         *
         */
        class FakeSDK {
            /**
             * Capture SDK construction inputs.
             *
             * @param {unknown} authObject authentication object
             * @param {object} options SDK options
             */
            constructor(authObject, options) {
                constructed.push({ authObject, options });
            }
        }
        const auth = createAuth({
            sessionStore: fake.store,
            SDKConstructor: /** @type {typeof SDK} */ (/** @type {unknown} */ (FakeSDK)),
        });
        Object.defineProperty(File, 'readJsonSync', {
            value: () => ({
                credential: { client_id: 'client-id', client_secret: 'secret', auth_url: authUrl },
            }),
            writable: true,
        });

        auth.getSDK({ credential: 'credential', businessUnit: 'unit', mid: '123456' });
        const refreshed = { scope: 'email_read email_send', access_token: 'new-token' };
        constructed[0].options.eventHandlers.onRefresh(refreshed);

        assert.deepEqual(fake.calls.get, ['client-id|123456']);
        assert.deepEqual(fake.calls.set, ['client-id|123456']);
        assert.deepEqual(fake.values['client-id|123456'], {
            scope: ['email_read', 'email_send'],
            access_token: 'new-token',
        });
    });

    it('clears stored sessions without discarding initialized SDK instances', () => {
        const fake = createFakeStore();
        let constructions = 0;
        /**
         *
         */
        class FakeSDK {
            /**
             *
             */
            constructor() {
                constructions += 1;
            }
        }
        const auth = createAuth({
            sessionStore: fake.store,
            SDKConstructor: /** @type {typeof SDK} */ (/** @type {unknown} */ (FakeSDK)),
        });
        Object.defineProperty(File, 'readJsonSync', {
            value: () => ({
                credential: { client_id: 'client-id', client_secret: 'secret', auth_url: authUrl },
            }),
            writable: true,
        });
        const context = { credential: 'credential', businessUnit: 'unit', mid: '123456' };

        const first = auth.getSDK(context);
        auth.clearSessions();
        const second = auth.getSDK(context);

        assert.equal(fake.calls.clear, 1);
        assert.equal(constructions, 1);
        assert.equal(first, second);
        assert.deepEqual(fake.calls.get, ['client-id|123456']);
    });

    it('does not touch session storage until an auth method needs it', () => {
        const fake = createFakeStore();

        createAuth({ sessionStore: fake.store, SDKConstructor: SDK });

        assert.deepEqual(fake.calls, { get: [], set: [], remove: [], clear: 0 });
    });

    describe('stale sessions (#2742)', () => {
        const authFile = {
            credential: { client_id: 'client-id', client_secret: 'secret', auth_url: authUrl },
        };
        const context = { credential: 'credential', businessUnit: 'unit', mid: '123456' };

        /**
         * creates an auth service with an SDK stand-in that records what it was built with
         *
         * @param {Record<string, unknown>} [stored] initial session store content
         * @returns {{auth: ReturnType<typeof createAuth>, fake: ReturnType<typeof createFakeStore>, constructed: {authObject: Record<string, unknown>, options: {eventHandlers: {onRefresh: function(object): void}}}[]}} auth, store and SDK inputs
         */
        function createRecordingAuth(stored) {
            const fake = createFakeStore(stored);
            const constructed = [];
            /**
             * SDK stand-in
             */
            class FakeSDK {
                /**
                 * Capture SDK construction inputs.
                 *
                 * @param {unknown} authObject authentication object
                 * @param {object} options SDK options
                 */
                constructor(authObject, options) {
                    constructed.push({ authObject, options });
                }
            }
            const auth = createAuth({
                sessionStore: fake.store,
                SDKConstructor: /** @type {typeof SDK} */ (/** @type {unknown} */ (FakeSDK)),
            });
            Object.defineProperty(File, 'readJsonSync', {
                value: () => structuredClone(authFile),
                writable: true,
            });
            return { auth, fake, constructed };
        }

        it('ignores a stored session without requested_scope (written by mcdev 10.3.0) and logs in fresh', () => {
            const { auth, constructed } = createRecordingAuth({
                'client-id|123456': {
                    access_token: 'old-token',
                    expiration: Date.now() + 1_200_000,
                    scope: ['email_read'],
                },
            });

            auth.getSDK(context);

            assert.equal(constructed[0].authObject.access_token, undefined);
            assert.equal(constructed[0].authObject.client_id, 'client-id');
            assert.equal(constructed[0].authObject.account_id, '123456');
        });

        it('reuses a stored session that has requested_scope', () => {
            const session = {
                access_token: 'stored-token',
                expiration: Date.now() + 1_200_000,
                scope: ['email_read'],
                requested_scope: [],
            };
            const { auth, constructed } = createRecordingAuth({ 'client-id|123456': session });

            auth.getSDK(context);

            assert.equal(constructed[0].authObject.access_token, 'stored-token');
        });

        it('keeps the granted scopes of a refresh as array, also when the server sent none', () => {
            const { auth, fake, constructed } = createRecordingAuth();
            auth.getSDK(context);
            const onRefresh = constructed[0].options.eventHandlers.onRefresh;

            onRefresh({ access_token: 'a', scope: 'email_read email_send', requested_scope: [] });
            assert.deepEqual(
                /** @type {{scope: string[]}} */ (fake.values['client-id|123456']).scope,
                ['email_read', 'email_send']
            );
            onRefresh({ access_token: 'b', scope: ['email_read'], requested_scope: [] });
            assert.deepEqual(
                /** @type {{scope: string[]}} */ (fake.values['client-id|123456']).scope,
                ['email_read']
            );
        });

        it('saveCredential removes all stored sessions of that installed package before testing it', async () => {
            const stale = { access_token: 'stale', scope: ['email_read'], requested_scope: [] };
            const fake = createFakeStore({
                'client-id|1': stale,
                'client-id|2': stale,
                'other-client|1': stale,
            });
            const auth = createAuth({ sessionStore: fake.store, SDKConstructor: SDK });
            Object.defineProperties(File, {
                pathExists: { value: async () => false, writable: true },
                writeJSONToFile: { value: async () => {}, writable: true },
            });
            apiMock
                .onPost('/v2/token')
                .reply(200, { access_token: 'fresh', expires_in: 1200, scope: 'email_read' });

            await auth.saveCredential(
                {
                    client_id: 'client-id',
                    client_secret: 'client-secret',
                    auth_url: authUrl,
                    account_id: 1,
                },
                'new-credential'
            );

            assert.deepEqual(fake.calls.remove.toSorted(), ['client-id|1', 'client-id|2']);
            assert.ok(fake.values['other-client|1'], 'sessions of other packages stay');
        });
    });

    describe('retry after a permission error with a reused session (#2742)', () => {
        const soapUrl = 'https://mct0l7nxfq2r988t1kxfy8sc4xxx.soap.marketingcloudapis.com/';
        const restUrl = 'https://mct0l7nxfq2r988t1kxfy8sc4xxx.rest.marketingcloudapis.com/';
        const context = { credential: 'credential', businessUnit: 'unit', mid: '123456' };
        const soapPermissionFault = soapEnvelope(
            '<soap:Fault><faultcode>soap:Client</faultcode><faultstring>API Permission Failed</faultstring></soap:Fault>'
        );
        const soapOtherFault = soapEnvelope(
            '<soap:Fault><faultcode>soap:Client</faultcode><faultstring>Other problem</faultstring></soap:Fault>'
        );
        const soapOk = soapEnvelope(
            '<RetrieveResponseMsg xmlns="http://exacttarget.com/wsdl/partnerAPI"><OverallStatus>OK</OverallStatus><Results><Name>x</Name></Results></RetrieveResponseMsg>'
        );
        const restPermissionError = {
            message: 'Insufficient privileges to complete this action.',
            errorcode: 20002,
        };

        /**
         * creates an auth service whose store holds a session of an earlier run, or none
         *
         * @param {object} [sessionOverrides] fields that differ from a valid stored session; null for no stored session
         * @returns {{auth: ReturnType<typeof createAuth>, fake: ReturnType<typeof createFakeStore>}} auth and store
         */
        function createAuthWithSession(sessionOverrides = {}) {
            const fake = createFakeStore(
                sessionOverrides === null
                    ? {}
                    : {
                          'client-id|123456': {
                              client_id: 'client-id',
                              client_secret: 'secret',
                              auth_url: authUrl,
                              account_id: 123456,
                              access_token: 'stored-token',
                              expiration: Date.now() + 1_200_000,
                              scope: ['email_read'],
                              requested_scope: [],
                              soap_instance_url: soapUrl,
                              rest_instance_url: restUrl,
                              ...sessionOverrides,
                          },
                      }
            );
            Object.defineProperty(File, 'readJsonSync', {
                value: () => ({
                    credential: {
                        client_id: 'client-id',
                        client_secret: 'secret',
                        auth_url: authUrl,
                    },
                }),
                writable: true,
            });
            apiMock.onPost('/v2/token').reply(200, {
                access_token: 'fresh-token',
                expires_in: 1200,
                scope: 'email_read accounts_read',
                soap_instance_url: soapUrl,
                rest_instance_url: restUrl,
            });
            return { auth: createAuth({ sessionStore: fake.store, SDKConstructor: SDK }), fake };
        }

        it('retries a SOAP call once with a new login', async () => {
            const { auth, fake } = createAuthWithSession();
            apiMock
                .onPost('/Service.asmx')
                .replyOnce(200, soapPermissionFault)
                .onPost('/Service.asmx')
                .replyOnce(200, soapOk);
            const sdk = auth.getSDK(context);

            const result = await sdk.soap.retrieve('DataExtension', ['Name']);

            assert.equal(result.OverallStatus, 'OK');
            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'post', '/Service.asmx').length, 2);
            assert.ok(callsTo(apiMock, 'post', '/Service.asmx')[0].data.includes('stored-token'));
            assert.ok(callsTo(apiMock, 'post', '/Service.asmx')[1].data.includes('fresh-token'));
            assert.equal(
                /** @type {{access_token: string}} */ (fake.values['client-id|123456'])
                    .access_token,
                'fresh-token',
                'the new login replaces the stored session'
            );
        });

        it('retries a REST call once with a new login', async () => {
            const { auth } = createAuthWithSession();
            apiMock
                .onGet('/test/v1/items')
                .replyOnce(403, restPermissionError)
                .onGet('/test/v1/items')
                .replyOnce(200, { items: [1] });
            const sdk = auth.getSDK(context);

            const result = await sdk.rest.get('/test/v1/items');

            assert.deepEqual(result, { items: [1] });
            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'get', '/test/v1/items').length, 2);
            assert.equal(
                callsTo(apiMock, 'get', '/test/v1/items')[0].headers.Authorization,
                'Bearer stored-token'
            );
            assert.equal(
                callsTo(apiMock, 'get', '/test/v1/items')[1].headers.Authorization,
                'Bearer fresh-token'
            );
        });

        it('does not retry with a session this run requested itself', async () => {
            const { auth } = createAuthWithSession(null);
            apiMock.onPost('/Service.asmx').reply(200, soapPermissionFault);
            const sdk = auth.getSDK(context);

            await assert.rejects(sdk.soap.retrieve('DataExtension', ['Name']), {
                message: 'API Permission Failed',
            });

            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'post', '/Service.asmx').length, 1);
        });

        it('does not retry when the stored token had expired and was renewed for this call', async () => {
            const { auth } = createAuthWithSession({ expiration: Date.now() - 1000 });
            apiMock.onGet('/test/v1/items').reply(403, restPermissionError);
            const sdk = auth.getSDK(context);

            await assert.rejects(sdk.rest.get('/test/v1/items'), {
                message: restPermissionError.message,
            });

            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'get', '/test/v1/items').length, 1);
        });

        it('does not retry other errors', async () => {
            const { auth } = createAuthWithSession();
            apiMock.onPost('/Service.asmx').reply(200, soapOtherFault);
            const sdk = auth.getSDK(context);

            await assert.rejects(sdk.soap.retrieve('DataExtension', ['Name']), {
                message: 'Other problem',
            });

            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 0);
            assert.equal(callsTo(apiMock, 'post', '/Service.asmx').length, 1);
        });

        it('throws the error of the retry and retries only once per BU', async () => {
            const { auth } = createAuthWithSession();
            apiMock
                .onPost('/Service.asmx')
                .replyOnce(200, soapPermissionFault)
                .onPost('/Service.asmx')
                .replyOnce(200, soapOtherFault)
                .onPost('/Service.asmx')
                .reply(200, soapPermissionFault);
            const sdk = auth.getSDK(context);

            await assert.rejects(sdk.soap.retrieve('DataExtension', ['Name']), {
                message: 'Other problem',
            });
            // a later permission error uses the new login and is not retried again
            await assert.rejects(sdk.soap.retrieve('DataExtension', ['Name']), {
                message: 'API Permission Failed',
            });

            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'post', '/Service.asmx').length, 3);
        });

        it('logs in once for parallel calls that fail with the reused session', async () => {
            const { auth } = createAuthWithSession();
            apiMock
                .onGet('/test/v1/items')
                .reply((config) =>
                    config.headers.Authorization === 'Bearer stored-token'
                        ? [403, restPermissionError]
                        : [200, { ok: true }]
                );
            // a second holder of the same SDK, e.g. a metadata type, gets the new login too
            const holder = auth.getSDK(context);
            const sdk = auth.getSDK(context);

            const results = await Promise.all([
                sdk.rest.get('/test/v1/items'),
                holder.rest.get('/test/v1/items'),
                sdk.rest.get('/test/v1/items'),
            ]);

            assert.deepEqual(results, [{ ok: true }, { ok: true }, { ok: true }]);
            assert.equal(callsTo(apiMock, 'post', '/v2/token').length, 1);
            assert.equal(callsTo(apiMock, 'get', '/test/v1/items').length, 6);
        });
    });
});
