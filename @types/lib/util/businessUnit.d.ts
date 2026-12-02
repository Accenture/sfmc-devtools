export default BusinessUnit;
export type AuthObject = import("../../types/mcdev.d.js").AuthObject;
export type BuObject = import("../../types/mcdev.d.js").BuObject;
export type CodeExtract = import("../../types/mcdev.d.js").CodeExtract;
export type CodeExtractItem = import("../../types/mcdev.d.js").CodeExtractItem;
export type DeltaPkgItem = import("../../types/mcdev.d.js").DeltaPkgItem;
export type Mcdevrc = import("../../types/mcdev.d.js").Mcdevrc;
export type MetadataTypeItem = import("../../types/mcdev.d.js").MetadataTypeItem;
export type MetadataTypeItemDiff = import("../../types/mcdev.d.js").MetadataTypeItemDiff;
export type MetadataTypeItemObj = import("../../types/mcdev.d.js").MetadataTypeItemObj;
export type MetadataTypeMap = import("../../types/mcdev.d.js").MetadataTypeMap;
export type MetadataTypeMapObj = import("../../types/mcdev.d.js").MetadataTypeMapObj;
export type MultiMetadataTypeList = import("../../types/mcdev.d.js").MultiMetadataTypeList;
export type MultiMetadataTypeMap = import("../../types/mcdev.d.js").MultiMetadataTypeMap;
export type SoapRequestParams = import("../../types/mcdev.d.js").SoapRequestParams;
export type TemplateMap = import("../../types/mcdev.d.js").TemplateMap;
export type TypeKeyCombo = import("../../types/mcdev.d.js").TypeKeyCombo;
declare namespace BusinessUnit {
    function refreshBUProperties(properties: Mcdevrc, credentialsName: string): Promise<boolean>;
    /**
     * checks if SFMC refused the request for lack of permissions
     *
     * @param {Error} ex error thrown by sfmc-sdk
     * @returns {boolean} true for SOAP's "API Permission Failed"
     */
    function _isPermissionError(ex: Error): boolean;
    /**
     * explains what to do if loading the BUs failed with a permission error
     *
     * @param {import('sfmc-sdk').default} client SDK instance used for the failed request
     * @param {boolean} isReusedSession true if the token existed before the request
     * @param {string} credentialsName identifying name of the installed package / project
     * @returns {void}
     */
    function _logPermissionGuidance(client: import("sfmc-sdk").default, isReusedSession: boolean, credentialsName: string): void;
}
//# sourceMappingURL=businessUnit.d.ts.map