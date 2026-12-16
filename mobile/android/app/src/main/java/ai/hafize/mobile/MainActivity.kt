package ai.hafize.mobile

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var panel: AssistantPanel
    private lateinit var enrollment: WakeEnrollment
    private lateinit var enrollStatus: TextView
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        panel=AssistantPanel(this,{startActivity(it)},{
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO),101)
        },{finish()},{enrollment.active})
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
            text="Hey Hafize · Başlat / Durdur"
            setOnClickListener { startListening() }
        })
        enrollment=WakeEnrollment(this) { message -> runOnUiThread { showEnrollment(message) } }
        enrollStatus=TextView(this).apply { setPadding(24,8,24,8) }
        container.addView(enrollStatus)
        container.addView(Button(this).apply {
            text="\"Hey Hafize\" örneği kaydet"
            setOnClickListener { recordSample() }
        })
        container.addView(Button(this).apply {
            text="Kişisel örnekleri sil"
            setOnClickListener {
                AlertDialog.Builder(this@MainActivity)
                    .setMessage("Kayıtlı \"Hey Hafize\" örneklerinin tamamı bu telefondan silinsin mi?")
                    .setPositiveButton("Sil") { _, _ ->
                        stopService(Intent(this@MainActivity, HafizeListenService::class.java))
                        HafizeVoiceService.cancelWake()
                        showEnrollment(enrollment.deleteAll())
                    }
                    .setNegativeButton("Vazgeç",null)
                    .show()
            }
        })
        showEnrollment(null)
        container.addView(panel.root,LinearLayout.LayoutParams(-1,0,1f))
        if (Build.VERSION.SDK_INT >= 35) {
            container.setOnApplyWindowInsetsListener { view, insets ->
                val safe = insets.getInsets(android.view.WindowInsets.Type.systemBars() or
                    android.view.WindowInsets.Type.displayCutout() or android.view.WindowInsets.Type.ime())
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                insets
            }
        }
        setContentView(container)
        panel.activate()
    }
    /** Only this tap starts the microphone service; it asks for missing permissions first. */
    private fun startListening() {
        if (HafizeListenService.active) {
            stopService(Intent(this, HafizeListenService::class.java))
            return
        }
        if (enrollment.active) { showEnrollment("Örnek kaydı sürüyor."); return }
        panel.stop()
        val missing=buildList {
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) add(Manifest.permission.RECORD_AUDIO)
            if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.TIRAMISU && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if(missing.isNotEmpty()) { requestPermissions(missing.toTypedArray(),103); return }
        val refusal=ListenPolicy.refusal(HafizeListenService.request(this,userInitiated=true))
        if(refusal!=null) { Toast.makeText(this,ListenPolicy.message(refusal),Toast.LENGTH_LONG).show(); return }
        try {
            startForegroundService(Intent(this,HafizeListenService::class.java)
                .setAction(HafizeListenService.ACTION_START).putExtra(HafizeListenService.EXTRA_USER,true))
        } catch (_: RuntimeException) { showEnrollment("Dinleme başlatılamadı. Mikrofon ve bildirim izinlerini kontrol et.") }
    }
    /** A sample is recorded only from this tap, for about 2.5 seconds, while the app is open. */
    private fun recordSample() {
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO),104); return
        }
        if (HafizeListenService.active || !HafizeListenService.isUnlocked(this)) {
            showEnrollment("Önce dinlemeyi durdur ve kilidi aç."); return
        }
        panel.stop()
        if(enrollment.start()) Toast.makeText(this,"Şimdi bir kez \"Hey Hafize\" de.",Toast.LENGTH_SHORT).show()
    }
    private fun showEnrollment(message: String?) {
        enrollStatus.text=enrollment.statusText()+" 30 dk dinler. Kilitte durur. Asistan seçiliyse eşleşince tek yerel komut dinler."
        if(message!=null) Toast.makeText(this,message,Toast.LENGTH_LONG).show()
    }
    override fun onStop() { enrollment.cancel(); panel.hide(); super.onStop() }
    override fun onDestroy() { panel.release(); super.onDestroy() }
}
