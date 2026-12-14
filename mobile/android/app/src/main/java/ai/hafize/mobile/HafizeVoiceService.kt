package ai.hafize.mobile

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.view.View

class HafizeVoiceService : VoiceInteractionService()
class HafizeSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = HafizeSession(this)
}
class HafizeSession(context: Context) : VoiceInteractionSession(context) {
    private var panel: AssistantPanel?=null
    override fun onCreateContentView(): View {
        val next=AssistantPanel(context,{ intent -> context.startActivity(intent); hide() },{
            context.startActivity(Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            hide()
        },{hide()})
        panel=next
        return next.root
    }
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args,showFlags)
        // Only invocation UI; do not request screen, microphone or private content automatically.
        panel?.activate()
        window?.window?.setLayout(-1,-1)
    }
    override fun onHide() { panel?.hide(); super.onHide() }
    override fun onDestroy() { panel?.release(); panel=null; super.onDestroy() }
}
