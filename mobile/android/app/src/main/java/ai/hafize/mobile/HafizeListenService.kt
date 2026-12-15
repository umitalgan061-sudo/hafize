package ai.hafize.mobile

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock

/**
 * Foreground microphone service for "Hey Hafize". Audio stays on the device: frames
 * go only to [WakeEngine], which has no network access. Started only by the user's
 * tap ([ListenPolicy]); stopped from its notification, when the screen turns off,
 * when the microphone permission goes away, or after the session time limit.
 */
class HafizeListenService : Service() {
    @Volatile private var running = false
    private var worker: Thread? = null
    private var startedAt = 0L
    @Volatile private var engine: WakeEngine? = null

    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) finish(ListenStop.SCREEN_OFF)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { finish(ListenStop.USER_STOPPED); return START_NOT_STICKY }
        if (running) return START_NOT_STICKY
        // The owner's own samples (features only, app-private); without 3 of them this is MissingKeywordModel.
        val spotter = PersonalKeywordSpotter.load(filesDir)
        val refusal = ListenPolicy.refusal(request(this, intent?.getBooleanExtra(EXTRA_USER, false) == true, spotter))
        if (refusal != null) { notifyResult(ListenPolicy.message(refusal)); stopSelf(); return START_NOT_STICKY }
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        startForeground(ONGOING_ID, ongoing(), type)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), RECEIVER_NOT_EXPORTED)
        else registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
        running = true
        startedAt = SystemClock.elapsedRealtime()
        engine = WakeEngine(spotter, onWake = { finish(ListenStop.WOKE) }).also { it.enable() }
        worker = Thread(::capture, "hafize-listen").also { it.start() }
        // Not restarted by the system after being killed: a new session needs a new tap.
        return START_NOT_STICKY
    }

    private fun capture() {
        val rate = 16_000
        val frame = ShortArray(320)
        val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED || min <= 0) {
            finish(ListenStop.PERMISSION_REVOKED); return
        }
        val record = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, frame.size * 8))
        } catch (_: RuntimeException) { finish(ListenStop.AUDIO_ERROR); return }
        try {
            if (record.state != AudioRecord.STATE_INITIALIZED) { finish(ListenStop.AUDIO_ERROR); return }
            record.startRecording()
            val power = getSystemService(PowerManager::class.java)
            while (running) {
                val read = record.read(frame, 0, frame.size)
                if (read < 0) { finish(ListenStop.AUDIO_ERROR); break }
                val stop = ListenPolicy.stopReason(startedAt, SystemClock.elapsedRealtime(), power?.isInteractive != false,
                    checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                if (stop != null) { finish(stop); break }
                if (read == frame.size) engine?.accept(frame)
            }
        } finally {
            runCatching { record.stop() }
            record.release()
        }
    }

    @Synchronized private fun finish(reason: ListenStop) {
        if (!running) return
        running = false
        engine?.disable()
        runCatching { unregisterReceiver(screenOff) }
        stopForeground(STOP_FOREGROUND_REMOVE)
        notifyResult(ListenPolicy.message(reason))
        stopSelf()
    }

    override fun onDestroy() { finish(ListenStop.USER_STOPPED); super.onDestroy() }

    private fun channel(): NotificationManager {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Hey Hafize dinlemesi", NotificationManager.IMPORTANCE_LOW))
        return manager
    }

    private fun openApp(): PendingIntent = PendingIntent.getActivity(this, 0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)

    private fun ongoing(): Notification {
        channel()
        val stop = PendingIntent.getService(this, 1, Intent(this, HafizeListenService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Hafize \"Hey Hafize\" için dinliyor")
            .setContentText("Kişisel örneklerinle eşleştirir, doğruluğu ölçülmedi. Ses telefonda kalır.")
            .setOngoing(true)
            .setContentIntent(openApp())
            .addAction(Notification.Action.Builder(null, "Durdur", stop).build())
            .build()
    }

    private fun notifyResult(text: String) {
        if (!notificationsAllowed(this)) return
        channel().notify(RESULT_ID, Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Hafize")
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(openApp())
            .build())
    }

    companion object {
        const val ACTION_START = "ai.hafize.mobile.LISTEN_START"
        const val ACTION_STOP = "ai.hafize.mobile.LISTEN_STOP"
        const val EXTRA_USER = "user_initiated"
        private const val CHANNEL = "hafize-listen"
        private const val ONGOING_ID = 41
        private const val RESULT_ID = 42

        fun notificationsAllowed(context: Context): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        fun request(context: Context, userInitiated: Boolean, spotter: KeywordSpotter = PersonalKeywordSpotter.load(context.filesDir)) = ListenRequest(
            userInitiated = userInitiated,
            micGranted = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            notificationsAllowed = notificationsAllowed(context),
            screenInteractive = context.getSystemService(PowerManager::class.java)?.isInteractive != false,
            modelAvailable = spotter.available,
        )
    }
}
