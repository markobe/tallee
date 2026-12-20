// Tallee's Android activity. CI copies this over the one `tauri android init`
// generates (see .github/workflows/android.yml), because the generated
// project isn't committed.
//
// Android 15 draws apps edge to edge, under the status bar and the
// navigation buttons, and the WebView doesn't reliably report the safe-area
// insets to CSS. So the window pads its content by the system bars (and any
// camera cutout or open keyboard), and the bars get the app's background.
package app.tallee

import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Bundle
import android.view.ActionMode
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // Portrait only for now; landscape is issue #56.
    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT

    // The sheet uses Tallee's own keyboard, so the system keyboard must not
    // open when the window gets focus back (after the app switcher). Text
    // fields that ask for it (search, rename, the System keyboard setting)
    // still get it.
    window.setSoftInputMode(
      WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN or
        WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE,
    )

    // The graphite background behind the bars; light icons on top of it.
    window.decorView.setBackgroundColor(Color.parseColor("#14161B"))
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }

    val content = findViewById<android.view.View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime(),
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  // Android's copy/paste pop-up appeared unreliably, so it's off; the
  // bottom bar's Copy all, Copy N lines and Paste replace it (spec).
  override fun onActionModeStarted(mode: ActionMode) {
    super.onActionModeStarted(mode)
    mode.finish()
  }
}
