package ai.hafize.mobile

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class WakeEngineTest {
    private fun tone(amplitude: Double, size: Int = 320) =
        ShortArray(size) { (amplitude * 32767 * sin(2 * PI * 440 * it / 16000.0)).toInt().toShort() }
    private val silence = ShortArray(320)
    private val quiet = tone(0.0005)
    private val speech = tone(0.3)

    private class FakeSpotter(var value: Float) : KeywordSpotter {
        override val available = true
        var calls = 0
        override fun score(frame: ShortArray): Float? { calls++; return value }
    }

    @Test fun neverMatchesSyllablesFromDifferentSpeechSegments() {
        var buffered = 0
        val model = object : KeywordSpotter {
            override val available = true
            override fun score(frame: ShortArray): Float {
                if (frame === speech) buffered++
                return if (buffered >= 6) 1f else 0f
            }
            override fun reset() { buffered = 0 }
        }
        val engine = WakeEngine(model, verifier = WakeVerifier(confirmFrames = 1))
        engine.enable()
        repeat(4) { assertFalse(engine.accept(speech)) }
        repeat(20) { assertFalse(engine.accept(silence)) }
        repeat(5) { assertFalse(engine.accept(speech)) }
        assertTrue(engine.accept(speech))
    }

    @Test fun missingModelNeverClaimsReady() {
        var woke = 0
        val engine = WakeEngine(onWake = { woke++ })
        assertEquals(WakeStatus.DISABLED, engine.status)
        engine.enable()
        assertEquals(WakeStatus.MODEL_MISSING, engine.status)
        repeat(50) { assertFalse(engine.accept(speech)) }
        assertEquals(0, woke)
        assertEquals(0L, engine.frames)
    }

    @Test fun vadSeparatesSilenceFromSpeech() {
        val vad = VoiceActivityDetector(hangoverFrames = 0)
        repeat(20) { assertFalse(vad.accept(quiet)) }
        assertTrue(vad.accept(speech))
        assertTrue(vad.levelDb(silence) < -100)
    }

    @Test fun spotterRunsOnlyDuringSpeech() {
        val spotter = FakeSpotter(0.99f)
        val engine = WakeEngine(spotter, VoiceActivityDetector(hangoverFrames = 0))
        engine.enable()
        repeat(100) { engine.accept(quiet) }
        assertEquals(0, spotter.calls)
        assertEquals(0L, engine.wakes)
    }

    @Test fun wakesOnceAfterConfirmationThenCoolsDown() {
        val spotter = FakeSpotter(0.95f)
        var woke = 0
        val engine = WakeEngine(spotter, VoiceActivityDetector(hangoverFrames = 0), WakeVerifier(0.8f, 3, 20)) { woke++ }
        engine.enable()
        assertFalse(engine.accept(speech))
        assertFalse(engine.accept(speech))
        assertTrue(engine.accept(speech))
        assertEquals(WakeStatus.COOLDOWN, engine.status)
        repeat(19) { assertFalse(engine.accept(speech)) }
        assertEquals(1, woke)
    }

    @Test fun lowScoresAndBrokenStreaksDoNotWake() {
        val verifier = WakeVerifier(0.8f, 3, 0)
        assertFalse(verifier.accept(0.9f)); assertFalse(verifier.accept(0.9f))
        assertFalse(verifier.accept(0.5f))
        assertFalse(verifier.accept(0.9f)); assertFalse(verifier.accept(0.9f))
        assertTrue(verifier.accept(0.9f))
        repeat(10) { assertFalse(verifier.accept(0.79f)) }
    }

    @Test fun disableStopsProcessing() {
        val spotter = FakeSpotter(0.99f)
        val engine = WakeEngine(spotter, VoiceActivityDetector(hangoverFrames = 0), WakeVerifier(0.8f, 1, 0))
        engine.enable(); engine.disable()
        assertFalse(engine.accept(speech))
        assertEquals(0, spotter.calls)
        assertEquals(WakeStatus.DISABLED, engine.status)
    }
}
