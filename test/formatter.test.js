import path from 'node:path';
import { mock } from 'node:test';
import * as chai from 'chai';
const assert = chai.assert;
const expect = chai.expect;

import * as testUtils from './utils.js';
import '../lib/index.js';
import File from '../lib/util/file.js';
import config from '../lib/util/config.js';
import Init from '../lib/util/init.js';
import InitConfig from '../lib/util/init.config.js';
import InitNpm from '../lib/util/init.npm.js';
import TransactionalSMS from '../lib/metadataTypes/TransactionalSMS.js';
import { Util } from '../lib/util/util.js';

const DEFAULT_PROPERTIES = {
    options: {
        formatOnSave: true,
        formatErrorLog: false,
    },
};

/**
 * helper that checks the layout with the config of the project
 *
 * @param {string} content file content
 * @returns {Promise.<boolean>} true if Prettier would not change the content
 */
const isPretty = async (content) => {
    const { prettier, prettierPluginSfmc } = await File._loadPrettierModules();
    await prettier.clearConfigCache();
    const filepath = path.resolve(Util.configFileName);
    const options = await prettier.resolveConfig(filepath, { editorconfig: true });
    const plugins = options.plugins?.includes('prettier-plugin-sfmc') ? [prettierPluginSfmc] : [];
    return prettier.check(content, { ...options, filepath, plugins });
};

describe('FORMATTER', () => {
    before(async () => {
        await File._loadPrettierModules();
    });

    beforeEach(() => {
        testUtils.mockSetup();
        config.properties = structuredClone(DEFAULT_PROPERTIES);
    });

    afterEach(() => {
        testUtils.mockReset();
        config.properties = null;
    });

    it('maps every supported extension to the intended parser', () => {
        for (const filetype of ['amp', 'ampscript', 'html', 'htm', 'hbs']) {
            assert.equal(File._getPrettierParser(filetype), 'ampscript-parse');
        }
        assert.equal(File._getPrettierParser('ssjs'), 'babel');
        assert.equal(File._getPrettierParser('js'), 'babel');
        assert.equal(File._getPrettierParser('sql'), 'sql');
        assert.equal(File._getPrettierParser('jsonc'), 'jsonc');
        assert.equal(File._getPrettierParser('xml'), undefined);
        assert.equal(File._getPrettierParser('csv'), undefined);
        assert.equal(File._getPrettierParser('rss'), undefined);
        assert.equal(File._getPrettierParser('txt'), undefined);
        assert.equal(File._getPrettierParser('sass'), undefined);
        assert.equal(File._getPrettierParser('unknown'), undefined);
    });

    it('formats AMPscript, mixed HTML, Handlebars, SQL, and SSJS', async () => {
        const amp = (await TransactionalSMS.prepExtractedCode('%%[set @x=1]%%')).code;
        const html = await File._beautify_prettier(
            '',
            'html',
            'html',
            '<div>%%[set @x=1]%%<script runat="server">var x={a:1,b:2};</script></div>'
        );
        const hbs = await File._beautify_prettier('', 'hbs', 'hbs', '<div>{{  firstName  }}</div>');
        const sql = await File._beautify_prettier('', 'sql', 'sql', 'select a,b from t where a=1');
        const ssjs = await File._beautify_prettier('', 'ssjs', 'ssjs', 'var x={a:1,b:2};');

        assert.include(amp, 'set @x = 1');
        assert.include(html, '<script runat="server">');
        assert.include(html, 'var x = { a: 1, b: 2 };');
        assert.include(hbs, '{{firstName}}');
        assert.include(sql, 'SELECT');
        assert.include(sql, 'FROM');
        assert.include(sql, '    t');
        assert.include(ssjs, 'var x = { a: 1, b: 2 };\n');
    });

    it('passes through unsupported text formats without JavaScript formatting or error logs', async () => {
        config.properties.options.formatErrorLog = true;
        const examples = {
            xml: '<xml>test</xml>\n',
            csv: 'name,value\nalpha,1\n',
            rss: '<rss/>\n',
            txt: 'var value={nested:true};\n',
            sass: '.item\n    color: red\n',
        };

        for (const [filetype, source] of Object.entries(examples)) {
            assert.equal(
                await File._beautify_prettier('logs', `sample-${filetype}`, filetype, source),
                source
            );
            expect(await File.pathExists(`logs/sample-${filetype}.error.log`)).to.equal(false);
        }
    });

    it('formats JSONC while preserving comments', async () => {
        const source = '{// keep this comment\n"test":true}';
        assert.equal(
            await File._beautify_prettier('', 'settings', 'jsonc', source),
            '{\n    // keep this comment\n    "test": true\n}\n'
        );
    });

    it('uses filepath inference for unknown extensions without falling back to Babel', async () => {
        const javascript = 'var value={nested:true};';
        assert.equal(
            await File._beautify_prettier('', 'script', 'mjs', javascript),
            'var value = { nested: true };\n'
        );
        assert.equal(
            await File._beautify_prettier('', 'script', 'unknown', javascript),
            javascript
        );
    });

    it('honors canonical SQL and project SSJS options', async () => {
        await File.writeFile(
            '.prettierrc',
            JSON.stringify({
                plugins: ['prettier-plugin-sfmc'],
                singleQuote: false,
                sqlKeywordCase: 'lower',
            })
        );
        File.prettierConfigCache.clear();

        const sql = await File._beautify_prettier('', 'sql', 'sql', 'SELECT A FROM T');
        const ssjs = await File._beautify_prettier('', 'ssjs', 'ssjs', "var x='value';");

        assert.include(sql, 'select');
        assert.include(sql, 'from');
        assert.include(ssjs, 'var x = "value";');
    });

    it('preserves root-level and filetype parser overrides with mapped fallback', async () => {
        await File.writeFile('.prettierrc', JSON.stringify({ parser: 'json' }));
        File.prettierConfigCache.clear();
        assert.equal(await File._beautify_prettier('', 'root', 'amp', '{"a":1}'), '{ "a": 1 }\n');

        await File.writeFile(
            '.prettierrc',
            JSON.stringify({ overrides: [{ files: '*.sql', options: { parser: 'json' } }] })
        );
        File.prettierConfigCache.clear();
        assert.equal(
            await File._beautify_prettier('', 'override', 'sql', '{"b":2}'),
            '{ "b": 2 }\n'
        );

        await File.writeFile('.prettierrc', '{}');
        File.prettierConfigCache.clear();
        assert.include(
            await File._beautify_prettier('', 'fallback', 'amp', '%%[set @x=1]%%'),
            'set @x = 1'
        );
    });

    it('keeps parser-specific immutable configs isolated sequentially and concurrently', async () => {
        const sequential = await Array.fromAsync(
            ['sql', 'ssjs', 'html', 'sql', 'html', 'ssjs'],
            (filetype) =>
                File._beautify_prettier(
                    '',
                    filetype,
                    filetype,
                    {
                        sql: 'select a from t',
                        ssjs: 'var x={a:1};',
                        html: '<p>%%[set @x=1]%%</p>',
                    }[filetype]
                )
        );
        const concurrent = await Promise.all([
            File._beautify_prettier('', 'sql2', 'sql', 'select b from t'),
            File._beautify_prettier('', 'ssjs2', 'ssjs', 'var y={b:2};'),
            File._beautify_prettier('', 'html2', 'html', '<p>%%[set @y=2]%%</p>'),
        ]);

        assert.include(sequential[0], 'SELECT');
        assert.include(sequential[1], 'var x = { a: 1 };');
        assert.include(sequential[2], 'set @x = 1');
        assert.include(concurrent[0], 'SELECT');
        assert.include(concurrent[1], 'var y = { b: 2 };');
        assert.include(concurrent[2], 'set @y = 2');
        assert.sameMembers([...File.prettierConfigCache.keys()], ['sql', 'ssjs', 'html']);
        for (const entry of File.prettierConfigCache.values()) {
            if (entry) {
                expect(Object.isFrozen(entry)).to.equal(true);
            }
        }
    });

    it('does not expose removed SFMC formatter APIs', () => {
        const removedLegacyMethod = ['beautify', 'beauty', 'Amp'].join('_').replace('_Amp', 'Amp');
        const removedReviewMethod = ['beautify', 'Sfmc'].join('');
        expect(File).not.to.have.property(removedLegacyMethod);
        expect(File).not.to.have.property(removedReviewMethod);
    });

    it('preserves malformed content and logs the effective local parser', async () => {
        config.properties.options.formatErrorLog = true;
        const source = 'var = ;';
        const result = await File._beautify_prettier('logs', 'broken', 'ssjs', source);
        const errorLog = await File.readFile('logs/broken.error.log', 'utf8');

        assert.equal(result, source);
        assert.include(errorLog, 'Parser: babel');
        assert.notInclude(errorLog, '\u{1B}');
    });

    it('formats TransactionalSMS AMPscript without prior explicit initialization', async () => {
        const source = 'line1\n%%[set @x=1]%%\nline2';
        const result = await TransactionalSMS.prepExtractedCode(source);
        assert.equal(result.fileExt, 'amp');
        assert.include(result.code, 'set @x = 1');
        assert.include(result.code, 'line1\n%%[');
    });

    it('preserves TransactionalSMS content when formatting is disabled or config is missing', async () => {
        const source = '%%[set @x=1]%%';
        Util.OPTIONS.format = false;
        assert.equal((await TransactionalSMS.prepExtractedCode(source)).code, source);

        delete Util.OPTIONS.format;
        await File.unlink('.prettierrc');
        File.prettierConfigCache.clear();
        assert.equal((await TransactionalSMS.prepExtractedCode(source)).code, source);
    });

    it('preserves malformed TransactionalSMS content when formatting fails', async () => {
        const source = '%%[ set @x = ]%%';
        await File.writeFile('.prettierrc', JSON.stringify({ parser: 'invalid-parser' }));
        File.prettierConfigCache.clear();

        const result = await TransactionalSMS.prepExtractedCode(source);
        assert.equal(result.fileExt, 'amp');
        assert.equal(result.code, source);
    });

    it('retires IDE config files by replacing an existing backup', async () => {
        await File.writeFile('.beautyamp.json', '{}');
        await File.writeFile('.beautyamp.json.BAK', '{"existing":true}');

        expect(await InitConfig.createIdeConfigFiles('9.0.3')).to.equal(true);
        expect(await File.pathExists('.beautyamp.json')).to.equal(false);
        assert.equal(await File.readFile('.beautyamp.json.BAK', 'utf8'), '{}');
    });

    it('aborts project upgrade before dependency installation when config migration fails', async () => {
        const checkPathForCloudOriginal = Init._checkPathForCloud;
        const createIdeConfigFilesOriginal = InitConfig.createIdeConfigFiles;
        const installDependenciesOriginal = InitNpm.installDependencies;
        let installAttempted = false;

        Init._checkPathForCloud = async () => true;
        InitConfig.createIdeConfigFiles = async () => false;
        InitNpm.installDependencies = async () => {
            installAttempted = true;
            return true;
        };

        try {
            const properties = /** @type {import('../types/mcdev.d.js').Mcdevrc} */ ({
                version: '9.0.3',
            });
            expect(await Init.upgradeProject(properties, true)).to.equal(false);
        } finally {
            Init._checkPathForCloud = checkPathForCloudOriginal;
            InitConfig.createIdeConfigFiles = createIdeConfigFilesOriginal;
            InitNpm.installDependencies = installDependenciesOriginal;
        }

        expect(installAttempted).to.equal(false);
    });

    it('aborts project upgrade when the intermediate migrated config cannot be saved', async () => {
        const properties = await File.readJSON(Util.configFileName);
        properties.version = '9.0.3';

        const checkPathForCloudOriginal = Init._checkPathForCloud;
        const saveConfigFileOriginal = File.saveConfigFile;
        const upgradeAuthFileOriginal = InitConfig.upgradeAuthFile;
        const createIdeConfigFilesOriginal = InitConfig.createIdeConfigFiles;
        const installDependenciesOriginal = InitNpm.installDependencies;
        let authUpgradeAttempted = false;
        let ideUpgradeAttempted = false;
        let dependencyInstallAttempted = false;

        Init._checkPathForCloud = async () => true;
        File.saveConfigFile = async () => false;
        InitConfig.upgradeAuthFile = async () => {
            authUpgradeAttempted = true;
            return true;
        };
        InitConfig.createIdeConfigFiles = async () => {
            ideUpgradeAttempted = true;
            return true;
        };
        InitNpm.installDependencies = async () => {
            dependencyInstallAttempted = true;
            return true;
        };

        try {
            expect(await Init.upgradeProject(properties, false)).to.equal(false);
        } finally {
            Init._checkPathForCloud = checkPathForCloudOriginal;
            File.saveConfigFile = saveConfigFileOriginal;
            InitConfig.upgradeAuthFile = upgradeAuthFileOriginal;
            InitConfig.createIdeConfigFiles = createIdeConfigFilesOriginal;
            InitNpm.installDependencies = installDependenciesOriginal;
        }

        expect(authUpgradeAttempted).to.equal(false);
        expect(ideUpgradeAttempted).to.equal(false);
        expect(dependencyInstallAttempted).to.equal(false);
    });

    it('keeps pre-10 version gating retry-safe after a dependency upgrade failure', async () => {
        const properties = await File.readJSON(Util.configFileName);
        properties.version = '9.0.3';
        await File.writeJSON(Util.configFileName, properties, { spaces: 2 });
        await File.writeFile('.beautyamp.json', '{}');
        await File.writeJSON(
            'package.json',
            {
                name: 'legacy-project',
                devDependencies: { 'prettier-plugin-sql': '0.18.1' },
            },
            { spaces: 2 }
        );

        const checkPathForCloudOriginal = Init._checkPathForCloud;
        const execSyncOriginal = Util.execSync;
        const dependencyVersions = [];
        let installAttempt = 0;
        Init._checkPathForCloud = async () => true;
        Util.execSync = (command, args) => {
            assert.equal(command, 'npm');
            if (args[0] === 'uninstall') {
                const pkg = File.readJSONSync('package.json');
                for (const name of args.slice(1)) {
                    delete pkg.devDependencies[name];
                }
                File.writeJSONSync('package.json', pkg);
            }
            if (command === 'npm' && args[0] === 'install') {
                assert.equal(args[1], '--save-dev');
                dependencyVersions.push(properties.version);
                expect(File.readJSONSync('package.json').devDependencies).not.to.have.property(
                    'prettier-plugin-sql'
                );
                installAttempt++;
                return installAttempt === 1 ? null : '';
            }
            return '';
        };

        try {
            expect(await Init.upgradeProject(properties, false)).to.equal(false);
            assert.equal((await File.readJSON(Util.configFileName)).version, '9.0.3');
            expect(await File.pathExists('.beautyamp.json')).to.equal(false);
            expect(await File.pathExists('.beautyamp.json.BAK')).to.equal(true);
            expect((await File.readJSON('package.json')).devDependencies).not.to.have.property(
                'prettier-plugin-sql'
            );

            // retry directly from the failed state without restoring migrated files or dependencies
            expect(await Init.upgradeProject(properties, false)).to.equal(true);
        } finally {
            Init._checkPathForCloud = checkPathForCloudOriginal;
            Util.execSync = execSyncOriginal;
        }

        assert.deepEqual(dependencyVersions, ['9.0.3', '9.0.3']);
        expect(await File.pathExists('.beautyamp.json')).to.equal(false);
        expect(await File.pathExists('.beautyamp.json.BAK')).to.equal(true);
        assert.equal(
            (await File.readJSON(Util.configFileName)).version,
            Util.packageJsonMcdev.version
        );
    });

    it('fails project upgrade when final version persistence cannot be written', async () => {
        const oldVersion = '9.0.3';
        const properties = await File.readJSON(Util.configFileName);
        properties.version = oldVersion;
        await File.writeJSON(Util.configFileName, properties, { spaces: 2 });

        const checkPathForCloudOriginal = Init._checkPathForCloud;
        const fixMcdevConfigOriginal = InitConfig.fixMcdevConfig;
        const upgradeAuthFileOriginal = InitConfig.upgradeAuthFile;
        const createIdeConfigFilesOriginal = InitConfig.createIdeConfigFiles;
        const installDependenciesOriginal = InitNpm.installDependencies;
        const writeToFileOriginal = File.writeToFile;
        const loggerInfoOriginal = Util.logger.info;
        const infoLogs = [];

        Init._checkPathForCloud = async () => true;
        InitConfig.fixMcdevConfig = async () => true;
        InitConfig.upgradeAuthFile = async () => true;
        InitConfig.createIdeConfigFiles = async () => true;
        InitNpm.installDependencies = async () => true;
        File.writeToFile = async () => false;
        Util.logger.info = (message) => {
            infoLogs.push(message);
            return Util.logger;
        };

        try {
            expect(await Init.upgradeProject(properties, false)).to.equal(false);
        } finally {
            Init._checkPathForCloud = checkPathForCloudOriginal;
            InitConfig.fixMcdevConfig = fixMcdevConfigOriginal;
            InitConfig.upgradeAuthFile = upgradeAuthFileOriginal;
            InitConfig.createIdeConfigFiles = createIdeConfigFilesOriginal;
            InitNpm.installDependencies = installDependenciesOriginal;
            File.writeToFile = writeToFileOriginal;
            Util.logger.info = loggerInfoOriginal;
        }

        assert.equal(properties.version, oldVersion);
        assert.equal((await File.readJSON(Util.configFileName)).version, oldVersion);
        expect(infoLogs).not.to.include(
            `✔️  ${Util.configFileName} and ${Util.authFileName} saved successfully`
        );
    });

    it('removes the legacy SQL formatter during an approved dependency upgrade', async () => {
        const packageJson = {
            name: 'legacy-project',
            devDependencies: {
                'prettier-plugin-sql': '0.18.1',
                'prettier-plugin-sfmc': '2.0.0',
            },
        };
        await File.writeJSON('package.json', packageJson, { spaces: 2 });
        const execSyncOriginal = Util.execSync;
        const calls = [];
        Util.execSync = (command, args) => {
            calls.push([command, args]);
            if (args[0] === 'uninstall') {
                const pkg = File.readJSONSync('package.json');
                delete pkg.devDependencies['prettier-plugin-sql'];
                File.writeJSONSync('package.json', pkg);
            }
            return '';
        };

        try {
            expect(await InitNpm.installDependencies(undefined, '9.0.3')).to.equal(true);
        } finally {
            Util.execSync = execSyncOriginal;
        }

        const updatedPackageJson = await File.readJSON('package.json');
        expect(updatedPackageJson.devDependencies).not.to.have.property('prettier-plugin-sql');
        expect(updatedPackageJson.devDependencies).to.have.property('prettier-plugin-sfmc');
        assert.deepEqual(calls[0], ['npm', ['uninstall', 'prettier-plugin-sql']]);
        assert.deepEqual(calls[1][1].slice(0, 2), ['install', '--save-dev']);
        assert.include(
            calls[1][1],
            `prettier-plugin-sfmc@${Util.packageJsonMcdev.dependencies['prettier-plugin-sfmc']}`
        );
    });

    it('fails dependency upgrade when install fails after removing the legacy SQL formatter', async () => {
        const packageJson = {
            name: 'legacy-project',
            devDependencies: {
                'prettier-plugin-sql': '0.18.1',
            },
        };
        await File.writeJSON('package.json', packageJson, { spaces: 2 });
        const execSyncOriginal = Util.execSync;
        const loggerInfoOriginal = Util.logger.info;
        const loggerErrorOriginal = Util.logger.error;
        const calls = [];
        const infoLogs = [];
        const errorLogs = [];
        Util.execSync = (command, args, hideOutput) => {
            calls.push([command, args, hideOutput]);
            if (args[0] === 'uninstall') {
                const pkg = File.readJSONSync('package.json');
                delete pkg.devDependencies['prettier-plugin-sql'];
                File.writeJSONSync('package.json', pkg);
                return '';
            }
            return null;
        };
        Util.logger.info = /** @type {typeof Util.logger.info} */ (
            (message) => {
                infoLogs.push(message);
            }
        );
        Util.logger.error = /** @type {typeof Util.logger.error} */ (
            (message) => {
                errorLogs.push(message);
            }
        );

        try {
            expect(await InitNpm.installDependencies(undefined, '9.0.3')).to.equal(false);
        } finally {
            Util.execSync = execSyncOriginal;
            Util.logger.info = loggerInfoOriginal;
            Util.logger.error = loggerErrorOriginal;
        }

        const updatedPackageJson = await File.readJSON('package.json');
        expect(updatedPackageJson.devDependencies).not.to.have.property('prettier-plugin-sql');
        assert.deepEqual(calls[0], ['npm', ['uninstall', 'prettier-plugin-sql'], true]);
        assert.deepEqual(calls[1][1].slice(0, 2), ['install', '--save-dev']);
        assert.equal(calls[1][2], true);
        expect(updatedPackageJson.devDependencies).not.to.have.property('prettier-plugin-sfmc');
        expect(infoLogs).not.to.include('✔️  Dependencies installed.');
        expect(errorLogs).to.include(
            'Could not install/update dependencies. Migration incomplete.'
        );
    });

    it('declares the TransactionalSMS formatter helper in the public File types', () => {
        /** @type {import('../@types/lib/util/file.js').default['_formatTransactionalSmsContent']} */
        const formatTransactionalSmsContent = File._formatTransactionalSmsContent;
        expect(formatTransactionalSmsContent).to.be.a('function');
    });

    it('ships boilerplate that discovers only the SFMC formatter plugin', async () => {
        const prettierConfig = JSON.parse(
            await File.readFile('boilerplate/files/.prettierrc', 'utf8')
        );
        const npmDependencies = await File.readJSON('boilerplate/npm-dependencies.json');

        assert.deepEqual(prettierConfig.plugins, ['prettier-plugin-sfmc']);
        assert.deepEqual(prettierConfig.overrides, [
            {
                files: '.mcdev-validations.js',
                options: { trailingComma: 'es5' },
            },
        ]);
        assert.include(npmDependencies, 'prettier-plugin-sfmc');
        assert.notInclude(npmDependencies, 'prettier-plugin-sql');
    });

    describe('saveConfigFile', () => {
        const PREVIOUS_VERSION = '1.2.3';
        let properties;

        /**
         * helper that returns the layout of the config file if it is not formatted
         *
         * @returns {string} file content
         */
        const unformatted = () => JSON.stringify(properties, null, 4) + '\n';

        /**
         * helper that saves the config and checks that no data was changed
         *
         * @returns {Promise.<string>} content of the saved config file
         */
        const saveAndRead = async () => {
            assert.equal(await File.saveConfigFile(properties), true);
            assert.equal(properties.version, Util.packageJsonMcdev.version);
            const saved = await File.readFile(Util.configFileName, 'utf8');
            assert.deepEqual(JSON.parse(saved), properties);
            return saved;
        };

        /**
         * helper that tries to save the config and checks how the error was handled
         *
         * @returns {Promise.<void>} -
         */
        const assertSaveFails = async () => {
            const before = await File.readFile(Util.configFileName, 'utf8');
            properties.version = PREVIOUS_VERSION;

            const { result, messages } = await testUtils.runCapturing('error', () => {
                Util.startLogger(true);
                return File.saveConfigFile(properties);
            });

            assert.equal(result, false);
            assert.equal(properties.version, PREVIOUS_VERSION);
            assert.lengthOf(messages, 1);
            assert.include(messages[0], ':: error | ');
            assert.equal(await File.readFile(Util.configFileName, 'utf8'), before);
        };

        beforeEach(async () => {
            for (const name of ['.editorconfig', '.prettierignore']) {
                await File.copyFile(`boilerplate/files/${name}`, name);
            }
            properties = await File.readJSON('boilerplate/config.json');
            // too long for Prettier's default printWidth but not for the one of prettier-plugin-sfmc
            properties.metaDataTypes.retrieve = [
                'asset',
                'automation',
                'dataExtension',
                'journey',
                'query',
                'script',
            ];
        });

        afterEach(() => {
            mock.restoreAll();
        });

        it('matches the layout of Prettier with the boilerplate config', async () => {
            const saved = await saveAndRead();

            assert.include(saved, '\n        "templateBuilds": ["retrieve/", "deploy/"]\n');
            assert.include(
                saved,
                '\n        "retrieve": ["asset", "automation", "dataExtension", "journey", "query", "script"],\n'
            );
            assert.equal(await isPretty(saved), true);
            assert.equal(await isPretty(unformatted()), false);
        });

        it('formats independently of the settings for metadata', async () => {
            config.properties.options.formatOnSave = false;
            Util.OPTIONS.format = false;

            assert.equal(await isPretty(await saveAndRead()), true);
        });

        it('uses the indentation of .editorconfig', async () => {
            const editorconfig = await File.readFile('.editorconfig', 'utf8');
            await File.writeFile(
                '.editorconfig',
                editorconfig.replace('indent_size = 4', 'indent_size = 2')
            );
            const saved = await saveAndRead();

            assert.include(saved, '\n    "templateBuilds": ["retrieve/", "deploy/"]\n');
            assert.equal(await isPretty(saved), true);
        });

        it('formats with .prettierrc only', async () => {
            await File.unlink('.editorconfig');
            const saved = await saveAndRead();

            assert.include(saved, '\n        "templateBuilds": ["retrieve/", "deploy/"]\n');
            assert.equal(await isPretty(saved), true);
        });

        it('formats with .editorconfig only and without our plugin', async () => {
            await File.unlink('.prettierrc');
            const saved = await saveAndRead();

            assert.include(saved, '\n        "templateBuilds": ["retrieve/", "deploy/"]\n');
            assert.include(saved, '\n        "retrieve": [\n            "asset",\n');
            assert.equal(await isPretty(saved), true);
        });

        it('does not load our plugin from the project', async () => {
            const modules = await File._loadPrettierModules();
            const prettier = { ...modules.prettier };
            mock.method(File, '_loadPrettierModules', async () => ({ ...modules, prettier }));
            const format = mock.method(prettier, 'format');
            const getFileInfo = mock.method(prettier, 'getFileInfo');

            assert.include(await saveAndRead(), '"templateBuilds": ["retrieve/", "deploy/"]');
            assert.equal(getFileInfo.mock.calls[0].arguments[1].resolveConfig, false);
            const { plugins } = format.mock.calls[0].arguments[1];
            assert.lengthOf(plugins, 1);
            assert.equal(plugins[0], modules.prettierPluginSfmc);
        });

        it('picks up config files that were created after the previous save', async () => {
            const prettierrc = await File.readFile('.prettierrc', 'utf8');
            const editorconfig = await File.readFile('.editorconfig', 'utf8');
            await File.unlink('.prettierrc');
            await File.unlink('.editorconfig');
            assert.equal(await saveAndRead(), unformatted());

            await File.writeFile('.prettierrc', prettierrc);
            await File.writeFile('.editorconfig', editorconfig);
            assert.equal(await isPretty(await saveAndRead()), true);
        });

        it('does not change the layout of other JSON files', async () => {
            assert.equal(await File.writeJSONToFile('', 'other', properties), true);
            assert.equal(await File.readFile('other.json', 'utf8'), unformatted());
        });

        describe('keeps the default layout if', () => {
            it('there is no Prettier config', async () => {
                await File.unlink('.prettierrc');
                await File.unlink('.editorconfig');
                assert.equal(await saveAndRead(), unformatted());
            });

            it('the Prettier config is broken', async () => {
                await File.writeFile('.prettierrc', '{broken');
                assert.equal(await saveAndRead(), unformatted());
            });

            it('another plugin is not installed', async () => {
                await File.writeFile(
                    '.prettierrc',
                    JSON.stringify({ plugins: ['prettier-plugin-not-installed'] })
                );
                assert.equal(await saveAndRead(), unformatted());
            });

            it('Prettier cannot be loaded', async () => {
                mock.method(File, '_loadPrettierModules', async () => {
                    throw new Error('not found');
                });
                assert.equal(await saveAndRead(), unformatted());
            });

            it('Prettier would create invalid JSON', async () => {
                await File.writeFile(
                    '.prettierrc',
                    JSON.stringify({
                        quoteProps: 'as-needed',
                        overrides: [{ files: '*.json', options: { parser: 'json5' } }],
                    })
                );
                assert.equal(await saveAndRead(), unformatted());
            });

            it('the config is listed in .prettierignore', async () => {
                await File.appendFile('.prettierignore', Util.configFileName + '\n');
                assert.equal(await saveAndRead(), unformatted());
            });
        });

        describe('logs an error, returns false and restores the version if', () => {
            it('the config cannot be converted to JSON', async () => {
                properties.options.self = properties;
                await assertSaveFails();
            });

            it('the folder cannot be created', async () => {
                mock.method(File, 'ensureDir', async () => {
                    throw new Error('no access');
                });
                await assertSaveFails();
            });

            it('the file cannot be written', async () => {
                mock.method(File, 'writeFile', async () => {
                    throw new Error('no access');
                });
                await assertSaveFails();
            });
        });
    });
});
