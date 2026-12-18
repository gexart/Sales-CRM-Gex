package com.gexart.calls.ui

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.AddBusiness
import androidx.compose.material.icons.filled.AddTask
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PhoneInTalk
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gexart.calls.RecorderActivity
import com.gexart.calls.core.Api
import com.gexart.calls.core.day
import com.gexart.calls.core.json
import com.gexart.calls.core.label
import com.gexart.calls.core.list
import com.gexart.calls.core.money
import com.gexart.calls.core.parseDay
import com.gexart.calls.core.str
import com.gexart.calls.core.toPaise
import com.gexart.calls.core.today
import org.json.JSONObject
import java.net.URLEncoder
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

private val STAGES = listOf("new", "discovery", "qualified", "meeting_scheduled", "meeting_completed", "proposal_prep", "proposal_sent", "negotiation", "closed_won", "closed_lost")

/** A date picked by a person, as a time stamp at six in the evening here. */
private fun evening(date: String): String = LocalDate.parse(date).atTime(LocalTime.of(18, 0)).atZone(ZoneId.systemDefault()).toInstant().toString()

@Composable
fun CrmHome(where: Where) {
    val context = LocalContext.current
    val nav = LocalNav.current
    var add by remember { mutableStateOf("") }
    val dash = rememberRemote("/dashboard")
    Feed(dash) { root ->
        val d = root.getJSONObject("data")
        val k = d.getJSONObject("kpis")
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Stat("Accounts", k.optInt("accounts").toString(), Modifier.weight(1f)) { where.go(false, 1) }
                Stat("Open deals", k.optInt("open_opportunities").toString(), Modifier.weight(1f)) { where.go(false, 2) }
                Stat("Overdue", k.optInt("overdue_tasks").toString(), Modifier.weight(1f)) { where.go(false, 3) }
            }
        }
        item {
            TileGrid(listOf(
                Tile("New account", Icons.Filled.AddBusiness) { add = "account" },
                Tile("New contact", Icons.Filled.PersonAdd) { add = "contact" },
                Tile("New task", Icons.Filled.AddTask) { add = "task" },
                Tile("Contacts", Icons.Filled.People) { nav.navigate("contacts") },
                Tile("Calls", Icons.Filled.Call) { openWeb(context, "/outreach/calls") },
                Tile("Outreach", Icons.Filled.Send) { openWeb(context, "/outreach") },
                Tile("Daily calls", Icons.Filled.PhoneInTalk) { openWeb(context, "/calling") },
                Tile("Recorder", Icons.Filled.Mic) { context.startActivity(Intent(context, RecorderActivity::class.java)) },
            ))
        }
        val tasks = d.list("my_tasks")
        if (tasks.isNotEmpty()) {
            item { Section("My next tasks") }
            items(tasks.take(5)) { t -> ItemRow(t.str("title"), listOf(t.str("account_name"), day(t.str("due_at"))).filter { it.isNotBlank() }.joinToString(" · "), onClick = { where.go(false, 3) }) }
        }
        val stages = d.list("stages")
        if (stages.isNotEmpty()) {
            item { Section("Pipeline") }
            item { Panel { stages.forEach { KeyValue("${label(it.str("stage"))} (${it.optInt("n")})", money(it.optLong("amount_minor"))) } } }
        }
    }
    if (add == "account") AccountDialog({ add = "" }) { id -> add = ""; nav.navigate("account/$id") }
    if (add == "contact") ContactDialog(null, { add = "" }) { add = ""; toast(context, "Contact saved") }
    if (add == "task") TaskDialog(null, { add = "" }) { add = ""; dash.reload(); toast(context, "Task saved") }
}

@Composable
fun AccountList() {
    val nav = LocalNav.current
    var search by rememberSaveable { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    val list = rememberRemote("/accounts?pageSize=100&q=${enc(search)}", if (search.isBlank()) 0 else 300)
    Box(Modifier.fillMaxSize()) {
        Feed(list, header = { SearchBox(search, { search = it }, "Search accounts") }) { root ->
            val rows = root.list("data")
            if (rows.isEmpty()) item { Notice("No accounts found") }
            items(rows, key = { it.str("id") }) { a ->
                ItemRow(a.str("name"), listOf(a.str("city"), a.str("phone"), a.str("industry")).filter { it.isNotBlank() }.joinToString(" · "), status = a.str("status"), onClick = { nav.navigate("account/${a.str("id")}") })
            }
        }
        ExtendedFloatingActionButton(onClick = { adding = true }, modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), icon = { Icon(Icons.Filled.AddBusiness, null) }, text = { Text("Account") })
    }
    if (adding) AccountDialog({ adding = false }) { id -> adding = false; nav.navigate("account/$id") }
}

@Composable
private fun AccountDialog(onClose: () -> Unit, onSaved: (String) -> Unit) {
    val action = rememberAction()
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var anyway by remember { mutableStateOf(false) }
    FormDialog("New account", if (anyway) "Save anyway" else "Save", action.busy, name.isNotBlank(), onClose, {
        action.run {
            try {
                val saved = Api.post("/accounts", json("name" to name.trim(), "phone" to phone.trim(), "email" to email.trim(), "city" to city.trim(), "force" to anyway)).getJSONObject("data")
                onSaved(saved.str("id"))
            } catch (e: com.gexart.calls.core.ApiError) {
                if (e.status == 409) anyway = true
                throw e
            }
        }
    }) {
        Field("Business name", name, { name = it; anyway = false })
        Field("Phone", phone, { phone = it }, keyboard = KeyboardType.Phone)
        Field("Email", email, { email = it }, keyboard = KeyboardType.Email)
        Field("City", city, { city = it })
    }
}

@Composable
private fun ContactDialog(accountId: String?, onClose: () -> Unit, onSaved: () -> Unit) {
    val action = rememberAction()
    var first by remember { mutableStateOf("") }
    var last by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var anyway by remember { mutableStateOf(false) }
    FormDialog("New contact", if (anyway) "Save anyway" else "Save", action.busy, first.isNotBlank(), onClose, {
        action.run {
            try {
                Api.post("/contacts", json("first_name" to first.trim(), "last_name" to last.trim(), "phone" to phone.trim(), "email" to email.trim(), "account_id" to accountId, "force" to anyway))
                onSaved()
            } catch (e: com.gexart.calls.core.ApiError) {
                if (e.status == 409) anyway = true
                throw e
            }
        }
    }) {
        Field("First name", first, { first = it; anyway = false })
        Field("Last name", last, { last = it })
        Field("Phone", phone, { phone = it }, keyboard = KeyboardType.Phone)
        Field("Email", email, { email = it }, keyboard = KeyboardType.Email)
    }
}

@Composable
private fun TaskDialog(accountId: String?, onClose: () -> Unit, onSaved: () -> Unit) {
    val action = rememberAction()
    var title by remember { mutableStateOf("") }
    var due by remember { mutableStateOf(today()) }
    var priority by remember { mutableStateOf("medium") }
    FormDialog("New task", "Save", action.busy, title.isNotBlank(), onClose, {
        action.run {
            Api.post("/tasks", json("title" to title.trim(), "due_at" to evening(due), "priority" to priority, "account_id" to accountId))
            onSaved()
        }
    }) {
        Field("What needs doing", title, { title = it })
        DateField("Due", due, { due = it })
        Chips(listOf("low" to "Low", "medium" to "Medium", "high" to "High", "urgent" to "Urgent"), priority, { priority = it })
    }
}

@Composable
private fun DealDialog(accountId: String, onClose: () -> Unit, onSaved: () -> Unit) {
    val action = rememberAction()
    var name by remember { mutableStateOf("") }
    var amount by remember { mutableStateOf("") }
    FormDialog("New deal", "Save", action.busy, name.isNotBlank(), onClose, {
        action.run {
            Api.post("/opportunities", json("name" to name.trim(), "account_id" to accountId, "amount_minor" to toPaise(amount).takeIf { it > 0 }))
            onSaved()
        }
    }) {
        Field("Deal name", name, { name = it })
        Field("Value (₹)", amount, { amount = it }, keyboard = KeyboardType.Decimal)
    }
}

@Composable
private fun CallButtons(phone: String, email: String = "") {
    val context = LocalContext.current
    Row {
        if (phone.isNotBlank()) {
            IconButton(onClick = { dial(context, phone) }) { Icon(Icons.Filled.Call, "Call", tint = MaterialTheme.colorScheme.primary) }
            IconButton(onClick = { whatsApp(context, phone) }) { Icon(Icons.Filled.Chat, "WhatsApp", tint = Good) }
        }
        if (email.isNotBlank()) IconButton(onClick = { openUri(context, "mailto:$email") }) { Icon(Icons.Filled.Send, "Email", tint = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@Composable
fun ContactList() {
    val nav = LocalNav.current
    var search by rememberSaveable { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    val list = rememberRemote("/contacts?pageSize=100&q=${enc(search)}", if (search.isBlank()) 0 else 300)
    Page("Contacts", { nav.popBackStack() }, fab = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Filled.PersonAdd, null) }, text = { Text("Contact") }) }) { pad ->
        Feed(list, Modifier.padding(pad), header = { SearchBox(search, { search = it }, "Search contacts") }) { root ->
            val rows = root.list("data")
            if (rows.isEmpty()) item { Notice("No contacts found") }
            items(rows, key = { it.str("id") }) { c ->
                ItemRow(c.str("full_name"), listOf(c.str("account_name"), c.str("phone")).filter { it.isNotBlank() }.joinToString(" · "), onClick = c.str("account_id").takeIf { it.isNotBlank() }?.let { id -> { nav.navigate("account/$id") } }) {
                    CallButtons(c.str("phone"))
                }
            }
        }
    }
    if (adding) ContactDialog(null, { adding = false }) { adding = false; list.reload() }
}

@Composable
fun AccountScreen(id: String) {
    val nav = LocalNav.current
    val context = LocalContext.current
    val session = LocalSession.current
    var add by remember { mutableStateOf("") }
    val account = rememberRemote("/accounts/$id")
    val contacts = rememberRemote("/contacts?account_id=$id&pageSize=50")
    val deals = rememberRemote("/opportunities?account_id=$id&pageSize=50")
    val tasks = rememberRemote("/tasks?account_id=$id&open=1&pageSize=50")
    Page(account.data?.optJSONObject("data")?.str("name") ?: "Account", { nav.popBackStack() }) { pad ->
        Feed(account, Modifier.padding(pad)) { root ->
            val a = root.getJSONObject("data")
            item {
                Panel {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) { Chip(a.str("status")) }
                        CallButtons(a.str("phone"), a.str("email"))
                    }
                    KeyValue("Phone", a.str("phone"))
                    KeyValue("Email", a.str("email"))
                    KeyValue("City", a.str("city"))
                    KeyValue("Industry", a.str("industry"))
                    KeyValue("Website", a.str("website"))
                    KeyValue("Owner", a.str("owner_name"))
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { add = "contact" }, Modifier.weight(1f)) { Text("+ Contact") }
                    OutlinedButton(onClick = { add = "deal" }, Modifier.weight(1f)) { Text("+ Deal") }
                    OutlinedButton(onClick = { add = "task" }, Modifier.weight(1f)) { Text("+ Task") }
                }
            }
            val people = contacts.data?.list("data").orEmpty()
            if (people.isNotEmpty()) {
                item { Section("Contacts") }
                items(people) { c -> ItemRow(c.str("full_name"), listOf(c.str("job_title"), c.str("phone")).filter { it.isNotBlank() }.joinToString(" · ")) { CallButtons(c.str("phone"), c.str("email")) } }
            }
            val open = deals.data?.list("data").orEmpty()
            if (open.isNotEmpty()) {
                item { Section("Deals") }
                items(open) { DealRow(it, deals) }
            }
            val todo = tasks.data?.list("data").orEmpty()
            if (todo.isNotEmpty()) {
                item { Section("Open tasks") }
                items(todo) { TaskRow(it, tasks) }
            }
            item {
                Panel {
                    if (session.billing) MenuRow("Bill this account", Icons.Filled.Inventory2, "Open it in the CRM page to create its billing customer") { openWeb(context, "/accounts/$id") }
                    MenuRow("Full account page", Icons.Filled.Apartment, "Timeline, files, edit and more") { openWeb(context, "/accounts/$id") }
                }
            }
        }
    }
    if (add == "contact") ContactDialog(id, { add = "" }) { add = ""; contacts.reload() }
    if (add == "deal") DealDialog(id, { add = "" }) { add = ""; deals.reload() }
    if (add == "task") TaskDialog(id, { add = "" }) { add = ""; tasks.reload() }
}

@Composable
private fun DealRow(d: JSONObject, list: Remote) {
    val context = LocalContext.current
    val action = rememberAction()
    var menu by remember { mutableStateOf(false) }
    var closing by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    suspend fun move(stage: String, why: String?) {
        Api.patch("/opportunities/${d.str("id")}", json("stage" to stage, "win_loss_reason" to why))
        toast(context, "Moved to ${label(stage)}")
        list.reload()
    }
    Box {
        ItemRow(d.str("name"), d.str("account_name"), money(d.optLong("amount_minor")), d.str("stage"), onClick = { menu = true })
        DropdownMenu(menu, { menu = false }) {
            DropdownMenuItem({ Text("Move to", fontWeight = FontWeight.Bold) }, {}, enabled = false)
            STAGES.filter { it != d.str("stage") }.forEach { s ->
                DropdownMenuItem({ Text(label(s)) }, { menu = false; if (s.startsWith("closed")) closing = s else action.run { move(s, null) } })
            }
            DropdownMenuItem({ Text("Open full deal") }, { menu = false; openWeb(context, "/opportunities/${d.str("id")}") })
        }
    }
    if (closing.isNotBlank()) FormDialog(label(closing), "Save", action.busy, onDismiss = { closing = "" }, onConfirm = { action.run { move(closing, reason.trim().ifBlank { null }); closing = "" } }) {
        Field("Reason (why it was ${if (closing == "closed_won") "won" else "lost"})", reason, { reason = it }, lines = 2)
    }
}

@Composable
fun DealList() {
    var search by rememberSaveable { mutableStateOf("") }
    var show by rememberSaveable { mutableStateOf("open") }
    val filter = when (show) { "open" -> "&open=1"; "won" -> "&stage=closed_won"; "lost" -> "&stage=closed_lost"; else -> "" }
    val list = rememberRemote("/opportunities?pageSize=100&q=${enc(search)}$filter", if (search.isBlank()) 0 else 300)
    Feed(list, header = {
        SearchBox(search, { search = it }, "Search deals")
        Chips(listOf("open" to "Open", "won" to "Won", "lost" to "Lost", "all" to "All"), show, { show = it })
    }) { root ->
        val rows = root.list("data")
        if (rows.isEmpty()) item { Notice("No deals here. Add one from an account.") }
        else item { Text("Tap a deal to move it to another stage", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        items(rows, key = { it.str("id") }) { DealRow(it, list) }
    }
}

@Composable
private fun TaskRow(t: JSONObject, list: Remote) {
    val context = LocalContext.current
    val action = rememberAction()
    val done = t.str("status") == "completed"
    val late = !done && parseDay(t.str("due_at"))?.isBefore(LocalDate.now()) == true
    val due = t.str("due_at").takeIf { it.isNotBlank() }?.let { (if (late) "Overdue · " else "Due ") + day(it) }.orEmpty()
    Panel(onClick = { openWeb(context, "/tasks/${t.str("id")}") }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = {
                action.run {
                    Api.patch("/tasks/${t.str("id")}", json("status" to if (done) "open" else "completed", "reopen" to if (done) true else null))
                    list.reload()
                }
            }) { Icon(if (done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked, if (done) "Reopen" else "Mark done", tint = if (done) Good else MaterialTheme.colorScheme.onSurfaceVariant) }
            Column(Modifier.weight(1f)) {
                Text(t.str("title"), fontWeight = FontWeight.SemiBold)
                Text(listOf(t.str("account_name"), due).filter { it.isNotBlank() }.joinToString(" · "), fontSize = 12.5.sp, color = if (late) Bad else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (t.str("priority") == "high" || t.str("priority") == "urgent") Chip(t.str("priority"))
        }
    }
}

@Composable
fun TaskList() {
    var show by rememberSaveable { mutableStateOf("mine") }
    var adding by remember { mutableStateOf(false) }
    val filter = when (show) { "mine" -> "&open=1&mine=1"; "open" -> "&open=1"; else -> "&status=completed&sort=updated_at&dir=desc" }
    val list = rememberRemote("/tasks?pageSize=100$filter")
    Box(Modifier.fillMaxSize()) {
        Feed(list, header = { Chips(listOf("mine" to "My open", "open" to "All open", "done" to "Done"), show, { show = it }, Modifier.padding(top = 6.dp)) }) { root ->
            val rows = root.list("data")
            if (rows.isEmpty()) item { Notice("Nothing here. You are all caught up.") }
            items(rows, key = { it.str("id") }) { TaskRow(it, list) }
        }
        ExtendedFloatingActionButton(onClick = { adding = true }, modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), icon = { Icon(Icons.Filled.AddTask, null) }, text = { Text("Task") })
    }
    if (adding) TaskDialog(null, { adding = false }) { adding = false; list.reload() }
}

@Composable
fun AccountCard() {
    val session = LocalSession.current
    val signOut = LocalSignOut.current
    Panel {
        Text(session.name, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        Text("${session.email} · ${label(session.role)}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.fillMaxWidth().padding(top = 6.dp)) {
            OutlinedButton(onClick = signOut) { Icon(Icons.AutoMirrored.Filled.Logout, null, Modifier.size(18.dp)); Text("  Sign out") }
        }
    }
}

@Composable
fun CrmMore() {
    val context = LocalContext.current
    val nav = LocalNav.current
    androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 12.dp)) {
        item { AccountCard() }
        item { UpdatePanel() }
        item {
            Panel {
                MenuRow("Daily calls", Icons.Filled.PhoneInTalk, "Who to call today, results and follow-ups") { openWeb(context, "/calling") }
                MenuRow("Contacts", Icons.Filled.People) { nav.navigate("contacts") }
                MenuRow("Call recording", Icons.Filled.Mic, "Folder, permissions and activity on this phone") { context.startActivity(Intent(context, RecorderActivity::class.java)) }
                MenuRow("Calls", Icons.Filled.Call) { openWeb(context, "/outreach/calls") }
            }
        }
        item {
            Panel {
                MenuRow("Autopilot", Icons.Filled.AutoAwesome) { openWeb(context, "/autopilot") }
                MenuRow("Campaigns", Icons.Filled.Campaign) { openWeb(context, "/campaigns") }
                MenuRow("Prospecting", Icons.Filled.Search) { openWeb(context, "/prospecting") }
                MenuRow("Outreach", Icons.Filled.Send) { openWeb(context, "/outreach") }
                MenuRow("Sales assets", Icons.Filled.Folder) { openWeb(context, "/sales-assets") }
                MenuRow("Products", Icons.Filled.Inventory2) { openWeb(context, "/products") }
                MenuRow("Reports", Icons.Filled.BarChart) { openWeb(context, "/reports") }
                MenuRow("Settings", Icons.Filled.Settings, "Users, phone app, integrations") { openWeb(context, "/settings") }
            }
        }
    }
}
