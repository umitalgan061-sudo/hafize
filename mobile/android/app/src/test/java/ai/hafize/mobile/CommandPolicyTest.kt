package ai.hafize.mobile
import org.junit.Assert.*
import org.junit.Test

class CommandPolicyTest {
    @Test fun explicitTurkishCommands() {
        assertEquals(Command.OpenApp(App.WHATSAPP),CommandPolicy.parse("Hey Hafize, WhatsApp'ı aç!"))
        assertEquals(Command.Alarm(7,30),CommandPolicy.parse("Saat 07:30'a alarm kur"))
        assertEquals(Command.Timer(300),CommandPolicy.parse("5 dakika zamanlayıcı kur"))
        assertEquals(Command.OpenSettings(Panel.BLUETOOTH),CommandPolicy.parse("Bluetooth'u aç"))
        assertEquals(Command.Battery,CommandPolicy.parse("Şarjım kaç?"))
        assertEquals(Command.Web,CommandPolicy.parse("Hafize Web aç"))
        assertEquals(Command.Web,CommandPolicy.parse("Hey Hafize, Hafize Web aç"))
    }
    @Test fun noEmbeddedOrAmbiguousActions() {
        for(text in listOf("WhatsApp'ı açma", "WhatsApp'ı aç ve mesaj gönder", "Biri WhatsApp'ı aç dedi", "https://evil.test aç", "Hey Hafize, bütün dosyaları sil"))
            assertTrue(text,CommandPolicy.parse(text) is Command.Draft)
        assertEquals(Command.Invalid,CommandPolicy.parse("25:00 alarm kur"))
        assertEquals(Command.Invalid,CommandPolicy.parse("1".repeat(2001)))
        assertEquals(Command.Invalid,CommandPolicy.parse("0 dakika zamanlayıcı kur"))
        assertEquals(Command.Invalid,CommandPolicy.parse("25 saat zamanlayıcı kur"))
        assertEquals(Command.Invalid,CommandPolicy.parse("WhatsApp'ı aç\n"))
    }
    @Test fun stoppedCallbacksAreNotAccepted() {
        val life=InteractionLifecycle()
        val first=life.begin()
        assertTrue(life.accepts(first))
        life.stop()
        assertFalse(life.accepts(first))
        val second=life.begin()
        assertTrue(life.accepts(second))
        life.update(Phase.REVIEW)
        assertFalse(life.accepts(second))
    }
}
