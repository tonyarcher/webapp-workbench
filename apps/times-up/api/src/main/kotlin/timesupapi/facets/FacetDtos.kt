package timesupapi.facets

data class FacetValueJson(val value: String, val label: String, val count: Int)

data class FacetDimensionJson(val key: String, val label: String, val values: List<FacetValueJson>)

data class FacetResponseJson(val totalScanned: Int, val truncated: Boolean, val dimensions: List<FacetDimensionJson>)
