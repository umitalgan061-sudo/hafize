package ai.hafize.mobile

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout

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
        container.addView(panel.root,LinearLayout.LayoutParams(-1,0,1f))
        setContentView(container)
        panel.activate()
    }
    override fun onStop() { panel.hide(); super.onStop() }
    override fun onDestroy() { panel.release(); super.onDestroy() }
}
