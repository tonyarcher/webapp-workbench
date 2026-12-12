package timesupapi.storage

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import timesupapi.articles.ArticleRepo
import timesupapi.platform.IdentityUser
import timesupapi.platform.MAX_ARTICLES_PER_FEED
import timesupapi.platform.requireAdmin

data class AdminStorageJson(
    val objectStoreEnabled: Boolean,
    val offloadEnabled: Boolean,
    val requirePressure: Boolean,
    val databaseBytes: Long,
    val dbTriggerBytes: Long,
    val backupMinutes: Long,
    val backupTriggerMinutes: Long,
    val pressureTriggered: Boolean,
    val purgeEnabled: Boolean,
    val purgeAfterDays: Int,
    val articles: Long,
    val bodiesInDb: Long,
    val excerptsOffloaded: Long,
    val articlesPerFeedCap: Int,
)

/** Operator-only storage dashboard data (Q3). Non-admins get 404, exactly as
 *  if the route did not exist. Counts only — no bodies or payloads. */
@RestController
class AdminStorageController(
    private val user: IdentityUser,
    private val config: BodyObjectStoreConfig,
    private val pressure: StoragePressureService,
    private val articles: ArticleRepo,
    private val bodies: ArticleBodyRepo,
) {
    @GetMapping("/admin/storage/status", headers = ["X-Api-Version=1"])
    fun status(): AdminStorageJson {
        requireAdmin(user.isAdmin)
        val snapshot = pressure.snapshot()
        val result = AdminStorageJson(
            objectStoreEnabled = config.enabled(),
            offloadEnabled = config.offloadEnabled,
            requirePressure = config.requirePressure,
            databaseBytes = snapshot.databaseBytes,
            dbTriggerBytes = snapshot.dbTriggerBytes,
            backupMinutes = snapshot.backupMinutes,
            backupTriggerMinutes = snapshot.backupTriggerMinutes,
            pressureTriggered = snapshot.triggered,
            purgeEnabled = config.purgeEnabled,
            purgeAfterDays = config.purgeAfterDays,
            articles = articles.count(),
            bodiesInDb = bodies.countByContentHtmlIsNotNull(),
            excerptsOffloaded = articles.countByExcerptKeyIsNotNull(),
            articlesPerFeedCap = MAX_ARTICLES_PER_FEED,
        )
        return result
    }
}
