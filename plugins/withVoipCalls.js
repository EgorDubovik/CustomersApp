/**
 * Входящие звонки через VoIP-пуши Telnyx (iOS).
 *
 * Папка ios/ не хранится в git и каждый раз генерируется `expo prebuild`, поэтому
 * всё нативное, что требует @telnyx/react-voice-commons-sdk, вносится здесь:
 *
 * - фоновые режимы `voip` (PushKit будит убитое приложение) и `audio`
 *   (разговор не обрывается, когда экран гаснет);
 * - AppDelegate становится делегатом PushKit и отдаёт токен и пуши SDK. Сам
 *   PKPushRegistry создаёт react-native-voip-push-notification и назначает
 *   делегатом именно AppDelegate, поэтому методы должны быть здесь.
 *
 * На каждый VoIP-пуш SDK сразу вызывает CallKit `reportNewIncomingCall` в нативном
 * коде, до загрузки JS. Без этого iOS убивает приложение и перестаёт доставлять ему
 * VoIP-пуши, так что эту часть в JS переносить нельзя.
 *
 * `aps-environment` добавляет плагин expo-notifications.
 */
const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withAppDelegate,
  withDangerousMod,
  withInfoPlist,
  withMainActivity,
} = require('expo/config-plugins');

const MARK = '// @voip-calls';

function withBackgroundModes(config) {
  return withInfoPlist(config, (cfg) => {
    const modes = new Set(cfg.modResults.UIBackgroundModes ?? []);
    ['voip', 'audio', 'remote-notification'].forEach((mode) => modes.add(mode));
    cfg.modResults.UIBackgroundModes = [...modes];
    return cfg;
  });
}

/** Вставка, которая падает на сборке, а не молча пропускается, если шаблон Expo поменялся. */
function insertOnce(src, anchor, insertion, { after = true } = {}) {
  if (!anchor.test(src)) {
    throw new Error(`withVoipCalls: не нашёл в AppDelegate.swift место для вставки (${anchor})`);
  }
  return src.replace(anchor, (match) => (after ? match + insertion : insertion + match));
}

function patchAppDelegate(src) {
  if (src.includes(MARK)) return src;

  src = insertOnce(src, /^/, `import PushKit ${MARK}\nimport TelnyxVoiceCommons\n`, { after: false });

  src = insertOnce(src, /class AppDelegate: ExpoAppDelegate/, ', PKPushRegistryDelegate');

  src = insertOnce(
    src,
    /\n(\s*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/,
    `\n    // PushKit регистрируется до React: пуш, разбудивший убитое приложение, не должен ждать JS.\n    TelnyxVoipPushHandler.initializeVoipRegistration()`,
    { after: false },
  );

  const delegateMethods = `

  // MARK: - VoIP push (PushKit) ${MARK}
  public func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    TelnyxVoipPushHandler.shared.handleVoipTokenUpdate(pushCredentials, type: type)
  }

  public func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    TelnyxVoipPushHandler.shared.handleVoipPush(payload, type: type, completion: completion)
  }`;

  // Методы — в конец класса AppDelegate: перед объявлением следующего класса в файле.
  return insertOnce(src, /\n}\n\s*\nclass ReactNativeDelegate/, delegateMethods, { after: false });
}

function withVoipAppDelegate(config) {
  return withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== 'swift') {
      throw new Error('withVoipCalls: ожидался AppDelegate на Swift');
    }
    cfg.modResults.contents = patchAppDelegate(cfg.modResults.contents);
    return cfg;
  });
}

// ─── Android VoIP (TelnyxMainActivity + FCM service + notification action receiver) ───

function patchMainActivity(src) {
  if (src.includes(MARK)) return src;

  src = insertOnce(
    src,
    /import com\.facebook\.react\.ReactActivity\b/,
    `\nimport com.telnyx.react_voice_commons.TelnyxMainActivity ${MARK}`,
  );
  src = src.replace(/class MainActivity\s*:\s*ReactActivity\(\)/, 'class MainActivity : TelnyxMainActivity()');
  return src;
}

function withAndroidVoipMainActivity(config) {
  return withMainActivity(config, (cfg) => {
    cfg.modResults.contents = patchMainActivity(cfg.modResults.contents);
    return cfg;
  });
}

function withAndroidVoipClasses(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkg = cfg.android?.package || 'com.childofbelarus.apexflow';
      const javaDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'java', ...pkg.split('.'));
      fs.mkdirSync(javaDir, { recursive: true });

      const fcmService = `package ${pkg}

import android.content.Context
import android.util.Log
import com.google.firebase.messaging.RemoteMessage
import com.telnyx.react_voice_commons.TelnyxFirebaseMessagingService
import com.telnyx.react_voice_commons.TelnyxNotificationHelper
import expo.modules.notifications.service.delegates.FirebaseMessagingDelegate
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Routes incoming Telnyx VoIP call pushes to Telnyx SDK and delegates all
 * other FCM messages (chat, appointments, etc.) to expo-notifications.
 * Also enriches incoming call notifications in-place with employee name (instant,
 * from SharedPreferences) or CRM customer name (async, without delaying the ring).
 */
class ApexFlowFirebaseMessagingService : TelnyxFirebaseMessagingService() {
  private val expoDelegate by lazy { FirebaseMessagingDelegate(this) }

  override fun handleTelnyxVoicePush(remoteMessage: RemoteMessage) {
    super.handleTelnyxVoicePush(remoteMessage)
    enrichIncomingCallNotification(remoteMessage)
  }

  private fun enrichIncomingCallNotification(remoteMessage: RemoteMessage) {
    try {
      var callId = "unknown"
      var callerNumber = ""

      val metadataJson = remoteMessage.data["metadata"]
      if (!metadataJson.isNullOrBlank()) {
        try {
          val meta = JSONObject(metadataJson)
          callId = meta.optString("call_id", callId)
          callerNumber = meta.optString("caller_number", "")
        } catch (_: Exception) {}
      }
      if (callId == "unknown") {
        callId = remoteMessage.data["call_id"] ?: remoteMessage.data["telnyx_call_id"] ?: "unknown"
      }
      if (callerNumber.isBlank()) {
        callerNumber = remoteMessage.data["caller_id_number"]
          ?: remoteMessage.data["caller_number"]
          ?: remoteMessage.data["caller_id_name"]
          ?: remoteMessage.data["caller_name"]
          ?: ""
      }
      val digits = callerNumber.filter { it.isDigit() }
      val last10 = if (digits.length >= 10) digits.takeLast(10) else return
      val formatted = TelnyxNotificationHelper.formatPhoneForDisplay(callerNumber) ?: callerNumber

      val prefs = getSharedPreferences("apexflow_caller_lookup", Context.MODE_PRIVATE)
      val employeesRaw = prefs.getString("employees_json", "{}") ?: "{}"
      try {
        val empObj = JSONObject(employeesRaw)
        val empLabel = empObj.optString(last10, "")
        if (empLabel.isNotBlank()) {
          TelnyxNotificationHelper(this).updateIncomingCallNotification(empLabel, formatted, callId)
          return
        }
      } catch (_: Exception) {}

      val apiUrl = prefs.getString("api_url", "")?.trimEnd('/') ?: ""
      val authToken = prefs.getString("auth_token", "") ?: ""
      if (apiUrl.isBlank() || authToken.isBlank()) return

      val appCtx = applicationContext
      Thread {
        try {
          val encoded = URLEncoder.encode(callerNumber, "UTF-8")
          val conn = (URL("\$apiUrl/customers?search=\$encoded").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 3000
            readTimeout = 3000
            setRequestProperty("Authorization", "Bearer \$authToken")
            setRequestProperty("Accept", "application/json")
          }
          try {
            if (conn.responseCode in 200..299) {
              val text = conn.inputStream.bufferedReader().use { it.readText() }
              val arr: JSONArray? = if (text.trimStart().startsWith("[")) {
                JSONArray(text)
              } else {
                JSONObject(text).optJSONArray("data")
              }
              val first = arr?.optJSONObject(0)
              if (first != null) {
                val fullName = first.optString("name", "").trim().ifEmpty {
                  "\${first.optString("first_name", "")} \${first.optString("last_name", "")}".trim()
                }
                if (fullName.isNotBlank()) {
                  TelnyxNotificationHelper(appCtx).updateIncomingCallNotification(fullName, formatted, callId)
                }
              }
            }
          } finally {
            conn.disconnect()
          }
        } catch (e: Exception) {
          Log.w("ApexFlowFCM", "Background caller lookup failed", e)
        }
      }.start()
    } catch (e: Exception) {
      Log.w("ApexFlowFCM", "Could not enrich incoming call notification", e)
    }
  }

  override fun handleNonTelnyxMessage(remoteMessage: RemoteMessage) {
    expoDelegate.onMessageReceived(remoteMessage)
  }

  override fun handleTokenRefresh(token: String) {
    super.handleTokenRefresh(token)
    expoDelegate.onNewToken(token)
  }

  override fun onDeletedMessages() {
    super.onDeletedMessages()
    expoDelegate.onDeletedMessages()
  }
}
`;

      const actionReceiver = `package ${pkg}

import com.telnyx.react_voice_commons.TelnyxNotificationActionReceiver

class ApexFlowNotificationActionReceiver : TelnyxNotificationActionReceiver()
`;

      fs.writeFileSync(path.join(javaDir, 'ApexFlowFirebaseMessagingService.kt'), fcmService, 'utf8');
      fs.writeFileSync(path.join(javaDir, 'ApexFlowNotificationActionReceiver.kt'), actionReceiver, 'utf8');
      return cfg;
    },
  ]);
}

function withAndroidVoipManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }
    const app = manifest.application?.[0];
    if (!app) return cfg;

    app.service = app.service || [];
    app.receiver = app.receiver || [];

    // Register our unified FCM service (Telnyx VoIP + Expo notifications delegate)
    if (!app.service.some((s) => s.$?.['android:name'] === '.ApexFlowFirebaseMessagingService')) {
      app.service.push({
        $: {
          'android:name': '.ApexFlowFirebaseMessagingService',
          'android:exported': 'false',
        },
        'intent-filter': [
          {
            $: { 'android:priority': '100' },
            action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
          },
        ],
      });
    }

    // Remove Expo's default FCM service so every FCM push goes through ApexFlowFirebaseMessagingService once
    if (!app.service.some((s) => s.$?.['android:name'] === 'expo.modules.notifications.service.ExpoFirebaseMessagingService')) {
      app.service.push({
        $: {
          'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService',
          'tools:node': 'remove',
        },
      });
    }

    // Register Answer/Decline notification action receiver
    if (!app.receiver.some((r) => r.$?.['android:name'] === '.ApexFlowNotificationActionReceiver')) {
      app.receiver.push({
        $: {
          'android:name': '.ApexFlowNotificationActionReceiver',
          'android:exported': 'false',
        },
        'intent-filter': [
          {
            action: [
              { $: { 'android:name': 'ANSWER_CALL' } },
              { $: { 'android:name': 'REJECT_CALL' } },
            ],
          },
        ],
      });
    }

    return cfg;
  });
}

function withAndroidVoipBuildGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    const dep = 'implementation("com.google.firebase:firebase-messaging:25.0.1")';
    if (!cfg.modResults.contents.includes('com.google.firebase:firebase-messaging')) {
      cfg.modResults.contents = insertOnce(
        cfg.modResults.contents,
        /dependencies\s*\{/,
        `\n    ${dep} ${MARK}`,
      );
    }
    return cfg;
  });
}

module.exports = function withVoipCalls(config) {
  config = withBackgroundModes(config);
  config = withVoipAppDelegate(config);
  config = withAndroidVoipMainActivity(config);
  config = withAndroidVoipClasses(config);
  config = withAndroidVoipManifest(config);
  config = withAndroidVoipBuildGradle(config);
  return config;
};
module.exports.patchAppDelegate = patchAppDelegate;
module.exports.patchMainActivity = patchMainActivity;
