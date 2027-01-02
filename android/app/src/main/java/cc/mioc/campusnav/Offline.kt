package cc.mioc.campusnav

import androidx.compose.ui.geometry.Offset
import org.json.JSONArray
import org.json.JSONObject

data class Court(val wings: List<List<Offset>>, val spine: List<Offset>,
                 val garden: List<Offset> = emptyList())

data class Place(val id: String, val name: String, val kind: String, val center: Offset,
                 val outline: List<Offset>, val terms: List<String>,
                 val extraOutline: List<Offset> = emptyList(), val overhead: List<Offset> = emptyList(),
                 val lobby: List<Offset> = emptyList(), val caption: String = "", val court: Court? = null) {
    fun contains(point: Offset): Boolean {
        fun inside(ring: List<Offset>): Boolean {
            var inside = false
            var a = ring.lastOrNull() ?: return false
            for (b in ring) {
                if ((a.y > point.y) != (b.y > point.y) &&
                    point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside
                a = b
            }
            return inside
        }
        if (court != null) return inside(court.spine) || inside(outline)
        return inside(outline) || inside(extraOutline)
    }

    fun match(query: String): String? = (listOf(name) + terms).firstOrNull {
        it.replace("-", "").contains(query.trim().replace("-", ""), ignoreCase = true)
    }
}
data class Step(val at: Offset, val text: String, val vertex: Int)
data class Walk(val line: List<Offset>, val steps: List<Step>)
data class Campus(val places: List<Place>, val roads: List<List<Offset>>,
                  val fields: List<List<Offset>>, val water: List<List<Offset>>, val trees: List<Offset>)

private fun JSONArray.point() = Offset(getDouble(0).toFloat(), getDouble(1).toFloat())
private fun JSONArray.line() = List(length()) { getJSONArray(it).point() }
private fun JSONObject.shapes(key: String) = getJSONArray(key).run { List(length()) { getJSONArray(it).line() } }

fun parseCampus(json: String): Campus = JSONObject(json).run {
    val places = getJSONArray("buildings").run {
        List(length()) { i ->
            getJSONObject(i).run {
                Place(getString("id"), getString("name"), optString("category"),
                    getJSONArray("center").point(), getJSONArray("outline").line(),
                    getJSONArray("terms").run { List(length()) { getString(it) } },
                    optJSONArray("extraOutline")?.line().orEmpty(), optJSONArray("overhead")?.line().orEmpty(),
                    optJSONArray("lobby")?.line().orEmpty(), optString("caption"),
                    optJSONObject("court")?.run {
                        Court(shapes("wings"), getJSONArray("spine").line(), optJSONArray("garden")?.line().orEmpty())
                    })
            }
        }
    }
    Campus(places, shapes("roads"), shapes("fields"), shapes("water"), getJSONArray("trees").line())
}

fun parseWalk(json: String, destination: String): Walk? = JSONObject(json).optJSONObject(destination)?.run {
    val line = getJSONArray("line").line()
    var previous = -1
    Walk(line, getJSONArray("steps").run {
        List(length()) { i -> getJSONObject(i).run {
            val point = getJSONArray("at").point()
            val vertex = (previous + 1 until line.size).first { line[it] == point }
            previous = vertex
            Step(point, getString("text"), vertex)
        } }
    })
}

// Only join legs on the same access point. Never draw an invented connector.
fun viaWalk(first: Walk?, second: Walk?, via: Place): Walk? {
    if (first == null || second == null || first.line.last() != second.line.first()) return null
    val checkpoint = Step(first.line.last(), "途经${via.name}附近", first.line.lastIndex)
    return Walk(first.line + second.line.drop(1),
        first.steps.dropLast(1) + checkpoint + second.steps.drop(1).map {
            it.copy(vertex = it.vertex + first.line.lastIndex)
        })
}
