import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { Util } from '../lib/util/util.js';

const repository = path.resolve(import.meta.dirname, '..');

/**
 * @typedef {object} CliResult
 * @property {string[]} notices deprecation notices printed by the command
 * @property {Array[]} calls name and arguments of each called Mcdev method
 * @property {number|string|null} exitCode exit code set by the command
 */

/** replaces all Mcdev command methods, preventing live operations; expects the variable "calls" */
const stubCommands = `
    import Mcdev from './lib/index.js';
    for (const name of Object.getOwnPropertyNames(Mcdev)) {
        if (typeof Mcdev[name] === 'function' && !['setOptions', 'setLoggingLevel', 'setSkipInteraction', 'metadataToTypeKey'].includes(name)) {
            Mcdev[name] = (...args) => { calls.push([name, ...args]); };
        }
    }
`;

/**
 * Parse argument lists with the real CLI while all Mcdev command methods are replaced, preventing live operations.
 * Output goes through the real logger. All lists share one process; hence, level and exit code are reset in between.
 *
 * @param {string[][]} argsList command-line arguments per CLI run
 * @returns {CliResult[]} one result per argument list
 */
function runCli(argsList) {
    const script = String.raw`
        ${stubCommands}
        let calls;
        const write = process.stdout.write.bind(process.stdout);
        const results = [];
        let output;
        process.stdout.write = process.stderr.write = (text) => { output += text; return true; };
        for (const [index, args] of ${JSON.stringify(argsList)}.entries()) {
            calls = [];
            output = '';
            Mcdev.setLoggingLevel({});
            process.exitCode = undefined;
            process.argv = [process.execPath, 'mcdev', ...args, '--noLogFile', '--noLogColors'];
            await import('./lib/cli.js?run=' + index);
            await new Promise(setImmediate);
            results.push({
                notices: output.split('\n').map((line) => line.trimEnd()).filter((line) => line.includes('deprecated')),
                calls,
                exitCode: process.exitCode ?? null,
            });
        }
        write(JSON.stringify(results));
    `;
    return JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            cwd: repository,
            encoding: 'utf8',
            timeout: 20000,
        })
    );
}

const typeAndKey = ['cred/bu', 'query', 'key1,key2'];
const notice =
    " 💥 'selecting TYPE and KEY without -m' is deprecated and will be sunset in a future version. Please use -m TYPE or -m TYPE:KEY (repeat -m for each type or key, no comma-separated lists)";

/**
 * @typedef {object} AffectedCommand
 * @property {string} command CLI command
 * @property {string} [method] Mcdev method if not named like the command
 * @property {string[]} positionals positional arguments including TYPE and KEY
 * @property {string[]} [others] other required arguments
 * @property {Array} expectedArgs expected arguments of the Mcdev method
 */

/** @type {AffectedCommand[]} all commands that offer TYPE as positional parameter as well as --metadata */
const affectedCommands = [
    ...[
        'retrieve',
        'deploy',
        'refresh',
        'execute',
        'publish',
        'validate',
        'schedule',
        'pause',
        'stop',
        'fixKeys',
    ].map((command) => ({
        command,
        positionals: typeAndKey,
        expectedArgs: ['cred/bu', ['query'], ['key1', 'key2']],
    })),
    {
        command: 'delete',
        method: 'deleteByKey',
        positionals: typeAndKey,
        expectedArgs: ['cred/bu', 'query', ['key1', 'key2']],
    },
    ...['buildTemplate', 'buildDefinition'].map((command) => ({
        command,
        positionals: typeAndKey,
        others: ['--market', 'dev'],
        expectedArgs: ['cred/bu', 'query', ['key1', 'key2'], ['dev']],
    })),
    {
        command: 'buildDefinitionBulk',
        positionals: ['list', 'query', 'key1,key2'],
        expectedArgs: ['list', 'query', ['key1', 'key2']],
    },
];

describe('CLI check for TYPE', function () {
    this.timeout(30000);

    for (const command of ['execute', 'schedule', 'pause', 'stop', 'fixKeys']) {
        it(`recommends -m if ${command} is used without TYPE and --metadata`, () => {
            const script = `
                ${stubCommands}
                const calls = { push: () => console.log('COMMAND WAS RUN') };
                process.argv = [process.execPath, 'mcdev', '${command}', 'cred/bu'];
                await import('./lib/cli.js');
            `;
            const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
                cwd: repository,
                encoding: 'utf8',
                timeout: 20000,
            });
            assert.equal(result.status, 1);
            assert.ok(
                result.stderr.includes(
                    'Error: Please specify the metadata via -m TYPE or -m TYPE:KEY'
                ),
                result.stderr
            );
            assert.doesNotMatch(result.stdout, /COMMAND WAS RUN/);
        });
    }
});

describe('CLI aliases of execute', function () {
    this.timeout(30000);

    it('runs execute for each alias, including runOnce', () => {
        const aliases = ['exec', 'start', 'resume', 'runOnce'];
        const results = runCli(aliases.map((alias) => [alias, 'cred/bu', '-m', 'query:key1']));
        for (const [index, { calls }] of results.entries()) {
            assert.deepEqual(calls, [['execute', 'cred/bu', { query: ['key1'] }]], aliases[index]);
        }
    });
});

describe('CLI deprecation notice for TYPE and KEY without --metadata', function () {
    this.timeout(30000);

    it('is shown once for each command that also offers --metadata, without changing the call', () => {
        const results = runCli(
            affectedCommands.map(({ command, positionals, others = [] }) => [
                command,
                ...positionals,
                ...others,
            ])
        );
        for (const [index, affectedCommand] of affectedCommands.entries()) {
            const { command, method = command, expectedArgs } = affectedCommand;
            const { notices, calls, exitCode } = results[index];
            assert.equal(notices.length, 1, `${command}: one notice expected`);
            assert.ok(
                notices[0].endsWith(`warn: ${notice} instead.`),
                `${command}: unexpected notice ${notices[0]}`
            );
            assert.deepEqual(calls, [[method, ...expectedArgs]], command);
            assert.equal(exitCode, null, `${command}: exit code must not be set`);
        }
    });

    it('is not shown if --metadata is used', () => {
        const results = runCli(
            affectedCommands.flatMap(({ command, positionals, others = [] }) => [
                [command, positionals[0], ...others, '-m', 'query:key1'],
                [command, ...positionals, ...others, '--metadata', 'query:key1'],
            ])
        );
        for (const [index, { notices, calls }] of results.entries()) {
            const { command, method = command } = affectedCommands[Math.floor(index / 2)];
            assert.deepEqual(notices, [], command);
            assert.equal(calls.length, 1, command);
            assert.equal(calls[0][0], method);
            assert.deepEqual(calls[0][2], { query: ['key1'] }, command);
        }
    });

    it('recommends a form that selects every key', () => {
        const results = runCli(
            affectedCommands.flatMap(({ command, positionals, others = [] }) => [
                [
                    command,
                    positionals[0],
                    ...others,
                    '--metadata',
                    'query:key1',
                    '--metadata',
                    'query:key2',
                ],
                [command, positionals[0], ...others, '-m', 'query:key1', 'query:key2'],
            ])
        );
        for (const [index, { notices, calls }] of results.entries()) {
            const { command, method = command } = affectedCommands[Math.floor(index / 2)];
            assert.deepEqual(notices, [], command);
            assert.equal(calls.length, 1, command);
            assert.equal(calls[0][0], method);
            assert.deepEqual(calls[0][2], { query: ['key1', 'key2'] }, command);
        }
    });

    it('recommends a form that selects every type', () => {
        const results = runCli([
            ['retrieve', 'cred/bu', '--metadata', 'query', '--metadata', 'script'],
            ['retrieve', 'cred/bu', '-m', 'query', 'script'],
        ]);
        for (const { notices, calls } of results) {
            assert.deepEqual(notices, []);
            assert.deepEqual(calls, [['retrieve', 'cred/bu', { query: null, script: null }]]);
        }
    });

    it('generated -m parameters select the same subtype and keys when run', () => {
        const typeKeyCombo = { 'asset-block': ['key1', 'key 2'], query: ['key3'] };
        const cliParameters = Util.convertTypeKeyToCli(typeKeyCombo);
        assert.equal(cliParameters, '-m "asset-block:key1" -m "asset-block:key 2" -m "query:key3"');
        // split like a shell: spaces inside of quotes are kept and the quotes are removed
        const args = cliParameters
            .match(/"[^"]*"|[^ ]+/g)
            .map((parameter) => parameter.replaceAll('"', ''));
        const [{ notices, calls }] = runCli([['retrieve', 'cred/bu', ...args]]);
        assert.deepEqual(notices, []);
        assert.deepEqual(calls, [['retrieve', 'cred/bu', typeKeyCombo]]);
    });

    it('is not shown without TYPE or if the command does not offer --metadata', () => {
        const argsList = [
            ['retrieve'],
            ['retrieve', 'cred/bu'],
            ['deploy'],
            ['deploy', 'cred/bu'],
            ['document', 'cred/bu', 'dataExtension'],
            ['resolveId', 'cred/bu', 'query', 'id1'],
            ['getFilesToCommit', 'cred/bu', 'query', 'key1'],
            ['describeSoap', 'QueryDefinition'],
        ];
        const results = runCli(argsList);
        for (const [index, { notices, calls }] of results.entries()) {
            assert.deepEqual(notices, [], argsList[index].join(' '));
            assert.equal(calls.length, 1, argsList[index].join(' '));
        }
    });

    it('is shown for TYPE without KEY, including delete which does not run without KEY', () => {
        const [retrieved, deleted] = runCli([
            ['retrieve', 'cred/bu', 'query'],
            ['delete', 'cred/bu', 'query:key1'],
        ]);
        assert.equal(retrieved.notices.length, 1);
        assert.deepEqual(retrieved.calls, [['retrieve', 'cred/bu', ['query'], null]]);
        assert.equal(deleted.notices.length, 1);
        assert.deepEqual(deleted.calls, []);
        assert.equal(deleted.exitCode, null);
    });

    it('also mentions --market if MARKET was passed as positional parameter', () => {
        const results = runCli([
            ['buildTemplate', ...typeAndKey, 'dev'],
            ['buildDefinition', ...typeAndKey, 'dev'],
        ]);
        for (const { notices, calls } of results) {
            assert.equal(notices.length, 1);
            assert.ok(
                notices[0].endsWith(`${notice} together with --market MARKET instead.`),
                notices[0]
            );
            assert.deepEqual(calls[0].slice(1), ['cred/bu', 'query', ['key1', 'key2'], ['dev']]);
        }
    });

    it('is hidden by --silent', () => {
        const [silent, normal] = runCli([
            ['retrieve', ...typeAndKey, '--silent'],
            ['retrieve', ...typeAndKey],
        ]);
        assert.deepEqual(silent.notices, []);
        assert.equal(silent.calls.length, 1);
        assert.equal(normal.notices.length, 1);
    });
});
