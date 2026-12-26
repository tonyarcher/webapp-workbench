package siloapi.web

import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.servlet.NoHandlerFoundException

class ApiException(val status: HttpStatusCode, message: String) : RuntimeException(message)

data class ErrorBody(val error: String)

@RestControllerAdvice
class ErrorAdvice {
    private val log = LoggerFactory.getLogger(javaClass)

    @ExceptionHandler(ApiException::class)
    fun handleApi(ex: ApiException): ResponseEntity<ErrorBody> {
        val body = ErrorBody(error = ex.message ?: "error")
        return ResponseEntity.status(ex.status).body(body)
    }

    @ExceptionHandler(NoHandlerFoundException::class, NoSuchElementException::class)
    fun handleMissing(): ResponseEntity<ErrorBody> =
        ResponseEntity.status(HttpStatus.NOT_FOUND).body(ErrorBody("not found"))

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun handleBadJson(): ResponseEntity<ErrorBody> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ErrorBody("Invalid JSON"))

    @ExceptionHandler(jakarta.validation.ConstraintViolationException::class)
    fun handleValidation(ex: jakarta.validation.ConstraintViolationException): ResponseEntity<ErrorBody> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ErrorBody("invalid request"))

    @ExceptionHandler(Exception::class)
    fun handleOther(ex: Exception): ResponseEntity<ErrorBody> {
        log.error("unhandled request service=silo-api errType={}", ex::class.simpleName, ex)
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(ErrorBody("internal error"))
    }
}
