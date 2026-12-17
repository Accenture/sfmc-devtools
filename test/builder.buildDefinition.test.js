import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mock } from 'node:test';
import * as testUtils from './utils.js';
import handler from '../lib/index.js';
import Query from '../lib/metadataTypes/Query.js';

/**
 * writes a query template without template variables into the mocked template folder
 *
 * @param {string} key key and name of the query
 * @returns {void}
 */
function writeQueryTemplate(key) {
    fs.mkdirSync('./template/query', { recursive: true });
    fs.writeFileSync(
        `./template/query/${key}.query-meta.json`,
        JSON.stringify({
            name: key,
            key: key,
            description: 'test',
            r__dataExtension_key: 'testExisting_dataExtension',
            targetUpdateTypeName: 'Overwrite',
            r__folder_Path: 'Query',
        })
    );
    fs.writeFileSync(`./template/query/${key}.query-meta.sql`, 'SELECT 1 AS testField\n');
}

describe('Builder: buildDefinition handles each item on its own', () => {
    beforeEach(() => {
        testUtils.mockSetup();
    });

    afterEach(() => {
        mock.restoreAll();
        testUtils.mockReset();
    });

    it('builds and returns the good item when another item of the type fails validation', async () => {
        // the mocked project sets the custom rule filterPrefixByBu to "error" for buildDefinition
        writeQueryTemplate('testGood_query');
        writeQueryTemplate('testBlacklist_query');

        const { result, messages } = await testUtils.runCapturing('error', () =>
            handler.buildDefinition(
                'testInstance/testBU',
                'query',
                ['testBlacklist_query', 'testGood_query'],
                ['testTargetMarket']
            )
        );

        assert.equal(process.exitCode, 1, 'the failing item should be reported as an error');
        assert.deepEqual(
            result.query?.map((item) => item.key),
            ['testGood_query'],
            'the good item should be returned'
        );
        assert.equal(
            fs.existsSync('./deploy/testInstance/testBU/query/testGood_query.query-meta.json'),
            true,
            'the good item should be written'
        );
        assert.equal(
            fs.existsSync('./deploy/testInstance/testBU/query/testBlacklist_query.query-meta.json'),
            false,
            'the failing item should not be written'
        );
        const errors = messages.filter((message) => message.includes('testBlacklist_query'));
        assert.equal(errors.length, 1, 'the failing item should be logged once');
        assert.match(errors[0], /skipping query testBlacklist_query: Prefix not allowed/);
        assert.equal(testUtils.getAPIHistoryLength(), 0, 'no API calls expected');
    });

    it('waits for all items before it returns when one item fails early', async () => {
        let slowItemDone = false;
        mock.method(Query, 'buildDefinition', async (templateDir, targetDir, name) => {
            if (name === 'failing') {
                throw new Error('failed early');
            }
            await new Promise((resolve) => setTimeout(resolve, 50));
            slowItemDone = true;
            return { metadata: { key: name }, type: 'query' };
        });

        const result = await handler.buildDefinition(
            'testInstance/testBU',
            'query',
            ['failing', 'slow'],
            ['testTargetMarket']
        );

        assert.equal(slowItemDone, true, 'the slow item should be finished');
        assert.deepEqual(result.query, [{ key: 'slow' }]);
        assert.equal(process.exitCode, 1);
    });
});
