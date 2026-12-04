package com.gexart.calls

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.runtime.mutableStateOf
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.gexart.calls.core.Api
import com.gexart.calls.core.list
import com.gexart.calls.core.newerVersion
import com.gexart.calls.core.str
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * The app updates itself from the CRM, which already collects every new build (Settings, Phone app).
 * Android installs an update only if it is signed with the same key as the app on the phone. It asks the person to
 * confirm the first time; from Android 12, later updates the app installed itself can go in without asking.
 */
object Updater {
    data class Release(val id: String, val version: String, val sha256: String)

    /** A newer build than the one installed, once found. */
    val available = mutableStateOf<Release?>(null)

    /** What is happening now, or why the last try failed. Blank when idle. */
    val status = mutableStateOf("")
    val busy = mutableStateOf(false)

    private var checkedAt = 0L

    private fun settings(context: Context) = context.getSharedPreferences("gexart_ui", Context.MODE_PRIVATE)
    fun automatic(context: Context) = settings(context).getBoolean("auto_update", true)
    fun setAutomatic(context: Context, on: Boolean) = settings(context).edit().putBoolean("auto_update", on).apply()

    fun installed(context: Context): String = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0"

    /** Asks the CRM for its builds. Without `force` it asks at most every half hour. */
    suspend fun check(context: Context, force: Boolean = false): Release? {
        if (!force && System.currentTimeMillis() - checkedAt < 30 * 60_000) return available.value
        val best = Api.get("/app-releases").list("data")
            .map { Release(it.str("id"), it.str("version_name"), it.str("sha256")) }
            .filter { it.version.matches(Regex("\\d+(\\.\\d+)+")) }
            .reduceOrNull { a, b -> if (newerVersion(b.version, a.version)) b else a }
        checkedAt = System.currentTimeMillis()
        available.value = best?.takeIf { newerVersion(it.version, installed(context)) }
        return available.value
    }

    fun mayInstall(context: Context) = context.packageManager.canRequestPackageInstalls()

    /** The phone's "allow this app to install updates" switch. Needed once. */
    fun askToAllow(context: Context) = context.startActivity(
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )

    /** Downloads the build, checks it, and hands it to Android to install over this one. */
    suspend fun install(context: Context, release: Release) {
        if (busy.value) return
        busy.value = true
        try {
            status.value = "Downloading ${release.version}..."
            val file = Api.download(context, "/app-releases/${release.id}/download", "GexartOne-${release.version}.apk")
            status.value = "Installing ${release.version}. The app will close; open it again."
            withContext(Dispatchers.IO) {
                verify(context, file, release)
                commit(context, file)
            }
        } catch (e: Exception) {
            status.value = e.message ?: "The update failed"
            busy.value = false
            throw e
        }
    }

    private fun verify(context: Context, file: File, release: Release) {
        if (release.sha256.isNotBlank()) {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    digest.update(buffer, 0, n)
                }
            }
            check(digest.digest().joinToString("") { "%02x".format(it) }.equals(release.sha256, true)) { "The download was incomplete. Try again." }
        }
        check(context.packageManager.getPackageArchiveInfo(file.path, 0)?.packageName == context.packageName) { "That file is not a Gexart One update" }
    }

    private fun commit(context: Context, file: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("gexart-one", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            session.commit(PendingIntent.getBroadcast(context, id, Intent(context, UpdateReceiver::class.java), flags).intentSender)
        }
    }

    /** True while one of the app's screens is in front of the person. */
    fun inUse(): Boolean {
        val state = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(state)
        return state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    fun notify(context: Context, text: String, open: Intent) {
        if (Build.VERSION.SDK_INT >= 26) {
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("gexart-app-update", "App updates", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val tap = PendingIntent.getActivity(context, 77, open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val note = NotificationCompat.Builder(context, "gexart-app-update").setSmallIcon(R.drawable.ic_stat).setContentTitle("Gexart One update").setContentText(text).setContentIntent(tap).setAutoCancel(true).build()
        try {
            NotificationManagerCompat.from(context).notify(7701, note)
        } catch (e: SecurityException) {
            // Notifications are switched off; the app shows the update when it is next opened.
        }
    }
}

/** Android's answer about an install. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                Updater.busy.value = false
                Updater.status.value = ""
                if (Updater.inUse()) context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) else Updater.notify(context, "Tap to finish updating", confirm)
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> {
                Updater.busy.value = false
                val why = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
                Updater.status.value = if (why.contains("ABORTED")) "" else "The update could not be installed. $why".trim()
            }
        }
    }
}

/** Looks for a new build a few times a day and installs it while the app is closed. */
class UpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val context = applicationContext
        if (!Updater.automatic(context) || Updater.inUse()) return Result.success()
        return try {
            Api.init(context)
            val release = Updater.check(context, force = true) ?: return Result.success()
            if (Updater.mayInstall(context)) Updater.install(context, release)
            else Updater.notify(context, "Version ${release.version} is ready. Open the app to update.", Intent(context, MainActivity::class.java))
            Result.success()
        } catch (e: Exception) {
            // Signed out or offline: the next run, or opening the app, tries again.
            Result.success()
        }
    }

    companion object {
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<UpdateWorker>(6, TimeUnit.HOURS)
                .setInitialDelay(1, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).setRequiresBatteryNotLow(true).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("gexart-update", ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
