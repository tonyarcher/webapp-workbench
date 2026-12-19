package workbench

import kotlin.test.Test
import kotlin.test.assertFailsWith

class SeaweedfsSupportTest {
    @Test
    fun credentialsAllowUrlSafeValuesAndComposeDefaults() {
        validateSeaweedfsCredentials(emptyMap())
        validateSeaweedfsCredentials(mapOf("S3_ACCESS_KEY" to "workbench", "S3_SECRET_KEY" to "aB._~+/=-09"))
        validateSeaweedfsCredentials(mapOf("S3_ACCESS_KEY" to "", "S3_SECRET_KEY" to ""))
    }

    @Test
    fun credentialsRejectJsonBreakingValues() {
        for (bad in listOf("has space", "quote\"", "back\\slash", "new\nline")) {
            assertFailsWith<IllegalStateException> {
                validateSeaweedfsCredentials(mapOf("S3_ACCESS_KEY" to bad))
            }
            assertFailsWith<IllegalStateException> {
                validateSeaweedfsCredentials(mapOf("S3_SECRET_KEY" to bad))
            }
        }
    }
}
