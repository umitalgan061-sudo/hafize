package ai.hafize.mobile

import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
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
    private val requestMic: () -> Unit, private val close: () -> Unit
) {
    private val life = InteractionLifecycle()
    private val speech = SpeechInput(context)
    private val device = DeviceActions(context,launch)
    private val edge = OrangeEdgeView(context)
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
            android.app.AlertDialog.Builder(context).setTitle("Sistem ses tanıma")
                .setMessage("Android'in seçili konuşma tanıma hizmeti sesi cihaz dışında işleyebilir. Yalnızca bu komut için devam edilsin mi?")
                .setNegativeButton("Vazgeç",null).setPositiveButton("Dinle"){_,_->listen(false)}.show()
        })
        content.addView(button("Mikrofon izni") { requestMic() })
        content.addView(button("Komutu incele") { stop(); review(input.text.toString()) })
        content.addView(confirm)
        content.addView(copy)
        content.addView(button("Hafize Web'i aç") { stop(); review("Hafize Web aç") })
        content.addView(button("Dur / temizle") { stop(); input.setText(""); show(Phase.IDLE,"Durduruldu.") })
        content.addView(button("Kapat") { stop(); input.setText(""); close() })
        val scroll=ScrollView(context).apply { addView(content) }
        root.addView(scroll,FrameLayout.LayoutParams(-1,-1,Gravity.CENTER))
        root.addView(edge,FrameLayout.LayoutParams(-1,-1))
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
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Hafize taslağı",text))
                show(Phase.REVIEW,"Taslak kopyalandı. Hafize Web'de kendin yapıştırıp gönderebilirsin.")
            }
        }
    }
    private fun show(phase: Phase, text: String) { life.update(phase); status.text=text; edge.render(phase) }
    private fun listen(local: Boolean) {
        stop()
        if(context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != false) {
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
    fun stop() {
        life.stop(); speech.stop(); pending=null; confirm.isEnabled=false; edge.render(Phase.IDLE)
    }
    fun hide() { stop(); input.setText(""); show(Phase.IDLE,"Hazır.") }
}
