package com.gexart.calls.ui

import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.gexart.calls.R
import com.gexart.calls.WebActivity
import com.gexart.calls.core.Api
import com.gexart.calls.core.json
import com.gexart.calls.core.str
import org.json.JSONObject

/** Who is signed in and what they may do. */
class Session(
    val name: String, val email: String, val role: String, private val permissions: Set<String>,
    /** Businesses this person can bill from, and the company's default one. */
    val entities: List<String> = emptyList(), val defaultEntity: String = "default",
) {
    fun can(vararg p: String) = p.any { it in permissions }
    val billing get() = permissions.isNotEmpty() && can("billing.access")
}

val LocalSession = staticCompositionLocalOf<Session> { error("not signed in") }
val LocalNav = staticCompositionLocalOf<NavHostController> { error("no navigation") }
val LocalSignOut = staticCompositionLocalOf<() -> Unit> { {} }

/** Opens one of the CRM's pages inside the app, for the screens that are not native. */
fun openWeb(context: Context, path: String) {
    // Billing pages open on the same business as the screen they were opened from.
    val entity = Api.entity.value?.takeIf { path.startsWith("/billing") }
    val address = if (entity == null) path else path + (if ('?' in path) "&" else "?") + "entity=" + entity
    context.startActivity(Intent(context, WebActivity::class.java).putExtra("path", address))
}

private sealed interface Auth {
    data object Checking : Auth
    data object SignedOut : Auth
    data class Failed(val why: String) : Auth
    data class In(val session: Session) : Auth
}

private suspend fun loadSession(): Auth {
    val user = Api.get("/auth/status").getJSONObject("data").optJSONObject("user")
    if (user == null) {
        Api.wipe()
        return Auth.SignedOut
    }
    val me = try {
        Api.get("/billing-access/me").getJSONObject("data")
    } catch (e: com.gexart.calls.core.ApiError) {
        if (e.status == 0) throw e else JSONObject()
    }
    fun strings(key: String) = me.optJSONArray(key)?.let { list -> (0 until list.length()).map { list.getString(it) } }.orEmpty()
    val entities = strings("entities")
    val preferred = me.str("defaultEntity").ifBlank { "default" }
    if (Api.entity.value !in entities) (if (preferred in entities) preferred else entities.firstOrNull())?.let { Api.open(it) }
    return Auth.In(Session(user.str("name"), user.str("email"), user.str("role"), strings("permissions").toSet(), entities, preferred))
}

@Composable
fun GexartApp(requested: MutableState<String?>) {
    var auth by remember { mutableStateOf<Auth>(Auth.Checking) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        auth = Auth.Checking
        auth = try {
            loadSession()
        } catch (e: Exception) {
            Auth.Failed(e.message ?: "Could not reach Gexart")
        }
    }
    Api.onSignedOut = {
        Api.wipe()
        if (auth is Auth.In) auth = Auth.SignedOut
    }
    androidx.compose.material3.Surface(Modifier.fillMaxSize()) {
        when (val a = auth) {
            Auth.Checking -> Box(Modifier.fillMaxSize().background(Midnight), Alignment.Center) { Image(painterResource(R.drawable.app_logo), null, Modifier.size(150.dp)) }
            is Auth.Failed -> Box(Modifier.fillMaxSize(), Alignment.Center) { Notice(a.why, "Try again") { attempt++ } }
            Auth.SignedOut -> Login { attempt++ }
            is Auth.In -> {
                val nav = rememberNavController()
                val action = rememberAction()
                CompositionLocalProvider(LocalSession provides a.session, LocalNav provides nav, LocalSignOut provides {
                    action.run {
                        runCatching { Api.post("/auth/logout") }
                        Api.wipe()
                        attempt++
                    }
                }) { Screens(nav, requested) }
            }
        }
    }
}

@Composable
private fun Login(onDone: () -> Unit) {
    val context = LocalContext.current
    val action = rememberAction()
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.fillMaxWidth().background(Midnight).padding(vertical = 36.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Image(painterResource(R.drawable.app_logo), null, Modifier.size(110.dp))
            Text("Gexart One", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
            Text("CRM, billing and calls in one place", color = Color(0xFF93A0BC), fontSize = 13.sp)
        }
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Field("Work email", email, { email = it }, keyboard = KeyboardType.Email)
            OutlinedTextField(
                password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Password") }, singleLine = true,
                visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                trailingIcon = { IconButton(onClick = { show = !show }) { Icon(if (show) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, if (show) "Hide password" else "Show password") } },
                shape = MaterialTheme.shapes.small,
            )
            Button(
                onClick = {
                    action.run {
                        Api.wipe()
                        Api.post("/auth/login", json("email" to email.trim(), "password" to password))
                        // Never drop back to an empty form without saying why.
                        check(Api.get("/auth/status").getJSONObject("data").optJSONObject("user") != null) { "Signed in, but this phone did not keep the session. Restart the app and try again." }
                        onDone()
                    }
                },
                enabled = email.isNotBlank() && password.isNotBlank() && !action.busy, modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (action.busy) "Signing in..." else "Sign in", fontSize = 16.sp) }
            TextButton(onClick = { openWeb(context, "/") }, modifier = Modifier.fillMaxWidth()) { Text("First-time setup or password help") }
            Text("Forgot your password? Ask an administrator to reset it.", fontSize = 12.sp, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth())
        }
    }
}

/** Says plainly when the screen is showing the copy saved on the phone. */
@Composable
private fun SavedBanner() {
    val at = Api.showingSavedFrom.value ?: return
    val time = remember(at) { java.text.SimpleDateFormat("d MMM, h:mm a", java.util.Locale.ENGLISH).format(java.util.Date(at)) }
    androidx.compose.material3.Surface(color = MaterialTheme.colorScheme.secondaryContainer) {
        Text("No internet. Showing information saved $time", Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp), fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSecondaryContainer)
    }
}

private data class Tab(val title: String, val icon: ImageVector)

private val CRM_TABS = listOf(Tab("Home", Icons.Filled.Home), Tab("Accounts", Icons.Filled.Apartment), Tab("Deals", Icons.Filled.TrendingUp), Tab("Tasks", Icons.Filled.CheckCircle), Tab("More", Icons.Filled.Menu))
private val BILLING_TABS = listOf(Tab("Home", Icons.Filled.AccountBalanceWallet), Tab("Bills", Icons.Filled.ReceiptLong), Tab("Parties", Icons.Filled.People), Tab("Products", Icons.Filled.Inventory2), Tab("More", Icons.Filled.Menu))

/** Which tab of which section is showing. Remembered, so the app reopens where it was left. */
class Where(val billing: Boolean, val tab: Int, val go: (billing: Boolean, tab: Int) -> Unit)

@Composable
private fun Home() {
    val context = LocalContext.current
    val session = LocalSession.current
    val prefs = remember { context.getSharedPreferences("gexart_ui", Context.MODE_PRIVATE) }
    var billing by rememberSaveable { mutableStateOf(prefs.getBoolean("billing", false)) }
    var crmTab by rememberSaveable { mutableIntStateOf(0) }
    var billingTab by rememberSaveable { mutableIntStateOf(0) }
    val inBilling = billing && session.billing
    val tab = if (inBilling) billingTab else crmTab
    val where = Where(inBilling, tab) { b, t ->
        billing = b
        if (b) billingTab = t else crmTab = t
        prefs.edit().putBoolean("billing", b).apply()
    }
    BackHandler(tab != 0) { where.go(inBilling, 0) }
    Scaffold(
        topBar = {
            Column {
                if (session.billing) SectionSwitch(where) else Header()
                if (inBilling) EntitySwitch()
                UpdateBanner()
                SavedBanner()
            }
        },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
                (if (inBilling) BILLING_TABS else CRM_TABS).forEachIndexed { i, t ->
                    NavigationBarItem(selected = tab == i, onClick = { where.go(inBilling, i) }, icon = { Icon(t.icon, null) }, label = { Text(t.title, maxLines = 1) })
                }
            }
        },
    ) { pad ->
        // Keyed on the business, so every list is loaded afresh after switching.
        Box(Modifier.padding(pad)) { androidx.compose.runtime.key(if (inBilling) Api.entity.value else null) {
            if (inBilling) {
                when (tab) {
                    0 -> BillingHome(where)
                    1 -> InvoiceList()
                    2 -> PartyList()
                    3 -> ItemList()
                    else -> BillingMore()
                }
            } else {
                when (tab) {
                    0 -> CrmHome(where)
                    1 -> AccountList()
                    2 -> DealList()
                    3 -> TaskList()
                    else -> CrmMore()
                }
            }
        } }
    }
}

@Composable
private fun Header() {
    Row(Modifier.fillMaxWidth().background(Midnight).padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.drawable.app_logo), null, Modifier.size(38.dp))
        Spacer(Modifier.width(8.dp))
        Text("Gexart One", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
    }
}

/** The one switch between the two halves of the app: always at the top, always saying where you are. */
@Composable
private fun SectionSwitch(where: Where) {
    val initial = LocalSession.current.name.take(1).uppercase()
    Column(Modifier.fillMaxWidth().background(Midnight)) {
        Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.app_logo), null, Modifier.size(36.dp))
            Spacer(Modifier.width(8.dp))
            Text("Gexart One", Modifier.weight(1f), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Box(Modifier.size(34.dp).clip(CircleShape).background(Color(0xFF22304D)).clickable { where.go(where.billing, 4) }, Alignment.Center) { Text(initial, color = Color.White, fontWeight = FontWeight.Bold) }
        }
        Row(Modifier.padding(14.dp, 10.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFF172238)).padding(4.dp)) {
            listOf(Triple(false, "CRM", Icons.Filled.People), Triple(true, "Billing", Icons.Filled.ReceiptLong)).forEach { (isBilling, title, icon) ->
                val on = where.billing == isBilling
                val fill by animateColorAsState(if (on) Orange else Color.Transparent, label = "section")
                Row(
                    Modifier.weight(1f).height(40.dp).clip(RoundedCornerShape(11.dp)).background(fill).clickable { if (!on) where.go(isBilling, 0) },
                    horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(icon, null, Modifier.size(18.dp), tint = if (on) Color.White else Color(0xFF93A0BC))
                    Spacer(Modifier.width(8.dp))
                    Text(title, color = if (on) Color.White else Color(0xFF93A0BC), fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

/** Turns a CRM web address (from a shortcut or a notification) into the matching native screen. */
private fun openPath(path: String, nav: NavHostController, context: Context) {
    when {
        path == "/" -> nav.popBackStack("home", false)
        path == "/billing/invoices/new" -> nav.navigate("invoiceNew")
        path == "/billing/invoices" -> nav.navigate("invoices")
        else -> openWeb(context, path)
    }
}

@Composable
private fun Screens(nav: NavHostController, requested: MutableState<String?>) {
    val context = LocalContext.current
    val session = LocalSession.current
    WatchForUpdates()
    NavHost(nav, startDestination = "home") {
        composable("home") { Home() }
        composable("account/{id}") { AccountScreen(it.arguments!!.getString("id")!!) }
        composable("contacts") { ContactList() }
        composable("invoices") { Page("Sales invoices", { nav.popBackStack() }) { pad -> Box(Modifier.padding(pad)) { InvoiceList() } } }
        composable("invoice/{id}") { InvoiceScreen(it.arguments!!.getString("id")!!) }
        composable("invoiceNew?party={party}", listOf(navArgument("party") { type = NavType.StringType; nullable = true })) { InvoiceNew(it.arguments?.getString("party")) }
        composable("party/{id}") { PartyScreen(it.arguments!!.getString("id")!!) }
    }
    val path = requested.value
    LaunchedEffect(path) {
        if (path != null) {
            requested.value = null
            if (path == "/billing/invoices/new" && !session.can("invoice.create")) openWeb(context, path) else openPath(path, nav, context)
        }
    }
}
