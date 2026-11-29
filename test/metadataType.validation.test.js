import assert from 'node:assert/strict';
import * as testUtils from './utils.js';
import '../lib/index.js';
import DataExtension from '../lib/metadataTypes/DataExtension.js';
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
