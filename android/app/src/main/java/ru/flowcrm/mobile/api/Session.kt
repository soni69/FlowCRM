package ru.flowcrm.mobile.api

import android.content.Context
import android.content.SharedPreferences
import ru.flowcrm.mobile.BuildConfig

// Хранилище сессии: адрес сервера, кука tt_session, текущий пользователь
class Session(context: Context) {

    private val prefs: SharedPreferences =
        context.getSharedPreferences("flowcrm_session", Context.MODE_PRIVATE)

    // Адрес сервера: вшитый при сборке (BuildConfig.SERVER_URL) либо введённый вручную
    var baseUrl: String
        get() = BuildConfig.SERVER_URL.ifBlank {
            prefs.getString("base_url", "") ?: ""
        }.trimEnd('/')
        set(v) = prefs.edit().putString("base_url", v.trimEnd('/')).apply()

    var cookie: String?
        get() = prefs.getString("cookie", null)
        set(v) = prefs.edit().putString("cookie", v).apply()

    var userName: String
        get() = prefs.getString("user_name", "") ?: ""
        set(v) = prefs.edit().putString("user_name", v).apply()

    var userLogin: String
        get() = prefs.getString("user_login", "") ?: ""
        set(v) = prefs.edit().putString("user_login", v).apply()

    var userId: Long
        get() = prefs.getLong("user_id", 0L)
        set(v) = prefs.edit().putLong("user_id", v).apply()

    /** Метка последнего прочитанного журнала звонков (мс). */
    var lastCallLogSync: Long
        get() = prefs.getLong("last_call_log_sync", 0L)
        set(v) = prefs.edit().putLong("last_call_log_sync", v).apply()

    /** Автосоздание лида по неизвестному номеру (выкл. по умолчанию — иначе личные звонки станут лидами). */
    var autoCreateLead: Boolean
        get() = prefs.getBoolean("auto_create_lead", false)
        set(v) = prefs.edit().putBoolean("auto_create_lead", v).apply()

    /** Показывать плавающую карточку «звонит лид» поверх звонилки. */
    var overlayEnabled: Boolean
        get() = prefs.getBoolean("overlay_enabled", true)
        set(v) = prefs.edit().putBoolean("overlay_enabled", v).apply()

    val isLoggedIn: Boolean get() = baseUrl.isNotEmpty() && !cookie.isNullOrEmpty()

    fun logout() {
        prefs.edit()
            .remove("cookie").remove("user_name").remove("user_login").remove("user_id")
            .apply()
    }
}
