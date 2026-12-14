package ai.hafize.mobile

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import java.util.Locale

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

/**
 * Reads replies aloud with an installed on-device Turkish voice. It never picks a voice that
 * needs the network, so no reply text leaves the phone for speech. Off unless the user turns it on.
 */
class ReplySpeaker(context: Context) {
    private var ready = false
    private val tts = TextToSpeech(context.applicationContext) { status -> onInit(status) }

    private fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        val voice = runCatching { tts.voices }.getOrNull().orEmpty().firstOrNull { v: Voice ->
            v.locale.language == "tr" && !v.isNetworkConnectionRequired &&
                !v.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
        } ?: return
        ready = runCatching { tts.setVoice(voice) == TextToSpeech.SUCCESS }.getOrDefault(false)
        if (ready) runCatching { tts.setLanguage(Locale.forLanguageTag("tr-TR")) }
    }

    fun available() = ready

    fun speak(text: String): Boolean {
        if (!ready) return false
        val parts = SpeechText.chunks(text)
        if (parts.isEmpty()) return false
        parts.forEachIndexed { i, part ->
            tts.speak(part, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "hafize-reply-$i")
        }
        return true
    }

    fun stop() { runCatching { tts.stop() } }
    fun shutdown() { ready = false; runCatching { tts.stop() }; runCatching { tts.shutdown() } }
}
