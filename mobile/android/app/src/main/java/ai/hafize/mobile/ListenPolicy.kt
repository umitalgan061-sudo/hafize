package ai.hafize.mobile

/**
 * Rules for the "Hey Hafize" foreground microphone service. Pure Kotlin so the
 * conditions the owner approved are unit-tested:
 *  - listening only starts from the user's own tap in the app,
 *  - it needs the microphone and (Android 13+) notification permission, so the
 *    ongoing notification with its Stop button is always visible,
 *  - it never starts with the screen off and stops when the screen turns off,
 *  - it never starts without a keyword model: today that means at least 3 of the
 *    owner's own samples ([PersonalKeywordModel]); no trained model is claimed,
 *  - it stops by itself after [maxSessionMinutes].
 */
enum class ListenRefusal { NOT_USER_INITIATED, MIC_PERMISSION, NOTIFICATION_PERMISSION, SCREEN_OFF, MODEL_MISSING }
enum class ListenStop { USER_STOPPED, SCREEN_OFF, PERMISSION_REVOKED, NOTIFICATION_LOST, TIME_LIMIT, WOKE, AUDIO_ERROR }

data class ListenRequest(
    val userInitiated: Boolean,
    val micGranted: Boolean,
    val notificationsAllowed: Boolean,
    val screenInteractive: Boolean,
    val modelAvailable: Boolean,
    val unlocked: Boolean = true,
)

/** Only the most recent in-process wake may request one local utterance. */
class WakeTicket {
    private var key: String? = null
    private var issuedAt = 0L
    fun issue(token: String, now: Long) { key = token; issuedAt = now }
    fun cancel() { key = null }
    fun consume(token: String?, now: Long, unlocked: Boolean): Boolean {
        if (token == null || token != key) return false
        cancel()
        return unlocked && now - issuedAt in 0L..4000L
    }
}

object ListenPolicy {
    const val maxSessionMinutes = 30L

    /** Null means listening may start; otherwise the first reason it may not. */
    fun refusal(request: ListenRequest): ListenRefusal? = when {
        !request.userInitiated -> ListenRefusal.NOT_USER_INITIATED
        !request.micGranted -> ListenRefusal.MIC_PERMISSION
        !request.notificationsAllowed -> ListenRefusal.NOTIFICATION_PERMISSION
        !request.screenInteractive || !request.unlocked -> ListenRefusal.SCREEN_OFF
        !request.modelAvailable -> ListenRefusal.MODEL_MISSING
        else -> null
    }

    /** Checked on every audio frame; null means keep listening. */
    fun stopReason(startedAtMs: Long, nowMs: Long, screenInteractive: Boolean, micGranted: Boolean, unlocked: Boolean = true, visible: Boolean = true): ListenStop? = when {
        !screenInteractive || !unlocked -> ListenStop.SCREEN_OFF
        !micGranted -> ListenStop.PERMISSION_REVOKED
        !visible -> ListenStop.NOTIFICATION_LOST
        nowMs - startedAtMs >= maxSessionMinutes * 60_000L -> ListenStop.TIME_LIMIT
        else -> null
    }

    fun message(refusal: ListenRefusal): String = when (refusal) {
        ListenRefusal.NOT_USER_INITIATED -> "Dinleme yalnız uygulamadaki düğmeyle başlatılabilir."
        ListenRefusal.MIC_PERMISSION -> "Dinleme için mikrofon izni gerekiyor."
        ListenRefusal.NOTIFICATION_PERMISSION -> "Durdur düğmesinin görünmesi için bildirim izni gerekiyor."
        ListenRefusal.SCREEN_OFF -> "Ekran kapalı veya kilitliyken dinleme başlatılmaz."
        ListenRefusal.MODEL_MISSING -> "\"Hey Hafize\" için önce en az ${PersonalKeywordModel.MIN_SAMPLES} kişisel örnek kaydet; eğitilmiş Türkçe model henüz yok, dinleme başlatılmadı."
    }

    fun message(stop: ListenStop): String = when (stop) {
        ListenStop.USER_STOPPED -> "Dinleme durduruldu."
        ListenStop.SCREEN_OFF -> "Ekran kilitlendiği için dinleme durdu."
        ListenStop.PERMISSION_REVOKED -> "Mikrofon izni kaldırıldığı için dinleme durdu."
        ListenStop.NOTIFICATION_LOST -> "Durdur bildirimi kapatıldığı için dinleme durdu."
        ListenStop.TIME_LIMIT -> "Dinleme $maxSessionMinutes dakika sonra kendiliğinden durdu."
        ListenStop.WOKE -> "\"Hey Hafize\" duyuldu. Açmak için dokun."
        ListenStop.AUDIO_ERROR -> "Mikrofon okunamadığı için dinleme durdu."
    }
}
