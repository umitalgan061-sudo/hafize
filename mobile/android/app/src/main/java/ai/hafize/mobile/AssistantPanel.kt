package ai.hafize.mobile

import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Explicit review before launching any command. Free-form text is never executed as an Intent. */
class AssistantPanel(
    private val context: Context, launch: (Intent) -> Unit,
    private val requestMic: () -> Unit, private val close: () -> Unit,
    private val enrolling: () -> Boolean = { false }
) {
    private val life = InteractionLifecycle()
    private val speech = SpeechInput(context)
    private val device = DeviceActions(context,launch)
    private val edge = OrangeEdgeView(context)
    private val speaker = ReplySpeaker(context)
    private var speakReplies = false
    val root = FrameLayout(context).apply { setBackgroundColor(Color.rgb(23,22,20)) }
    private val status = TextView(context).apply {
        text = "Hazır · mikrofon yalnızca dinleme başlatıldığında açılır."
        setTextColor(Color.WHITE); textSize = 16f
        accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    private val input = EditText(context).apply {
        hint = "Komutunu yaz"; setTextColor(Color.WHITE); setHintTextColor(Color.LTGRAY)
        maxLines = 5; inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE
        filters = arrayOf(android.text.InputFilter.LengthFilter(2000))
    }
    private var pending: Command? = null
    private var systemConsentUntil = 0L
    private val handler = Handler(Looper.getMainLooper())
    private val readyTimeout = Runnable { if(life.state.phase == Phase.READY) show(Phase.IDLE,"Hazır.") }
    private val confirm = Button(context).apply { text = "İşlemi onayla"; isEnabled = false }
    private val copy = Button(context).apply { text = "Taslağı kopyala (isteğe bağlı)" }
    init {
        val content = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (24*resources.displayMetrics.density).toInt()
            setPadding(pad,pad,pad,pad)
        }
        fun button(label: String, act: () -> Unit) = Button(context).apply { text=label; setOnClickListener { act() } }
        content.addView(TextView(context).apply { text="Hafize"; textSize=30f; setTextColor(0xffff851b.toInt()) })
        content.addView(status)
        content.addView(input)
        content.addView(button("Yerel sesle dinle") { listen(true) })
        content.addView(button("Sistem ses tanıma (sağlayıcıya ses gidebilir)") {
            val now=android.os.SystemClock.elapsedRealtime()
            if(systemConsentUntil > now) { systemConsentUntil=0; listen(false) }
            else {
                stop()
                systemConsentUntil=now+10000
                show(Phase.REVIEW,"Android'in seçili hizmeti sesi cihaz dışında işleyebilir. Kabul ediyorsan 10 saniye içinde aynı düğmeye tekrar dokun.")
            }
        })
        content.addView(button("Mikrofon izni") { stop(); requestMic() })
        content.addView(Button(context).apply {
            text = "Sesli yanıt: kapalı"
            setOnClickListener {
                stop()
                if (!speakReplies && !speaker.available()) {
                    show(Phase.ERROR, "Cihazda yüklü Türkçe yerel ses yok; sesli yanıt kapalı kaldı. Android metin okuma ayarlarından Türkçe ses verisini indirebilirsin.")
                    return@setOnClickListener
                }
                speakReplies = !speakReplies
                text = if (speakReplies) "Sesli yanıt: açık" else "Sesli yanıt: kapalı"
                show(Phase.REVIEW, if (speakReplies) "Sesli yanıt açık. Yanıtlar cihazdaki Türkçe sesle okunur." else "Sesli yanıt kapalı.")
            }
        })
        content.addView(button("Cihaz yetenekleri") { stop(); show(Phase.REVIEW, capabilities()) })
        content.addView(button("Komutu incele") { stop(); review(input.text.toString()) })
        content.addView(confirm)
        content.addView(copy)
        content.addView(button("Hafize Web'i aç") { stop(); review("Hafize Web aç") })
        content.addView(button("Dur / temizle") { stop(); input.setText(""); show(Phase.IDLE,"Durduruldu.") })
        content.addView(button("Kapat") { stop(); input.setText(""); close() })
        val scroll=ScrollView(context).apply { addView(content) }
        root.addView(scroll,FrameLayout.LayoutParams(-1,-1,Gravity.CENTER))
        root.addView(edge,FrameLayout.LayoutParams(-1,-1))
        input.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                if(pending != null) { pending=null; confirm.isEnabled=false; show(Phase.REVIEW,"Komut değişti; yeniden incele.") }
                systemConsentUntil=0
            }
            override fun afterTextChanged(s: Editable?) {}
        })
        confirm.setOnClickListener {
            val command = pending ?: return@setOnClickListener
            pending=null; confirm.isEnabled=false
            show(Phase.DISPATCHING,"İstek hazırlanıyor…")
            val result=device.run(command)
            show(when(result.outcome) {
                Outcome.LOCAL_INFORMATION -> Phase.REVIEW
                Outcome.HANDED_OFF -> Phase.HANDED_OFF
                else -> Phase.ERROR
            },result.message)
        }
        copy.setOnClickListener {
            if(context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != false) return@setOnClickListener
            val text=input.text.toString()
            if(text.isNotBlank()) {
                val clip = ClipData.newPlainText("Hafize taslağı",text)
                clip.description.extras = android.os.PersistableBundle().apply {
                    putBoolean("android.content.extra.IS_SENSITIVE", true)
                }
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(clip)
                show(Phase.REVIEW,"Taslak kopyalandı. Hafize Web'de kendin yapıştırıp gönderebilirsin.")
            }
        }
    }
    private fun show(phase: Phase, text: String) {
        life.update(phase); status.text=text; edge.render(phase)
        // Never speak while listening, so the reply cannot feed back into the microphone.
        if (speakReplies && phase in listOf(Phase.REVIEW, Phase.HANDED_OFF, Phase.ERROR) && !speaker.speak(text)) {
            status.text = "$text\nSesli yanıt okunamadı. Yanıtı ekrandan okuyabilirsin."
        }
    }
    private fun listen(local: Boolean) {
        stop()
        if(HafizeListenService.active || enrolling()) {
            show(Phase.ERROR,"Önce örnek kaydını bitir veya dinlemeyi bildirimden durdur."); return
        }
        if(!HafizeListenService.isUnlocked(context)) {
            show(Phase.ERROR,"Önce cihazın kilidini aç."); return
        }
        val ticket=life.begin()
        show(Phase.LISTENING,"Dinliyor…")
        speech.listen(local,{ if(life.accepts(ticket)) input.setText(it) },
            { if(life.accepts(ticket)) edge.render(Phase.LISTENING,it) },
            { if(life.accepts(ticket)) { input.setText(it); review(it) } },
            { if(life.accepts(ticket)) show(Phase.ERROR,it) })
    }
    private fun review(text: String) {
        pending=null; confirm.isEnabled=false
        val command=CommandPolicy.parse(text)
        val description=when(command) {
            Command.Invalid -> { show(Phase.ERROR,"Komut geçersiz veya boş."); return }
            Command.Stop -> { stop(); show(Phase.IDLE,"Durduruldu."); return }
            Command.Help -> { show(Phase.REVIEW,"WhatsApp'ı aç · 07:30'a alarm kur · 5 dakika zamanlayıcı kur · pil durumu · Bluetooth ayarları · Hafize Web aç."); return }
            is Command.Draft -> { show(Phase.REVIEW,"Bu bir yapay zekâ sorusu. Yerel motor bunu çalıştırmaz. İstersen taslağı kopyala ve Hafize Web'de gönder."); return }
            is Command.OpenApp -> command.app.display+" uygulamasını aç"
            is Command.OpenSettings -> "İlgili Android ayarlarını aç (ayar değiştirilmez)"
            is Command.Alarm -> "Alarm ekranına "+String.format(java.util.Locale.ROOT,"%02d:%02d",command.hour,command.minute)+" isteğini ilet"
            is Command.Timer -> "Zamanlayıcı ekranına "+command.seconds+" saniye isteğini ilet"
            Command.Web -> "Hafize'nin mevcut HTTPS web uygulamasını aç"
            Command.Battery -> "Pil bilgisini oku"
        }
        pending=command; confirm.isEnabled=true
        show(Phase.REVIEW,description+" · onay bekleniyor.")
    }
    private fun capabilities(): String {
        val mic=context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED
        val role=context.getSystemService(android.app.role.RoleManager::class.java)
        val assistant=role?.isRoleHeld(android.app.role.RoleManager.ROLE_ASSISTANT)==true
        val local=runCatching { speech.localAvailable() }.getOrDefault(false)
        val keyword = when {
            HafizeListenService.active -> "dinliyor"
            WakeModels.trained(context.assets) is TrainedModelResult.Loaded -> "eğitilmiş model, ölçümleri kapıları geçti"
            PersonalKeywordSpotter.load(context.filesDir).available -> "kişisel örnekler var, doğruluk ölçülmedi"
            else -> "geçerli kişisel örnekler gerekiyor"
        }
        return "Android API "+android.os.Build.VERSION.SDK_INT+" · Mikrofon: "+(if(mic) "izinli" else "izinsiz")+" · Yerel ses hizmeti: "+(if(local) "var (Türkçe henüz doğrulanmadı)" else "yok")+" · Asistan rolü: "+(if(assistant) "seçili" else "seçili değil")+" · Türkçe yerel ses: "+(if(speaker.available()) "var" else "yok")+" · Hey Hafize: $keyword."
    }
    fun activate(wake: Boolean = false) {
        hide()
        if (wake && speech.localAvailable()) { listen(true); return }
        show(Phase.READY, if (wake) "Hey Hafize algılandı. Yerel tanıma yok, komutunu yazabilirsin."
            else "Hafize hazır. Dinlemek için düğmeye dokun.")
        handler.postDelayed(readyTimeout, if (wake) 5000L else 1800L)
    }
    fun stop() {
        handler.removeCallbacks(readyTimeout); systemConsentUntil=0
        life.stop(); speech.stop(); speaker.stop(); pending=null; confirm.isEnabled=false; edge.render(Phase.IDLE)
    }
    fun hide() { stop(); input.setText(""); show(Phase.IDLE,"Hazır.") }
    fun release() { hide(); speaker.shutdown() }
}
