package userapi.web

import jakarta.validation.constraints.Size

data class McpClientBody(@field:Size(max = 200) val label: String? = null)
