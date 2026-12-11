package ai.hafize.mobile

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.BatteryManager
import android.provider.AlarmClock
import android.provider.Settings

enum class Outcome { LOCAL_INFORMATION, HANDED_OFF, BLOCKED, FAILED }
data class ActionResult(val outcome: Outcome, val message: String)

class DeviceActions(private val context: Context, private val launch: (Intent) -> Unit) {
    fun run(command: Command): ActionResult {
        if (context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != false)
            return ActionResult(Outcome.BLOCKED, "Önce cihazın kilidini aç.")
        if (command == Command.Battery) {
            val level = context.getSystemService(BatteryManager::class.java)
                ?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            return if (level != null && level in 0..100)
                ActionResult(Outcome.LOCAL_INFORMATION, "Pil: %$level")
            else ActionResult(Outcome.FAILED, "Pil bilgisi alınamadı.")
        }
        val intent = when (command) {
            Command.Web -> Intent(Intent.ACTION_VIEW, Uri.parse("https://hafize-free.onrender.com/"))
            is Command.OpenApp -> context.packageManager.getLaunchIntentForPackage(command.app.packageName)
            is Command.OpenSettings -> Intent(when (command.panel) {
                Panel.WIFI -> Settings.ACTION_WIFI_SETTINGS
                Panel.BLUETOOTH -> Settings.ACTION_BLUETOOTH_SETTINGS
                Panel.SETTINGS -> Settings.ACTION_SETTINGS
            })
            is Command.Alarm -> {
                if (command.hour !in 0..23 || command.minute !in 0..59)
                    return ActionResult(Outcome.BLOCKED, "Saat geçersiz.")
                Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, command.hour)
                    .putExtra(AlarmClock.EXTRA_MINUTES, command.minute)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            }
            is Command.Timer -> {
                if (command.seconds !in 1..86400) return ActionResult(Outcome.BLOCKED, "Süre geçersiz.")
                Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, command.seconds)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            }
            else -> null
        } ?: return ActionResult(Outcome.FAILED, "Bu işlem için uygun uygulama bulunamadı.")
        return try {
            launch(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            // An Intent dispatch is not proof that a third-party operation succeeded.
            ActionResult(Outcome.HANDED_OFF, "İstek ilgili uygulamaya iletildi. Sonucu orada kontrol et.")
        } catch (_: RuntimeException) {
            ActionResult(Outcome.FAILED, "Android bu işlemi açamadı.")
        }
    }
}
