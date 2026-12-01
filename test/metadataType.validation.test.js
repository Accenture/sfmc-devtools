import assert from 'node:assert/strict';
import * as testUtils from './utils.js';
import '../lib/index.js';
import DataExtension from '../lib/metadataTypes/DataExtension.js';
import DataExtensionTemplate from '../lib/metadataTypes/DataExtensionTemplate.js';
import Journey from '../lib/metadataTypes/Journey.js';
import MobilePushApp from '../lib/metadataTypes/MobilePushApp.js';
import { Util } from '../lib/util/util.js';

// a non-string folder path makes the built-in noRootFolder rule throw (folderPath.includes is not a function)
const brokenItem = { CustomerKey: 'broken', Name: 'broken', r__folder_Path: 5 };

/**
 * sets the validation level of noRootFolder for deploy
 *
 * @param {string} level validation level
 */
function setLevel(level) {
    DataExtension.properties = /** @type {typeof DataExtension.properties} */ (
        /** @type {unknown} */ ({
            options: { validation: { deploy: { noRootFolder: level } } },
        })
    );
}

describe('MetadataType.validation: a rule that throws', () => {
    let options;
    let properties;

    beforeEach(() => {
        testUtils.mockSetup();
        options = Util.OPTIONS;
        properties = DataExtension.properties;
        Util.OPTIONS = {};
    });

    afterEach(() => {
        Util.OPTIONS = options;
        DataExtension.properties = properties;
        testUtils.mockReset();
    });

    for (const level of ['error', 'fix']) {
        it(`blocks the item when the rule is set to "${level}"`, async () => {
            setLevel(level);
            await assert.rejects(
                DataExtension.validation('deploy', brokenItem, 'deploy/cred/bu'),
                /^Error: Validation rule noRootFolder could not be run: /
            );
        });
    }

    it('only warns when the rule is set to "warn"', async () => {
        setLevel('warn');
        const result = await DataExtension.validation('deploy', brokenItem, 'deploy/cred/bu');
        assert.deepEqual(result, brokenItem);
    });

    it('only warns with --skipValidation', async () => {
        setLevel('error');
        Util.OPTIONS = { skipValidation: true };
        const result = await DataExtension.validation('deploy', brokenItem, 'deploy/cred/bu');
        assert.deepEqual(result, brokenItem);
    });
});

describe('MetadataType.validation: noGuidKeys', () => {
    const guid = '11111111-2222-3333-4444-555555555555';
    const properties = /** @type {typeof Journey.properties} */ (
        /** @type {unknown} */ ({
            options: { validation: { deploy: { noGuidKeys: 'error' } } },
        })
    );
    const types = [MobilePushApp, DataExtensionTemplate, Journey];
    let options;
    let originalProperties;

    beforeEach(() => {
        testUtils.mockSetup();
        options = Util.OPTIONS;
        originalProperties = types.map((type) => type.properties);
        Util.OPTIONS = {};
        for (const type of types) {
            type.properties = properties;
        }
    });

    afterEach(() => {
        Util.OPTIONS = options;
        for (const [index, type] of types.entries()) {
            type.properties = originalProperties[index];
        }
        testUtils.mockReset();
    });

    it('does not report the GUID key of a mobilePushApp', async () => {
        const item = { id: guid, name: 'app' };
        const result = await MobilePushApp.validation('deploy', item, 'deploy/cred/bu');
        assert.deepEqual(result, item);
    });

    it('does not report the GUID key of a dataExtensionTemplate', async () => {
        const item = { CustomerKey: guid, Name: 'template' };
        const result = await DataExtensionTemplate.validation('deploy', item, 'deploy/cred/bu');
        assert.deepEqual(result, item);
    });

    it('still reports the GUID key of a type whose key can be chosen', async () => {
        await assert.rejects(
            Journey.validation('deploy', { key: guid, name: 'journey' }, 'deploy/cred/bu'),
            /^Error: Please update the key to a readable value\. /
        );
    });
});
