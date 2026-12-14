/**
 * Gateway umbrella UI: cross-app surfaces that belong to no one product.
 * Importing this package registers <wb-apps-button> (see apps-button.ts);
 * the catalog and meta helpers stay importable for tests and tooling.
 */
export { APPS_BUTTON_ELEMENT, AppsButtonElement, registerAppsButton } from './apps-button.ts';
export {
    currentAppId,
    filterApps,
    matchesFilter,
    parseGatewayCatalog,
    partitionApps,
    type GatewayAppEntry,
} from './catalog.ts';
export {
    EMPTY_APPS_META,
    fetchAppsMeta,
    parseAppsMeta,
    saveAppsMeta,
    type AccessTokenProvider,
    type AppsMeta,
    type MetaClientOptions,
} from './meta.ts';
