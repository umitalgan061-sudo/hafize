package ai.hafize.mobile

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.abs
import kotlin.math.max

class TrainedKeywordTest {
    private val golden: Map<String, String> by lazy {
        val text = javaClass.classLoader!!.getResourceAsStream("wake-golden.txt")!!.bufferedReader().readText()
        TrainedKeywordModel.parseCard(text)
    }
    private fun shorts(text: String) = text.split(',').map { it.trim().toInt().toShort() }.toShortArray()
    private fun hex(text: String) = ByteArray(text.length / 2) { text.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private fun card(sha: String, vararg overrides: Pair<String, String>): String {
        val values = linkedMapOf("format" to "1", "sha256" to sha, "synthetic" to "false", "positiveSpeakers" to "24", "positiveTestClips" to "150",
            "negativeHours" to "6.5", "falseRejectRate" to "0.06", "falseAcceptsPerHour" to "0.3", "threshold" to "0.8")
        for ((key, value) in overrides) values[key] = value
        return values.entries.joinToString("\n") { "${it.key}=${it.value}" }
    }

    @Test fun mfccMatchesThePythonPipeline() {
        val expected = golden.getValue("mfcc").split(',').map { it.toFloat() }
        val actual = MfccExtractor().features(shorts(golden.getValue("frame")))
        assertEquals(expected.size, actual.size)
        for (i in expected.indices) assertTrue("coefficient $i: ${actual[i]} vs ${expected[i]}", abs(actual[i] - expected[i]) <= 1e-3f * max(1f, abs(expected[i])))
    }

    @Test fun scoreMatchesThePythonPipeline() {
        val model = TrainedKeywordModel.decode(hex(golden.getValue("model")))!!
        val spotter = TrainedKeywordSpotter(model)
        var last: Float? = null
        for (frame in golden.getValue("window").split(';')) last = spotter.score(shorts(frame))
        assertEquals(golden.getValue("score").toFloat(), last!!, 2e-3f)
    }

    @Test fun refusesAnythingThatFailsItsChecks() {
        val bytes = hex(golden.getValue("model"))
        val sha = TrainedKeywordModel.sha256(bytes)
        assertTrue(TrainedKeywordModel.verify(bytes, card(sha)) is TrainedModelResult.Loaded)
        fun refusal(modelBytes: ByteArray?, text: String?) = (TrainedKeywordModel.verify(modelBytes, text) as TrainedModelResult.Refused).reason
        assertEquals(ModelRefusal.MISSING, refusal(null, card(sha)))
        assertEquals(ModelRefusal.MISSING, refusal(bytes, null))
        assertEquals(ModelRefusal.CHECKSUM_MISMATCH, refusal(bytes.copyOf().also { it[it.size - 1] = (it[it.size - 1] + 1).toByte() }, card(sha)))
        assertEquals(ModelRefusal.WRONG_FORMAT, refusal(bytes, card(sha, "format" to "2")))
        assertEquals(ModelRefusal.SYNTHETIC, refusal(bytes, card(sha, "synthetic" to "true")))
        assertEquals(ModelRefusal.SYNTHETIC, refusal(bytes, card(sha).replace("synthetic=false\n", "")))
        assertEquals(ModelRefusal.TOO_FEW_SPEAKERS, refusal(bytes, card(sha, "positiveSpeakers" to "19")))
        assertEquals(ModelRefusal.TOO_FEW_TEST_CLIPS, refusal(bytes, card(sha, "positiveTestClips" to "99")))
        assertEquals(ModelRefusal.TOO_LITTLE_NEGATIVE_AUDIO, refusal(bytes, card(sha, "negativeHours" to "4.9")))
        assertEquals(ModelRefusal.TOO_MANY_MISSES, refusal(bytes, card(sha, "falseRejectRate" to "0.2")))
        assertEquals(ModelRefusal.TOO_MANY_FALSE_WAKES, refusal(bytes, card(sha, "falseAcceptsPerHour" to "NaN")))
        // A card that claims looser gates of its own changes nothing: the app keeps its own.
        assertEquals(ModelRefusal.TOO_MANY_FALSE_WAKES, refusal(bytes, card(sha, "falseAcceptsPerHour" to "2", "maxFalseAcceptsPerHour" to "5")))
        val truncated = bytes.copyOf(bytes.size - 4)
        assertEquals(ModelRefusal.UNREADABLE, refusal(truncated, card(TrainedKeywordModel.sha256(truncated))))
    }

    @Test fun waitsForAFullWindowAndResets() {
        val model = TrainedKeywordModel.decode(hex(golden.getValue("model")))!!
        val spotter = TrainedKeywordSpotter(model)
        val frames = golden.getValue("window").split(';').map { shorts(it) }
        for (frame in frames.dropLast(1)) assertEquals(0f, spotter.score(frame))
        assertTrue(spotter.score(frames.last())!! > 0f)
        spotter.reset()
        assertEquals(0f, spotter.score(frames.last()))
    }
}
