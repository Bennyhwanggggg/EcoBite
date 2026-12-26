package expo.modules.workouts

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle

class WorkoutPrivacyActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    AlertDialog.Builder(this)
      .setTitle("Workout privacy")
      .setMessage("EcoBite reads workout type, time, duration and active calories when you choose to sync. It uses workout minutes for a temporary effect in your world. Imported workouts stay on this device. You can clear them in Activity and revoke access in Health Connect.")
      .setPositiveButton(android.R.string.ok) { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .show()
  }
}
