package timesupapi.push
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

/**
 * VAPID keypair for this deployment. Keys are per-deployment secrets from the
 * environment (untracked deploy/.env), never shared across deployments and
 * never committed. Empty keys disable Web Push entirely: the public-key
 * endpoint answers 404 and the sender refuses to send.
 */
data class VapidSettings(val publicKey: String, val privateKey: String, val subject: String) {
    val enabled: Boolean
        get() = publicKey.isNotBlank() && privateKey.isNotBlank()
}

fun vapidSettingsFromEnv(env: Map<String, String>): VapidSettings = VapidSettings(
    publicKey = env["VAPID_PUBLIC_KEY"]?.trim().orEmpty(),
    privateKey = env["VAPID_PRIVATE_KEY"]?.trim().orEmpty(),
    subject = env["VAPID_SUBJECT"]?.trim()?.ifBlank { null } ?: "mailto:times-up@localhost",
)

@Configuration
class PushBeans {
    @Bean
    fun vapidSettings(): VapidSettings = vapidSettingsFromEnv(System.getenv())
}
