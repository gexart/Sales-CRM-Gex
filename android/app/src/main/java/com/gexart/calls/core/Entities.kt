package com.gexart.calls.core

/** The businesses that issue bills. Same ids and names as the website (shared/billing/entities.ts). */
data class Entity(val id: String, val name: String, val short: String)

val ENTITIES = listOf(
    Entity("default", "Gexart Ventures (Proprietorship)", "Proprietorship"),
    Entity("pvt", "Gexart Ventures Private Limited", "Private Limited"),
)

fun entityOf(id: String?) = ENTITIES.firstOrNull { it.id == id } ?: ENTITIES[0]
