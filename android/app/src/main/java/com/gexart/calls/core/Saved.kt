package com.gexart.calls.core

import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * The last answer for each address, kept on the phone so the app still opens and shows something with no signal.
 * Lives in the app's private storage and is wiped when someone signs out or another person signs in.
 */
class SavedAnswers(private val dir: File, private val limit: Int = 150) {
    class Saved(val body: JSONObject, val at: Long)

    private fun file(address: String) = File(dir, MessageDigest.getInstance("SHA-256").digest(address.toByteArray()).joinToString("") { "%02x".format(it) })

    @Synchronized
    fun put(address: String, body: JSONObject, now: Long = System.currentTimeMillis()) {
        try {
            dir.mkdirs()
            val target = file(address)
            val half = File(dir, target.name + ".new")
            half.writeText(body.toString())
            if (!half.renameTo(target)) {
                target.delete()
                half.renameTo(target)
            }
            target.setLastModified(now)
            val all = dir.listFiles().orEmpty()
            if (all.size > limit) all.sortedBy { it.lastModified() }.take(all.size - limit).forEach { it.delete() }
        } catch (e: Exception) {
            // A full disk must never break a screen that has its answer.
        }
    }

    /** Null when nothing is saved, or the saved copy cannot be read. */
    @Synchronized
    fun get(address: String): Saved? = try {
        val f = file(address)
        if (f.isFile) Saved(JSONObject(f.readText()), f.lastModified()) else null
    } catch (e: Exception) {
        null
    }

    @Synchronized
    fun wipe() {
        dir.listFiles().orEmpty().forEach { it.delete() }
    }
}
