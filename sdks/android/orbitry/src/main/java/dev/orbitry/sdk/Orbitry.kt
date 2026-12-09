package dev.orbitry.sdk

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.google.android.gms.appset.AppSet
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Orbitry MMP-lite for Android. Deterministic attribution from the Play Install
 * Referrer (Orbitry links put their click id in it); App Set ID, never the ad id.
 */
object Orbitry {
    data class Attribution(val matchType: String?, val source: String, val campaign: String, val deepLinkPath: String?)

    private const val PREFS = "orbitry"
    private lateinit var ingestKey: String
    private lateinit var endpoint: Uri
    private val main = Handler(Looper.getMainLooper())

    /** Call from Application.onCreate. [onAttribution] runs once, on the first open, on the main thread. */
    fun start(context: Context, ingestKey: String, endpoint: String, onAttribution: ((Attribution) -> Unit)? = null) {
        this.ingestKey = ingestKey
        this.endpoint = Uri.parse(endpoint)
        val app = context.applicationContext
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getString("installId", null) != null) return
        readReferrer(app) { referrer ->
            deviceId(app) { deviceId ->
                val body = JSONObject()
                    .put("ingestKey", ingestKey)
                    .put("platform", "android")
                    .put("deviceId", deviceId)
                    .put("country", Locale.getDefault().country.takeIf { it.length == 2 })
                    .put("appVersion", runCatching { app.packageManager.getPackageInfo(app.packageName, 0).versionName }.getOrNull())
                if (referrer != null) body.put("installReferrer", referrer)
                post("/sdk/v1/install", body) { res ->
                    val id = res?.optString("installId")?.takeIf { it.isNotEmpty() } ?: return@post
                    prefs.edit().putString("installId", id).apply()
                    val a = res.toAttribution()
                    main.post { onAttribution?.invoke(a) }
                }
            }
        }
    }

    /** Pass App Links (intent.data). Returns true for Orbitry links; [onPath] gets the in-app path. */
    fun handle(uri: Uri?, onPath: (String?) -> Unit): Boolean {
        val segs = uri?.pathSegments ?: return false
        if (uri.host != endpoint.host || segs.size < 2 || segs[0] != "l") return false
        val body = JSONObject().put("ingestKey", ingestKey).put("slug", segs[1]).put("platform", "android")
        post("/sdk/v1/open", body) { res -> main.post { onPath(res?.optString("deepLinkPath")?.takeIf { it.isNotEmpty() && it != "null" }) } }
        return true
    }

    private fun readReferrer(context: Context, done: (String?) -> Unit) {
        val client = InstallReferrerClient.newBuilder(context).build()
        client.startConnection(object : InstallReferrerStateListener {
            override fun onInstallReferrerSetupFinished(code: Int) {
                val ref = if (code == InstallReferrerClient.InstallReferrerResponse.OK) {
                    runCatching { client.installReferrer.installReferrer }.getOrNull()
                } else null
                runCatching { client.endConnection() }
                done(ref)
            }
            override fun onInstallReferrerServiceDisconnected() {}
        })
    }

    private fun deviceId(context: Context, done: (String) -> Unit) {
        AppSet.getClient(context).appSetIdInfo
            .addOnSuccessListener { done(it.id) }
            .addOnFailureListener { done(UUID.randomUUID().toString()) }
    }

    private fun post(path: String, body: JSONObject, done: (JSONObject?) -> Unit) = thread {
        val res = runCatching {
            val conn = URL(endpoint.buildUpon().path(path).build().toString()).openConnection() as HttpURLConnection
            conn.requestMethod = "POST"
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            if (conn.responseCode != 200) null else JSONObject(conn.inputStream.bufferedReader().readText())
        }.getOrNull()
        done(res)
    }

    private fun JSONObject.toAttribution() = Attribution(
        matchType = optString("matchType").ifEmpty { null },
        source = optString("source"),
        campaign = optString("campaign"),
        deepLinkPath = optString("deepLinkPath").takeIf { it.isNotEmpty() && it != "null" },
    )
}
