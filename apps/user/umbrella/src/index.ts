/**
 * Gateway umbrella UI: cross-app surfaces that belong to no one product.
 * Importing this package registers <wb-apps-button>, <wb-account-menu>, and
 * <wb-notifications-button>. The catalog, meta, theme, notification model, and
 * popover helpers stay importable for tests and tooling.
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
export {
    DEFAULT_EMPTY_TEXT,
    DEFAULT_VIEW_ALL_LABEL,
    MAX_BADGE_COUNT,
    MAX_VISIBLE_NOTIFICATIONS,
    NOTIFICATIONS_ELEMENT,
    NOTIFICATIONS_STYLES,
    WbNotificationsButton,
    createBellIcon,
    formatBadgeCount,
    formatNotificationTime,
    normalizeNotifications,
    notificationAriaLabel,
    registerNotificationsButton,
    unreadNotificationCount,
    visibleNotifications,
    type NotificationEntry,
    type NotificationsHost,
} from './notifications/index.ts';
