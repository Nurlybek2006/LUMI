package app.lumi.voicerecognition

import android.os.Build
import android.os.SystemClock
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LumiWindowAppearanceModule : Module() {
  private var lightNavigation = false
  private var protectRecents = false
  private var background = false
  private var coveredWindow: Window? = null
  private var pausedAt: Long? = null
  private var delayMs = 60_000L
  private var backgroundColor = Color.BLACK
  private var resumeShield: View? = null

  override fun definition() = ModuleDefinition {
    Name("LumiWindowAppearance")

    AsyncFunction("configure") { light: Boolean, protect: Boolean, delayMinutes: Double, color: String ->
      lightNavigation = light
      protectRecents = protect
      delayMs = (delayMinutes * 60_000).toLong()
      backgroundColor = Color.parseColor(color)
      if (!protect) clearResumeShield()
      applyAppearance()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearResumeShield") { clearResumeShield() }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground {
      background = false
      applyAppearance()
      val paused = pausedAt
      pausedAt = null
      if (protectRecents && paused != null && SystemClock.elapsedRealtime() - paused >= delayMs) {
        // Cover an expired session on the UI thread until React has presented its
        // PIN dialog (or has allowed an intentional system picker to return).
        val activity = appContext.currentActivity
        if (activity != null && resumeShield == null) {
          val shield = View(activity).apply {
            setBackgroundColor(backgroundColor)
            isClickable = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
          }
          activity.addContentView(shield, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
          resumeShield = shield
        }
      }
    }
    OnActivityEntersBackground {
      background = true
      pausedAt = SystemClock.elapsedRealtime()
      applyAppearance()
    }
    OnActivityDestroys {
      clearBackgroundProtection()
      clearResumeShield()
    }
  }

  @Suppress("DEPRECATION")
  private fun applyAppearance() {
    val activity = appContext.currentActivity ?: return
    val window = activity.window
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      activity.setRecentsScreenshotEnabled(!protectRecents)
    } else if (protectRecents && background) {
      if ((window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE) == 0) {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        coveredWindow = window
      }
    } else {
      clearBackgroundProtection()
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val mask = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      window.insetsController?.setSystemBarsAppearance(if (lightNavigation) mask else 0, mask)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val decor = window.decorView
      val mask = View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
      val current = decor.systemUiVisibility
      decor.systemUiVisibility = if (lightNavigation) current or mask else current and mask.inv()
    }
  }

  private fun clearBackgroundProtection() {
    coveredWindow?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    coveredWindow = null
  }

  private fun clearResumeShield() {
    val shield = resumeShield ?: return
    (shield.parent as? ViewGroup)?.removeView(shield)
    resumeShield = null
  }
}
