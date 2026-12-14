package ai.hafize.mobile

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.os.Handler
import android.os.Looper

/** Splits a reply into pieces a speech engine accepts, preferring sentence ends over word ends. */
object SpeechText {
    fun chunks(text: String, max: Int = 3000): List<String> {
        require(max >= 20)
        var rest = text.replace(Regex("\\s+"), " ").trim()
        val out = mutableListOf<String>()
        while (rest.length > max) {
            val window = rest.substring(0, max)
            val sentence = listOf(". ", "? ", "! ", "; ").maxOf { window.lastIndexOf(it) }
            val word = window.lastIndexOf(' ')
            val cut = when {
                sentence >= max / 3 -> sentence + 1
                word >= max / 3 -> word
                else -> max
            }
            out += rest.substring(0, cut).trim()
            rest = rest.substring(cut).trim()
        }
        if (rest.isNotEmpty()) out += rest
        return out
    }
}

/** Stop a partially queued reply if the selected engine voice changes or rejects a chunk. */
internal fun queueLocalReply(
    parts: List<String>,
    voiceIsLocal: () -> Boolean,
    enqueue: (String, Boolean) -> Boolean,
    stop: () -> Unit
): Boolean {
    if (parts.isEmpty()) return false
    for ((index, part) in parts.withIndex()) {
        if (!voiceIsLocal() || !enqueue(part, index == 0)) {
            stop()
            return false
        }
    }
    return true
}

/**
 * Reads replies aloud with an installed on-device Turkish voice. It never picks a voice that
 * needs the network, so no reply text leaves the phone for speech. Off unless the user turns it on.
 */
class ReplySpeaker(context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private var selectedVoice: String? = null
    private var closed = false
    private val tts = TextToSpeech(context.applicationContext) { status -> main.post { onInit(status) } }

    private fun usable(voice: Voice) = voice.locale.language == "tr" && !voice.isNetworkConnectionRequired &&
        !voice.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)

    private fun onInit(status: Int) {
        if (closed || status != TextToSpeech.SUCCESS) return
        val voice = runCatching { tts.voices }.getOrNull().orEmpty().firstOrNull(::usable) ?: return
        // setLanguage would replace this voice with the engine's default for the locale.
        if (runCatching { tts.setVoice(voice) }.getOrNull() == TextToSpeech.SUCCESS) selectedVoice = voice.name
    }

    fun available(): Boolean {
        val expected = selectedVoice ?: return false
        return !closed && runCatching { tts.voice?.let { it.name == expected && usable(it) } == true }.getOrDefault(false)
    }

    fun speak(text: String): Boolean = queueLocalReply(SpeechText.chunks(text), ::available, { part, first ->
        val mode = if (first) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        runCatching { tts.speak(part, mode, null, "hafize-reply") }.getOrNull() == TextToSpeech.SUCCESS
    }, ::stop)

    fun stop() { runCatching { tts.stop() } }
    fun shutdown() {
        closed = true
        selectedVoice = null
        stop()
        runCatching { tts.shutdown() }
    }
}
