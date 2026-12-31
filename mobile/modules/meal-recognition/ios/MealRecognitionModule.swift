import ExpoModulesCore

public class MealRecognitionModule: Module {
  private let queue = DispatchQueue(label: "com.ecobite.meals", qos: .userInitiated)
  private var sessions: [String: MealEncoder] = [:]
  private var cleanup: DispatchWorkItem?

  public func definition() -> ModuleDefinition {
    Name("EcoBiteMealRecognition")

    AsyncFunction("score") { (model: String, rgba: Data) -> [Float] in
      guard rgba.count == 224 * 224 * 4 else { throw RecognitionError.invalidImage }
      self.cleanup?.cancel()
      let cleanup = DispatchWorkItem { [weak self] in self?.sessions.removeAll() }
      self.cleanup = cleanup
      self.queue.asyncAfter(deadline: .now() + 60, execute: cleanup)
      let session = try self.session(for: model)
      return try session.scores(forPixels: rgba).map(\.floatValue)
    }.runOnQueue(queue)

    OnAppEntersBackground { self.queue.async { self.sessions.removeAll() } }
  }

  private func session(for model: String) throws -> MealEncoder {
    if let session = sessions[model] { return session }
    guard ["siglip2", "tinyclip"].contains(model),
          let path = Bundle.main.path(forResource: model, ofType: "onnx")
    else { throw RecognitionError.missingModel }
    let session = try MealEncoder(path: path)
    sessions[model] = session
    return session
  }

  private enum RecognitionError: Error {
    case invalidImage, missingModel
  }
}
