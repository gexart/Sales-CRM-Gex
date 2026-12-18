package com.gexart.calls.core

import android.content.Context
import android.webkit.CookieManager
import androidx.compose.runtime.mutableStateOf
import com.gexart.calls.Prefs
import com.gexart.calls.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

class ApiError(val status: Int, message: String) : Exception(message)

/**
 * The CRM and billing API. The session cookie lives in the system cookie store, so the native screens and the
 * few web screens share one sign-in (and people already signed in stay signed in after updating the app).
 */
object Api {
    lateinit var base: String
        private set

    /** The business being billed from. Null until the person's access is known; a fresh start opens the default one. */
    val entity = mutableStateOf<String?>(null)

    /** Everything remembered belongs to one business, so it is dropped when another is opened. */
    fun open(id: String) {
        forget()
        entity.value = id
    }

    /** Called when the server says the session has ended. */
    var onSignedOut: () -> Unit = {}

    /** Last answer for each address, so a screen shows at once while it refreshes. */
    private val cache = HashMap<String, JSONObject>()

    private var saved: SavedAnswers? = null

    /** When there is no signal and a saved copy is on screen: the time it was saved. Otherwise null. */
    val showingSavedFrom = mutableStateOf<Long?>(null)

    private val jar = object : CookieJar {
        // The session cookie is "secure", which the cookie store only accepts under an https address. The live CRM
        // already is one; this also lets a local test server on http keep the sign-in. Release builds refuse http.
        private fun key(url: HttpUrl) = url.newBuilder().scheme("https").build().toString()

        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val store = CookieManager.getInstance()
            cookies.forEach { store.setCookie(key(url), it.toString()) }
            store.flush()
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> =
            CookieManager.getInstance().getCookie(key(url))?.split(";")?.mapNotNull { Cookie.parse(url, it.trim()) } ?: emptyList()
    }

    private val http = OkHttpClient.Builder().cookieJar(jar).connectTimeout(20, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()

    fun init(context: Context) {
        saved = SavedAnswers(File(context.filesDir, "saved-answers"))
        val address = Prefs(context).baseUrl
        // A leftover or odd saved address must never stop the app opening: fall back to the built-in one.
        base = address.takeIf { it.startsWith("https://") } ?: context.getString(R.string.default_crm_url)
    }

    fun cached(path: String): JSONObject? = synchronized(cache) { cache[path] }

    fun forget() = synchronized(cache) { cache.clear() }

    /** Wipes everything kept for the person who was signed in. */
    fun wipe() {
        forget()
        saved?.wipe()
        showingSavedFrom.value = null
        entity.value = null
    }

    suspend fun get(path: String): JSONObject {
        val address = "$base$path" + (entity.value?.let { "#$it" } ?: "")
        val answer = try {
            call("GET", path, null).also {
                showingSavedFrom.value = null
                withContext(Dispatchers.IO) { saved?.put(address, it) }
            }
        } catch (e: ApiError) {
            // Only a missing connection falls back to the saved copy; anything the server says stands.
            if (e.status != 0) throw e
            val copy = withContext(Dispatchers.IO) { saved?.get(address) } ?: throw e
            showingSavedFrom.value = copy.at
            copy.body
        }
        synchronized(cache) { cache[path] = answer }
        return answer
    }
    suspend fun post(path: String, body: JSONObject = JSONObject(), headers: Map<String, String> = emptyMap()) = call("POST", path, body, headers).also { forget() }
    suspend fun put(path: String, body: JSONObject) = call("PUT", path, body).also { forget() }
    suspend fun patch(path: String, body: JSONObject) = call("PATCH", path, body).also { forget() }
    suspend fun delete(path: String, body: JSONObject? = null) = call("DELETE", path, body).also { forget() }

    fun newRef(): String = UUID.randomUUID().toString()

    private suspend fun call(method: String, path: String, body: JSONObject?, headers: Map<String, String> = emptyMap()): JSONObject = withContext(Dispatchers.IO) {
        val payload = body?.toString()?.toRequestBody("application/json; charset=utf-8".toMediaType())
            ?: if (method == "POST" || method == "PUT" || method == "PATCH") "{}".toRequestBody("application/json".toMediaType()) else null
        val request = Request.Builder().url("$base/api/v1$path").method(method, payload).header("x-requested-with", "gexart-crm").header("accept", "application/json")
        entity.value?.let { request.header("X-Company-Id", it) }
        headers.forEach { (k, v) -> request.header(k, v) }
        try {
            http.newCall(request.build()).execute().use { res ->
                val text = res.body?.string().orEmpty()
                val json = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
                if (!res.isSuccessful) {
                    if (res.code == 401 && !path.startsWith("/auth/")) onSignedOut()
                    throw ApiError(res.code, errorMessage(json, res.code))
                }
                json
            }
        } catch (e: IOException) {
            throw ApiError(0, "No connection. Check your internet and try again.")
        }
    }

    /** Downloads a file the server builds (PDF, receipt) using the signed-in session. */
    suspend fun download(context: Context, path: String, fileName: String): File = withContext(Dispatchers.IO) {
        val dir = context.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS) ?: context.cacheDir
        val file = File(dir, fileName.replace(Regex("[\\\\/:*?\"<>|]"), "-"))
        try {
            val request = Request.Builder().url("$base/api/v1$path")
            entity.value?.let { request.header("X-Company-Id", it) }
            http.newCall(request.build()).execute().use { res ->
                if (!res.isSuccessful) throw ApiError(res.code, "The file could not be created (${res.code})")
                file.outputStream().use { out -> res.body!!.byteStream().copyTo(out) }
            }
        } catch (e: IOException) {
            throw ApiError(0, "No connection. Check your internet and try again.")
        }
        file
    }
}
