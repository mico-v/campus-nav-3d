package cc.mioc.campusnav

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class OfflineTest {
    private fun asset(path: String) = File("src/main/assets/$path.json").readText()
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
