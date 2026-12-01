package ru.flowcrm.mobile.ui

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.widget.Button
import android.widget.CheckBox
import android.widget.TextView
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.R
import ru.flowcrm.mobile.api.Api
import ru.flowcrm.mobile.calls.CallLogSyncWorker
import ru.flowcrm.mobile.sync.ContactsSyncWorker
import ru.flowcrm.mobile.sync.LeadsCache
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : Activity() {

    private val scope = CoroutineScope(Dispatchers.Main)
    private lateinit var app: FlowCrmApp

    private val requiredPermissions: Array<String>
        get() = buildList {
            add(Manifest.permission.READ_CONTACTS)
            add(Manifest.permission.WRITE_CONTACTS)
            add(Manifest.permission.READ_PHONE_STATE)
            add(Manifest.permission.READ_CALL_LOG)
            add(Manifest.permission.READ_PHONE_NUMBERS)
            if (Build.VERSION.SDK_INT >= 33) {
                add(Manifest.permission.POST_NOTIFICATIONS)
                add(Manifest.permission.READ_MEDIA_AUDIO)
            } else {
                add(Manifest.permission.READ_EXTERNAL_STORAGE)
            }
        }.toTypedArray()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        app = application as FlowCrmApp
        if (!app.session.isLoggedIn) {
            startActivity(Intent(this, LoginActivity::class.java))
            finish()
            return
        }
        setContentView(R.layout.activity_main)

        findViewById<TextView>(R.id.tv_user).text = "${app.session.userName}\n${app.session.userLogin}"
        findViewById<TextView>(R.id.tv_server).text = app.session.baseUrl

        findViewById<CheckBox>(R.id.cb_autocreate).apply {
            isChecked = app.session.autoCreateLead
            setOnCheckedChangeListener { _, v -> app.session.autoCreateLead = v }
        }
        findViewById<CheckBox>(R.id.cb_overlay).apply {
            isChecked = app.session.overlayEnabled
            setOnCheckedChangeListener { _, v -> app.session.overlayEnabled = v }
        }

        findViewById<Button>(R.id.btn_permissions).setOnClickListener {
            requestPermissions(requiredPermissions, 1)
            if (!Settings.canDrawOverlays(this)) {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            }
            if (Build.VERSION.SDK_INT >= 30 && !Environment.isExternalStorageManager()) {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
            }
        }
        findViewById<Button>(R.id.btn_sync_contacts).setOnClickListener {
            WorkManager.getInstance(this).enqueue(OneTimeWorkRequestBuilder<ContactsSyncWorker>().build())
            toast("Синхронизация контактов запущена")
        }
        findViewById<Button>(R.id.btn_sync_calls).setOnClickListener {
            WorkManager.getInstance(this).enqueue(OneTimeWorkRequestBuilder<CallLogSyncWorker>().build())
            toast("Выгрузка журнала звонков запущена")
        }
        findViewById<Button>(R.id.btn_logout).setOnClickListener {
            scope.launch {
                withContext(Dispatchers.IO) { Api(app.session).logout() }
                startActivity(Intent(this@MainActivity, LoginActivity::class.java))
                finish()
            }
        }

        refreshStatus()
    }

    override fun onResume() {
        super.onResume()
        if (::app.isInitialized) refreshStatus()
    }

    private fun refreshStatus() {
        val missing = requiredPermissions.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        val status = buildString {
            if (missing.isEmpty()) append("Разрешения: все выданы")
            else append("Разрешения: не хватает ${missing.size} — нажмите «Выдать разрешения»")
            append('\n')
            append(if (Settings.canDrawOverlays(this@MainActivity)) "Оверлей: разрешён" else "Оверлей: не разрешён")
            append('\n')
            val allFiles = Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager()
            append(if (allFiles) "Файлы: полный доступ" else "Файлы: нет полного доступа")
            append('\n')
            append("Лидов в кэше: ${runCatching { LeadsCache(this@MainActivity).size }.getOrDefault(0)}")
        }
        findViewById<TextView>(R.id.tv_status).text = status
    }

    private fun toast(msg: String) =
        android.widget.Toast.makeText(this, msg, android.widget.Toast.LENGTH_SHORT).show()
}
