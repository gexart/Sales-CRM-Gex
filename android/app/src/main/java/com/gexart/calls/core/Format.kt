package com.gexart.calls.core

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** A text field, or "" when it is missing or null. */
fun JSONObject.str(key: String): String = if (isNull(key)) "" else optString(key)

fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

fun JSONObject.list(key: String): List<JSONObject> = optJSONArray(key).objects()

fun json(vararg pairs: Pair<String, Any?>): JSONObject = JSONObject().apply { pairs.forEach { (k, v) -> if (v != null) put(k, v) } }

/** Indian grouping: 15,99,247.50 */
private fun group(n: String): String {
    if (n.length <= 3) return n
    val head = n.dropLast(3)
    return head.reversed().chunked(2).joinToString(",").reversed() + "," + n.takeLast(3)
}

fun money(paise: Long): String {
    val abs = kotlin.math.abs(paise)
    val cents = abs % 100
    val tail = if (cents == 0L) "" else "." + cents.toString().padStart(2, '0')
    return (if (paise < 0) "-₹" else "₹") + group((abs / 100).toString()) + tail
}

/** "1,250.50" typed by a person, in paise. */
fun toPaise(text: String): Long = text.replace(",", "").trim().toBigDecimalOrNull()?.multiply(BigDecimal(100))?.setScale(0, RoundingMode.HALF_UP)?.toLong() ?: 0L

/** Paise as plain text for an input box. */
fun rupeesText(paise: Long): String = BigDecimal(paise).movePointLeft(2).stripTrailingZeros().toPlainString()

private val DAY = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

/** "2026-12-04" or a full time stamp, shown as 4 Dec 2026. */
fun day(value: String): String = parseDay(value)?.format(DAY) ?: value

fun parseDay(value: String): LocalDate? = try {
    if (value.length > 10) Instant.parse(value).atZone(ZoneId.systemDefault()).toLocalDate() else LocalDate.parse(value)
} catch (e: Exception) {
    null
}

fun today(): String = LocalDate.now().toString()

/** closed_won -> Closed won */
fun label(value: String): String = value.replace('_', ' ').lowercase().replaceFirstChar { it.uppercase() }
