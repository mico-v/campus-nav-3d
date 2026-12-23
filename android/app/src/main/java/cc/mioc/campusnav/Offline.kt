package cc.mioc.campusnav

import androidx.compose.ui.geometry.Offset
import org.json.JSONArray
import org.json.JSONObject

data class Place(val id: String, val name: String, val kind: String, val center: Offset,
                 val outline: List<Offset>, val terms: List<String>) {
    fun match(query: String): String? = (listOf(name) + terms).firstOrNull {
        it.replace("-", "").contains(query.trim().replace("-", ""), ignoreCase = true)
    }
}
data class Step(val at: Offset, val text: String)
data class Walk(val line: List<Offset>, val steps: List<Step>)
data class Campus(val places: List<Place>, val roads: List<List<Offset>>,
                  val fields: List<List<Offset>>, val water: List<List<Offset>>)

private fun JSONArray.point() = Offset(getDouble(0).toFloat(), getDouble(1).toFloat())
private fun JSONArray.line() = List(length()) { getJSONArray(it).point() }
private fun JSONObject.shapes(key: String) = getJSONArray(key).run { List(length()) { getJSONArray(it).line() } }

fun parseCampus(json: String): Campus = JSONObject(json).run {
    val places = getJSONArray("buildings").run {
        List(length()) { i ->
            getJSONObject(i).run {
                Place(getString("id"), getString("name"), optString("category"),
                    getJSONArray("center").point(), getJSONArray("outline").line(),
                    getJSONArray("terms").run { List(length()) { getString(it) } })
            }
        }
    }
    Campus(places, shapes("roads"), shapes("fields"), shapes("water"))
}

fun parseWalk(json: String, destination: String): Walk? = JSONObject(json).optJSONObject(destination)?.run {
    Walk(getJSONArray("line").line(), getJSONArray("steps").run {
        List(length()) { i -> getJSONObject(i).run { Step(getJSONArray("at").point(), getString("text")) } }
    })
}
