package cc.mioc.campusnav

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class OfflineTest {
    private fun asset(path: String) = File("src/main/assets/$path.json").readText()
    @Test fun joinAtC4() {
        val campus = parseCampus(asset("shihu"))
        val c4 = campus.places.first { it.id == "place-03" }
        val gate = asset("shihu/place-02")
        for (b in campus.places.filter { it.id != "place-02" }) assertNotNull(b.name, parseWalk(gate,b.id))
        val first = parseWalk(gate,c4.id)!!
        val next = parseWalk(asset("shihu/place-03"),"place-05")!!
        val walk = viaWalk(first,next,c4)!!
        assertEquals(first.line.size + next.line.size - 1, walk.line.size)
        assertTrue(walk.steps.any { it.text.contains("途经C4") })
        walk.steps.forEach { assertEquals(it.at, walk.line[it.vertex]) }
        assertNull(viaWalk(next,next,c4))
    }

    @Test fun teachingCourts() {
        val campus = parseCampus(asset("shihu"))
        val group = listOf("place-03", "place-32", "place-33").map { id -> campus.places.single { it.id == id } }
        for (b in group) {
            val plan = b.court!!
            if (b.id == "place-32") {
                // C5's planted deck sits over a selectable garage, while the
                // pedestrian route ends outside the west edge of the building.
                assertEquals(4, plan.garden.size)
                assertTrue(b.contains(b.center))
                assertTrue(b.contains((plan.garden[0] + plan.garden[2]) / 2f))
                assertNotNull(b.match("C5车库"))
                assertNotNull(b.match("学思楼车库"))
                assertNull(b.match("C5-101"))
                val stop = parseWalk(asset("shihu/place-02"), b.id)!!.line.last()
                assertFalse(b.contains(stop))
                assertTrue(stop.x < b.outline.minOf { it.x })
            } else {
                assertTrue(plan.garden.isEmpty())
                assertFalse(b.contains(b.center))
            }
            assertEquals(2, plan.wings.size)
            for (wing in plan.wings) assertTrue(b.contains((wing[0] + wing[2]) / 2f))
        }
        group.zipWithNext().forEach { (a, b) ->
            assertEquals(a.court!!.spine[3], b.court!!.spine[0])
        }
        val avenue = parseWalk(asset("shihu/place-02"), "place-33")!!
        assertEquals(group.last().center.y, avenue.line.last().y, .1f)
    }

    @Test fun westDistrict() {
        val places = parseCampus(asset("shihu")).places
        val dining = places.single { it.id == "place-14" }
        fun middle(line: List<androidx.compose.ui.geometry.Offset>) = (line[0] + line[2]) / 2f
        assertTrue(dining.contains(dining.center))
        assertTrue(dining.contains(middle(dining.extraOutline)))
        assertFalse(dining.contains(middle(dining.overhead)))
        assertEquals(5, places.count { it.lobby.isNotEmpty() })
        assertEquals("dorm", places.single { it.match("西区菜鸟驿站") != null }.kind)
        assertNotNull(parseWalk(asset("shihu/west-hall-3"), "west-hall-5"))
    }

    @Test fun bothCampuses() {
        val shihu = parseCampus(asset("shihu"))
        assertTrue(shihu.places.any { it.match("c4302") != null })
        assertNotNull(parseWalk(asset("shihu/place-02"), "place-03"))
        val tp = parseCampus(asset("tianping"))
        assertTrue(tp.places.any { it.match("一教") != null })
        val west = asset("tianping/tp-west-gate")
        assertNull(parseWalk(west,"place-03"))
        for (place in tp.places.filter { it.id != "tp-west-gate" }) {
            val walk = parseWalk(west,place.id)!!
            assertEquals(walk.line.last(), walk.steps.last().at)
        }
    }
}
