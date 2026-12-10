package timesupapi.policy

data class SourcePolicyJson(
    val deniedHosts: List<String>,
    val allowedHosts: List<String>,
    val pausedKinds: List<String>,
)

data class SourcePolicyUpdateBody(
    val deniedHosts: List<String> = emptyList(),
    val allowedHosts: List<String> = emptyList(),
    val pausedKinds: List<String> = emptyList(),
)

data class ConnectorAuditJson(val id: String, val action: String, val detail: String, val createdAt: Long)
