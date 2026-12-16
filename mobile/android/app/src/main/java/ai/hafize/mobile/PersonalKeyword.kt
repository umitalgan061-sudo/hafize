package ai.hafize.mobile

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Personal "Hey Hafize" keyword model built on the phone from the owner's own
 * recordings. It is not a trained Turkish model: it compares the sound of what
 * is said with 3 to 5 samples the owner recorded with a tap, using MFCC
 * features and dynamic time warping. Only the features are kept (no audio),
 * in app-private storage that is excluded from backup, and nothing is sent to
 * any server. Its accuracy has not been measured, so it is always labelled
 * as personal and unmeasured, never as trained or ready.
 */
class MfccExtractor(
    private val sampleRate: Int = 16_000,
    private val fftSize: Int = 512,
    private val melBands: Int = 26,
    val coefficients: Int = 12,
) {
    init { require(fftSize and (fftSize - 1) == 0 && coefficients in 1 until melBands) { "mfcc" } }

    private val bins = fftSize / 2 + 1
    private val filters: Array<DoubleArray> = melFilters()
    private val dct: Array<DoubleArray> = Array(coefficients) { k ->
        DoubleArray(melBands) { n -> cos(PI * (k + 1) * (n + 0.5) / melBands) }
    }

    private fun mel(hz: Double) = 2595.0 * kotlin.math.log10(1.0 + hz / 700.0)
    private fun hz(mel: Double) = 700.0 * (Math.pow(10.0, mel / 2595.0) - 1.0)

    private fun melFilters(): Array<DoubleArray> {
        val low = mel(20.0)
        val high = mel(sampleRate / 2.0)
        val points = DoubleArray(melBands + 2) { hz(low + (high - low) * it / (melBands + 1)) }
        val bin = IntArray(points.size) { min(bins - 1, ((fftSize + 1) * points[it] / sampleRate).toInt()) }
        return Array(melBands) { m ->
            DoubleArray(bins) { k ->
                val left = bin[m]; val centre = bin[m + 1]; val right = bin[m + 2]
                when {
                    k < left || k > right -> 0.0
                    k <= centre -> if (centre == left) 1.0 else (k - left).toDouble() / (centre - left)
                    else -> if (right == centre) 1.0 else (right - k).toDouble() / (right - centre)
                }
            }
        }
    }

    /** MFCC coefficients 1..[coefficients] (c0, the loudness term, is left out). */
    fun features(frame: ShortArray): FloatArray {
        val re = DoubleArray(fftSize)
        val im = DoubleArray(fftSize)
        val n = min(frame.size, fftSize)
        var previous = 0.0
        for (i in 0 until n) {
            val sample = frame[i] / 32768.0
            val emphasised = sample - 0.97 * previous
            previous = sample
            val window = if (n > 1) 0.54 - 0.46 * cos(2 * PI * i / (n - 1)) else 1.0
            re[i] = emphasised * window
        }
        fft(re, im)
        val power = DoubleArray(bins) { re[it] * re[it] + im[it] * im[it] }
        val logMel = DoubleArray(melBands) { m ->
            var energy = 0.0
            val filter = filters[m]
            for (k in 0 until bins) energy += filter[k] * power[k]
            ln(energy + 1e-10)
        }
        return FloatArray(coefficients) { k ->
            var sum = 0.0
            for (m in 0 until melBands) sum += dct[k][m] * logMel[m]
            sum.toFloat()
        }
    }

    private fun fft(re: DoubleArray, im: DoubleArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { re[i] = re[j].also { re[j] = re[i] }; im[i] = im[j].also { im[j] = im[i] } }
        }
        var len = 2
        while (len <= n) {
            val angle = -2 * PI / len
            val wr = cos(angle); val wi = sin(angle)
            var start = 0
            while (start < n) {
                var cr = 1.0; var ci = 0.0
                for (k in 0 until len / 2) {
                    val a = start + k; val b = a + len / 2
                    val tr = re[b] * cr - im[b] * ci
                    val ti = re[b] * ci + im[b] * cr
                    re[b] = re[a] - tr; im[b] = im[a] - ti
                    re[a] += tr; im[a] += ti
                    val next = cr * wr - ci * wi
                    ci = cr * wi + ci * wr
                    cr = next
                }
                start += len
            }
            len = len shl 1
        }
    }
}

object KeywordMath {
    /** Subtracts the per-coefficient mean so microphone and room colouring cancel out. */
    fun normalise(frames: List<FloatArray>): List<FloatArray> {
        if (frames.isEmpty()) return frames
        val size = frames[0].size
        val mean = DoubleArray(size)
        for (f in frames) for (i in 0 until size) mean[i] += f[i].toDouble()
        for (i in 0 until size) mean[i] /= frames.size
        return frames.map { f -> FloatArray(size) { (f[it] - mean[it]).toFloat() } }
    }

    /**
     * Dynamic time warping distance, averaged over the path so long and short
     * words compare fairly. [bandRatio] limits how far the timing may stretch.
     */
    fun dtw(a: List<FloatArray>, b: List<FloatArray>, bandRatio: Double = 0.3): Double {
        if (a.isEmpty() || b.isEmpty()) return Double.POSITIVE_INFINITY
        val n = a.size; val m = b.size
        val band = max(kotlin.math.abs(n - m), (max(n, m) * bandRatio).roundToInt()) + 1
        val inf = Double.POSITIVE_INFINITY
        var prev = DoubleArray(m + 1) { inf }
        var cur = DoubleArray(m + 1) { inf }
        prev[0] = 0.0
        for (i in 1..n) {
            java.util.Arrays.fill(cur, inf)
            val centre = (i.toLong() * m / n).toInt()
            val from = max(1, centre - band); val to = min(m, centre + band)
            for (j in from..to) {
                var d = 0.0
                val x = a[i - 1]; val y = b[j - 1]
                for (k in x.indices) { val diff = x[k] - y[k]; d += diff * diff }
                cur[j] = sqrt(d) + min(prev[j - 1], min(prev[j], cur[j - 1]))
            }
            val swap = prev; prev = cur; cur = swap
        }
        return prev[m] / (n + m)
    }
}

/** Why a recording was not added as a sample. */
enum class EnrollmentProblem { TOO_SHORT, TOO_LONG, TOO_DIFFERENT, FULL }

sealed class EnrollmentResult {
    data class Added(val samples: Int) : EnrollmentResult()
    data class Rejected(val problem: EnrollmentProblem) : EnrollmentResult()
}

/**
 * The owner's recorded samples and the match threshold derived from how much
 * they differ from each other. Immutable; [add] returns a new set.
 */
class PersonalKeywordModel private constructor(
    val templates: List<List<FloatArray>>,
    val coefficients: Int,
) {
    val ready: Boolean get() = templates.size >= MIN_SAMPLES

    /**
     * Largest distance from any sample to its nearest other sample, with a
     * margin. A new utterance must be at least this close to some sample.
     */
    val threshold: Double by lazy {
        if (templates.size < 2) Double.NaN
        else templates.indices.maxOf { i -> nearest(templates[i], i) } * THRESHOLD_MARGIN
    }

    private fun nearest(sample: List<FloatArray>, skip: Int): Double =
        templates.indices.filter { it != skip }.minOf { KeywordMath.dtw(sample, templates[it]) }

    /** Speech frames of one recording, already trimmed to the spoken part. */
    fun add(features: List<FloatArray>): Pair<PersonalKeywordModel, EnrollmentResult> {
        if (templates.size >= MAX_SAMPLES) return this to EnrollmentResult.Rejected(EnrollmentProblem.FULL)
        if (features.size < MIN_FRAMES) return this to EnrollmentResult.Rejected(EnrollmentProblem.TOO_SHORT)
        if (features.size > MAX_FRAMES) return this to EnrollmentResult.Rejected(EnrollmentProblem.TOO_LONG)
        require(features.all { it.size == coefficients }) { "coefficients" }
        val sample = KeywordMath.normalise(features)
        if (templates.size >= 2) {
            // Compare against how the existing samples differ among themselves, so
            // a cough, another word or a noisy take does not lower the bar for all.
            val spread = templates.indices.map { nearest(templates[it], it) }.sorted()
            val median = spread[spread.size / 2]
            val distance = templates.minOf { KeywordMath.dtw(sample, it) }
            if (distance > median * OUTLIER_FACTOR) return this to EnrollmentResult.Rejected(EnrollmentProblem.TOO_DIFFERENT)
        }
        val next = PersonalKeywordModel(templates + listOf(sample), coefficients)
        return next to EnrollmentResult.Added(next.templates.size)
    }

    fun encode(): ByteArray {
        val bytes = ByteArrayOutputStream()
        DataOutputStream(bytes).use { out ->
            out.writeInt(MAGIC)
            out.writeInt(VERSION)
            out.writeInt(coefficients)
            out.writeInt(templates.size)
            for (t in templates) {
                out.writeInt(t.size)
                for (f in t) for (v in f) out.writeFloat(v)
            }
        }
        return bytes.toByteArray()
    }

    companion object {
        const val MIN_SAMPLES = 3
        const val MAX_SAMPLES = 5
        /** 20 ms frames: 0.3 s to 2.4 s of speech. */
        const val MIN_FRAMES = 15
        const val MAX_FRAMES = 120
        const val THRESHOLD_MARGIN = 1.25
        const val OUTLIER_FACTOR = 2.5
        private const val MAGIC = 0x485a4b57 // "HZKW"
        private const val VERSION = 1

        fun empty(coefficients: Int = 12) = PersonalKeywordModel(emptyList(), coefficients)

        /** Null when the bytes are not a valid model; a damaged file never counts as a model. */
        fun decode(bytes: ByteArray): PersonalKeywordModel? = runCatching {
            DataInputStream(ByteArrayInputStream(bytes)).use { input ->
                if (input.readInt() != MAGIC || input.readInt() != VERSION) return null
                val coefficients = input.readInt()
                val count = input.readInt()
                if (coefficients !in 1..25 || count !in 0..MAX_SAMPLES) return null
                val templates = List(count) {
                    val frames = input.readInt()
                    if (frames !in MIN_FRAMES..MAX_FRAMES) return null
                    List(frames) { FloatArray(coefficients) { input.readFloat().also { v -> if (!v.isFinite()) return null } } }
                }
                if (input.read() != -1) return null
                PersonalKeywordModel(templates, coefficients)
            }
        }.getOrNull()
    }
}

/** Reads and writes the model in the app's private files directory only. */
class PersonalModelFile(filesDir: File) {
    val file = File(File(filesDir, "wake"), "hey-hafize.hzkw")

    fun load(): PersonalKeywordModel? =
        try {
            if (!file.isFile || file.length() > 1_000_000) null else PersonalKeywordModel.decode(file.readBytes())
        } catch (_: java.io.IOException) { null }

    fun save(model: PersonalKeywordModel) {
        file.parentFile?.mkdirs()
        val temp = File(file.parentFile, file.name + ".tmp")
        try {
            temp.writeBytes(model.encode())
            java.nio.file.Files.move(temp.toPath(), file.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE,
                java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        } finally { temp.delete() }
    }

    fun delete(): Boolean {
        val temp = File(file.parentFile, file.name + ".tmp")
        return (!temp.exists() || temp.delete()) && (!file.exists() || file.delete())
    }
}

/**
 * Turns frames from a tap-started recording into the spoken part only, using
 * the same voice activity detector as listening.
 */
object EnrollmentRecorder {
    fun speechFeatures(frames: List<ShortArray>, extractor: MfccExtractor = MfccExtractor()): List<FloatArray> {
        val vad = VoiceActivityDetector(hangoverFrames = 2)
        // Let the detector learn the room for the first few frames before judging.
        val speech = frames.map { vad.accept(it) }
        val first = speech.indexOfFirst { it }
        val last = speech.indexOfLast { it }
        if (first < 0) return emptyList()
        return frames.subList(first, last + 1).map { extractor.features(it) }
    }
}

/**
 * [KeywordSpotter] backed by a [PersonalKeywordModel]. During speech it keeps the
 * latest features and compares the most recent stretch with every sample.
 * The score is 0.8 exactly at the model's threshold, higher when closer.
 */
class PersonalKeywordSpotter(
    private val model: PersonalKeywordModel,
    private val extractor: MfccExtractor = MfccExtractor(coefficients = model.coefficients),
) : KeywordSpotter {
    override val available: Boolean = model.ready && model.threshold.isFinite() && model.threshold > 0
    private val longest = model.templates.maxOfOrNull { it.size } ?: 0
    private val shortest = model.templates.minOfOrNull { it.size } ?: 0
    private val capacity = (longest * 1.2).roundToInt() + 1
    private val buffer = ArrayDeque<FloatArray>()
    var comparisons = 0L
        private set

    override fun score(frame: ShortArray): Float? {
        if (!available) return null
        buffer.addLast(extractor.features(frame))
        while (buffer.size > capacity) buffer.removeFirst()
        if (buffer.size < (shortest * 0.8).toInt()) return 0f
        var best = Double.POSITIVE_INFINITY
        // Multiple samples commonly have the same length. Normalise once per
        // window per frame, then compare that window against each template.
        val windows = mutableMapOf<Int, List<FloatArray>>()
        for (t in model.templates) {
            for (scale in WINDOW_SCALES) {
                val length = (t.size * scale).roundToInt()
                if (length < 1 || length > buffer.size) continue
                val window = windows.getOrPut(length) { KeywordMath.normalise(buffer.takeLast(length)) }
                comparisons++
                best = min(best, KeywordMath.dtw(window, t))
            }
        }
        if (!best.isFinite()) return 0f
        return min(1.0, 0.8 * model.threshold / max(best, 1e-9)).toFloat()
    }

    override fun reset() { buffer.clear() }

    companion object {
        private val WINDOW_SCALES = doubleArrayOf(0.85, 1.0, 1.15)

        /** The owner's model, or [MissingKeywordModel] when there are fewer than 3 valid samples. */
        fun load(filesDir: File): KeywordSpotter {
            val model = PersonalModelFile(filesDir).load() ?: return MissingKeywordModel
            val spotter = PersonalKeywordSpotter(model)
            return if (spotter.available) spotter else MissingKeywordModel
        }
    }
}
