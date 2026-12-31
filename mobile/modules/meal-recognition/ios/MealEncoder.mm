#import "MealEncoder.h"
#include <onnxruntime/onnxruntime_cxx_api.h>

@implementation MealEncoder {
  std::unique_ptr<Ort::Session> _session;
}

static NSError *recognitionError(const std::exception &exception) {
  return [NSError errorWithDomain:@"EcoBiteMealRecognition" code:1
                         userInfo:@{NSLocalizedDescriptionKey: @(exception.what())}];
}

- (instancetype)initWithPath:(NSString *)path error:(NSError **)error {
  self = [super init];
  if (!self) return nil;
  try {
    static Ort::Env env(ORT_LOGGING_LEVEL_WARNING, "EcoBite");
    Ort::SessionOptions options;
    options.SetIntraOpNumThreads(2);
    options.AddConfigEntry("session.intra_op.allow_spinning", "0");
    _session = std::make_unique<Ort::Session>(env, path.fileSystemRepresentation, options);
    return self;
  } catch (const std::exception &exception) {
    if (error) *error = recognitionError(exception);
    return nil;
  }
}

- (NSArray<NSNumber *> *)scoresForPixels:(NSData *)pixels error:(NSError **)error {
  try {
    const int64_t shape[] = {1, 224, 224, 4};
    const char *inputs[] = {"rgba"};
    const char *outputs[] = {"scores"};
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    auto input = Ort::Value::CreateTensor<uint8_t>(
        memory, (uint8_t *)pixels.bytes, pixels.length, shape, 4);
    auto result = _session->Run(Ort::RunOptions{nullptr}, inputs, &input, 1, outputs, 1);
    auto count = result[0].GetTensorTypeAndShapeInfo().GetElementCount();
    const float *scores = result[0].GetTensorData<float>();
    NSMutableArray *values = [NSMutableArray arrayWithCapacity:count];
    for (size_t i = 0; i < count; ++i) [values addObject:@(scores[i])];
    return values;
  } catch (const std::exception &exception) {
    if (error) *error = recognitionError(exception);
    return nil;
  }
}
@end
