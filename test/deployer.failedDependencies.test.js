import * as chai from 'chai';
/** @type {typeof chai.assert} */
const assert = chai.assert;

import Deployer from '../lib/Deployer.js';
import { Util } from '../lib/util/util.js';
import * as testUtils from './utils.js';

const deployerAccess =
    /** @type {{_collectReferences(metadata: object): Object.<string, Object.<string, {type: string, key: string}[]>>, _registerFailedItems(type: string, keysToDeploy: string[], result: object): void}} */ (
        /** @type {unknown} */ (Deployer)
    );

/** deploy package with two journeys; only journeyBad depends (through its event) on the dataExtension deBad */
const deployPackage = {
    dataExtension: {
        deOk: { CustomerKey: 'deOk' },
        deBad: { CustomerKey: 'deBad' },
    },
    event: {
        eventOk: { eventDefinitionKey: 'eventOk', r__dataExtension_key: 'deOk' },
        eventBad: { eventDefinitionKey: 'eventBad', r__dataExtension_key: 'deBad' },
    },
    journey: {
        journeyOk: {
            key: 'journeyOk',
            triggers: [{ metaData: { r__event_key: 'eventOk' } }],
        },
        journeyBad: {
            key: 'journeyBad',
            triggers: [{ metaData: { r__event_key: 'eventBad' } }],
            activities: [
                {
                    configurationArguments: {
                        r__mobileKeyword_key: { current: 'kwCurrent', next: 'kwNext' },
                        r__asset_name: 'deBad',
                    },
                },
            ],
        },
    },
};

describe('Deployer: failed items of a deploy run', () => {
    beforeEach(() => {
        Util.OPTIONS = {};
        Deployer.deployRun = {
            buPath: 'testInstance/testBU',
            failed: {},
            references: deployerAccess._collectReferences(deployPackage),
            items: structuredClone(deployPackage),
        };
    });

    afterEach(() => {
        Deployer.deployRun = null;
        Util.OPTIONS = {};
    });

    it('collects references from r__<type>_key fields, including nested values', () => {
        assert.deepEqual(Deployer.deployRun.references.journey.journeyBad, [
            { type: 'event', key: 'eventBad' },
            { type: 'mobileKeyword', key: 'kwCurrent' },
            { type: 'mobileKeyword', key: 'kwNext' },
        ]);
    });

    it('collects automation activities from r__type and r__key', () => {
        const references = deployerAccess._collectReferences({
            automation: {
                autoA: {
                    key: 'autoA',
                    steps: [
                        {
                            activities: [
                                { r__type: 'query', r__key: 'queryA' },
                                { r__type: 'script', r__key: 'scriptA' },
                                { r__type: 'wait', name: '1 Hours' },
                                { r__type: 'importFile' },
                            ],
                        },
                    ],
                },
            },
        });
        assert.deepEqual(references.automation.autoA, [
            { type: 'query', key: 'queryA' },
            { type: 'script', key: 'scriptA' },
        ]);
    });

    it('finds a failed automation activity and its failed dependencies', () => {
        const automationPackage = {
            dataExtension: { deBad: { CustomerKey: 'deBad' } },
            query: {
                queryOk: { key: 'queryOk' },
                queryBad: { key: 'queryBad', r__dataExtension_key: 'deBad' },
            },
            automation: {
                autoOk: {
                    key: 'autoOk',
                    steps: [{ activities: [{ r__type: 'query', r__key: 'queryOk' }] }],
                },
                autoBad: {
                    key: 'autoBad',
                    steps: [{ activities: [{ r__type: 'query', r__key: 'queryBad' }] }],
                },
            },
        };
        Deployer.deployRun = {
            buPath: 'testInstance/testBU',
            failed: {},
            references: deployerAccess._collectReferences(automationPackage),
            items: structuredClone(automationPackage),
        };
        deployerAccess._registerFailedItems('dataExtension', ['deBad'], {});
        assert.deepEqual(Deployer.getFailedDependencies('automation', 'autoBad'), [
            'dataExtension:"deBad"',
        ]);
        deployerAccess._registerFailedItems('query', ['queryOk', 'queryBad'], { queryOk: {} });
        assert.deepEqual(Deployer.getFailedDependencies('automation', 'autoBad'), [
            'query:"queryBad"',
        ]);
        assert.deepEqual(Deployer.getFailedDependencies('automation', 'autoOk'), []);
    });

    it('returns nothing when no item failed', () => {
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad'), []);
    });

    it('returns nothing outside of a deploy run', () => {
        Deployer.deployRun = null;
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad'), []);
    });

    it('finds a failed direct dependency', () => {
        deployerAccess._registerFailedItems('event', ['eventOk', 'eventBad'], {
            eventOk: {},
        });
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad'), [
            'event:"eventBad"',
        ]);
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyOk'), []);
    });

    it('finds a failed dependency of a dependency', () => {
        deployerAccess._registerFailedItems('dataExtension', ['deOk', 'deBad'], { deOk: {} });
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad'), [
            'dataExtension:"deBad"',
        ]);
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyOk'), []);
    });

    it('maps keys changed during deploy back to the key in the deploy package', () => {
        // deploy writes the final key (--keySuffix, --changeKeyField, --changeKeyValue) into the deployed items
        const items = Deployer.deployRun.items;
        items.event.eventOk.eventDefinitionKey = 'eventOk_DEV';
        items.event.eventBad.eventDefinitionKey = 'eventBad_DEV';
        items.journey.journeyOk.key = 'journeyOk_renamed';
        items.journey.journeyBad.key = 'journeyBad_renamed';
        deployerAccess._registerFailedItems('event', ['eventOk', 'eventBad'], {
            eventOk_DEV: {},
        });
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad_renamed'), [
            'event:"eventBad"',
        ]);
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyOk_renamed'), []);
    });

    it('handles items that reference each other', () => {
        Deployer.deployRun.references.event.eventBad.push({ type: 'journey', key: 'journeyBad' });
        deployerAccess._registerFailedItems('dataExtension', ['deBad'], {});
        assert.deepEqual(Deployer.getFailedDependencies('journey', 'journeyBad'), [
            'dataExtension:"deBad"',
        ]);
    });

    it('logs skipped items with one -m per key as errors', async () => {
        process.exitCode = 0;
        const { messages } = await testUtils.runCapturing(['error', 'warn'], async () => {
            // restart the logger to let runCapturing apply its capture
            Util.startLogger(true);
            Deployer.logSkippedItems('journey', 'publish', {
                key1: ['event:"e1"'],
                key2: ['asset:"a1"', 'event:"e1"'],
            });
            return true;
        });
        assert.equal(process.exitCode, 1, 'skipped items should set a non-zero exit code');
        process.exitCode = 0;
        assert.include(
            messages,
            ' ☇ skipping publish of journey key2: depends on items that failed in this deploy: asset:"a1", event:"e1"'
        );
        assert.include(
            messages,
            'mcdev publish testInstance/testBU -m "journey:key1" -m "journey:key2"'
        );
    });

    it('filters out keys with failed dependencies and logs them for execute', async () => {
        deployerAccess._registerFailedItems('dataExtension', ['deBad'], {});
        const automationPackage = {
            dataExtension: { deBad: { CustomerKey: 'deBad' } },
            query: {
                queryOk: { key: 'queryOk' },
                queryBad: { key: 'queryBad', r__dataExtension_key: 'deBad' },
            },
            automation: {
                autoOk: {
                    key: 'autoOk',
                    steps: [{ activities: [{ r__type: 'query', r__key: 'queryOk' }] }],
                },
                autoBad: {
                    key: 'autoBad',
                    steps: [{ activities: [{ r__type: 'query', r__key: 'queryBad' }] }],
                },
            },
        };
        Deployer.deployRun = {
            buPath: 'testInstance/testBU',
            failed: { dataExtension: new Set(['deBad']) },
            references: deployerAccess._collectReferences(automationPackage),
            items: structuredClone(automationPackage),
        };
        process.exitCode = 0;
        const { result: executableKeys, messages } = await testUtils.runCapturing(
            ['error', 'warn'],
            async () => {
                Util.startLogger(true);
                return Deployer.filterSkippedItems('automation', 'execute', ['autoOk', 'autoBad']);
            }
        );
        assert.deepEqual(executableKeys, ['autoOk']);
        assert.equal(process.exitCode, 1, 'skipped items should set a non-zero exit code');
        process.exitCode = 0;
        assert.include(
            messages,
            ' ☇ skipping execute of automation autoBad: depends on items that failed in this deploy: dataExtension:"deBad"'
        );
        assert.include(messages, 'mcdev execute testInstance/testBU -m "automation:autoBad"');
    });
});
