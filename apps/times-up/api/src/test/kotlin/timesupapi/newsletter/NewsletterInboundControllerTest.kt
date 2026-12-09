package timesupapi.newsletter

import org.mockito.kotlin.any
import org.mockito.kotlin.argumentCaptor
import org.mockito.kotlin.mock
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import timesupapi.platform.ErrorAdvice
import kotlin.test.Test

class NewsletterInboundControllerTest {
    private val service: NewsletterService = mock()
    private val mapper = com.fasterxml.jackson.databind.ObjectMapper()
        .registerModule(com.fasterxml.jackson.module.kotlin.KotlinModule.Builder().build())
    private val mvc: MockMvc = MockMvcBuilders.standaloneSetup(NewsletterInboundController(service, mapper))
        .setControllerAdvice(ErrorAdvice())
        .build()

    @Test
    fun jsonWebhookDelegates() {
        whenever(service.receive(any(), any())).thenReturn(InboundResult("ingested"))
        val body = """{"fromAddress":"a@b.c","fromName":"A","subject":"Hi","messageId":"m1","textBody":"hello"}"""
        mvc.perform(
            post("/newsletter/inbound/tok123").contentType(MediaType.APPLICATION_JSON).content(body),
        ).andExpect(status().isOk).andExpect(jsonPath("$.status").value("ingested"))
        val captor = argumentCaptor<InboundMail>()
        verify(service).receive(any(), captor.capture())
        assert(captor.firstValue.fromAddress == "a@b.c")
        assert(captor.firstValue.subject == "Hi")
    }

    @Test
    fun oversizeBodiesRejectedBeforeParseOrService() {
        val big = "x".repeat(2_000_001)
        val jsonStatus = mvc.perform(
            post("/newsletter/inbound/tok123").contentType(MediaType.APPLICATION_JSON).content(big),
        ).andReturn().response.status
        val rawStatus = mvc.perform(
            post("/newsletter/inbound/tok123").contentType("message/rfc822").content(big),
        ).andReturn().response.status
        assert(jsonStatus == 413) { "json status $jsonStatus" }
        assert(rawStatus == 413) { "raw status $rawStatus" }
        verify(service, org.mockito.kotlin.never()).receive(any(), any())
    }

    @Test
    fun malformedJsonIs400() {
        mvc.perform(
            post("/newsletter/inbound/tok123").contentType(MediaType.APPLICATION_JSON).content("{not json"),
        ).andExpect(status().isBadRequest).andExpect(jsonPath("$.error").value("Invalid JSON"))
        verify(service, org.mockito.kotlin.never()).receive(any(), any())
    }

    @Test
    fun rawMimeDelegatesParsed() {
        whenever(service.receive(any(), any())).thenReturn(InboundResult("pending"))
        val raw = """From: Alice <alice@x.io>
Subject: Raw issue

raw body"""
        mvc.perform(
            post("/newsletter/inbound/tok123").contentType("message/rfc822").content(raw),
        ).andExpect(status().isOk).andExpect(jsonPath("$.status").value("pending"))
        val captor = argumentCaptor<InboundMail>()
        verify(service).receive(any(), captor.capture())
        assert(captor.firstValue.fromAddress == "alice@x.io")
        assert(captor.firstValue.textBody?.contains("raw body") == true)
    }
}
