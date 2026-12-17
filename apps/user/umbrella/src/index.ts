/**
 * Gateway umbrella UI: cross-app surfaces that belong to no one product.
 * Importing this package registers <wb-apps-button> and <wb-account-menu>.
 * The catalog, meta, theme, and popover helpers stay importable for tests and tooling.
 */
export { APPS_BUTTON_ELEMENT, AppsButtonElement, registerAppsButton } from './apps-button.ts';
export {
    appIconPaths,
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
export {
    applyThemePreference,
    readThemePreference,
    storeThemePreference,
    THEME_OPTIONS,
    type ThemeOption,
    type ThemePreference,
} from './theme.ts';
export { PopoverMenu, type MenuAnchor } from './menu-popover.ts';
export {
    WbAccountMenu,
    registerAccountMenu,
    type AccountMenuAction,
    type AccountMenuHost,
    type SavedAccountInfo,
} from './account-menu.ts';
