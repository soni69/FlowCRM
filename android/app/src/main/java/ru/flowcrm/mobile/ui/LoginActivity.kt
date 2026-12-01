package ru.flowcrm.mobile.ui

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.TextView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ru.flowcrm.mobile.BuildConfig
import ru.flowcrm.mobile.FlowCrmApp
import ru.flowcrm.mobile.R
import ru.flowcrm.mobile.api.Api

class LoginActivity : Activity() {

    private val scope = CoroutineScope(Dispatchers.Main)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as FlowCrmApp
        if (app.session.isLoggedIn) {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
            return
        }
        setContentView(R.layout.activity_login)

        val etServer = findViewById<EditText>(R.id.et_server)
        val etLogin = findViewById<EditText>(R.id.et_login)
        val etPass = findViewById<EditText>(R.id.et_password)
        val btn = findViewById<Button>(R.id.btn_login)
        val err = findViewById<TextView>(R.id.tv_error)
        val progress = findViewById<ProgressBar>(R.id.progress)

        // Если адрес сервера вшит в сборку — поле прячем, остаются только логин/пароль
        val fixedUrl = BuildConfig.SERVER_URL.isNotBlank()
        etServer.visibility = if (fixedUrl) View.GONE else View.VISIBLE
        etServer.setText(app.session.baseUrl.ifBlank { "http://" })

        btn.setOnClickListener {
            val base = if (fixedUrl) BuildConfig.SERVER_URL else etServer.text.toString().trim()
            val login = etLogin.text.toString().trim()
            val pass = etPass.text.toString()
            if (base.isBlank() || login.isBlank() || pass.isBlank()) {
                err.text = "Заполните все поля"
                return@setOnClickListener
            }
            err.text = ""
            progress.visibility = View.VISIBLE
            btn.isEnabled = false
            scope.launch {
                try {
                    val user = withContext(Dispatchers.IO) { Api(app.session).login(base, login, pass) }
                    app.session.userName = user.optString("name")
                    app.session.userLogin = user.optString("login")
                    app.session.userId = user.optLong("id")
                    startActivity(Intent(this@LoginActivity, MainActivity::class.java))
                    finish()
                } catch (e: Exception) {
                    err.text = e.message ?: "Ошибка подключения"
                } finally {
                    progress.visibility = View.GONE
                    btn.isEnabled = true
                }
            }
        }
    }
}
