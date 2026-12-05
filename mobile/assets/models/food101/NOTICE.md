# Food-101 MobileNetV2 (on-device)

EcoBite bundles a quantized MobileNetV2 classifier so a meal photo can be recognized on the phone. The photo bytes are not uploaded.

| | |
| --- | --- |
| Source | [AlexKoff88/mobilenet_v2_food101](https://huggingface.co/AlexKoff88/mobilenet_v2_food101) |
| License | Apache-2.0 (see `LICENSE` in this folder) |
| Architecture | torchvision MobileNetV2, 101 Food-101 classes |
| Reported top-1 | 76.35% on Food-101 (`best_acc1` in the source checkpoint) |
| Packaged file | `food101-mobilenet-v2.bin` |
| Packaged size | 2,456,316 bytes (about 2.3 MiB) |
| Weights | per-output-channel int8, bias stored float32, batch-norm fused |
| Input | 224×224 RGB, ImageNet mean/std, shorter side resized to 256 then center-cropped |
| Runtime | TypeScript convolution of the dequantized weights. No TFLite/Core ML native module, so Expo Go can open the app and run recognition |

The graph plan is `plan.json`. Regeneration notes live in `mobile/scripts/export-food101-model.py`.
