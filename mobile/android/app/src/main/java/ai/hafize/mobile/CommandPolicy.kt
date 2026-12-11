package ai.hafize.mobile

import java.text.Normalizer
import java.util.Locale

/** Only explicit, complete local commands are executable; free-form text stays a draft. */
sealed interface Command {
    data object Stop : Command
    data object Help : Command
    data object Web : Command
    data object Battery : Command
    data class OpenApp(val app: App) : Command
    data class OpenSettings(val panel: Panel) : Command
    data class Alarm(val hour: Int, val minute: Int) : Command
    data class Timer(val seconds: Int) : Command
    data class Draft(val text: String) : Command
    data object Invalid : Command
}
enum class App(val packageName: String, val display: String) {
    WHATSAPP("com.whatsapp", "WhatsApp"),
    TELEGRAM("org.telegram.messenger", "Telegram"),
    CHROME("com.android.chrome", "Chrome"),
    GMAIL("com.google.android.gm", "Gmail"),
    MAPS("com.google.android.apps.maps", "Google Haritalar"),
    SPOTIFY("com.spotify.music", "Spotify")
}
enum class Panel { WIFI, BLUETOOTH, SETTINGS }
object CommandPolicy {
    private val tr = Locale.forLanguageTag("tr-TR")
    private fun fold(text: String): String = Normalizer.normalize(text.lowercase(tr), Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "").replace('ı', 'i')
        .replace(Regex("[’']"), "").trim().replace(Regex(" +"), " ")
    private val appNames = mapOf(
        "whatsapp" to App.WHATSAPP, "whatsappi" to App.WHATSAPP,
        "telegram" to App.TELEGRAM, "telegrami" to App.TELEGRAM,
        "chrome" to App.CHROME, "chromeu" to App.CHROME,
        "gmail" to App.GMAIL, "gmaili" to App.GMAIL,
        "google haritalar" to App.MAPS, "haritalari" to App.MAPS,
        "spotify" to App.SPOTIFY, "spotifyi" to App.SPOTIFY
    )
    private val wakePrefix = Regex("^(?:hey +hafize|hafize)[ ,:]+")
    private val alarm = Regex("^(?:saat )?(\\d{1,2})[:.](\\d{2})(?:ye|ya|e|a)? alarm kur$")
    private val timer = Regex("^(\\d{1,4}) (saniye|dakika|saat)(?:lik)? zamanlayici (?:kur|baslat)$")
    fun parse(raw: String): Command {
        if (raw.length > 2000 || raw.any { it.isISOControl() }) return Command.Invalid
        val text = fold(raw).replace(wakePrefix, "").trimEnd('.', '!', '?').trim()
        if (text.isEmpty()) return Command.Invalid
        when (text) {
            "dur", "iptal", "dinlemeyi durdur" -> return Command.Stop
            "yardim", "ne yapabilirsin" -> return Command.Help
            "hafize webi ac", "hafize web ac", "webi ac", "web ac", "hafizeyi ac" -> return Command.Web
            "pil durumu", "sarjim kac", "pilim kac" -> return Command.Battery
            "wifi ayarlarini ac", "wi-fi ayarlarini ac", "wifi ac" -> return Command.OpenSettings(Panel.WIFI)
            "bluetooth ayarlarini ac", "bluetoothu ac" -> return Command.OpenSettings(Panel.BLUETOOTH)
            "ayarlari ac" -> return Command.OpenSettings(Panel.SETTINGS)
        }
        if (text.endsWith(" ac")) appNames[text.removeSuffix(" ac")]?.let { return Command.OpenApp(it) }
        alarm.matchEntire(text)?.let {
            val h = it.groupValues[1].toInt()
            val m = it.groupValues[2].toInt()
            return if (h in 0..23 && m in 0..59) Command.Alarm(h, m) else Command.Invalid
        }
        timer.matchEntire(text)?.let {
            val multiplier = when (it.groupValues[2]) { "saat" -> 3600; "dakika" -> 60; else -> 1 }
            val seconds = it.groupValues[1].toInt() * multiplier
            return if (seconds in 1..86400) Command.Timer(seconds) else Command.Invalid
        }
        return Command.Draft(raw.trim())
    }
}
