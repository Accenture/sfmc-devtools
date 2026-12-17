'use strict';
import fs from 'fs-extra';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Util } from './util.js';

/**
 * @typedef {import('../../types/mcdev.d.js').validationRuleList} validationRuleList
 * @typedef {import('../../types/mcdev.d.js').validationRuleFix} validationRuleFix
 * @typedef {import('../../types/mcdev.d.js').validationRuleTest} validationRuleTest
 * @typedef {import('../../types/mcdev.d.js').CodeExtract} CodeExtract
 */

let customRuleImport;
let customRuleUrl;
/**
 * loads .mcdev-validations.js once per project root.
 * A missing file means "no custom rules"; a file that exists but cannot be loaded throws.
 *
 * @param {string} [root] project root containing the custom validation module
 * @returns {Promise.<void>} -
 */
export async function loadCustomRules(root = process.cwd()) {
    const rulesPath = path.resolve(root, '.mcdev-validations.js');
    const rulesUrl = pathToFileURL(rulesPath).href;
    if (customRuleUrl === rulesUrl) {
        return;
    }
    customRuleImport = undefined;
    customRuleUrl = undefined;
    if (!(await fs.pathExists(rulesPath))) {
        Util.logger.debug('.mcdev-validations.js not found');
        customRuleUrl = rulesUrl;
        return;
    }
    try {
        customRuleImport = await import(rulesUrl);
    } catch (ex) {
        // includes imports inside the file that cannot be resolved (ERR_MODULE_NOT_FOUND) and syntax errors
        throw new Error(
            `Could not load custom validation rules from .mcdev-validations.js: ${ex.message}`,
            { cause: ex }
        );
    }
    if (typeof customRuleImport.validation !== 'function') {
        customRuleImport = undefined;
        throw new Error(
            'Could not load custom validation rules from .mcdev-validations.js: the file does not export a function named "validation"'
        );
    }
    // only successful loads are cached
    customRuleUrl = rulesUrl;
}

/**
 * checks before any item is processed that the custom validation rules can be loaded,
 * if validation is configured for retrieve, deploy or buildDefinition
 *
 * @param {object} properties content of .mcdevrc.json
 * @param {string} [root] project root containing .mcdev-validations.js
 * @returns {Promise.<boolean>} false if .mcdev-validations.js exists but cannot be loaded; with --skipValidation that is only a warning
 */
export async function checkCustomRules(properties, root) {
    const validationConfig = properties?.options?.validation;
    if (
        !validationConfig ||
        ['retrieve', 'deploy', 'buildDefinition'].every((method) => !validationConfig[method])
    ) {
        return true;
    }
    try {
        await loadCustomRules(root);
        return true;
    } catch (ex) {
        if (Util.OPTIONS.skipValidation) {
            // --skipValidation: continue with the built-in rules only
            Util.logger.warn(
                `${ex.message} - continuing without custom rules because of --skipValidation`
            );
            return true;
        }
        Util.logger.error(ex.message);
        process.exitCode = 1;
        return false;
    }
}
/**
 * built-in validation rules. Synchronous, so that tools like eslint-plugin-mcdev can reuse them.
 *
 * @param {{type:string, keyField:string, nameField:string}} definition type definition
 * @param {ReturnType<JSON['parse']>} item MetadataItem
 * @param {CodeExtract[]} [codeExtractItemArr] array of code snippets
 * @returns {validationRuleList} built-in rules
 */
export function getDefaultRules(definition, item, codeExtractItemArr) {
    return {
        noGuidKeys: {
            failedMsg: 'Please update the key to a readable value. Currently still in GUID format.',
            /**
             * @type {validationRuleFix}
             */
            fix: function () {
                // to fix we skip the component
                return this.passed() || null;
            },
            /**
             * @type {validationRuleTest}
             */
            passed: function () {
                const key = item[definition.keyField];
                if (key) {
                    const regex = /^[0-9a-z]{8}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{12}$/i;
                    return !regex.test(String(key).toLowerCase());
                } else {
                    Util.logger.debug('validation-noGuidKeys: key not found');
                    return true;
                }
            },
        },
        noRootFolder: {
            failedMsg: 'Root folder not allowed. Current folder: ' + item.r__folder_Path,
            /**
             * @type {validationRuleFix}
             */
            fix: function () {
                // to fix we skip the component
                return this.passed() || null;
            },
            /**
             * @type {validationRuleTest}
             */
            passed: function () {
                /** @type {string} */
                const folderPath = item.r__folder_Path;
                if (!folderPath) {
                    // some types do not support folders
                    return true;
                }
                const doNotEvaluate = [
                    'automation',
                    'attributeSet',
                    'dataFilter',
                    'list',
                    'filter',
                ];
                if (
                    doNotEvaluate.includes(definition.type) ||
                    (definition.type === 'asset' && item?.assetType?.name === 'webpage') ||
                    (definition.type === 'dataExtension' &&
                        item.r__folder_Path === 'Synchronized Data Extensions')
                ) {
                    // this subtype is not visible in the interface and hence always technically sits in the root
                    return true;
                }

                return folderPath.includes('/');
            },
        },
        noAmpscriptHtmlTag: {
            failedMsg:
                'Please use %%[]%% instead of <script runat="server" language="ampscript"></script> for AMPscript',
            /**
             * @type {validationRuleFix}
             */
            fix: function () {
                // to fix we skip the component
                return this.passed() || null;
            },
            /**
             * @type {validationRuleTest}
             */
            passed: function () {
                if (definition.type === 'asset' && Array.isArray(codeExtractItemArr)) {
                    for (const codeExtractItem of codeExtractItemArr) {
                        if (
                            codeExtractItem.content.includes(
                                '<script runat="server" language="ampscript">'
                            )
                        ) {
                            return false;
                        }
                    }
                    return true;
                } else {
                    return true; // test case should pass since non-asset metadatatypes get a pass
                }
            },
        },
    };
}
/**
 *
 * @param {{type:string, keyField:string, nameField:string}} definition type definition
 * @param {ReturnType<JSON['parse']>} item MetadataItem
 * @param {string} targetDir folder in which the MetadataItem is deployed from (deploy/cred/bu)
 * @param {CodeExtract[]} [codeExtractItemArr] array of code snippets
 * @param {string} [root] project root containing .mcdev-validations.js
 * @returns {Promise.<validationRuleList>} MetadataItem
 */
export default async function validation(definition, item, targetDir, codeExtractItemArr, root) {
    try {
        await loadCustomRules(root);
    } catch (ex) {
        if (!Util.OPTIONS.skipValidation) {
            throw ex;
        }
        // --skipValidation: checkCustomRules already warned once for this run
        Util.logger.debug(ex.message);
    }
    // rules are built per item; never reuse the rules of a previous item
    /** @type {validationRuleList} */
    let customRules = {};
    if (customRuleImport) {
        try {
            customRules =
                (await customRuleImport.validation(
                    definition,
                    item,
                    targetDir,
                    codeExtractItemArr,
                    Util
                )) || {};
        } catch (ex) {
            // anything can be thrown, not only Error objects
            const msg = `validation() of .mcdev-validations.js failed for ${definition.type} ${
                item?.[definition.keyField]
            }: ${String(ex?.message ?? ex)}`;
            if (!Util.OPTIONS.skipValidation) {
                // a crash in the custom rules blocks the item instead of skipping the project's checks
                throw new Error(msg, { cause: ex });
            }
            // --skipValidation: continue with the built-in rules only
            Util.logger.warn(msg);
            customRules = {};
        }
    }
    return Object.assign({}, getDefaultRules(definition, item, codeExtractItemArr), customRules);
}
