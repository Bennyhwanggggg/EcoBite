package expo.modules.workouts

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.ExerciseSegment
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion as Exercise
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Duration
import java.time.Instant

class WorkoutSyncModule : Module() {
  private val exercisePermission = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
  private val caloriesPermission = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
  private lateinit var permissionsLauncher: AppContextActivityResultLauncher<ArrayList<String>, Unit>

  override fun definition() = ModuleDefinition {
    Name("EcoBiteWorkoutSync")

    RegisterActivityContracts {
      val contract = PermissionController.createRequestPermissionResultContract()
      permissionsLauncher = registerForActivityResult(object : AppContextActivityResultContract<ArrayList<String>, Unit> {
        override fun createIntent(context: Context, input: ArrayList<String>): Intent =
          contract.createIntent(context, input.toSet())

        override fun parseResult(input: ArrayList<String>, resultCode: Int, intent: Intent?) {
          // The permission controller is read again below for partial grants.
        }
      }) { _, _ -> }
    }

    AsyncFunction("readWorkouts") Coroutine { startMs: Double, endMs: Double ->
      readWorkouts(startMs, endMs)
    }
  }

  private suspend fun readWorkouts(startMs: Double, endMs: Double): Map<String, Any> {
    val context = appContext.reactContext ?: return mapOf("status" to "unavailable")
    if (Build.VERSION.SDK_INT < 28 || HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
      return mapOf("status" to "unavailable")
    }
    val client = HealthConnectClient.getOrCreate(context)
    var granted = client.permissionController.getGrantedPermissions()
    if (exercisePermission !in granted) {
      permissionsLauncher.launch(arrayListOf(exercisePermission, caloriesPermission))
      granted = client.permissionController.getGrantedPermissions()
    }
    if (exercisePermission !in granted) return mapOf("status" to "permission_denied")

    val sessions = client.readRecords(ReadRecordsRequest(
      recordType = ExerciseSessionRecord::class,
      timeRangeFilter = TimeRangeFilter.between(Instant.ofEpochMilli(startMs.toLong()), Instant.ofEpochMilli(endMs.toLong())),
      ascendingOrder = false,
      pageSize = 100,
    )).records

    val workouts = sessions.mapNotNull { session ->
      val pausedMs = session.segments.filter { it.segmentType == ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE }
        .sumOf { Duration.between(it.startTime, it.endTime).toMillis() }
      val minutes = (Duration.between(session.startTime, session.endTime).toMillis() - pausedMs) / 60000.0
      if (minutes <= 0) return@mapNotNull null
      val values = mutableMapOf<String, Any>(
        "id" to session.metadata.id,
        "activity" to activityId(session.exerciseType),
        "startAt" to session.startTime.toEpochMilli().toDouble(),
        "endAt" to session.endTime.toEpochMilli().toDouble(),
        "minutes" to minutes,
      )
      if (caloriesPermission in granted) {
        try {
          val metric = ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL
          val result = client.aggregate(AggregateRequest(
            metrics = setOf(metric),
            timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime),
            dataOriginFilter = setOf(session.metadata.dataOrigin),
          ))
          result[metric]?.inKilocalories?.let { values["activeCalories"] = it }
        } catch (_: SecurityException) {
          // A user can revoke energy permission independently while sessions are being read.
        }
      }
      values
    }
    return mapOf("status" to "ok", "workouts" to workouts)
  }

  private fun activityId(type: Int): String = when (type) {
    Exercise.EXERCISE_TYPE_WALKING -> "walk"
    Exercise.EXERCISE_TYPE_RUNNING, Exercise.EXERCISE_TYPE_RUNNING_TREADMILL -> "run"
    Exercise.EXERCISE_TYPE_BIKING, Exercise.EXERCISE_TYPE_BIKING_STATIONARY -> "cycle"
    Exercise.EXERCISE_TYPE_HIKING -> "hike"
    Exercise.EXERCISE_TYPE_SWIMMING_OPEN_WATER, Exercise.EXERCISE_TYPE_SWIMMING_POOL -> "swim"
    Exercise.EXERCISE_TYPE_STRENGTH_TRAINING, Exercise.EXERCISE_TYPE_WEIGHTLIFTING -> "strength"
    Exercise.EXERCISE_TYPE_YOGA -> "yoga"
    Exercise.EXERCISE_TYPE_PILATES -> "pilates"
    Exercise.EXERCISE_TYPE_ROWING, Exercise.EXERCISE_TYPE_ROWING_MACHINE -> "rowing"
    Exercise.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "hiit"
    Exercise.EXERCISE_TYPE_ELLIPTICAL -> "elliptical"
    Exercise.EXERCISE_TYPE_DANCING -> "dance"
    Exercise.EXERCISE_TYPE_BASKETBALL -> "basketball"
    Exercise.EXERCISE_TYPE_SOCCER -> "soccer"
    Exercise.EXERCISE_TYPE_TENNIS -> "tennis"
    Exercise.EXERCISE_TYPE_WHEELCHAIR -> "wheelchair"
    else -> "other"
  }
}
