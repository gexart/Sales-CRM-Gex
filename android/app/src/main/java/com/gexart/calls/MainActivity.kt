package com.gexart.calls

import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.mutableStateOf
import com.gexart.calls.core.Api
import com.gexart.calls.ui.GexartApp
import com.gexart.calls.ui.GexartTheme

/**
 * Gexart One: CRM, billing and call recording in one native app. The everyday screens are Compose;
 * the rarer ones open the CRM's own page inside the app (see [WebActivity]).
 */
class MainActivity : ComponentActivity() {
    /** A screen asked for by an app shortcut or a notification, until the app has opened it. */
    private val requested = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#0B1120")
        window.navigationBarColor = Color.parseColor("#0B1120")
        Api.init(this)
        if (savedInstanceState == null) requested.value = pathOf(intent)
        setContent { GexartTheme { GexartApp(requested) } }
        UpdateWorker.schedule(this)
        val prefs = Prefs(this)
        if (prefs.configured) {
            CallSyncWorker.schedulePeriodic(this)
            NotifyWorker.schedule(this)
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 9)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        requested.value = pathOf(intent)
    }

    private fun pathOf(intent: Intent?) = intent?.getStringExtra("path")?.takeIf { it.startsWith("/") }
}
