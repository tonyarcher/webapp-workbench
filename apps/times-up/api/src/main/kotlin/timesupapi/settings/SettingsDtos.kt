package timesupapi.settings

data class SettingsJson(val settings: Map<String, Any>)

data class SettingsBody(val settings: Map<String, Any?>?)
