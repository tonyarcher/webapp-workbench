package timesupapi
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableScheduling
import timesupapi.platform.log.log

@SpringBootApplication
@EnableScheduling
class TimesUpApiApplication

fun main(args: Array<String>) {
    runApplication<TimesUpApiApplication>(*args)
    // Boot proof in Grafana (msg:ready), emitted only after Flyway and the
    // web server are up, so a missing line means the deploy never landed.
    log("times-up-api", "info", "ready")
}
