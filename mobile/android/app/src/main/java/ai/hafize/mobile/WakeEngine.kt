package ai.hafize.mobile

import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

/**
 * On-device "Hey Hafize" pipeline: voice activity detection, keyword spotting
 * and wake verification. It only reads 16 kHz, 16-bit mono PCM frames handed
 * to it and has no network access, so no audio leaves the device from here.
 *
 * A keyword model is not bundled. Without one the engine reports
 * [WakeStatus.MODEL_MISSING] and never claims to be ready.
 */
enum class WakeStatus { DISABLED, MODEL_MISSING, LISTENING, SPEECH, COOLDOWN }

/** Energy based voice activity detector with an adaptive noise floor. */
class VoiceActivityDetector(
    private val marginDb: Double = 12.0,
    private val minLevelDb: Double = -55.0,
    private val hangoverFrames: Int = 8,
) {
    var noiseFloorDb = -70.0
        private set
    private var hangover = 0

    fun levelDb(frame: ShortArray): Double {
        if (frame.isEmpty()) return -120.0
        var sum = 0.0
        for (s in frame) sum += s.toDouble() * s.toDouble()
        val rms = sqrt(sum / frame.size) / 32768.0
        return if (rms <= 0.0) -120.0 else 20.0 * log10(rms)
    }

    /** True while speech is present, held for [hangoverFrames] after it ends. */
    fun accept(frame: ShortArray): Boolean {
        val level = levelDb(frame)
        val loud = level >= max(minLevelDb, noiseFloorDb + marginDb)
        if (loud) {
            hangover = hangoverFrames
        } else {
            // Track the background slowly; rise slower than fall so speech does
            // not pull the floor up.
            val rate = if (level > noiseFloorDb) 0.02 else 0.2
            noiseFloorDb += (level - noiseFloorDb) * rate
            if (hangover > 0) hangover--
        }
        return loud || hangover > 0
    }
}

/** A keyword model. [score] returns a probability in 0..1, or null if unavailable. */
interface KeywordSpotter {
    val available: Boolean
    fun score(frame: ShortArray): Float?
    fun reset() {}
}

/** Stands in until a trained Turkish "Hey Hafize" model is installed. */
object MissingKeywordModel : KeywordSpotter {
    override val available = false
    override fun score(frame: ShortArray): Float? = null
}

/**
 * Requires [confirmFrames] consecutive scores at or above [threshold] before a
 * wake, then ignores everything for [cooldownFrames] to limit false repeats.
 */
class WakeVerifier(
    private val threshold: Float = 0.8f,
    private val confirmFrames: Int = 3,
    private val cooldownFrames: Int = 60,
) {
    init {
        require(threshold in 0f..1f) { "threshold" }
        require(confirmFrames >= 1 && cooldownFrames >= 0) { "frames" }
    }
    private var streak = 0
    var cooldown = 0
        private set

    fun accept(score: Float?): Boolean {
        if (cooldown > 0) { cooldown--; streak = 0; return false }
        streak = if (score != null && score >= threshold) streak + 1 else 0
        if (streak < confirmFrames) return false
        streak = 0
        cooldown = cooldownFrames
        return true
    }

    fun tick() { if (cooldown > 0) cooldown-- }
    fun reset() { streak = 0; cooldown = 0 }
}

class WakeEngine(
    private val spotter: KeywordSpotter = MissingKeywordModel,
    private val vad: VoiceActivityDetector = VoiceActivityDetector(),
    private val verifier: WakeVerifier = WakeVerifier(),
    private val onWake: () -> Unit = {},
) {
    var enabled = false
        private set
    /** How often the keyword model actually ran; it only runs during speech. */
    var spotterCalls = 0L
        private set
    var frames = 0L
        private set
    var wakes = 0L
        private set
    private var lastSpeech = false

    val status: WakeStatus
        get() = when {
            !enabled -> WakeStatus.DISABLED
            !spotter.available -> WakeStatus.MODEL_MISSING
            verifier.cooldown > 0 -> WakeStatus.COOLDOWN
            lastSpeech -> WakeStatus.SPEECH
            else -> WakeStatus.LISTENING
        }

    fun enable() { enabled = true }
    fun disable() {
        enabled = false
        lastSpeech = false
        verifier.reset()
        spotter.reset()
    }

    /** Feed one PCM frame. Returns true when this frame completed a wake. */
    fun accept(frame: ShortArray): Boolean {
        if (!enabled || !spotter.available) return false
        frames++
        val speaking = vad.accept(frame)
        if (lastSpeech && !speaking) spotter.reset()
        lastSpeech = speaking
        if (!lastSpeech) {
            verifier.tick()
            if (verifier.cooldown == 0) verifier.accept(null)
            return false
        }
        spotterCalls++
        val woke = verifier.accept(spotter.score(frame))
        if (woke) {
            wakes++
            spotter.reset()
            onWake()
        }
        return woke
    }
}
