package ai.hafize.mobile

import android.content.res.AssetManager
import java.io.ByteArrayInputStream
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import kotlin.math.exp
import kotlin.math.sqrt

/**
 * Loader and scorer for a trained "Hey Hafize" model made by mobile/wake-model/hey_hafize.py.
 *
 * No trained model is bundled today. A model is used only when its file matches the SHA-256 in its
 * card and the card's measurements pass the gates below, which the app keeps on its own so that a
 * card cannot lower them. A synthetic, under-measured or altered model is refused with a reason
 * and the app falls back to the owner's personal samples, which stay labelled as unmeasured.
 */
object TrainedKeywordGates {
    const val MIN_POSITIVE_SPEAKERS = 20
    const val MIN_POSITIVE_TEST_CLIPS = 100
    const val MIN_NEGATIVE_HOURS = 5.0
    const val MAX_FALSE_REJECT_RATE = 0.10
    const val MAX_FALSE_ACCEPTS_PER_HOUR = 0.5
    const val FORMAT = 1
}

enum class ModelRefusal { MISSING, UNREADABLE, CHECKSUM_MISMATCH, WRONG_FORMAT, SYNTHETIC, TOO_FEW_SPEAKERS, TOO_FEW_TEST_CLIPS, TOO_LITTLE_NEGATIVE_AUDIO, TOO_MANY_MISSES, TOO_MANY_FALSE_WAKES }

sealed class TrainedModelResult {
    data class Loaded(val model: TrainedKeywordModel, val card: Map<String, String>) : TrainedModelResult()
    data class Refused(val reason: ModelRefusal) : TrainedModelResult()
}

class TrainedKeywordModel(
    val window: Int,
    val segments: Int,
    val coefficients: Int,
    private val mean: FloatArray,
    private val scale: FloatArray,
    private val w1: Array<FloatArray>,
    private val b1: FloatArray,
    private val w2: FloatArray,
    private val b2: Float,
) {
    val dimension = segments * coefficients + coefficients

    /** WINDOW x COEFFS features -> mean-normalised, segment-pooled vector (hey_hafize.pooled). */
    fun pool(frames: List<FloatArray>): FloatArray {
        require(frames.size == window) { "window" }
        val centred = KeywordMath.normalise(frames)
        val out = FloatArray(dimension)
        val size = window / segments
        for (s in 0 until segments) for (c in 0 until coefficients) {
            var sum = 0.0
            for (f in s * size until (s + 1) * size) sum += centred[f][c]
            out[s * coefficients + c] = (sum / size).toFloat()
        }
        for (c in 0 until coefficients) {
            var sum = 0.0
            for (f in centred) sum += f[c].toDouble() * f[c]
            out[segments * coefficients + c] = sqrt(sum / window).toFloat()
        }
        return out
    }

    fun score(features: FloatArray): Float {
        var logit = b2.toDouble()
        for (h in w1.indices) {
            var sum = b1[h].toDouble()
            val row = w1[h]
            for (i in 0 until dimension) sum += row[i] * ((features[i] - mean[i]) / scale[i]).toDouble()
            if (sum > 0) logit += sum * w2[h]
        }
        return (1.0 / (1.0 + exp(-logit))).toFloat()
    }

    companion object {
        private val MAGIC = byteArrayOf('H'.code.toByte(), 'K'.code.toByte(), 'W'.code.toByte(), 'S'.code.toByte())

        fun decode(bytes: ByteArray): TrainedKeywordModel? = runCatching {
            DataInputStream(ByteArrayInputStream(bytes)).use { input ->
                val magic = ByteArray(4).also { input.readFully(it) }
                if (!magic.contentEquals(MAGIC)) return null
                if (input.readInt() != TrainedKeywordGates.FORMAT) return null
                val window = input.readInt(); val segments = input.readInt(); val coefficients = input.readInt(); val hidden = input.readInt()
                if (window !in 10..400 || segments !in 1..window || window % segments != 0 || coefficients !in 1..40 || hidden !in 1..256) return null
                val dimension = segments * coefficients + coefficients
                val mean = FloatArray(dimension) { input.readFloat() }
                val scale = FloatArray(dimension) { input.readFloat() }
                if (scale.any { !(it > 0f) }) return null
                val rowScale = FloatArray(hidden) { input.readFloat() }
                val w1 = Array(hidden) { h -> FloatArray(dimension) { input.readByte().toFloat() * rowScale[h] } }
                val b1 = FloatArray(hidden) { input.readFloat() }
                val w2 = FloatArray(hidden) { input.readFloat() }
                val b2 = input.readFloat()
                if (input.read() != -1) return null
                TrainedKeywordModel(window, segments, coefficients, mean, scale, w1, b1, w2, b2)
            }
        }.getOrNull()

        fun parseCard(text: String): Map<String, String> = text.lineSequence()
            .map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("#") && it.contains('=') }
            .associate { it.substringBefore('=').trim() to it.substringAfter('=').trim() }

        fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

        /** Verifies the file against its card and the app's own gates before anything is loaded. */
        fun verify(modelBytes: ByteArray?, cardText: String?): TrainedModelResult {
            if (modelBytes == null || cardText == null) return TrainedModelResult.Refused(ModelRefusal.MISSING)
            val card = parseCard(cardText)
            if (card["sha256"]?.lowercase() != sha256(modelBytes)) return TrainedModelResult.Refused(ModelRefusal.CHECKSUM_MISMATCH)
            if (card["format"]?.toIntOrNull() != TrainedKeywordGates.FORMAT) return TrainedModelResult.Refused(ModelRefusal.WRONG_FORMAT)
            if (card["synthetic"] != "false") return TrainedModelResult.Refused(ModelRefusal.SYNTHETIC)
            val number = { key: String -> card[key]?.toDoubleOrNull()?.takeIf { it.isFinite() } }
            if ((number("positiveSpeakers") ?: 0.0) < TrainedKeywordGates.MIN_POSITIVE_SPEAKERS) return TrainedModelResult.Refused(ModelRefusal.TOO_FEW_SPEAKERS)
            if ((number("positiveTestClips") ?: 0.0) < TrainedKeywordGates.MIN_POSITIVE_TEST_CLIPS) return TrainedModelResult.Refused(ModelRefusal.TOO_FEW_TEST_CLIPS)
            if ((number("negativeHours") ?: 0.0) < TrainedKeywordGates.MIN_NEGATIVE_HOURS) return TrainedModelResult.Refused(ModelRefusal.TOO_LITTLE_NEGATIVE_AUDIO)
            if ((number("falseRejectRate") ?: 1.0) > TrainedKeywordGates.MAX_FALSE_REJECT_RATE) return TrainedModelResult.Refused(ModelRefusal.TOO_MANY_MISSES)
            if ((number("falseAcceptsPerHour") ?: Double.MAX_VALUE) > TrainedKeywordGates.MAX_FALSE_ACCEPTS_PER_HOUR) return TrainedModelResult.Refused(ModelRefusal.TOO_MANY_FALSE_WAKES)
            val model = decode(modelBytes) ?: return TrainedModelResult.Refused(ModelRefusal.UNREADABLE)
            return TrainedModelResult.Loaded(model, card)
        }
    }
}

/** [KeywordSpotter] over a verified trained model: scores the latest window of frames during speech. */
class TrainedKeywordSpotter(
    private val model: TrainedKeywordModel,
    private val extractor: MfccExtractor = MfccExtractor(coefficients = model.coefficients),
) : KeywordSpotter {
    override val available = true
    private val buffer = ArrayDeque<FloatArray>()

    override fun score(frame: ShortArray): Float? {
        buffer.addLast(extractor.features(frame))
        while (buffer.size > model.window) buffer.removeFirst()
        if (buffer.size < model.window) return 0f
        return model.score(model.pool(buffer.toList()))
    }

    override fun reset() { buffer.clear() }
}

/** Picks the wake model: a verified trained model from the app's assets, else the owner's personal samples. */
object WakeModels {
    const val MODEL_ASSET = "wake/hey-hafize.hkws"
    const val CARD_ASSET = "wake/hey-hafize.card"

    private fun asset(assets: AssetManager, name: String): ByteArray? = try { assets.open(name).use { it.readBytes() } } catch (_: IOException) { null }

    fun trained(assets: AssetManager): TrainedModelResult =
        TrainedKeywordModel.verify(asset(assets, MODEL_ASSET), asset(assets, CARD_ASSET)?.toString(Charsets.UTF_8))

    fun load(assets: AssetManager, filesDir: File): KeywordSpotter = when (val result = trained(assets)) {
        is TrainedModelResult.Loaded -> TrainedKeywordSpotter(result.model)
        is TrainedModelResult.Refused -> PersonalKeywordSpotter.load(filesDir)
    }
}
