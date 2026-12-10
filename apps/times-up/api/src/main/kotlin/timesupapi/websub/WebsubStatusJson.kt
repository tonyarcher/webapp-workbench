package timesupapi.websub

data class WebsubStatusJson(val feedId: String, val status: String, val hubUrl: String?, val leaseExpiresAt: Long?)
