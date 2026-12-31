package expo.modules.meals

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MealRecognitionModule : Module() {
  private val sessions = mutableMapOf<String, OrtSession>()
  private var cleanup: Job? = null

  override fun definition() = ModuleDefinition {
    Name("EcoBiteMealRecognition")

    AsyncFunction("score") { model: String, rgba: ByteArray ->
      // The system picker pauses our activity even on consecutive scans.
      cleanup?.cancel()
      try {
        score(model, rgba)
      } finally {
        cleanup = appContext.modulesQueue.launch {
          delay(60_000)
          releaseSessions()
        }
      }
    }

    OnDestroy {
      cleanup?.cancel()
      releaseSessions()
    }
  }

  @Synchronized
  private fun score(model: String, rgba: ByteArray): List<Float> {
    require(model == "siglip2" || model == "tinyclip")
    require(rgba.size == 224 * 224 * 4)
    val env = OrtEnvironment.getEnvironment()
    val session = sessions.getOrPut(model) {
      val assets = requireNotNull(appContext.reactContext).assets
      OrtSession.SessionOptions().use { options ->
        options.setIntraOpNumThreads(2)
        options.addConfigEntry("session.intra_op.allow_spinning", "0")
        assets.open("$model.onnx").use { env.createSession(it.readBytes(), options) }
      }
    }
    val shape = longArrayOf(1, 224, 224, 4)
    OnnxTensor.createTensor(env, ByteBuffer.wrap(rgba), shape, OnnxJavaType.UINT8).use { input ->
      session.run(mapOf("rgba" to input)).use { outputs ->
        val scores = (outputs[0] as OnnxTensor).floatBuffer
        return FloatArray(scores.remaining()).also { scores.get(it) }.toList()
      }
    }
  }

  @Synchronized
  private fun releaseSessions() {
    sessions.values.forEach { it.close() }
    sessions.clear()
  }
}
