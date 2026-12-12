package eightballapi

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication

@SpringBootApplication
class EightballApiApplication

fun main(args: Array<String>) {
    runApplication<EightballApiApplication>(*args)
}
