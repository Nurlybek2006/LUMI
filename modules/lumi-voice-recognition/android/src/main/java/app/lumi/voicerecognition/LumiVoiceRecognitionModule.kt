package app.lumi.voicerecognition

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LumiVoiceRecognitionModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var active: Attempt? = null
  private var foreground = true

  private class Attempt(val token: String, val recognizer: SpeechRecognizer) {
    lateinit var timeout: Runnable
  }

  override fun definition() = ModuleDefinition {
    Name("LumiVoiceRecognition")
    Events("onRecognition")

    AsyncFunction("isAvailable") {
      appContext.reactContext?.let(::isAvailable) ?: false
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("start") { token: String, locale: String ->
      start(token, locale)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancel") { token: String ->
      active?.takeIf { it.token == token }?.let { close(it, cancel = true) }
      Unit
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground { foreground = true }
    OnActivityEntersBackground {
      foreground = false
      active?.let { finish(it, "interrupted", cancel = true) }
    }
    OnActivityDestroys { active?.let { close(it, cancel = true) } }
    OnDestroy { main.post { active?.let { close(it, cancel = true) } } }
  }

  private fun isAvailable(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

  private fun start(token: String, locale: String) {
    active?.let { close(it, cancel = true) }
    val context = appContext.reactContext
    if (!foreground || appContext.currentActivity == null) {
      send(token, "interrupted")
      return
    }
    if (context == null || !isAvailable(context) || (locale != "ru-RU" && locale != "en-US")) {
      send(token, "offlineUnavailable")
      return
    }
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      send(token, "permissionDenied")
      return
    }
    val recognizer = try {
      SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    } catch (_: RuntimeException) {
      send(token, "offlineUnavailable")
      return
    }
    val attempt = Attempt(token, recognizer)
    active = attempt
    attempt.timeout = Runnable { finish(attempt, "noSpeech", cancel = true) }
    main.postDelayed(attempt.timeout, 15_000)
    try {
      recognizer.setRecognitionListener(object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = update(attempt, "listening")
        override fun onBeginningOfSpeech() = update(attempt, "listening")
        override fun onEndOfSpeech() = update(attempt, "processing")
        override fun onError(error: Int) = finish(attempt, when (error) {
          SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permissionDenied"
          SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "noSpeech"
          SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE,
          SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "offlineUnavailable"
          else -> "recognitionFailed"
        })
        override fun onResults(results: Bundle?) {
          val answer = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
          if (answer.isNullOrEmpty()) finish(attempt, "noSpeech")
          else finish(attempt, "result", answer)
        }
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onPartialResults(partialResults: Bundle?) = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit
      })
      recognizer.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      })
    } catch (_: SecurityException) {
      finish(attempt, "permissionDenied", cancel = true)
    } catch (_: RuntimeException) {
      finish(attempt, "recognitionFailed", cancel = true)
    }
  }

  private fun send(token: String, status: String, text: String? = null) {
    sendEvent("onRecognition", bundleOfRecognition(token, status, text))
  }

  private fun bundleOfRecognition(token: String, status: String, text: String?) = Bundle().apply {
    putString("token", token)
    putString("status", status)
    if (text != null) putString("text", text)
  }

  private fun update(attempt: Attempt, status: String) {
    if (active === attempt) send(attempt.token, status)
  }

  private fun finish(attempt: Attempt, status: String, text: String? = null, cancel: Boolean = false) {
    if (active !== attempt) return
    close(attempt, cancel)
    send(attempt.token, status, text)
  }

  private fun close(attempt: Attempt, cancel: Boolean) {
    active = null
    main.removeCallbacks(attempt.timeout)
    if (cancel) runCatching { attempt.recognizer.cancel() }
    runCatching { attempt.recognizer.destroy() }
  }
}
