package com.gexart.calls.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Checkbox
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AssignmentReturn
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.FileUpload
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.NoteAdd
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material.icons.filled.Warehouse
import androidx.compose.material3.Button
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gexart.calls.core.Api
import com.gexart.calls.core.day
import com.gexart.calls.core.entityOf
import com.gexart.calls.core.json
import com.gexart.calls.core.list
import com.gexart.calls.core.money
import com.gexart.calls.core.rupeesText
import com.gexart.calls.core.str
import com.gexart.calls.core.toPaise
import org.json.JSONObject
import java.time.LocalDate

@Composable
fun BillingHome(where: Where) {
    val context = LocalContext.current
    val nav = LocalNav.current
    val me = LocalSession.current
    var period by rememberSaveable { mutableStateOf("month") }
    var add by remember { mutableStateOf("") }
    val now = LocalDate.now()
    val range = when (period) {
        "last" -> now.minusMonths(1).withDayOfMonth(1) to now.withDayOfMonth(1).minusDays(1)
        "year" -> LocalDate.of(if (now.monthValue >= 4) now.year else now.year - 1, 4, 1).let { it to it.plusYears(1).minusDays(1) }
        else -> now.withDayOfMonth(1) to now.withDayOfMonth(now.lengthOfMonth())
    }
    val sales = rememberRemote(if (me.can("invoice.view")) "/billing/sales/invoices?limit=1&startDate=${range.first}&endDate=${range.second}" else null)
    val recent = rememberRemote(if (me.can("invoice.view")) "/billing/sales/invoices?status=ALL&limit=5" else null)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (me.can("invoice.view")) {
            item { Chips(listOf("month" to "This month", "last" to "Last month", "year" to "This year"), period, { period = it }) }
            item {
                val t = sales.data?.optJSONObject("totals")
                fun figure(key: String) = if (t == null) "..." else money(t.optLong(key))
                Stat("Billed", figure("totalSalesPaise")) { where.go(true, 1) }
                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Stat("Received", figure("totalPaidPaise"), Modifier.weight(1f)) { where.go(true, 1) }
                    Stat("Pending", figure("totalPendingPaise"), Modifier.weight(1f)) { where.go(true, 1) }
                }
            }
        }
        item { Section("Create") }
        item {
            TileGrid(listOf(
                Tile("Invoice", Icons.Filled.NoteAdd, me.can("invoice.create", "invoice.request")) { if (me.can("invoice.create")) nav.navigate("invoiceNew") else openWeb(context, "/billing/invoices/new") },
                Tile("Customer", Icons.Filled.PersonAdd, me.can("parties.manage")) { add = "party" },
                Tile("Product", Icons.Filled.Inventory2, me.can("items.manage")) { add = "item" },
                Tile("Quotation", Icons.Filled.Description, me.can("quotation.create")) { openWeb(context, "/billing/quotations?new=1") },
                Tile("Purchase", Icons.Filled.ShoppingCart, me.can("purchases.create")) { openWeb(context, "/billing/purchases?new=1") },
                Tile("Expense", Icons.Filled.Payments, me.can("expenses.create")) { openWeb(context, "/billing/expenses?new=1") },
                Tile("Pro forma", Icons.Filled.FactCheck, me.can("proforma.create")) { openWeb(context, "/billing/proforma?new=1") },
                Tile("Challan", Icons.Filled.LocalShipping, me.can("challan.create")) { openWeb(context, "/billing/challans?new=1") },
            ))
        }
        val rows = recent.data?.list("invoices").orEmpty()
        if (rows.isNotEmpty()) {
            item { Section("Latest bills") }
            items(rows) { InvoiceRow(it) }
        }
        if (sales.error != null) item { Notice(sales.error, "Try again") { sales.reload(); recent.reload() } }
    }
    if (add == "party") PartyDialog(null, { add = "" }) { add = ""; toast(context, "Customer saved") }
    if (add == "item") ItemDialog(null, { add = "" }) { add = ""; toast(context, "Saved") }
}

@Composable
fun InvoiceRow(i: JSONObject) {
    val nav = LocalNav.current
    ItemRow(i.str("party_name"), "${i.str("invoice_no")} · ${day(i.str("date"))}", money(i.optLong("total_paise")), i.str("status"), onClick = { nav.navigate("invoice/${i.str("id")}") })
}

@Composable
fun InvoiceList() {
    val nav = LocalNav.current
    val me = LocalSession.current
    var search by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("ALL") }
    val list = rememberRemote("/billing/sales/invoices?status=$status&search=${enc(search)}&limit=100", if (search.isBlank()) 0 else 300)
    Box(Modifier.fillMaxSize()) {
        Feed(list, header = {
            SearchBox(search, { search = it }, "Number, customer or reference")
            val counts = list.data?.optJSONObject("counts")
            Chips(listOf("ALL" to "All", "PENDING" to "Pending", "OVERDUE" to "Overdue", "PAID" to "Paid", "CANCELLED" to "Cancelled").map { (k, v) -> k to (counts?.let { "$v ${it.optInt(k)}" } ?: v) }, status, { status = it })
        }) { root ->
            val rows = root.list("invoices")
            if (rows.isEmpty()) item { Notice("No bills here") }
            items(rows, key = { it.str("id") }) { InvoiceRow(it) }
        }
        if (me.can("invoice.create")) ExtendedFloatingActionButton(onClick = { nav.navigate("invoiceNew") }, modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), icon = { Icon(Icons.Filled.Add, null) }, text = { Text("Invoice") })
    }
}

@Composable
fun PartyList() {
    val nav = LocalNav.current
    val me = LocalSession.current
    var search by rememberSaveable { mutableStateOf("") }
    var type by rememberSaveable { mutableStateOf("CUSTOMER") }
    var adding by remember { mutableStateOf(false) }
    val list = rememberRemote("/billing/masters/parties?type=$type&search=${enc(search)}&limit=100", if (search.isBlank()) 0 else 300)
    Box(Modifier.fillMaxSize()) {
        Feed(list, header = {
            SearchBox(search, { search = it }, "Search parties")
            Chips(listOf("CUSTOMER" to "Customers", "VENDOR" to "Vendors"), type, { type = it })
        }) { root ->
            val rows = root.list("parties")
            if (rows.isEmpty()) item { Notice("No parties found") }
            items(rows, key = { it.str("id") }) { p ->
                ItemRow(p.str("name").trim(), listOf(p.str("phone"), p.str("gstin")).filter { it.isNotBlank() }.joinToString(" · "), onClick = { nav.navigate("party/${p.str("id")}") })
            }
        }
        if (me.can("parties.manage")) ExtendedFloatingActionButton(onClick = { adding = true }, modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), icon = { Icon(Icons.Filled.PersonAdd, null) }, text = { Text("Party") })
    }
    if (adding) PartyDialog(null, { adding = false }) { adding = false; list.reload() }
}

/** New party, or edit of the one given. Only what is typed here is sent, so other settings are untouched. */
@Composable
fun PartyDialog(party: JSONObject?, onClose: () -> Unit, onSaved: (JSONObject) -> Unit) {
    val action = rememberAction()
    var name by remember { mutableStateOf(party?.str("name")?.trim().orEmpty()) }
    var phone by remember { mutableStateOf(party?.str("phone").orEmpty()) }
    var gstin by remember { mutableStateOf(party?.str("gstin").orEmpty()) }
    var email by remember { mutableStateOf(party?.str("email").orEmpty()) }
    var address by remember { mutableStateOf(party?.str("billingAddress").orEmpty()) }
    var type by remember { mutableStateOf(party?.str("type")?.ifBlank { null } ?: "CUSTOMER") }
    val me = LocalSession.current
    // Which businesses have this party. A new one goes to all of them unless unticked.
    var places by remember { mutableStateOf<List<String>>(party?.optJSONArray("availableIn")?.let { a -> List(a.length()) { a.getString(it) } } ?: if (party == null) me.entities else emptyList()) }
    val choosePlaces = me.entities.size > 1 && places.isNotEmpty()
    FormDialog(if (party == null) "New party" else "Edit party", "Save", action.busy, name.isNotBlank() && phone.count { it.isDigit() }.let { it == 0 || it >= 10 }, onClose, {
        action.run {
            val body = json("name" to name.trim(), "type" to type, "phone" to phone.trim(), "gstin" to gstin.trim().uppercase(), "billingAddress" to address.trim())
            if (email.isNotBlank() || party != null) body.put("email", email.trim())
            if (gstin.trim().length == 15) body.put("stateCode", gstin.trim().take(2))
            if (choosePlaces) body.put("entities", org.json.JSONArray(places))
            val result = if (party == null) Api.post("/billing/masters/parties", body) else Api.put("/billing/masters/parties/${party.str("id")}", body)
            onSaved(result.optJSONObject("party") ?: JSONObject())
        }
    }) {
        Chips(listOf("CUSTOMER" to "Customer", "VENDOR" to "Vendor", "BOTH" to "Both"), type, { type = it })
        Field("Name", name, { name = it })
        Field("Phone (optional)", phone, { phone = it }, keyboard = KeyboardType.Phone)
        Field("GSTIN (optional)", gstin, { gstin = it.take(15) }, caps = true)
        Field("Email (optional)", email, { email = it }, keyboard = KeyboardType.Email)
        Field("Billing address", address, { address = it }, lines = 2)
        if (choosePlaces) {
            Text("Add to", fontSize = 12.sp)
            me.entities.forEach { id ->
                val on = id in places
                Row(Modifier.fillMaxWidth().clickable { places = if (on) places.filter { it != id }.ifEmpty { places } else places + id }, verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(on, null)
                    Text("  " + entityOf(id).name, fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
fun PartyScreen(id: String) {
    val nav = LocalNav.current
    val context = LocalContext.current
    val me = LocalSession.current
    var editing by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    val action = rememberAction()
    val party = rememberRemote("/billing/masters/parties/$id")
    val bills = rememberRemote(if (me.can("invoice.view")) "/billing/sales/invoices?partyId=$id&limit=100" else null)
    val p = party.data?.let { it.optJSONObject("party") ?: it }
    Page(p?.str("name")?.trim() ?: "Party", { nav.popBackStack() }, actions = {
        if (p != null && me.can("parties.manage")) {
            IconButton(onClick = { editing = true }) { Icon(Icons.Filled.Edit, "Edit") }
            IconButton(onClick = { removing = true }) { Icon(Icons.Filled.Delete, "Delete") }
        }
    }) { pad ->
        Feed(party, Modifier.padding(pad)) { root ->
            val d = root.optJSONObject("party") ?: root
            item {
                Panel {
                    KeyValue("Phone", d.str("phone"))
                    KeyValue("Email", d.str("email"))
                    KeyValue("GSTIN", d.str("gstin"))
                    KeyValue("Address", d.str("billingAddress"))
                    val phone = d.str("phone")
                    if (phone.isNotBlank()) Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { dial(context, phone) }) { Text("Call") }
                        OutlinedButton(onClick = { whatsApp(context, phone) }) { Text("WhatsApp") }
                    }
                }
            }
            if (me.can("invoice.create")) item { Button(onClick = { nav.navigate("invoiceNew?party=$id") }, Modifier.padding(top = 4.dp)) { Text("New invoice for this party") } }
            val rows = bills.data?.list("invoices").orEmpty()
            if (rows.isNotEmpty()) {
                val due = rows.filter { it.str("status") != "CANCELLED" }.sumOf { it.optLong("balance_amount_paise") }
                item { Section("Bills · ${money(due)} pending") }
                items(rows) { InvoiceRow(it) }
            }
            item { Panel { MenuRow("Statement and more", Icons.Filled.ReceiptLong) { openWeb(context, "/billing/parties") } } }
        }
    }
    if (editing && p != null) PartyDialog(p, { editing = false }) { editing = false; party.reload() }
    if (removing && p != null) FormDialog("Delete ${p.str("name").trim()}?", "Delete", action.busy, onDismiss = { removing = false }, onConfirm = {
        action.run { Api.delete("/billing/masters/parties/$id"); removing = false; nav.popBackStack() }
    }) { Text("Old bills keep the name. Someone with unpaid bills cannot be deleted.") }
}

@Composable
fun ItemList() {
    val me = LocalSession.current
    var search by rememberSaveable { mutableStateOf("") }
    var form by remember { mutableStateOf<JSONObject?>(null) }
    var adding by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<JSONObject?>(null) }
    val action = rememberAction()
    val list = rememberRemote("/billing/masters/items?search=${enc(search)}&limit=100", if (search.isBlank()) 0 else 300)
    val manage = me.can("items.manage")
    Box(Modifier.fillMaxSize()) {
        Feed(list, header = { SearchBox(search, { search = it }, "Search products and services") }) { root ->
            val rows = root.list("items")
            if (rows.isEmpty()) item { Notice("Nothing found") }
            items(rows, key = { it.str("id") }) { it2 ->
                ItemRow(it2.str("name"), listOf(if (it2.str("type") == "SERVICE") "Service" else "Goods", it2.str("hsnSac").takeIf { h -> h.isNotBlank() }?.let { h -> "HSN $h" }.orEmpty()).filter { s -> s.isNotBlank() }.joinToString(" · "), money(it2.optLong("salePricePaise")), onClick = if (manage) ({ form = it2 }) else null) {
                    if (manage) IconButton(onClick = { removing = it2 }) { Icon(Icons.Filled.Delete, "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        }
        if (manage) ExtendedFloatingActionButton(onClick = { adding = true }, modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp), icon = { Icon(Icons.Filled.Add, null) }, text = { Text("Product") })
    }
    if (adding) ItemDialog(null, { adding = false }) { adding = false; list.reload() }
    form?.let { ItemDialog(it, { form = null }) { form = null; list.reload() } }
    removing?.let { gone ->
        FormDialog("Delete ${gone.str("name")}?", "Delete", action.busy, onDismiss = { removing = null }, onConfirm = {
            action.run { Api.delete("/billing/masters/items/${gone.str("id")}"); removing = null; list.reload() }
        }) { Text("Old bills keep their lines. It will no longer be offered on new ones.") }
    }
}

@Composable
fun ItemDialog(item: JSONObject?, onClose: () -> Unit, onSaved: (JSONObject) -> Unit) {
    val action = rememberAction()
    val units = rememberRemote("/billing/masters/units")
    val taxes = rememberRemote("/billing/masters/taxes")
    val rates = taxes.data?.list("taxRates").orEmpty()
    var name by remember { mutableStateOf(item?.str("name").orEmpty()) }
    var type by remember { mutableStateOf(item?.str("type")?.ifBlank { null } ?: "SERVICE") }
    var hsn by remember { mutableStateOf(item?.str("hsnSac").orEmpty()) }
    var price by remember { mutableStateOf(item?.let { rupeesText(it.optLong("salePricePaise")) }.orEmpty()) }
    var tax by remember { mutableStateOf(item?.str("taxRateId").orEmpty()) }
    val chosen = tax.ifBlank { (rates.firstOrNull { it.optInt("rate_basis_points") == 1800 } ?: rates.firstOrNull())?.str("id").orEmpty() }
    val unit = item?.str("unitId")?.ifBlank { null } ?: units.data?.list("units")?.firstOrNull()?.str("id")
    FormDialog(if (item == null) "New product or service" else "Edit", "Save", action.busy, name.isNotBlank() && unit != null && chosen.isNotBlank(), onClose, {
        action.run {
            val body = json("name" to name.trim(), "type" to type, "hsnSac" to hsn.trim(), "unitId" to unit, "salePricePaise" to toPaise(price), "taxRateId" to chosen)
            val result = if (item == null) Api.post("/billing/masters/items", body) else Api.put("/billing/masters/items/${item.str("id")}", body)
            onSaved(result.optJSONObject("item") ?: JSONObject())
        }
    }) {
        Chips(listOf("SERVICE" to "Service", "GOODS" to "Goods"), type, { type = it })
        Field("Name", name, { name = it })
        Field("Price (₹)", price, { price = it }, keyboard = KeyboardType.Decimal)
        Field("HSN / SAC (optional)", hsn, { hsn = it }, keyboard = KeyboardType.Number)
        Text("GST", fontSize = 12.sp)
        Chips(rates.map { it.str("id") to "${it.optInt("rate_basis_points") / 100.0}".removeSuffix(".0") + "%" }, chosen, { tax = it })
    }
}

@Composable
fun BillingMore() {
    val context = LocalContext.current
    val me = LocalSession.current
    data class Link(val title: String, val icon: androidx.compose.ui.graphics.vector.ImageVector, val path: String, val show: Boolean)
    val groups = listOf(
        "Sales" to listOf(
            Link("Approvals", Icons.Filled.FactCheck, "/billing/approvals", me.can("invoice.approve", "invoice.request")),
            Link("Quotations", Icons.Filled.Description, "/billing/quotations", me.can("documents.view", "quotation.create")),
            Link("Sales orders", Icons.Filled.FactCheck, "/billing/sales-orders", me.can("documents.view", "sales_order.create")),
            Link("Pro forma invoices", Icons.Filled.Description, "/billing/proforma", me.can("documents.view", "proforma.create")),
            Link("Delivery challans", Icons.Filled.LocalShipping, "/billing/challans", me.can("documents.view", "challan.create")),
            Link("Packing lists", Icons.Filled.Inventory2, "/billing/packing-lists", me.can("documents.view", "challan.create")),
            Link("Credit notes", Icons.Filled.AssignmentReturn, "/billing/credit-notes", me.can("invoice.view")),
            Link("Subscriptions", Icons.Filled.Repeat, "/billing/subscriptions", me.can("invoice.create")),
        ),
        "Purchases" to listOf(
            Link("Purchases", Icons.Filled.ShoppingCart, "/billing/purchases", me.can("purchases.view")),
            Link("Purchase orders", Icons.Filled.NoteAdd, "/billing/purchase-orders", me.can("purchases.view", "purchase_order.create")),
            Link("Debit notes", Icons.Filled.AssignmentReturn, "/billing/debit-notes", me.can("purchases.view")),
            Link("Expenses", Icons.Filled.Payments, "/billing/expenses", me.can("expenses.view")),
            Link("Stock", Icons.Filled.Warehouse, "/billing/stock", me.can("inventory.view")),
        ),
        "Money and setup" to listOf(
            Link("Payments", Icons.Filled.AccountBalance, "/billing/payments", me.can("collections.view", "reports.view")),
            Link("GST, Tally and reports", Icons.Filled.BarChart, "/billing/reports", me.can("collections.view", "reports.view", "accounting.view")),
            Link("Import", Icons.Filled.FileUpload, "/billing/import", me.can("parties.manage", "items.manage")),
            Link("Billing settings", Icons.Filled.Settings, "/billing/settings", me.can("settings.view", "settings.manage")),
            Link("Roles and access", Icons.Filled.Security, "/billing/access", me.can("roles.manage", "audit.view")),
        ),
    )
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { AccountCard() }
        item { UpdatePanel() }
        groups.forEach { (title, links) ->
            val shown = links.filter { it.show }
            if (shown.isNotEmpty()) {
                item { Section(title) }
                item { Panel { shown.forEach { l -> MenuRow(l.title, l.icon) { openWeb(context, l.path) } } } }
            }
        }
    }
}
