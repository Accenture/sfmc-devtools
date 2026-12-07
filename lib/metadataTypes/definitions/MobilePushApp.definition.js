export default {
    bodyIteratorField: null,
    dependencies: [],
    dependencyGraph: {},
    hasExtended: false,
    idField: 'id',
    keepId: true, // id is whats visible in GUI
    keyIsFixed: true, // ?
    keyField: 'id', // the API's "key" field is only an encoded form of the id and cannot be used to retrieve a single app
    skipValidation: { noGuidKeys: true }, // the id is a GUID assigned by Marketing Cloud; it cannot be chosen or changed
    nameField: 'name',
    createdDateField: 'createdDate',
    createdNameField: null,
    lastmodDateField: 'modifiedDate',
    lastmodNameField: null,
    restPagination: false,
    restPageSize: null,
    type: 'mobilePushApp',
    typeDescription:
        'Used by Journey Builder and to send Push notifications from MobileConnect triggered by API or manually on-the-fly',
    typeRetrieveByDefault: true,
    typeCdpByDefault: false, // create and update are not supported; apps are set up in the GUI
    typeName: 'MobilePush Application',
    fields: {
        id: {
            isCreatable: false,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        key: {
            isCreatable: false,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        name: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        keys: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        description: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        createdDate: {
            isCreatable: false,
            isUpdatable: false,
            retrieving: true,
            template: false,
        },
        modifiedDate: {
            isCreatable: false,
            isUpdatable: false,
            retrieving: true,
            template: false,
        },
        apnsEnabled: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        apnsTopic: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        gcmEnabled: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        'configuration.customSound': {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        'configuration.openDirect': {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        'configuration.customKeys': {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        'configuration.payloadEditor': {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        'configuration.messageCategories': {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
        deviceEndpoint: {
            isCreatable: true,
            isUpdatable: true,
            retrieving: true,
            template: true,
        },
    },
};
