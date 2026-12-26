import ExpoModulesCore
import HealthKit

public class WorkoutSyncModule: Module {
  private let store = HKHealthStore()

  public func definition() -> ModuleDefinition {
    Name("EcoBiteWorkoutSync")

    AsyncFunction("readWorkouts") { (startMs: Double, endMs: Double, promise: Promise) in
      self.readWorkouts(startMs: startMs, endMs: endMs, promise: promise)
    }
  }

  private func readWorkouts(startMs: Double, endMs: Double, promise: Promise) {
    guard HKHealthStore.isHealthDataAvailable() else {
      promise.resolve(["status": "unavailable"])
      return
    }

    let workoutType = HKObjectType.workoutType()
    let energyType = HKQuantityType(.activeEnergyBurned)
    store.requestAuthorization(toShare: [], read: [workoutType, energyType]) { success, error in
      guard success && error == nil else {
        promise.resolve(["status": "permission_denied"])
        return
      }
      let window = HKQuery.predicateForSamples(
        withStart: Date(timeIntervalSince1970: startMs / 1000),
        end: Date(timeIntervalSince1970: endMs / 1000),
        options: [.strictEndDate]
      )
      let query = HKSampleQuery(
        sampleType: workoutType,
        predicate: window,
        limit: 100,
        sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)]
      ) { _, samples, error in
        guard error == nil else {
          promise.resolve(["status": "error"])
          return
        }
        let workouts = (samples as? [HKWorkout] ?? []).map { workout -> [String: Any] in
          var item: [String: Any] = [
            "id": workout.uuid.uuidString,
            "activity": self.activityId(workout.workoutActivityType),
            "startAt": workout.startDate.timeIntervalSince1970 * 1000,
            "endAt": workout.endDate.timeIntervalSince1970 * 1000,
            "minutes": workout.duration / 60,
          ]
          if let energy = workout.statistics(for: energyType)?.sumQuantity() {
            item["activeCalories"] = energy.doubleValue(for: .kilocalorie())
          }
          return item
        }
        promise.resolve(["status": "ok", "workouts": workouts])
      }
      self.store.execute(query)
    }
  }

  private func activityId(_ type: HKWorkoutActivityType) -> String {
    switch type {
    case .walking: return "walk"
    case .running: return "run"
    case .cycling: return "cycle"
    case .hiking: return "hike"
    case .swimming: return "swim"
    case .traditionalStrengthTraining, .functionalStrengthTraining: return "strength"
    case .yoga: return "yoga"
    case .pilates: return "pilates"
    case .rowing: return "rowing"
    case .highIntensityIntervalTraining: return "hiit"
    case .elliptical: return "elliptical"
    case .socialDance, .dance: return "dance"
    case .basketball: return "basketball"
    case .soccer: return "soccer"
    case .tennis: return "tennis"
    case .wheelchairWalkPace, .wheelchairRunPace: return "wheelchair"
    default: return "other"
    }
  }
}
