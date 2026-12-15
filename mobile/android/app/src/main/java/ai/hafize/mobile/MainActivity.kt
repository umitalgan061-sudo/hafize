package ai.hafize.mobile

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var panel: AssistantPanel
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        panel=AssistantPanel(this,{startActivity(it)},{
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO),101)
        },{finish()})
        val container=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }
        container.addView(Button(this).apply {
            text="Android sistem asistanı olarak seç"
            setOnClickListener {
                val role=getSystemService(RoleManager::class.java)
                try {
                    if(role?.isRoleAvailable(RoleManager.ROLE_ASSISTANT)==true && !role.isRoleHeld(RoleManager.ROLE_ASSISTANT))
                        startActivityForResult(role.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT),102)
                    else startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
                } catch(_:RuntimeException) {
                    runCatching { startActivity(Intent(Settings.ACTION_SETTINGS)) }
                }
            }
        })
        container.addView(Button(this).apply {
            text="\"Hey Hafize\" dinlemesini başlat"
            setOnClickListener { startListening() }
        })
        container.addView(panel.root,LinearLayout.LayoutParams(-1,0,1f))
        setContentView(container)
        panel.activate()
    }
    /** Only this tap starts the microphone service; it asks for missing permissions first. */
    private fun startListening() {
        val missing=buildList {
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) add(Manifest.permission.RECORD_AUDIO)
            if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.TIRAMISU && !HafizeListenService.notificationsAllowed(this@MainActivity))
                add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if(missing.isNotEmpty()) { requestPermissions(missing.toTypedArray(),103); return }
        val refusal=ListenPolicy.refusal(HafizeListenService.request(this,userInitiated=true))
        if(refusal!=null) { Toast.makeText(this,ListenPolicy.message(refusal),Toast.LENGTH_LONG).show(); return }
        startForegroundService(Intent(this,HafizeListenService::class.java)
            .setAction(HafizeListenService.ACTION_START).putExtra(HafizeListenService.EXTRA_USER,true))
    }
    override fun onStop() { panel.hide(); super.onStop() }
    override fun onDestroy() { panel.release(); super.onDestroy() }
}
