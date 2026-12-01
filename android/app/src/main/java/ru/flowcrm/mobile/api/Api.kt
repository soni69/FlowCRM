package ru.flowcrm.mobile.api

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

class ApiException(val status: Int, message: String) : Exception(message)

/** Тонкий клиент к API FlowCRM. Авторизация — сессионная кука tt_session. */
class Api(private val session: Session) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun url(path: String) = session.baseUrl + path

    private fun Request.Builder.withAuth(): Request.Builder {
        session.cookie?.let { header("Cookie", "tt_session=$it") }
        return this
    }

    private fun Request.execute(): JSONObject {
        client.newCall(this).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (res.code == 401) session.cookie = null // сессия протухла — на перелогин
            if (!res.isSuccessful) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrDefault("")
                throw ApiException(res.code, if (msg.isNotEmpty()) msg else "Ошибка ${res.code}")
            }
            return if (body.isNotEmpty()) runCatching { JSONObject(body) }.getOrDefault(JSONObject()) else JSONObject()
        }
    }

    private fun captureSession(res: okhttp3.Response) {
        res.headers("Set-Cookie").forEach { h ->
            if (h.startsWith("tt_session=")) {
                session.cookie = h.substringAfter("tt_session=").substringBefore(';')
            }
        }
    }

    /** Логин. base — «http://host:8080» или «https://crm.example.com». */
    fun login(base: String, login: String, password: String): JSONObject {
        session.baseUrl = base
        val req = Request.Builder()
            .url(url("/api/auth/login"))
            .post(JSONObject()
                .put("login", login).put("password", password)
                .toString().toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrDefault("Ошибка ${res.code}")
                throw ApiException(res.code, msg)
            }
            captureSession(res)
            return JSONObject(body).getJSONObject("user")
        }
    }

    fun logout() {
        runCatching {
            Request.Builder().url(url("/api/auth/logout")).withAuth()
                .post(ByteArray(0).toRequestBody(null)).build().execute()
        }
        session.logout()
    }

    fun me(): JSONObject =
        Request.Builder().url(url("/api/auth/me")).withAuth().build().execute().getJSONObject("user")

    /** Лиды текущего пользователя (для синхронизации контактов и кэша номеров).
     *  Только те, где он ответственный — даже у админа/тимлида в телефон идут свои. */
    fun leads(): JSONArray {
        val suffix = if (session.userId > 0) "?assignee_id=" + session.userId else ""
        return Request.Builder().url(url("/api/leads$suffix")).withAuth().build().execute().getJSONArray("leads")
    }

    /** Поиск лида по номеру — для карточки «звонит лид». */
    fun leadByPhone(phone: String): JSONObject? {
        val req = Request.Builder()
            .url(url("/api/leads/by-phone?phone=" + java.net.URLEncoder.encode(phone, "UTF-8")))
            .withAuth().build().execute()
        return if (req.isNull("lead")) null else req.getJSONObject("lead")
    }

    /** Отправить звонок с телефона на сервер. Возвращает call_id при совпадении с лидом. */
    fun ingestCall(
        phone: String,
        direction: String,
        durationSec: Int,
        startedAtIso: String,
        createIfMissing: Boolean = false,
    ): JSONObject =
        Request.Builder().url(url("/api/calls/ingest")).withAuth()
            .post(JSONObject()
                .put("phone", phone)
                .put("direction", direction)
                .put("duration_sec", durationSec)
                .put("started_at", startedAtIso)
                .put("create_if_missing", createIfMissing)
                .toString().toRequestBody("application/json".toMediaType()))
            .build().execute()

    /** Загрузить запись разговора к уже созданному на сервере звонку. */
    fun uploadRecording(callId: Long, file: File, mime: String) {
        uploadRecordingTo("/api/calls/$callId/recording", file, mime)
    }

    /** Запись для «неопознанного» звонка (без лида). */
    fun uploadOrphanRecording(orphanId: Long, file: File, mime: String) {
        uploadRecordingTo("/api/calls/orphan/$orphanId/recording", file, mime)
    }

    private fun uploadRecordingTo(path: String, file: File, mime: String) {
        val body = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart(
                "file", file.name,
                file.asRequestBody(mime.toMediaType()),
            ).build()
        Request.Builder().url(url(path)).withAuth()
            .post(body).build().execute()
    }
}
