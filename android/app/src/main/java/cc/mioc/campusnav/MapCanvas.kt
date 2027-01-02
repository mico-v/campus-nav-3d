package cc.mioc.campusnav

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme

@Composable
fun CampusMap(campus: Campus, place: Place?, walk: Walk?, step: Step?, overview: Int,
              modifier: Modifier, select: (Place) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val paint = remember { Paint(Paint.ANTI_ALIAS_FLAG).apply { textAlign = Paint.Align.CENTER; isFakeBoldText = true } }
    var viewport by remember { mutableStateOf(IntSize.Zero) }
    val points = remember(place, walk, step, overview) {
        step?.let { listOf(it.at) } ?: walk?.line ?: place?.let { (it.outline + it.extraOutline).ifEmpty { listOf(it.center) } }
            ?: if (overview == 0) {
                val focus = campus.places.firstOrNull { it.id == "place-03" }?.center
                    ?: campus.places.first { it.kind == "library" }.center
                val half = if (campus.places.any { it.id == "place-03" }) 400f else 209f
                listOf(focus - Offset(half,half), focus + Offset(half,half))
            } else campus.places.flatMap { it.outline + it.extraOutline }
    }
    val bounds = remember(points) { Rect(points.minOf { it.x }, points.minOf { it.y },
        points.maxOf { it.x }, points.maxOf { it.y }) }
    val fit = minOf(viewport.width / bounds.width.coerceAtLeast(155f),
        viewport.height / bounds.height.coerceAtLeast(155f)).coerceAtLeast(.01f) * .86f
    var scale by remember(bounds, viewport, overview) { mutableFloatStateOf(fit) }
    var center by remember(bounds, viewport, overview) { mutableStateOf(bounds.center) }
    val middle = Offset(viewport.width / 2f, viewport.height / 2f)
    fun project(p: Offset) = (p - center) * scale + middle
    fun zoom(factor: Float, at: Offset, pan: Offset) {
        val next = (scale * factor).coerceIn(.12f, 90f)
        center += (at - middle) / scale - (at - middle + pan) / next
        scale = next
    }
    Canvas(modifier.onSizeChanged { viewport = it }
        .pointerInput(viewport, bounds, overview) { detectTransformGestures { at, pan, z, _ -> zoom(z, at, pan) } }
        .pointerInput(viewport, bounds, overview) {
            detectTapGestures(onDoubleTap = { zoom(2f, it, Offset.Zero) }) { tap ->
                val point = center + (tap - middle) / scale
                val hit = campus.places.firstOrNull { it.contains(point) }
                if (hit != null) select(hit)
                else campus.places.minByOrNull { (project(it.center) - tap).getDistance() }?.let { p ->
                    if ((project(p.center) - tap).getDistance() <= 25.dp.toPx()) select(p)
                }
            }
        }) {
        drawRect(colors.tertiaryContainer.copy(alpha = .38f))
        fun path(line: List<Offset>) = Path().apply {
            line.forEachIndexed { i, point ->
                val p = project(point)
                if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y)
            }
        }
        campus.water.forEach { drawPath(path(it), colors.primary.copy(alpha = .36f)) }
        campus.fields.forEach { drawPath(path(it), colors.tertiary.copy(alpha = .48f)) }
        campus.trees.forEach {
            val pos = project(it)
            if (pos.x in 0f..size.width && pos.y in 0f..size.height)
                drawCircle(colors.tertiary.copy(alpha = .22f), (scale*3f).coerceIn(1f,18.dp.toPx()), pos)
        }
        campus.roads.forEach { drawPath(path(it), colors.surface, style = Stroke(maxOf(2.dp.toPx(), scale * 5), cap = StrokeCap.Round)) }
        for (b in campus.places) {
            val fill = when {
                b == place -> colors.primary
                b.kind == "library" || b.kind == "gate" -> colors.tertiary
                b.kind == "dorm" -> colors.secondary.copy(alpha = .5f)
                else -> colors.primary.copy(alpha = .4f)
            }
            fun block(ring: List<Offset>) {
                val shape = path(ring).apply { close() }
                drawPath(shape, fill)
                drawPath(shape, colors.surface, style = Stroke(1.dp.toPx()))
            }
            if (b.court != null) {
                drawPath(path(b.outline), colors.tertiary.copy(alpha = .33f))
                b.court.wings.forEach { block(it) }
                if (b.court.garden.isNotEmpty()) {
                    drawPath(path(b.court.garden), colors.tertiary.copy(alpha = .72f))
                }
                drawPath(path(b.court.spine), colors.tertiary)
            } else if (b.outline.isEmpty()) {
                drawCircle(fill, 4.dp.toPx(), project(b.center))
            } else block(b.outline)
            if (b.extraOutline.isNotEmpty()) block(b.extraOutline)
            if (b.lobby.isNotEmpty()) drawPath(path(b.lobby), colors.tertiary)
            if (b.overhead.isNotEmpty()) {
                val bridge = path(b.overhead).apply { close() }
                drawPath(bridge, colors.primary.copy(alpha = .22f))
                drawPath(bridge, colors.primary, style = Stroke(1.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx()))))
            }
        }
        walk?.let {
            val route = path(it.line)
            drawPath(route, colors.surface, style = Stroke(8.dp.toPx(), cap = StrokeCap.Round))
            drawPath(route, colors.primary, style = Stroke(5.dp.toPx(), cap = StrokeCap.Round))
            if (step != null && step.vertex > 0) {
                drawPath(path(it.line.take(step.vertex+1)), colors.outline, style = Stroke(5.dp.toPx(), cap = StrokeCap.Round))
            }
            drawCircle(colors.primary, 7.dp.toPx(), project(it.line.first()))
            drawCircle(colors.error, 7.dp.toPx(), project(it.line.last()))
        }
        val taken = mutableListOf<Rect>()
        for (b in campus.places.sortedBy { when {
            it == place -> 0
            it.kind in listOf("gate","library","canteen") -> 1
            else -> 2
        } }) {
            val pos = project(b.center)
            val text = if (b.caption.isNotEmpty()) b.caption
                else if (b.name.startsWith("学生宿舍")) b.name.removePrefix("学生宿舍").replace("号楼","舍") else b.name
            paint.textSize = (10.dp.toPx() + scale * .6f).coerceAtMost(16.dp.toPx())
            val half = paint.measureText(text) / 2 + 4.dp.toPx()
            val box = Rect(pos.x - half, pos.y - paint.textSize, pos.x + half, pos.y + paint.textSize)
            if (box.left < 0 || box.right > size.width || box.top < 0 || box.bottom > size.height || taken.any { it.overlaps(box) }) continue
            taken.add(box)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 3.dp.toPx()
            paint.color = colors.surface.toArgb()
            drawContext.canvas.nativeCanvas.drawText(text,pos.x,pos.y + paint.textSize * .35f,paint)
            paint.style = Paint.Style.FILL
            paint.color = colors.onSurface.toArgb()
            drawContext.canvas.nativeCanvas.drawText(text,pos.x,pos.y + paint.textSize * .35f,paint)
        }
        step?.let {
            drawCircle(colors.surface, 11.dp.toPx(), project(it.at))
            drawCircle(colors.primary, 8.dp.toPx(), project(it.at))
        }
    }
}
