package com.gexart.calls.core

import org.json.JSONObject

/** 1.0.20 is newer than 1.0.9. */
fun newerVersion(candidate: String, current: String): Boolean {
    val a = candidate.split(Regex("\\D+")).mapNotNull { it.toLongOrNull() }
    val b = current.split(Regex("\\D+")).mapNotNull { it.toLongOrNull() }
    for (i in 0 until maxOf(a.size, b.size)) {
        val x = a.getOrElse(i) { 0 }
        val y = b.getOrElse(i) { 0 }
        if (x != y) return x > y
    }
    return false
}

/** The CRM answers {error:{message}}, billing answers {error:"..."} with optional field details. */
fun errorMessage(json: JSONObject, code: Int): String {
    val err = json.opt("error")
    if (err is JSONObject) return err.optString("message", "Request failed ($code)")
    if (err is String && err.isNotBlank()) {
        val details = json.optJSONObject("details")
        val field = details?.keys()?.asSequence()?.firstOrNull { it != "_errors" }
        val first = field?.let { details.optJSONObject(it)?.optJSONArray("_errors")?.optString(0) }
        return if (first.isNullOrBlank()) err else "$err: $first"
    }
    return "Request failed ($code)"
}
