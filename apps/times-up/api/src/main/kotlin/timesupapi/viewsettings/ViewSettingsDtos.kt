package timesupapi.viewsettings

/** The client's existing map shape, keyed like "folder:<uuid>" or "all". */
data class ViewSettingsJson(val settings: Map<String, Map<String, Any?>>)

/** A null entry deletes that view's row. */
data class ViewSettingsBody(val settings: Map<String, Map<String, Any?>?>?)
