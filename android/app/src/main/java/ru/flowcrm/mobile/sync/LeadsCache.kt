package ru.flowcrm.mobile.sync

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Локальный кэш «нормализованный номер → лид».
 * Нужен для мгновенного определения входящего звонка без сети.
 */
class LeadsCache(context: Context) {

    private val file = File(context.filesDir, "leads_cache.json")

    data class LeadRef(val id: Long, val name: String, val company: String, val stage: String)

    private var byPhone: Map<String, LeadRef> = emptyMap()

    val size: Int get() = byPhone.size

    init { load() }

    private fun load() {
        byPhone = runCatching {
            val arr = JSONArray(file.readText())
            buildMap {
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    put(o.getString("pn"), LeadRef(
                        o.getLong("id"), o.getString("name"),
                        o.optString("company"), o.optString("stage"),
                    ))
                }
            }
        }.getOrDefault(emptyMap())
    }

    fun replace(leads: JSONArray) {
        val out = JSONArray()
        val map = buildMap {
            for (i in 0 until leads.length()) {
                val l = leads.getJSONObject(i)
                val pn = l.optString("phone_norm")
                if (pn.length < 5) continue
                val ref = LeadRef(
                    l.getLong("id"), l.getString("name"),
                    l.optString("company"), l.optString("status"),
                )
                put(pn, ref)
                out.put(JSONObject()
                    .put("pn", pn).put("id", ref.id).put("name", ref.name)
                    .put("company", ref.company).put("stage", ref.stage))
            }
        }
        byPhone = map
        file.writeText(out.toString())
    }

    /** Совпадение по последним 10 цифрам — то же правило, что на сервере. */
    fun find(phone: String): LeadRef? {
        val digits = phone.filter(Char::isDigit)
        if (digits.length < 5) return null
        val suffix = digits.takeLast(10)
        return byPhone.entries.firstOrNull { it.key.takeLast(10) == suffix }?.value
    }
}

/** Нормализация номера как на сервере: 11 цифр на 7/8 → последние 10. */
fun normPhone(s: String): String {
    val d = s.filter(Char::isDigit)
    return if (d.length == 11 && (d[0] == '7' || d[0] == '8')) d.substring(1) else d
}
