package com.gexart.calls.core

/** The businesses that issue bills. Same ids and names as the website (shared/billing/entities.ts). */
data class Entity(val id: String, val name: String, val short: String)

val ENTITIES = listOf(
    Entity("pvt", "Gexart Ventures Private Limited", "Private Limited"),
    Entity("default", "Gexart Ventures (Proprietorship)", "Proprietorship"),
)

fun entityOf(id: String?) = ENTITIES.firstOrNull { it.id == id } ?: ENTITIES.first { it.id == "default" }
