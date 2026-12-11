package ai.hafize.mobile

enum class Phase { IDLE, READY, LISTENING, REVIEW, DISPATCHING, HANDED_OFF, ERROR }
data class InteractionState(val generation: Long = 0, val phase: Phase = Phase.IDLE)
class InteractionLifecycle {
    var state = InteractionState()
        private set
    fun begin(): Long {
        state = InteractionState(state.generation + 1, Phase.LISTENING)
        return state.generation
    }
    fun stop() { state = InteractionState(state.generation + 1, Phase.IDLE) }
    fun accepts(ticket: Long) = state.generation == ticket && state.phase == Phase.LISTENING
    fun update(phase: Phase) { state = state.copy(phase = phase) }
}
