'use strict';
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
 * helper for validation
 *
 * @param {string} [root] project root containing the custom validation module
 * @returns {Promise.<void>} -
 */
export async function loadCustomRules(root = process.cwd()) {
    const rulesUrl = pathToFileURL(path.resolve(root, '.mcdev-validations.js')).href;
    if (customRuleUrl === rulesUrl) {
        return;
    }
    customRuleUrl = rulesUrl;
    customRuleImport = undefined;
    try {
        customRuleImport = await import(rulesUrl);
    } catch (ex) {
        customRuleUrl = undefined;
        if (ex instanceof SyntaxError) {
            Util.logger.error('SyntaxError in .mcdev-validations.js: ' + ex.message);
        } else if (ex.code === 'ERR_MODULE_NOT_FOUND') {
            Util.logger.debug('.mcdev-validations.js not found');
        } else {
            Util.logger.errorStack(
                ex,
                'Could not load custom validation rules from .mcdev-validations.js'
            );
        }
    }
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
    await loadCustomRules(root);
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
            // a crash in the custom rules blocks the item instead of skipping the project's checks
            throw new Error(
                `validation() of .mcdev-validations.js failed for ${definition.type} ${
                    item?.[definition.keyField]
                }: ${ex.message}`,
                { cause: ex }
            );
        }
    }
    /** @type {validationRuleList} */
    const defaultRules = {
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
    return Object.assign({}, defaultRules, customRules);
}
