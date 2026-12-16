package ai.hafize.mobile

import android.Manifest
import android.app.KeyguardManager
import android.os.Handler
import android.os.Looper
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
    private val main = Handler(Looper.getMainLooper())
    private var ending = false
    private var wakePending = false
    private var captureActive = false
    private val monitor = object : Runnable {
        override fun run() {
            if (!running) return
            val stop = ListenPolicy.stopReason(startedAt, SystemClock.elapsedRealtime(),
                getSystemService(PowerManager::class.java)?.isInteractive == true,
                checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
                isUnlocked(this@HafizeListenService), notificationsAllowed(this@HafizeListenService))
            if (stop != null) finish(stop) else main.postDelayed(this, 300)
        }
    }
    private var startedAt = 0L


    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                wakePending = false
                finish(ListenStop.SCREEN_OFF)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action != ACTION_START) {
            wakePending = false
            HafizeVoiceService.cancelWake()
            if (running) finish(ListenStop.USER_STOPPED) else stopSelf()
            return START_NOT_STICKY
        }
        if (running || ending) return START_NOT_STICKY
        // A verified trained model from the app's assets if one passes its gates; otherwise the owner's own
        // samples (features only, app-private); without 3 of them this is MissingKeywordModel.
        val spotter = WakeModels.load(assets, filesDir)
        val refusal = ListenPolicy.refusal(request(this, intent.getBooleanExtra(EXTRA_USER, false), spotter))
        if (refusal != null) { notifyResult(ListenPolicy.message(refusal)); stopSelf(); return START_NOT_STICKY }
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        try {
            channel().cancel(RESULT_ID)
            startForeground(ONGOING_ID, ongoing(), type)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), RECEIVER_NOT_EXPORTED)
            else registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
        } catch (_: RuntimeException) {
            stopSelf()
            return START_NOT_STICKY
        }
        running = true
        active = true
        startedAt = SystemClock.elapsedRealtime()
        monitor.run()
        if (running) {
            captureActive = true
            Thread({
                val engine = WakeEngine(spotter)
                try {
                    engine.enable()
                    capture(engine)
                } catch (_: RuntimeException) {
                    main.post { finish(ListenStop.AUDIO_ERROR) }
                } finally {
                    engine.disable()
                    main.post {
                        captureActive = false
                        if (running) finish(ListenStop.AUDIO_ERROR)
                        else complete()
                    }
                }
            }, "hafize-listen").start()
        }
        // Not restarted by the system after being killed: a new session needs a new tap.
        return START_NOT_STICKY
    }

    private fun capture(engine: WakeEngine) {
        val rate = 16_000
        val frame = ShortArray(320)
        val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (!running || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED || min <= 0) return
        val record = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT, maxOf(min, frame.size * 8))
        try {
            if (!running || record.state != AudioRecord.STATE_INITIALIZED || !isUnlocked(this)) return
            record.startRecording()
            if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) return
            var offset = 0
            var lastFrame = SystemClock.elapsedRealtime()
            while (running) {
                val read = record.read(frame, offset, frame.size - offset, AudioRecord.READ_NON_BLOCKING)
                if (read < 0 || SystemClock.elapsedRealtime() - lastFrame > 3000) return
                if (read == 0) { SystemClock.sleep(10); continue }
                offset += read
                if (offset != frame.size) continue
                offset = 0
                lastFrame = SystemClock.elapsedRealtime()
                if (running && engine.accept(frame)) {
                    main.post { finish(ListenStop.WOKE) }
                    return
                }
            }
        } finally {
            frame.fill(0)
            runCatching { record.stop() }
            record.release()
        }
    }

    // Service state stays on the main thread. The worker owns the recorder and
    // spotter until release, including during cancellation in the middle of DTW.
    private fun finish(reason: ListenStop) {
        if (!running) return
        running = false
        ending = true
        main.removeCallbacks(monitor)
        wakePending = reason == ListenStop.WOKE
        if (!wakePending) stopForeground(STOP_FOREGROUND_REMOVE)
        if (!wakePending) notifyResult(ListenPolicy.message(reason))
        if (!captureActive) complete()
    }

    private fun complete() {
        runCatching { unregisterReceiver(screenOff) }
        stopForeground(STOP_FOREGROUND_REMOVE)
        active = false
        if (wakePending && isUnlocked(this) && notificationsAllowed(this) &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED &&
            !HafizeVoiceService.showWake(this)) notifyResult(ListenPolicy.message(ListenStop.WOKE))
        wakePending = false
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        wakePending = false
        finish(ListenStop.USER_STOPPED)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        wakePending = false
        runCatching { unregisterReceiver(screenOff) }
        finish(ListenStop.USER_STOPPED)
        super.onDestroy()
    }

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
            .setDeleteIntent(stop)
            .apply { if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .setContentIntent(openApp())
            .addAction(Notification.Action.Builder(null, "Durdur", stop).build())
            .build()
    }

    private fun notifyResult(text: String) {
        if (!notificationsAllowed(this)) return
        runCatching { channel().notify(RESULT_ID, Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Hafize")
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(openApp())
            .build()) }
    }

    companion object {
        const val ACTION_START = "ai.hafize.mobile.LISTEN_START"
        const val ACTION_STOP = "ai.hafize.mobile.LISTEN_STOP"
        const val EXTRA_USER = "user_initiated"
        private const val CHANNEL = "hafize-listen"
        private const val ONGOING_ID = 41
        private const val RESULT_ID = 42

        var active = false
            private set

        fun isUnlocked(context: Context): Boolean {
            val guard = context.getSystemService(KeyguardManager::class.java) ?: return false
            return !guard.isKeyguardLocked && !guard.isDeviceLocked &&
                context.getSystemService(PowerManager::class.java)?.isInteractive == true
        }

        fun notificationsAllowed(context: Context): Boolean {
            if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
            val manager = context.getSystemService(NotificationManager::class.java) ?: return false
            return manager.areNotificationsEnabled() &&
                manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        fun request(context: Context, userInitiated: Boolean, spotter: KeywordSpotter = WakeModels.load(context.assets, context.filesDir)) = ListenRequest(
            userInitiated = userInitiated,
            micGranted = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            notificationsAllowed = notificationsAllowed(context),
            screenInteractive = context.getSystemService(PowerManager::class.java)?.isInteractive != false,
            modelAvailable = spotter.available,
            unlocked = isUnlocked(context),
        )
    }
}
