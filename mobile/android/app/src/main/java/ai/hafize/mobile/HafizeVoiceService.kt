package ai.hafize.mobile

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.view.View

class HafizeVoiceService : VoiceInteractionService() {
    override fun onReady() { super.onReady(); current = this }
    override fun onShutdown() { detach(); super.onShutdown() }
    override fun onDestroy() { detach(); super.onDestroy() }

    private fun detach() {
        if (current === this) { current = null; cancelWake() }
    }

    companion object {
        private const val KEY = "ai.hafize.mobile.WAKE_TICKET"
        private val ticket = WakeTicket()
        private var current: HafizeVoiceService? = null

        fun cancelWake() = ticket.cancel()

        fun showWake(context: Context): Boolean {
            val service = current ?: return false
            if (!HafizeListenService.isUnlocked(context)) return false
            return try {
                if (!isActiveService(context, android.content.ComponentName(context, HafizeVoiceService::class.java))) return false
                val token = java.util.UUID.randomUUID().toString()
                ticket.issue(token, android.os.SystemClock.elapsedRealtime())
                // No assist data, screenshot or keyguard flags.
                service.showSession(Bundle().apply { putString(KEY, token) }, 0)
                true
            } catch (_: RuntimeException) { cancelWake(); false }
        }

        fun consumeWake(context: Context, args: Bundle?) = ticket.consume(
            args?.getString(KEY), android.os.SystemClock.elapsedRealtime(), HafizeListenService.isUnlocked(context))
    }
}
class HafizeSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = HafizeSession(this)
}
class HafizeSession(context: Context) : VoiceInteractionSession(context) {
    private var panel: AssistantPanel?=null
    private var wakeRequested = false
    override fun onCreateContentView(): View {
        val next=AssistantPanel(context,{ intent -> context.startActivity(intent); hide() },{
            context.startActivity(Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            hide()
        },{hide()})
        panel=next
        if (wakeRequested) { next.activate(true); wakeRequested = false }
        return next.root
    }
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args,showFlags)
        // An ordinary assistant invocation never opens the microphone.
        val wake = HafizeVoiceService.consumeWake(context, args)
        wakeRequested = wake && panel == null
        panel?.activate(wake)
        window?.window?.setLayout(-1,-1)
    }
    override fun onHide() { wakeRequested = false; panel?.hide(); super.onHide() }
    override fun onDestroy() { panel?.release(); panel=null; super.onDestroy() }
}
