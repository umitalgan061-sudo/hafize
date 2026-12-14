package ai.hafize.mobile
import org.junit.Assert.*
import org.junit.Test

class SpeechTextTest {
    @Test fun shortTextIsOnePiece() {
        assertEquals(listOf("Pil: %80"), SpeechText.chunks("  Pil:\n %80 "))
        assertEquals(emptyList<String>(), SpeechText.chunks("   "))
    }
    @Test fun longTextBreaksAtSentenceEnds() {
        val sentence = "Bu bir deneme cümlesidir. "
        val parts = SpeechText.chunks(sentence.repeat(10), max = 60)
        assertTrue(parts.all { it.length <= 60 })
        assertTrue(parts.all { it.endsWith(".") })
        assertEquals(sentence.repeat(10).trim(), parts.joinToString(" "))
    }
    @Test fun noSentenceEndFallsBackToWords() {
        val text = (1..40).joinToString(" ") { "kelime$it" }
        val parts = SpeechText.chunks(text, max = 50)
        assertTrue(parts.all { it.length <= 50 })
        assertEquals(text, parts.joinToString(" "))
    }
    @Test fun oneHugeWordIsStillCut() {
        val parts = SpeechText.chunks("a".repeat(130), max = 50)
        assertEquals(listOf(50, 50, 30), parts.map { it.length })
    }
    @Test fun voiceChangeStopsRemainingChunks() {
        var local = true
        var stopped = false
        val sent = mutableListOf<String>()
        val accepted = queueLocalReply(listOf("bir", "iki"), { local }, { part, _ ->
            sent += part
            local = false
            true
        }, { stopped = true })
        assertFalse(accepted)
        assertTrue(stopped)
        assertEquals(listOf("bir"), sent)
    }
    @Test fun reportsQueueRejectionAndFlushesOnlyFirstChunk() {
        val modes = mutableListOf<Boolean>()
        var stopped = false
        assertFalse(queueLocalReply(listOf("bir", "iki", "üç"), { true }, { _, first ->
            modes += first
            first
        }, { stopped = true }))
        assertEquals(listOf(true, false), modes)
        assertTrue(stopped)
    }
}
