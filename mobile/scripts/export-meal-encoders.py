"""Build the two offline classifiers using mobile/modules/meal-recognition/models/Meal-Models-NOTICE.txt.

Run python export-meal-encoders.py <source> using onnx 1.24.0, onnxruntime
1.24.3, numpy 2.6.0 and tokenizers 0.22.2. Download these files from the
revisions in the notice and place them in <source> under the names below.

TinyCLIP
    tokenizer.json              -> tiny.json
    onnx/model.onnx             -> tiny.onnx
    onnx/model_int8.onnx        -> tiny_int8.onnx
SigLIP 2
    tokenizer.json              -> sig_tok.json
    onnx/text_model_int8.onnx   -> sig_text.onnx
    onnx/vision_model_q4.onnx   -> sig_q4.onnx

Re-export both models after changing the dish list, descriptions or prompts.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from tokenizers import Tokenizer

MOBILE = Path(__file__).resolve().parents[1]
DESTINATION = MOBILE / "modules/meal-recognition/models"
RECOGNITION = MOBILE / "src/foodRecognition"


def unit_vectors(matrix):
    return matrix / np.linalg.norm(matrix, axis=-1, keepdims=True)


def dish_prompts(multilingual):
    labels = json.loads((MOBILE / "assets/models/food101/plan.json").read_text())["labels"]
    regional = json.loads((RECOGNITION / "regionalDishes.json").read_text())
    groups = {}
    for label in labels + list(regional):
        name = label.replace("_", " ")
        prompts = [f"a photo of {name}.", f"a photo of the dish {name}."]
        if label in regional:
            _, local_name, description = regional[label]
            prompts.append(f"a photo of {description.lower()}.")
            if multilingual:
                prompts.append(f"a photo of {local_name}.")
        groups[label] = prompts

    # Reserve rejection classes so the best match need not be a meal.
    for label, phrase in {
        "_object": "an everyday object",
        "_electronics": "an electronic device",
        "_person": "a person",
        "_scene": "outdoor scenery",
        "_room": "the inside of a room",
        "_plant": "a plant with flowers",
        "_animal": "an animal",
        "_blank": "a blank surface",
    }.items():
        groups[label] = [f"a photo of {phrase}."]
    return groups


def text_vectors(source, siglip, groups):
    tokenizer = Tokenizer.from_file(str(source / ("sig_tok.json" if siglip else "tiny.json")))
    if not siglip:
        tokenizer.enable_padding(pad_id=49407, pad_token="<|endoftext|>")
    model = source / ("sig_text.onnx" if siglip else "tiny.onnx")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
    vectors = []
    for prompts in groups.values():
        tokens = tokenizer.encode_batch(prompts)
        feeds = {"input_ids": np.array([item.ids for item in tokens], dtype=np.int64)}
        if not siglip:
            feeds["attention_mask"] = np.array([item.attention_mask for item in tokens], dtype=np.int64)
            feeds["pixel_values"] = np.zeros((1, 3, 224, 224), dtype=np.float32)
        output = "pooler_output" if siglip else "text_embeds"
        embeddings = session.run([output], feeds)[0]
        vectors.append(unit_vectors(embeddings).mean(axis=0))
    return unit_vectors(np.stack(vectors)).T.copy()


def export(source, encoder, siglip):
    groups = dish_prompts(siglip)
    vectors = text_vectors(source, siglip, groups)
    output = "pooler_output" if siglip else "image_embeds"
    extractor = onnx.utils.Extractor(onnx.load(source / encoder))
    model = extractor.extract_model(["pixel_values"], [output])
    graph = model.graph

    # One native input format for both encoders: 224x224 RGBA bytes from jpeg-js.
    del graph.input[:]
    graph.input.append(helper.make_tensor_value_info("rgba", TensorProto.UINT8, [1, 224, 224, 4]))
    mean = [0.5] * 3 if siglip else [0.48145466, 0.4578275, 0.40821073]
    std = [0.5] * 3 if siglip else [0.26862954, 0.26130258, 0.27577711]
    for key, value in {
        "channels": np.arange(3, dtype=np.int64),
        "mean_rgb": np.float32(mean) * 255,
        "std_rgb": np.float32(std) * 255,
        "dish_vectors": vectors,
    }.items():
        graph.initializer.append(numpy_helper.from_array(value, key))
    preprocessing = [
        helper.make_node("Gather", ["rgba", "channels"], ["rgb"], axis=3),
        helper.make_node("Cast", ["rgb"], ["pixels"], to=TensorProto.FLOAT),
        helper.make_node("Sub", ["pixels", "mean_rgb"], ["centered"]),
        helper.make_node("Div", ["centered", "std_rgb"], ["normalized"]),
        helper.make_node("Transpose", ["normalized"], ["pixel_values"], perm=[0, 3, 1, 2]),
    ]
    for node in reversed(preprocessing):
        graph.node.insert(0, node)
    del graph.output[:]
    graph.node.extend([
        helper.make_node("LpNormalization", [output], ["unit_image"], axis=1, p=2),
        helper.make_node("MatMul", ["unit_image", "dish_vectors"], ["scores"]),
    ])
    graph.output.append(helper.make_tensor_value_info("scores", TensorProto.FLOAT, [1, len(groups)]))
    onnx.checker.check_model(model)
    DESTINATION.mkdir(parents=True, exist_ok=True)
    name = "siglip2" if siglip else "tinyclip"
    onnx.save(model, DESTINATION / f"{name}.onnx")
    (RECOGNITION / "encoderLabels.json").write_text(json.dumps(list(groups), indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    source = parser.parse_args().source
    export(source, "tiny_int8.onnx", False)
    export(source, "sig_q4.onnx", True)
