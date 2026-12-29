import File from './file.js';
import path from 'node:path';
import { select, confirm, Separator } from '@inquirer/prompts';
import { Util } from './util.js';
import Cli from './cli.js';
import { createGit, GitCommandError, requireGit } from './git.js';
import mcdev from '../index.js';
import Builder from '../Builder.js';
import MetadataType from '../MetadataTypeInfo.js';
import jsonToTable from './jsonToTable.js';
import pLimit from 'p-limit';
import { createSpinner, ProgressBar } from './progress.js';
import { getRegroupedAssetPaths, isAssetRegroupingPair } from './migrations/assetV10.js';

let git;

/**
 * Returns the lazily constructed Git client.
 *
 * @returns {import('./git.js').GitAdapter} Git client
 */
function getGit() {
    git ||= createGit();
    return git;
}

/**
 * Suppresses migration-only asset changes while preserving edited destinations.
 *
 * @param {DeltaPkgItem[]} files normalized Git changes
 * @param {string} range compared Git range
 * @param {Pick<import('./git.js').GitAdapter, 'revparse'>} gitClient Git client
 * @returns {Promise.<DeltaPkgItem[]>} filtered changes
 */
export async function filterAssetRegroupingChanges(files, range, gitClient = getGit()) {
    const [baseRef, targetRef] = range.split(/\.\.\.?/, 2);
    const suppressed = new Set();
    const ownerPairs = [];
    // look up regrouped files by path: searching the whole list per file blocks for minutes on large ranges
    /** @type {Map.<string, number>} */
    const indexByPath = new Map();
    for (const [index, { file }] of files.entries()) {
        if (!indexByPath.has(file)) {
            indexByPath.set(file, index);
        }
    }
    /**
     * Finds the first change that is the regrouped counterpart of a historical path.
     *
     * @param {string} oldPath historical path
     * @returns {DeltaPkgItem | undefined} current-layout change
     */
    const findRegrouped = (oldPath) => {
        const indexes = getRegroupedAssetPaths(oldPath)
            .map((newPath) => indexByPath.get(newPath))
            .filter((index) => index !== undefined);
        return indexes.length ? files[Math.min(...indexes)] : undefined;
    };
    const rateLimit = pLimit(10);
    await Promise.all(
        files.map((oldFile) =>
            rateLimit(async () => {
                const oldPath = oldFile.moved ? oldFile.fromPath : oldFile.file;
                const newFile = oldFile.moved ? oldFile : findRegrouped(oldPath);
                if (!newFile || !isAssetRegroupingPair(oldPath, newFile.file)) {
                    return;
                }

                if (oldPath.endsWith('.json')) {
                    ownerPairs.push({ oldPath, newFile });
                }
                let oldBlob;
                let newBlob;
                try {
                    [oldBlob, newBlob] = await Promise.all([
                        gitClient.revparse([`${baseRef}:${oldPath}`]),
                        gitClient.revparse([`${targetRef}:${newFile.file}`]),
                    ]);
                } catch {
                    // keep the current-layout change when committed blob equality cannot be established
                }
                if (oldBlob && oldBlob === newBlob) {
                    suppressed.add(oldFile);
                    suppressed.add(newFile);
                } else if (!oldFile.moved) {
                    // avoid a false logical deletion while retaining the edited current-layout file
                    suppressed.add(oldFile);
                }
            })
        )
    );
    // A removed extracted companion is a logical asset edit even if its owner moved unchanged.
    // Keep that current owner selectable by copy/template consumers, which ignore deletions.
    const remaining = files.filter((file) => !suppressed.has(file));
    for (const { oldPath, newFile } of ownerPairs) {
        const ownerDirectory = path.posix.dirname(oldPath);
        const ownerKey = path.posix.basename(oldPath).replace(/\.asset-[^/]+-meta\.json$/, '');
        const oldGroup = oldPath.match(/\.asset-([^/]+)-meta\.json$/)[1];
        const groupMarker = `/asset/${oldGroup}/`;
        const relativeOwner = oldPath.slice(oldPath.indexOf(groupMarker) + groupMarker.length);
        const nested = relativeOwner.startsWith(ownerKey + '/');
        if (
            remaining.some(
                (file) =>
                    file.file !== oldPath &&
                    file.file.startsWith(nested ? ownerDirectory + '/' : oldPath.slice(0, -4))
            )
        ) {
            suppressed.delete(newFile);
        }
    }
    return files.filter((file) => !suppressed.has(file));
}

/**
 * @typedef {import('../../types/mcdev.d.js').AuthObject} AuthObject
 * @typedef {import('../../types/mcdev.d.js').BuObject} BuObject
 * @typedef {import('../../types/mcdev.d.js').Cache} Cache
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
 * @typedef {import('../../types/mcdev.d.js').BuildFilter} BuildFilter
 */

/**
 * DevOps helper class
 */
const DevOps = {
    /**
     * Extracts the delta between a commit and the current state for deployment.
     * Interactive commit selection if no commits are passed.
     *
     * @param {Mcdevrc} properties central properties object
     * @param {string} [range] git commit range
     * @param {boolean} [saveToDeployDir] if true, copy metadata changes into deploy directory
     * @param {string} [filterPathsCSV] filter file paths that start with any specified path (comma separated)
     * @param {number} [commitHistory] cli option to override default commit history value in config
     * @returns {Promise.<DeltaPkgItem[]>} -
     */
    async getDeltaList(properties, range, saveToDeployDir, filterPathsCSV, commitHistory) {
        requireGit('Git-backed delta generation');
        const rangeUserInput = range;
        const filterPaths = filterPathsCSV
            ? filterPathsCSV
                  .split(',')
                  .map(
                      (filePath) =>
                          path
                              .normalize(properties.directories.retrieve + filePath)
                              .replaceAll('\\', '/') + '/'
                  )
            : [properties.directories.retrieve];
        if (range) {
            if (!range.includes('..')) {
                // we limit the user here somewhat by always comparing to current branch if no range was given
                // this should make it easier in most scenrios though
                range += '..HEAD';
            }
            Util.logger.info(
                `Analyzing changes in directories: ${filterPaths} based on commit range: ${range}`
            );
        } else {
            // get the last 10 commits by default to choose from. Default can be changed in mcdev config.
            // Current commit is skipped due to no changes
            const commits = await getGit().log([
                '--skip=1',
                `-${commitHistory || properties.options.deployment.commitHistory || 10}`,
            ]);
            /** @type {({value: string, name?: string, description?: string, disabled?: boolean | string} | Separator)[]} */
            const choices = commits.all.map((commit) => ({
                name:
                    commit.date.replaceAll('T', ' ').split('+', 1)[0] +
                    ' / ' +
                    commit.message +
                    ' / ' +
                    commit.author_name,
                value: commit.hash,
            }));
            choices.push(new Separator(' ==== '));

            const baseCommit = await select({
                message: 'Select base commit for comparison with current commit',
                pageSize: 10,
                choices: choices,
            });
            range = `${baseCommit}..HEAD`;
        }

        const metadata = {};
        // TODO: add filter based on if metadata type is deployable or not
        const gitActionsCounter = {
            delete: 0,
            'add/update': 0,
            move: 0,
        };
        let diffSummary;
        try {
            diffSummary = await getGit().diffSummary([range]);
        } catch (ex) {
            const invalidRange =
                ex instanceof GitCommandError &&
                /(?:ambiguous argument|unknown revision|bad revision)/i.test(ex.stderr);
            if (invalidRange) {
                throw new Error(
                    `Make sure you checked out the branches mentioned in your git range (${rangeUserInput})`,
                    { cause: ex }
                );
            }
            throw ex;
        }
        Util.logger.info(`Found ${diffSummary.files.length} changed files in the commit range`);
        /**
         * @type {DeltaPkgItem[]}
         */
        // first, process everything that can be done synchronously here
        const deltaSync = diffSummary.files
            // populate additional info for all changed files
            .map((rawFile) => {
                const file = /** @type {DeltaPkgItem} */ (/** @type {unknown} */ (rawFile));
                // If file was moved it's path needs to be parsed
                file.moved = file.file.includes('=>');
                if (file.moved) {
                    const p = file.file;
                    // TODO: rewrite remaining substring() to slice()
                    const paths = {
                        base: p.slice(0, Math.max(0, p.indexOf('{'))),
                        before: p.substring(p.indexOf('{') + 1, p.indexOf('=>') - 1), // eslint-disable-line unicorn/prefer-string-slice
                        after: p.substring(p.indexOf('=>') + 3, p.indexOf('}')), // eslint-disable-line unicorn/prefer-string-slice
                        end: p.slice(Math.max(0, p.indexOf('}') + 1)),
                    };
                    file.fromPath = path
                        .normalize(`${paths.base}${paths.before}${paths.end}`)
                        .replaceAll('\\', '/');
                    file.file = path
                        .normalize(`${paths.base}${paths.after}${paths.end}`)
                        .replaceAll('\\', '/');
                } else {
                    file.fromPath = '-';
                    file.file = path.normalize(file.file).replaceAll('\\', '/');
                }

                // get metadata type from file name
                file.type = file.file.split('/', 4)[3];

                return file;
            })
            .filter((file) => !file.file.endsWith('.error.log'))
            .filter((file) => !file.file.endsWith('.md'))
            // ensure badly named files on unsupported metadata types are not in our subset
            .filter((/** @type {DeltaPkgItem} */ file) => {
                if (MetadataType[file.type]) {
                    return true;
                } else {
                    Util.logger.debug(
                        `Unknown metadata-type found for (${file.file}): ` + file.type
                    );
                    return false;
                }
            });

        const spinner = createSpinner({ text: 'Filtering changed files…' }).start();
        /** @type {DeltaPkgItem[]} */
        let deltaFiltered;
        try {
            // Pair both layouts before path filtering, which may select only the current group.
            deltaFiltered = (await filterAssetRegroupingChanges(deltaSync, range)).filter((file) =>
                filterPaths.some((filterPath) => file.file.startsWith(filterPath))
            );
        } finally {
            // clears its line before the next log message, progress bar or error
            spinner.stop();
        }

        Util.logger.info(
            `Identified ${deltaFiltered.length} relevant file changes after filtering file types and folders. Processing related metadata now.`
        );
        // second, we need to do asynchronous file operations

        const extendedBar = new ProgressBar({
            format: '                 Processing changes [{bar}] {percentage}% | {value}/{total}',
        });
        extendedBar.start(deltaFiltered.length, 0);
        const rateLimit = pLimit(10);

        /**
         * @type {DeltaPkgItem[]}
         */
        const delta = await Promise.all(
            deltaFiltered.map((/** @type {DeltaPkgItem} */ file) =>
                rateLimit(async () => {
                    // Gets external key based on file name und the assumption that filename = externalKey
                    if (file.type === 'folder') {
                        file.externalKey = null;
                        file.name = path.basename(file.file).split('.').shift();
                    } else {
                        // find the key in paths like:
                        // - retrieve/cred/bu/asset/block/016aecc7-7063-4b78-93f4-aa119ea933c7.asset-block-meta.html
                        // - retrieve/cred/bu/query/03efd5f1-ba1f-487a-9c9a-36aeb2ae5192.query-meta.sql
                        // assets have an additional folder level for their subtype
                        // keys could contain dots themselves
                        file.externalKey = file.file
                            .split('/')
                            [file.type === 'asset' ? 5 : 4].split('.')
                            .slice(0, -2)
                            .join('.');
                        if (file.type === 'asset' && !file.externalKey) {
                            // retrieve/cred/bu/asset/message/emailkey/blocks/views.html.slots.[8maw2k7jnlb-5llcajmxaqa].asset-email-meta.html
                            file.externalKey = file.file.split('/', 6)[5];
                        }
                        file.name = null;
                    }

                    // Check if file doesn't exist in reported path, that means it was a git deletion
                    // TODO: improve git action detection by switching from diffSummary to diff with --summary result parsing
                    if (!(await File.pathExists(file.file))) {
                        file.gitAction = 'delete';
                    } else if (file.moved) {
                        file.gitAction = 'move';
                    } else {
                        file.gitAction = 'add/update';
                    }
                    gitActionsCounter[file.gitAction]++;
                    file._credential = file.file.split('/', 2)[1];
                    file._businessUnit = file.file.split('/', 3)[2];

                    // Parse retrieve directory to also populate the name field (not possible for deleted files)
                    if (file.gitAction !== 'delete' && file.type !== 'folder') {
                        // folders are saved with their name as file-name, not with their key, hence this section can be skipped for folders
                        const buPath = `${properties.directories.retrieve}/${file._credential}/${file._businessUnit}/`;
                        if (!metadata[file._credential]) {
                            metadata[file._credential] = {};
                        }
                        if (!metadata[file._credential][file._businessUnit]) {
                            metadata[file._credential][file._businessUnit] = {};
                        }
                        if (!metadata[file._credential][file._businessUnit][file.type]) {
                            try {
                                await MetadataType[file.type].readBUMetadataForType(
                                    buPath,
                                    false,
                                    metadata[file._credential][file._businessUnit]
                                );
                            } catch (ex) {
                                // silently catch directory-not-found errors here
                                Util.logger.debug(ex.message);
                            }
                        }
                        const fileContent =
                            metadata[file._credential][file._businessUnit][file.type][
                                file.externalKey
                            ];
                        if (fileContent) {
                            file.name = fileContent[MetadataType[file.type].definition.nameField];
                        }
                    }
                    extendedBar.increment();
                    return file;
                })
            )
        );
        // stop the progress bar
        extendedBar.stop();

        if (
            !gitActionsCounter['add/update'] &&
            !gitActionsCounter.move &&
            !gitActionsCounter.delete
        ) {
            Util.logger.warn(
                `- ❌  No changes found. Check what branch you are currently on and if the target branch name (${rangeUserInput}${
                    range === rangeUserInput ? '' : ' converted to ' + range
                }) was correct`
            );
            return [];
        }
        // Write into delta.json to serve as documentation
        const directoryDeltaPkg = 'logs/';
        await File.writeJSONToFile(
            directoryDeltaPkg,
            Util.logFileName + '-delta_package-' + filterPathsCSV.replaceAll(/[,/]/g, '-'),
            delta
        );
        this.document(directoryDeltaPkg, filterPathsCSV, delta);
        Util.logger.info(
            `- ✔️  Identified changes: Add/Update=${gitActionsCounter['add/update']}, Move=${gitActionsCounter['move']}, Delete=${gitActionsCounter['delete']}`
        );
        if (gitActionsCounter.move > 0 || gitActionsCounter.delete > 0) {
            Util.logger.warn(
                'Deleted/Changed keys detected! Please note that re-keyed components should have their key changed as a pre-deployment step.'
            );
        }
        Util.logger.info(
            `Saved report in ./${directoryDeltaPkg}${Util.logFileName}-delta_package.md`
        );

        // const deletedTypeKeys = {};
        // for (const file of delta.filter((file) => file.gitAction === 'delete')) {
        //     if (deletedTypeKeys[file.type]) {
        //         deletedTypeKeys[file.type].add(file.externalKey);
        //     } else {
        //         deletedTypeKeys[file.type] = new Set([file.externalKey]);
        //     }
        // }
        // for (const deletedType in deletedTypeKeys) {
        //     const keyArr = [...deletedTypeKeys[deletedType]];
        //     Util.logger.warn(`Found deleted ${deletedType} keys: ${keyArr.join(', ')}`);
        // }

        // Copy filtered list of files into deploy directory
        // only do that if we do not use templating
        if (saveToDeployDir) {
            // if templating is not used, we need to add related files to the delta package
            const typeKeysMap = {};
            /** @type {Object.<string, BuObject>} */
            const buObjects = {};
            for (const file of delta) {
                if (file.gitAction === 'delete' || file.type === 'folder') {
                    continue;
                }
                if (typeKeysMap[file.type]) {
                    typeKeysMap[file.type].push(file.externalKey);
                } else {
                    typeKeysMap[file.type] = [file.externalKey];
                }
                if (!buObjects[`${file._credential}/${file._businessUnit}`]) {
                    buObjects[`${file._credential}/${file._businessUnit}`] =
                        await Cli.getCredentialObject(
                            properties,
                            `${file._credential}/${file._businessUnit}`
                        );
                }
            }
            // a bit crude but works for now
            for (const buObject of Object.values(buObjects)) {
                for (const type in typeKeysMap) {
                    MetadataType[type].buObject = buObject;
                    MetadataType[type].properties = properties;
                    const additionalFiles = await MetadataType[type].getFilesToCommit(
                        typeKeysMap[type]
                    );
                    if (additionalFiles?.length) {
                        delta.push(
                            ...additionalFiles
                                .map((filePath) => ({
                                    file: path.normalize(filePath).replaceAll('\\', '/'),
                                    type,
                                    gitAction: 'add/update',
                                }))
                                .filter(
                                    // avoid adding files that we already have in the list
                                    (addFile) =>
                                        !delta.find((existFile) => existFile.file === addFile.file)
                                )
                        );
                    }
                }
            }

            let isPurgeDeployFolder;
            if (!Util.skipInteraction) {
                // deploy folder is in targets for definition creation
                // recommend to purge their content first
                isPurgeDeployFolder = await confirm({
                    message:
                        'Do you want to empty the deploy folder (ensures no files from previous deployments remain)?',
                    default: true,
                });
            }
            if (Util.skipInteraction || isPurgeDeployFolder) {
                // Clear output folder structure for selected sub-type
                for (const buObject of Object.values(buObjects)) {
                    await File.remove(
                        File.normalizePath([
                            properties.directories.deploy,
                            buObject.credential,
                            buObject.businessUnit,
                        ])
                    );
                }
            }

            /** @type {Promise.<{status:'ok'|'skipped'|'failed', statusMessage:string, file:string}>[]} */
            const copied = delta
                .filter((file) => !file.file.endsWith('.md')) // filter documentation files
                .map((file) =>
                    File.copyFileSimple(
                        file.file,
                        path
                            .normalize(file.file)
                            .replace(
                                path.normalize(properties.directories.retrieve),
                                path.normalize(properties.directories.deploy)
                            )
                    )
                );
            const results = await Promise.all(copied);
            const failed = results.filter((result) => result.status === 'failed');
            const skipped = results.filter((result) => result.status === 'skipped');

            Util.logger.info(
                `Copied changes to deploy directory (${
                    results.length - skipped.length - failed.length
                } copied)`
            );
            Util.logger.debug(
                `Copied changes to deploy directory (${
                    results.length - skipped.length - failed.length
                } copied, ${skipped.length} skipped, ${failed.length} failed)`
            );
            for (const file of skipped) {
                Util.logger.debug(`Skipped - ${file.statusMessage} - ${file.file}`);
            }
            for (const file of failed) {
                Util.logger.error(`Failed - ${file.statusMessage} - ${file.file}`);
            }
        }
        return delta;
    },

    /**
     * wrapper around DevOps.getDeltaList, Builder.buildTemplate and M
     *
     * @param {Mcdevrc} properties project config file
     * @param {string} range git commit range
     * @param {DeltaPkgItem[]} [diffArr] instead of running git diff the method can also get a list of files to process
     * @param {number} [commitHistory] cli option to override default commit history value in config
     * @returns {Promise.<DeltaPkgItem[]>} -
     */
    async buildDeltaDefinitions(properties, range, diffArr, commitHistory) {
        // Supplied file lists are Git-free; otherwise preflight before any purge or mutation.
        if (!Array.isArray(diffArr)) {
            requireGit('Git-backed delta generation');
        }
        // check if sourceTargetMapping is valid
        let sourceTargetMapping;
        if (properties.options.deployment.branchSourceTargetMapping?.[range]) {
            Util.logger.info(Util.getGrayMsg('Using branch specific sourceTargetMapping'));
            sourceTargetMapping = properties.options.deployment.branchSourceTargetMapping[range];
        } else if (
            properties.options.deployment.sourceTargetMapping &&
            Object.keys(properties.options.deployment.sourceTargetMapping).length
        ) {
            Util.logger.info(Util.getGrayMsg('Using generic sourceTargetMapping'));
            sourceTargetMapping = properties.options.deployment.sourceTargetMapping;
        } else {
            Util.logger.error('Bad configuration of options.deployment.sourceTargetMapping');
            return;
        }
        const sourceMarketListArr = Object.keys(sourceTargetMapping);
        /** @type {DeltaPkgItem[]} */
        const deltaDeployAll = [];
        for (const sourceML of sourceMarketListArr) {
            // check if sourceTargetMapping has valid values
            // #1 check source marketlist
            try {
                Util.verifyMarketList(sourceML, properties);
                // remove potentially existing "description"-entry
                delete properties.marketList[sourceML].description;

                const sourceMarketBuArr = Object.keys(properties.marketList[sourceML]).filter(
                    (key) => key !== 'filter'
                );
                if (sourceMarketBuArr.length !== 1) {
                    throw new Error('Only 1 BU is allowed per source marketList');
                }
                if ('string' !== typeof properties.marketList[sourceML][sourceMarketBuArr[0]]) {
                    throw new TypeError('Only 1 market per BU is allowed per source marketList');
                }
            } catch (ex) {
                Util.logger.error('Deployment Source: ' + ex.message);
                return;
            }
            // #2 check corresponding target marketList
            let targetML;
            try {
                targetML = sourceTargetMapping[sourceML];
                if ('string' !== typeof targetML) {
                    throw new TypeError(
                        'Please define one target marketList per source in deployment.sourceTargetMapping (No arrays allowed)'
                    );
                }
                Util.verifyMarketList(targetML, properties);
                // remove potentially existing "description"-entry
                delete properties.marketList[targetML].description;
            } catch (ex) {
                Util.logger.error('Deployment Target: ' + ex.message);
            }
        }
        if (Util.OPTIONS.purge === true && sourceMarketListArr.length > 1) {
            // if --purge was defined and there is more than one source-target mapping, execute the purge up front to avoid deleting the package that was created by a prior mapping in this same run
            for (const sourceMlName of sourceMarketListArr) {
                /** @type {string} */
                await Builder.purgeDeployFolderList(sourceTargetMapping[sourceMlName]);
            }
            Util.OPTIONS.purge = false;
        }

        // range and commitHistory are the same for every mapping: run the git diff once per source BU
        /** @type {Map.<string, DeltaPkgItem[]>} */
        const deltaBySourceBu = new Map();
        // all good let's loop a second time for actual execution
        for (const sourceMlName of sourceMarketListArr) {
            /** @type {string} */
            const targetMlName = sourceTargetMapping[sourceMlName];
            const sourceMarketLists = properties.marketList[sourceMlName];
            /** @type {string} */
            const sourceBU = Object.keys(sourceMarketLists).find((key) => key !== 'filter');
            // accept ["oneMarket"] or "oneMarket" for sourceMarket, but not ["oneMarket","secondMarket"] or []
            /** @type {string} */
            const sourceMarket =
                Array.isArray(sourceMarketLists[sourceBU]) &&
                sourceMarketLists[sourceBU].length === 1
                    ? sourceMarketLists[sourceBU][0]
                    : sourceMarketLists[sourceBU];
            if ('string' !== typeof sourceMarket) {
                Util.logger.error(
                    'Deployment Source market list needs to have a 1:1 BU-Market combo. Your value: ' +
                        sourceMarket
                );
                // skip this source-target mapping
                continue;
            }
            Util.logger.info('=============');
            Util.logger.info(
                `Source market list "${sourceMlName}" (${sourceBU} → ${sourceMarket}) → target market list "${targetMlName}"`
            );
            let delta;
            if (Array.isArray(diffArr)) {
                delta = diffArr;
            } else if (deltaBySourceBu.has(sourceBU)) {
                delta = deltaBySourceBu.get(sourceBU);
                Util.logger.info(
                    Util.getGrayMsg(
                        `Reusing changes of ${sourceBU} analysed for a previous market list`
                    )
                );
            } else {
                try {
                    delta = await DevOps.getDeltaList(
                        properties,
                        range,
                        false,
                        sourceBU,
                        commitHistory
                    );
                } catch (ex) {
                    Util.logger.error(ex.message);
                    return;
                }
                deltaBySourceBu.set(sourceBU, delta);
            }
            // If only chaing templating and buildDefinition if required
            if (!delta || delta.length === 0) {
                Util.logger.info(' - no changes for this source market list. Skipping.');
                // skip this source-target mapping
                continue;
            }

            // Put files into maps. One map with BU -> type -> file
            // Other map only with type -> file (for buildDefinitionBulk)
            const buTypeDelta = {}; // for bt, with BU info
            const deltaDeploy = delta
                // Only template/build files that were added/updated/moved. no deletions
                // ! doesn't work for folder, because their name parsing doesnt work at the moment
                .filter((file) => file.gitAction !== 'delete' && file.name);
            deltaDeployAll.push(...deltaDeploy);
            for (const file of deltaDeploy) {
                const buFrom = `${file._credential}/${file._businessUnit}`;
                if (!buTypeDelta[buFrom]) {
                    // init object
                    /** @type {TypeKeyCombo} */
                    buTypeDelta[buFrom] = {};
                }
                if (!buTypeDelta[buFrom][file.type]) {
                    // init array
                    buTypeDelta[buFrom][file.type] = [];
                }
                if (!buTypeDelta[buFrom][file.type].includes(file.externalKey)) {
                    buTypeDelta[buFrom][file.type].push(file.externalKey);
                }
            }
            for (const buFrom in buTypeDelta) {
                for (const type of Object.keys(buTypeDelta[buFrom])) {
                    if (
                        !Array.isArray(properties.metaDataTypes.createDeltaPkg) ||
                        properties.metaDataTypes.createDeltaPkg.includes(type)
                    ) {
                        continue;
                    }

                    Util.logger.warn(
                        `Skipping ${type} for build based on config.metaDataTypes.createDeltaPkg: ${buTypeDelta[buFrom][type].join(', ')}`
                    );
                    delete buTypeDelta[buFrom][type];
                }
                // Run buildTemplate for each business unit for each type
                await mcdev.build(
                    buFrom,
                    undefined,
                    buTypeDelta[buFrom],
                    [sourceMarket],
                    [targetMlName],
                    true,
                    sourceMarketLists.filter,
                    sourceMlName
                );
            }
            this._generateDeleteInstructions(delta, sourceMarket, properties, targetMlName);
        }
        if (!deltaDeployAll.length) {
            Util.logger.warn(
                '- ⚠️ No Templates or Deploy Definitions created. Check if you expected no changes.'
            );
        }
        return deltaDeployAll;
    },

    /**
     * create markdown file for deployment listing
     *
     * @param {string} directory -
     * @param {string} filterPathsCSV -
     * @param {object} jsonReport -
     * @returns {void}
     */
    document(directory, filterPathsCSV, jsonReport) {
        const tabled = jsonToTable(jsonReport);
        let output = `# Deployment Report\n\n`;
        let tableSeparator = '';
        for (const column of tabled[0]) {
            if (column === '') {
                continue;
            }

            output += `| ${column} `;
            tableSeparator += '| --- ';
        }
        output += `|\n${tableSeparator}|\n`;
        for (let i = 1; i < tabled.length; i++) {
            for (let field of tabled[i]) {
                if (field === '') {
                    continue;
                }

                field = field === true ? '✓' : field === false ? '✗' : field;
                output += `| ${field} `;
            }
            output += '|\n';
        }
        try {
            // write to disk (asynchronously)
            File.writeToFile(
                directory,
                Util.logFileName + '-delta_package-' + filterPathsCSV.replaceAll(/[,/]/g, '-'),
                'md',
                output
            );
        } catch (ex) {
            Util.logger.error(`DevOps.document():: error | ` + ex.message);
        }
    },

    /**
     * should return only the json for all but asset, query and script that are saved as multiple files
     * additionally, the documentation for dataExtension and automation should be returned
     *
     * @param {Mcdevrc} properties central properties object
     * @param {BuObject} buObject references credentials
     * @param {string} metadataType metadata type to build
     * @param {string[]} keyArr customerkey of the metadata
     * @returns {Promise.<string[]>} list of all files that need to be committed in a flat array ['path/file1.ext', 'path/file2.ext']
     */
    getFilesToCommit(properties, buObject, metadataType, keyArr) {
        MetadataType[metadataType].properties = properties;
        MetadataType[metadataType].buObject = buObject;
        return MetadataType[metadataType].getFilesToCommit(keyArr);
    },
    /**
     * helper for {@link DevOps.buildDeltaDefinitions}
     *
     * @param {DeltaPkgItem[]} delta git delta
     * @param {string} sourceMarket market for the source BU
     * @param {Mcdevrc} properties mcdev config
     * @param {string} targetMlName marketList used to build for the target BU
     */
    _generateDeleteInstructions(delta, sourceMarket, properties, targetMlName) {
        const deltaDelete = delta
            .filter((file) => file.gitAction === 'delete')
            .filter(
                // in case of assets we need to be careful because extracted code files might get deleted but that doesnt mean the asset was
                (file) =>
                    file.type !== 'asset' || (file.type === 'asset' && file.file.endsWith('.json'))
            );
        const buTypeDeltaDelete = {}; // for bt, with BU info

        for (const file of deltaDelete) {
            const buFrom = `${file._credential}/${file._businessUnit}`;
            if (!buTypeDeltaDelete[buFrom]) {
                // init object
                /** @type {TypeKeyCombo} */
                buTypeDeltaDelete[buFrom] = {};
            }
            if (!buTypeDeltaDelete[buFrom][file.type]) {
                // init array
                buTypeDeltaDelete[buFrom][file.type] = [];
            }
            if (!buTypeDeltaDelete[buFrom][file.type].includes(file.externalKey)) {
                buTypeDeltaDelete[buFrom][file.type].push(file.externalKey);
            }
        }
        const deleteByBU = {};
        for (const buFrom in buTypeDeltaDelete) {
            /** @type {TemplateMap} */
            const sourceVariables = {};
            if (Util.checkMarket(sourceMarket, properties)) {
                Object.assign(sourceVariables, properties.markets[sourceMarket]);
            }
            const typeKeyFrom = {};
            const typeKeyDelete = {};
            for (const type of Object.keys(buTypeDeltaDelete[buFrom])) {
                if (
                    Array.isArray(properties.metaDataTypes.createDeltaPkg) &&
                    !properties.metaDataTypes.createDeltaPkg.includes(type)
                ) {
                    Util.logger.warn(
                        `Skipping ${type} for delete based on config.metaDataTypes.createDeltaPkg: ${buTypeDeltaDelete[buFrom][type].join(', ')}`
                    );
                    delete buTypeDeltaDelete[buFrom][type];
                    continue;
                }
                typeKeyFrom[type] = new Set();
                if (Object.keys(sourceVariables).length > 0) {
                    for (let i = 0; i < buTypeDeltaDelete[buFrom][type].length; i++) {
                        // add templating variables to keys
                        typeKeyFrom[type].add(
                            Util.replaceByObject(
                                buTypeDeltaDelete[buFrom][type][i],
                                sourceVariables
                            )
                        );
                    }
                }
                typeKeyFrom[type] = Array.from(typeKeyFrom[type]);
                for (const targetBu in properties.marketList[targetMlName]) {
                    typeKeyDelete[targetBu] ||= {};
                    typeKeyDelete[targetBu][type] ||= [];
                    deleteByBU[targetBu] || {};
                    const market = properties.marketList[targetMlName][targetBu];
                    const markets = 'string' === typeof market ? [market] : market;
                    for (const marketArr of markets) {
                        const templateVariables = {};
                        for (const market of Array.isArray(marketArr) ? marketArr : [marketArr]) {
                            if (Util.checkMarket(market, properties)) {
                                Object.assign(templateVariables, properties.markets[market]);
                            }
                        }
                        typeKeyDelete[targetBu][type].push(
                            ...typeKeyFrom[type].map((key) =>
                                MetadataType[type].applyTemplateValues(key, templateVariables)
                            )
                        );
                    }
                }
            }
            for (const targetBu in typeKeyDelete) {
                const metadataList = [];
                for (const type in typeKeyDelete[targetBu]) {
                    for (const key of typeKeyDelete[targetBu][type]) {
                        metadataList.push(type + ':"' + key + '"');
                    }
                }
                if (!metadataList.length) {
                    continue;
                }

                Util.logger.warn(
                    `Run the following to delete ${metadataList.length} potentially existing old files in ${targetBu}`
                );
                Util.logger.warn(`mcdev delete ${targetBu} -m ${metadataList.join(' ')}`);
            }
        }
    },
};

export default DevOps;
