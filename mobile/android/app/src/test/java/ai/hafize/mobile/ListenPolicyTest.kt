package ai.hafize.mobile

import org.junit.Assert.*
import org.junit.Test

class ListenPolicyTest {
    private val ready = ListenRequest(userInitiated = true, micGranted = true, notificationsAllowed = true, screenInteractive = true, modelAvailable = true)

    @Test fun startsOnlyWhenEveryConditionHolds() {
        assertNull(ListenPolicy.refusal(ready))
        assertEquals(ListenRefusal.NOT_USER_INITIATED, ListenPolicy.refusal(ready.copy(userInitiated = false)))
        assertEquals(ListenRefusal.MIC_PERMISSION, ListenPolicy.refusal(ready.copy(micGranted = false)))
        assertEquals(ListenRefusal.NOTIFICATION_PERMISSION, ListenPolicy.refusal(ready.copy(notificationsAllowed = false)))
        assertEquals(ListenRefusal.SCREEN_OFF, ListenPolicy.refusal(ready.copy(screenInteractive = false)))
        assertEquals(ListenRefusal.MODEL_MISSING, ListenPolicy.refusal(ready.copy(modelAvailable = false)))
    }

    @Test fun userTapIsCheckedBeforeAnythingElse() {
        val nothing = ListenRequest(false, false, false, false, false)
        assertEquals(ListenRefusal.NOT_USER_INITIATED, ListenPolicy.refusal(nothing))
    }

    @Test fun withoutATrainedModelItNeverStarts() {
        assertFalse(MissingKeywordModel.available)
        assertEquals(ListenRefusal.MODEL_MISSING, ListenPolicy.refusal(ready.copy(modelAvailable = MissingKeywordModel.available)))
    }

    @Test fun stopsWhenScreenLocksPermissionGoesOrTimeRunsOut() {
        val limit = ListenPolicy.maxSessionMinutes * 60_000L
        assertNull(ListenPolicy.stopReason(0, limit - 1, screenInteractive = true, micGranted = true))
        assertEquals(ListenStop.SCREEN_OFF, ListenPolicy.stopReason(0, 1, screenInteractive = false, micGranted = true))
        assertEquals(ListenStop.PERMISSION_REVOKED, ListenPolicy.stopReason(0, 1, screenInteractive = true, micGranted = false))
        assertEquals(ListenStop.TIME_LIMIT, ListenPolicy.stopReason(0, limit, screenInteractive = true, micGranted = true))
    }

    @Test fun lockWithInteractiveScreenAndBlockedNotificationStopListening() {
        assertEquals(ListenRefusal.SCREEN_OFF, ListenPolicy.refusal(ready.copy(unlocked = false)))
        assertEquals(ListenStop.SCREEN_OFF, ListenPolicy.stopReason(0, 12, true, true, unlocked = false))
        assertEquals(ListenStop.NOTIFICATION_LOST, ListenPolicy.stopReason(0, 12, true, true, visible = false))
    }

    @Test fun aWakeIsLocalSingleUseAndExpiresEvenOnSlowSessionCreation() {
        val ticket = WakeTicket()
        ticket.issue("a", 10)
        assertFalse(ticket.consume(null, 20, true))
        assertFalse(ticket.consume("foreign", 20, true))
        assertTrue(ticket.consume("a", 20, true))
        assertFalse(ticket.consume("a", 21, true))
        ticket.issue("b", 50)
        assertFalse(ticket.consume("b", 4051, true))
        ticket.issue("c", 60)
        assertFalse(ticket.consume("c", 61, false))
        assertFalse(ticket.consume("c", 62, true))
        ticket.issue("d", 80)
        ticket.cancel()
        assertFalse(ticket.consume("d", 81, true))
    }

    @Test fun everyReasonHasATurkishMessage() {
        ListenRefusal.values().forEach { assertTrue(ListenPolicy.message(it).isNotBlank()) }
        ListenStop.values().forEach { assertTrue(ListenPolicy.message(it).isNotBlank()) }
    }
}
