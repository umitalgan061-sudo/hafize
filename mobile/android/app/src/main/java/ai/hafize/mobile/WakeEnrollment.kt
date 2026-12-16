package ai.hafize.mobile

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder

/**
 * Records one "Hey Hafize" sample after the owner's tap in the open app and adds
 * its features to [PersonalKeywordModel]. The audio stays in memory only for the
 * length of the recording; only MFCC features are written, to app-private
 * storage (backup is off for this app). Nothing is sent anywhere.
 */
class WakeEnrollment(private val context: Context, private val onResult: (String) -> Unit) {
    private val store = PersonalModelFile(context.filesDir)
    @Volatile private var recording = false
    @Volatile private var cancelled = false

    private fun model(): PersonalKeywordModel = store.load() ?: PersonalKeywordModel.empty()

    fun statusText(): String {
        val count = model().templates.size
        val min = PersonalKeywordModel.MIN_SAMPLES
        val state = if (count >= min) "dinleme başlatılabilir" else "dinleme için en az $min gerekli"
        return "Kişisel \"Hey Hafize\" örnekleri: $count/${PersonalKeywordModel.MAX_SAMPLES} ($state). " +
            "Eğitilmiş model değil; doğruluğu ölçülmedi. Ses kaydı saklanmaz, yalnız ses özellikleri bu telefonda tutulur."
    }

    /** False when a recording is already running or the microphone is not allowed. */
    fun start(): Boolean {
        if (recording) return false
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
        recording = true
        cancelled = false
        Thread(::record, "hafize-enroll").start()
        return true
    }

    val active get() = recording

    @Synchronized fun cancel() { cancelled = true }

    @Synchronized private fun commit(next: PersonalKeywordModel, count: Int): String {
        if (cancelled || !HafizeListenService.isUnlocked(context)) return "Örnek kaydedilmedi."
        store.save(next)
        return "Örnek $count kaydedildi."
    }

    @Synchronized fun deleteAll(): String {
        cancel()
        return if (store.delete()) "Kişisel örnekler silindi." else "Örnekler silinemedi, tekrar dene."
    }

    private fun record() {
        try {
            val frames = capture() ?: return
            val (next, result) = try {
                if (cancelled) return
                model().add(EnrollmentRecorder.speechFeatures(frames))
            } finally { frames.forEach { it.fill(0) } }
            onResult(when (result) {
                is EnrollmentResult.Added -> commit(next, result.samples)
                is EnrollmentResult.Rejected -> message(result.problem)
            })
        } catch (_: RuntimeException) {
            onResult("Örnek kaydedilemedi; mikrofon kullanılamıyor olabilir.")
        } catch (_: java.io.IOException) {
            onResult("Örnek telefona yazılamadı.")
        } finally {
            recording = false
        }
    }

    private fun capture(): List<ShortArray>? {
        val rate = 16_000
        val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0 || context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            onResult("Mikrofon kullanılamıyor."); return null
        }
        val record = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT, maxOf(min, 320 * 8))
        try {
            if (record.state != AudioRecord.STATE_INITIALIZED) { onResult("Mikrofon kullanılamıyor."); return null }
            record.startRecording()
            val frames = ArrayList<ShortArray>(FRAMES)
            val deadline = android.os.SystemClock.elapsedRealtime() + 5000
            while (frames.size < FRAMES && !cancelled) {
                if (!HafizeListenService.isUnlocked(context) || android.os.SystemClock.elapsedRealtime() >= deadline) {
                    cancel()
                    break
                }
                val frame = ShortArray(320)
                val read = record.read(frame, 0, frame.size)
                if (read < 0) { onResult("Mikrofon okunamadı."); return null }
                if (read == frame.size) frames += frame
            }
            return frames
        } finally {
            runCatching { record.stop() }
            record.release()
        }
    }

    companion object {
        /** 2.6 seconds of 20 ms frames, including a short lead-in for the room's noise level. */
        private const val FRAMES = 130

        fun message(problem: EnrollmentProblem): String = when (problem) {
            EnrollmentProblem.TOO_SHORT -> "Konuşma duyulmadı ya da çok kısaydı; tekrar \"Hey Hafize\" de."
            EnrollmentProblem.TOO_LONG -> "Kayıt çok uzundu; yalnız \"Hey Hafize\" deyip sus."
            EnrollmentProblem.TOO_DIFFERENT -> "Bu örnek öncekilerden çok farklı; sessiz bir yerde aynı şekilde tekrar dene."
            EnrollmentProblem.FULL -> "En fazla ${PersonalKeywordModel.MAX_SAMPLES} örnek tutulur; yeniden başlamak için örnekleri sil."
        }
    }
}
