package com.gexart.calls

import com.gexart.calls.core.SavedAnswers
import com.gexart.calls.core.day
import com.gexart.calls.core.errorMessage
import com.gexart.calls.core.json
import com.gexart.calls.core.label
import com.gexart.calls.core.money
import com.gexart.calls.core.newerVersion
import com.gexart.calls.core.rupeesText
import com.gexart.calls.core.str
import com.gexart.calls.core.toPaise
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class CoreTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun rupeesUseIndianGrouping() {
        assertEquals("₹0", money(0))
        assertEquals("₹999", money(99900))
        assertEquals("₹15,99,247.50", money(159924750))
        assertEquals("-₹1,000.05", money(-100005))
    }

    @Test fun typedAmountsBecomeExactPaise() {
        assertEquals(125050L, toPaise("1,250.50"))
        assertEquals(1L, toPaise("0.005"))
        assertEquals(0L, toPaise("abc"))
        assertEquals("1250.5", rupeesText(125050))
        assertEquals("1000", rupeesText(100000))
    }

    @Test fun datesAndLabelsReadWell() {
        assertEquals("4 Dec 2026", day("2026-12-04"))
        assertEquals("soon", day("soon"))
        assertEquals("Closed won", label("closed_won"))
    }

    @Test fun missingTextIsEmptyNotNull() {
        val row = JSONObject("""{"a":null,"b":"x"}""")
        assertEquals("", row.str("a"))
        assertEquals("", row.str("missing"))
        assertEquals("x", row.str("b"))
        assertFalse(json("a" to null).has("a"))
    }

    @Test fun onlyAHigherVersionIsAnUpdate() {
        assertTrue(newerVersion("1.0.20", "1.0.9"))
        assertTrue(newerVersion("1.1", "1.0.99"))
        assertFalse(newerVersion("1.0.9", "1.0.9"))
        assertFalse(newerVersion("1.0.8", "1.0.9"))
    }

    @Test fun bothServerErrorShapesAreReadable() {
        assertEquals("Sign in", errorMessage(JSONObject("""{"error":{"message":"Sign in"}}"""), 401))
        assertEquals("Check the form: Required", errorMessage(JSONObject("""{"error":"Check the form","details":{"name":{"_errors":["Required"]}}}"""), 400))
        assertEquals("Request failed (502)", errorMessage(JSONObject(), 502))
    }

    @Test fun savedAnswersComeBackAndCanBeWiped() {
        val saved = SavedAnswers(folder.newFolder("saved"), limit = 2)
        assertNull(saved.get("/a"))
        saved.put("/a", json("n" to 1), now = 1_000_000)
        saved.put("/b", json("n" to 2), now = 2_000_000)
        assertEquals(1, saved.get("/a")!!.body.getInt("n"))
        saved.put("/c", json("n" to 3), now = 3_000_000)
        assertNull("the oldest is dropped past the limit", saved.get("/a"))
        assertEquals(3, saved.get("/c")!!.body.getInt("n"))
        saved.wipe()
        assertNull(saved.get("/c"))
    }
}
