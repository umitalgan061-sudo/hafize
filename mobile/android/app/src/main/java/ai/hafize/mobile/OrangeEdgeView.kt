package ai.hafize.mobile

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import android.animation.ValueAnimator
import android.os.SystemClock
import android.view.View
import kotlin.math.max
import kotlin.math.min

/** Animation is only drawn on the visible assistant surface; no overlay permission. */
class OrangeEdgeView(context: Context) : View(context) {
    private val outline = Path()
    private val segment = Path()
    private val measure = PathMeasure()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = Color.rgb(255, 133, 27)
    }
    private var phase = Phase.IDLE
    private var amplitude = 0f
    private var started = 0L
    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        isClickable = false
        isFocusable = false
    }
    fun render(next: Phase, rms: Float = 0f) {
        if (phase != next) started = SystemClock.uptimeMillis()
        phase = next
        amplitude = if (rms.isFinite()) rms.coerceIn(0f, 1f) else 0f
        invalidate()
    }
    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val d = resources.displayMetrics.density
        val inset = 9f * d
        outline.reset()
        if (w > inset * 2 && h > inset * 2) {
            outline.addRoundRect(RectF(inset, inset, w - inset, h - inset), 22f * d, 22f * d, Path.Direction.CW)
        }
        measure.setPath(outline, true)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (phase == Phase.IDLE || width <= 0 || height <= 0) return
        val d = resources.displayMetrics.density
        val len = measure.length
        if (len <= 0) return
        val animated = ValueAnimator.areAnimatorsEnabled() && isShown && windowVisibility == VISIBLE
        paint.color = if (phase == Phase.ERROR) Color.rgb(255,90,65) else Color.rgb(255,133,27)
        paint.alpha = 85
        paint.strokeWidth = 2f*d
        canvas.drawPath(outline, paint)
        val elapsed = SystemClock.uptimeMillis() - started
        val progress = if (animated) (elapsed % 1800L)/1800f else 0f
        val start = progress * len
        val span = len * (0.17f + if (phase == Phase.LISTENING) amplitude*0.18f else 0.05f)
        segment.reset()
        measure.getSegment(start, min(len,start+span), segment, true)
        if(start+span>len) measure.getSegment(0f,start+span-len,segment,true)
        val tailStart = (start + len * 0.5f) % len
        val tailEnd = tailStart + span * 0.62f
        measure.getSegment(tailStart, min(len,tailEnd), segment, true)
        if (tailEnd > len) measure.getSegment(0f,tailEnd-len,segment,true)
        paint.alpha = 60
        paint.strokeWidth = (10f + 4f * amplitude)*d
        canvas.drawPath(segment, paint)
        paint.alpha = 230
        paint.strokeWidth = max(3f*d, (4f+amplitude*3f)*d)
        canvas.drawPath(segment,paint)
        if(animated && (phase == Phase.READY || phase == Phase.LISTENING || phase == Phase.DISPATCHING)) postInvalidateOnAnimation()
    }
}
