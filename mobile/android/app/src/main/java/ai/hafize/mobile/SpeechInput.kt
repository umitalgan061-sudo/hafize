package ai.hafize.mobile

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/** One bounded user-initiated utterance, never continuous background recording. */
class SpeechInput(private val context: Context) {
    private val handler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var sequence = 0L
    private var timeout: Runnable? = null
    private val lockCheck = object : Runnable {
        override fun run() {
            if (recognizer == null) return
            if (!HafizeListenService.isUnlocked(context)) stop() else handler.postDelayed(this, 250)
        }
    }
    fun localAvailable() = Build.VERSION.SDK_INT >= 31 && runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(context) }.getOrDefault(false)
    fun stop() {
        sequence++
        handler.removeCallbacks(lockCheck)
        timeout?.let(handler::removeCallbacks); timeout = null
        val old = recognizer; recognizer = null
        runCatching { old?.cancel() }
        runCatching { old?.destroy() }
    }
    fun listen(localOnly: Boolean, partial: (String) -> Unit, level: (Float) -> Unit,
               result: (String) -> Unit, error: (String) -> Unit) {
        stop()
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            error("Mikrofon izni gerekli. Hafize uygulamasından izin ver."); return
        }
        if (localOnly && !localAvailable()) { error("Cihazda yerel konuşma tanıma yok. Metin kullan veya sistem tanımayı açıkça seç."); return }
        if (!localOnly && !runCatching { SpeechRecognizer.isRecognitionAvailable(context) }.getOrDefault(false)) { error("Sistem konuşma tanıma hizmeti yok."); return }
        val ticket = sequence
        try {
            val r = if (localOnly && Build.VERSION.SDK_INT >= 31) SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                    else SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = r
            handler.postDelayed(lockCheck, 250)
            fun active() = recognizer === r && ticket == sequence && HafizeListenService.isUnlocked(context)
            fun fail(message: String) { if(active()) { stop(); error(message) } }
            r.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) { if(active()) level(((rmsdB+2f)/12f).coerceIn(0f,1f)) }
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onError(code: Int) { fail("Ses tanınamadı (Android kodu $code). Tekrar dene veya yaz.") }
                override fun onResults(results: Bundle?) {
                    if(!active()) return
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.take(2000).orEmpty()
                    stop()
                    if(text.isBlank()) error("Anlaşılır konuşma bulunamadı.") else result(text)
                }
                override fun onPartialResults(partialResults: Bundle?) {
                    if(active()) partial(partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.take(2000).orEmpty())
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            timeout = Runnable { fail("Dinleme süresi doldu.") }.also { handler.postDelayed(it, 20000) }
            r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                if(localOnly) putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true)
            })
        } catch (_: RuntimeException) { stop(); error("Ses tanıma başlatılamadı.") }
    }
}
