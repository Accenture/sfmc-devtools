/**
 * loads .mcdev-validations.js once per project root.
 * A missing file means "no custom rules"; a file that exists but cannot be loaded throws.
 *
 * @param {string} [root] project root containing the custom validation module
 * @returns {Promise.<void>} -
 */
export function loadCustomRules(root?: string): Promise<void>;
/**
 * checks before any item is processed that the custom validation rules can be loaded,
 * if validation is configured for retrieve, deploy or buildDefinition
 *
 * @param {object} properties content of .mcdevrc.json
 * @param {string} [root] project root containing .mcdev-validations.js
 * @returns {Promise.<boolean>} false if .mcdev-validations.js exists but cannot be loaded; with --skipValidation that is only a warning
 */
export function checkCustomRules(properties: object, root?: string): Promise<boolean>;
/**
 * built-in validation rules. Synchronous, so that tools like eslint-plugin-mcdev can reuse them.
 *
 * @param {{type:string, keyField:string, nameField:string}} definition type definition
 * @param {ReturnType<JSON['parse']>} item MetadataItem
 * @param {CodeExtract[]} [codeExtractItemArr] array of code snippets
 * @returns {validationRuleList} built-in rules
 */
export function getDefaultRules(definition: {
    type: string;
    keyField: string;
    nameField: string;
}, item: ReturnType<JSON["parse"]>, codeExtractItemArr?: CodeExtract[]): validationRuleList;
/**
 *
 * @param {{type:string, keyField:string, nameField:string}} definition type definition
 * @param {ReturnType<JSON['parse']>} item MetadataItem
 * @param {string} targetDir folder in which the MetadataItem is deployed from (deploy/cred/bu)
 * @param {CodeExtract[]} [codeExtractItemArr] array of code snippets
 * @param {string} [root] project root containing .mcdev-validations.js
 * @returns {Promise.<validationRuleList>} MetadataItem
 */
export default function validation(definition: {
    type: string;
    keyField: string;
    nameField: string;
}, item: ReturnType<JSON["parse"]>, targetDir: string, codeExtractItemArr?: CodeExtract[], root?: string): Promise<validationRuleList>;
export type validationRuleList = import("../../types/mcdev.d.js").validationRuleList;
export type validationRuleFix = import("../../types/mcdev.d.js").validationRuleFix;
export type validationRuleTest = import("../../types/mcdev.d.js").validationRuleTest;
export type CodeExtract = import("../../types/mcdev.d.js").CodeExtract;
//# sourceMappingURL=validations.d.ts.map