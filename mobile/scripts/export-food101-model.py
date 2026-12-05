import json
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

# Regenerates mobile/assets/models/food101 from the Apache-2.0 checkpoint.
# Download first:
# https://huggingface.co/AlexKoff88/mobilenet_v2_food101/resolve/main/pytorch_model.bin
CKPT = Path(__file__).resolve().parents[2] / ".cache" / "mobilenet_v2_food101.pth"
OUT = Path(__file__).resolve().parents[1] / "assets" / "models" / "food101"
OUT.mkdir(parents=True, exist_ok=True)
IMG = Path(__file__).resolve().parents[2] / ".cache" / "food101-samples"
LABELS = json.loads(Path("/dev/stdin").read_text()) if False else None

LABELS = """apple_pie baby_back_ribs baklava beef_carpaccio beef_tartare beet_salad beignets bibimbap bread_pudding breakfast_burrito bruschetta caesar_salad cannoli caprese_salad carrot_cake ceviche cheesecake cheese_plate chicken_curry chicken_quesadilla chicken_wings chocolate_cake chocolate_mousse churros clam_chowder club_sandwich crab_cakes creme_brulee croque_madame cup_cakes deviled_eggs donuts dumplings edamame eggs_benedict escargots falafel filet_mignon fish_and_chips foie_gras french_fries french_onion_soup french_toast fried_calamari fried_rice frozen_yogurt garlic_bread gnocchi greek_salad grilled_cheese_sandwich grilled_salmon guacamole gyoza hamburger hot_and_sour_soup hot_dog huevos_rancheros hummus ice_cream lasagna lobster_bisque lobster_roll_sandwich macaroni_and_cheese macarons miso_soup mussels nachos omelette onion_rings oysters pad_thai paella pancakes panna_cotta peking_duck pho pizza pork_chop poutine prime_rib pulled_pork_sandwich ramen ravioli red_velvet_cake risotto samosa sashimi scallops seaweed_salad shrimp_and_grits spaghetti_bolognese spaghetti_carbonara spring_rolls steak strawberry_shortcake sushi tacos takoyaki tiramisu tuna_tartare waffles""".split()
assert len(LABELS)==101

def conv_bn_act(inp, oup, k, stride, groups=1):
    pad = (k - 1) // 2
    return nn.Sequential(
        nn.Conv2d(inp, oup, k, stride, pad, groups=groups, bias=False),
        nn.BatchNorm2d(oup),
        nn.ReLU6(inplace=True),
    )

class InvertedResidual(nn.Module):
    def __init__(self, inp, oup, stride, expand_ratio):
        super().__init__()
        hidden = int(round(inp * expand_ratio))
        self.use_res = stride == 1 and inp == oup
        layers = []
        if expand_ratio != 1:
            layers.append(conv_bn_act(inp, hidden, 1, 1))
        layers.extend([
            conv_bn_act(hidden, hidden, 3, stride, groups=hidden),
            nn.Conv2d(hidden, oup, 1, 1, 0, bias=False),
            nn.BatchNorm2d(oup),
        ])
        self.conv = nn.Sequential(*layers)

    def forward(self, x):
        y = self.conv(x)
        return x + y if self.use_res else y

class FoodMobileNet(nn.Module):
    def __init__(self):
        super().__init__()
        settings = [
            (1, 16, 1, 1),
            (6, 24, 2, 2),
            (6, 32, 3, 2),
            (6, 64, 4, 2),
            (6, 96, 3, 1),
            (6, 160, 3, 2),
            (6, 320, 1, 1),
        ]
        features = [conv_bn_act(3, 32, 3, 2)]
        inp = 32
        for t, c, n, s in settings:
            for i in range(n):
                stride = s if i == 0 else 1
                features.append(InvertedResidual(inp, c, stride, t))
                inp = c
        features.append(conv_bn_act(inp, 1280, 1, 1))
        self.features = nn.Sequential(*features)
        self.classifier = nn.Sequential(nn.Dropout(0.2), nn.Linear(1280, 101))

    def forward(self, x):
        x = self.features(x)
        x = x.mean((2, 3))
        return self.classifier(x)

model = FoodMobileNet().eval()
ckpt = torch.load(CKPT, map_location="cpu", weights_only=False)
sd = {k.replace("module.", "", 1): v for k, v in ckpt["state_dict"].items()}
model.load_state_dict(sd, strict=True)

def fuse(conv, bn):
    w = conv.weight.detach().cpu().numpy().astype(np.float32)
    gamma = bn.weight.detach().numpy().astype(np.float32)
    beta = bn.bias.detach().numpy().astype(np.float32)
    mean = bn.running_mean.detach().numpy().astype(np.float32)
    var = bn.running_var.detach().numpy().astype(np.float32)
    scale = gamma / np.sqrt(var + float(bn.eps))
    w_f = w * scale.reshape(-1, 1, 1, 1)
    b_f = beta - mean * scale
    return w_f.astype(np.float32), b_f.astype(np.float32)

ops = []

def push_conv(conv, bn, act):
    w, b = fuse(conv, bn)
    ops.append({
        "op": "conv",
        "stride": int(conv.stride[0]),
        "pad": int(conv.padding[0]),
        "k": int(conv.kernel_size[0]),
        "groups": int(conv.groups),
        "inC": int(conv.in_channels),
        "outC": int(conv.out_channels),
        "act": act,
        "w": w,
        "b": b,
    })

stem = model.features[0]
push_conv(stem[0], stem[1], "relu6")
for block in list(model.features.children())[1:-1]:
    if block.use_res:
        ops.append({"op": "save"})
    kids = list(block.conv.children())
    i = 0
    while i < len(kids):
        child = kids[i]
        if isinstance(child, nn.Sequential):
            push_conv(child[0], child[1], "relu6")
            i += 1
        elif isinstance(child, nn.Conv2d):
            push_conv(child, kids[i+1], "none")
            i += 2
        else:
            raise RuntimeError(type(child))
    if block.use_res:
        ops.append({"op": "add"})
head = model.features[18]
push_conv(head[0], head[1], "relu6")
ops.append({"op": "gap"})
ops.append({
    "op": "gemm",
    "w": model.classifier[1].weight.detach().numpy().astype(np.float32),
    "b": model.classifier[1].bias.detach().numpy().astype(np.float32),
})
print("ops", len(ops))

def forward_fused(x, weight_key="w"):
    cur = x
    saved = []
    for op in ops:
        kind = op["op"]
        if kind == "save":
            saved.append(cur)
        elif kind == "add":
            cur = cur + saved.pop()
        elif kind == "conv":
            w = torch.from_numpy(op[weight_key])
            b = torch.from_numpy(op["b"])
            cur = F.conv2d(cur, w, b, stride=op["stride"], padding=op["pad"], groups=op["groups"])
            if op["act"] == "relu6":
                cur = F.relu6(cur)
        elif kind == "gap":
            cur = cur.mean(dim=(2, 3))
        elif kind == "gemm":
            cur = F.linear(cur, torch.from_numpy(op[weight_key]), torch.from_numpy(op["b"]))
        else:
            raise RuntimeError(kind)
    return cur

def quantize_ops(ops):
    qops = []
    for op in ops:
        if "w" not in op:
            qops.append(op)
            continue
        w = op["w"]
        flat = w.reshape(w.shape[0], -1)
        maxabs = np.max(np.abs(flat), axis=1)
        scales = np.maximum(maxabs / 127.0, 1e-8).astype(np.float32)
        q = np.clip(np.round(flat / scales[:, None]), -127, 127).astype(np.int8)
        deq = (q.astype(np.float32) * scales[:, None]).reshape(w.shape)
        nop = dict(op)
        nop["w"] = deq.astype(np.float32)
        nop["q"] = q.reshape(w.shape)
        nop["scales"] = scales
        qops.append(nop)
    return qops

rng = torch.Generator().manual_seed(0)
x = torch.randn(1, 3, 224, 224)
with torch.no_grad():
    ref = model(x)
    fused = forward_fused(x)
print("fuse max abs", float((ref-fused).abs().max()))

qops = quantize_ops(ops)
# monkeypatch forward to use qops weights by swapping global ops temporarily
ops_float = ops
ops = qops
with torch.no_grad():
    qlog = forward_fused(x)
ops = ops_float
print("quant max abs vs fused", float((fused-qlog).abs().max()))

def prep_image(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    scale = 256 / min(w, h)
    nw, nh = int(round(w * scale)), int(round(h * scale))
    im = im.resize((nw, nh), Image.BILINEAR)
    left = (nw - 224) // 2
    top = (nh - 224) // 2
    im = im.crop((left, top, left+224, top+224))
    arr = np.asarray(im).astype(np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], np.float32)
    std = np.array([0.229, 0.224, 0.225], np.float32)
    arr = (arr - mean) / std
    nchw = torch.from_numpy(arr.transpose(2, 0, 1)[None].copy())
    return nchw

def topk(logits, k=5):
    v, i = torch.topk(torch.softmax(logits, -1), k)
    return [(LABELS[int(ii)], float(vv), float(logits[0, int(ii)])) for vv, ii in zip(v[0], i[0])]

if IMG.exists():
    for name in ["pizza.jpg", "sushi.jpg", "salad.jpg"]:
        image_path = IMG / name
        if not image_path.exists():
            continue
        t = prep_image(image_path)
        with torch.no_grad():
            logits = model(t)
            ops = qops
            qlogits = forward_fused(t)
            ops = ops_float
        print(name, "float", topk(logits))
        print(name, "int8 ", topk(qlogits), "logitL1", float((logits-qlogits).abs().mean()))

# Export int8 pack
weight_blob = bytearray()
scale_blob = bytearray()
bias_blob = bytearray()
plan = []
for op in qops:
    entry = {k: op[k] for k in op if k not in ("w", "b", "q", "scales")}
    if op["op"] in ("conv", "gemm"):
        q = op["q"]
        entry["wOffset"] = len(weight_blob)
        entry["wShape"] = list(q.shape)
        weight_blob += q.tobytes()
        entry["scaleOffset"] = len(scale_blob) // 4
        scales = op["scales"].astype(np.float32)
        scale_blob += scales.tobytes()
        entry["bOffset"] = len(bias_blob) // 4
        b = op["b"].astype(np.float32)
        bias_blob += b.tobytes()
        entry["bLen"] = int(b.size)
    plan.append(entry)

magic = b"EBFD"
header = magic + np.array([1, len(weight_blob), len(scale_blob)//4, len(bias_blob)//4], np.uint32).tobytes()
# version as uint32 1, then counts
blob = header + bytes(weight_blob) + bytes(scale_blob) + bytes(bias_blob)
(OUT/"food101-mobilenet-v2.bin").write_bytes(blob)
(OUT/"plan.json").write_text(json.dumps({"labels": LABELS, "ops": plan, "mean":[0.485,0.456,0.406], "std":[0.229,0.224,0.225], "input":224}))
print("wrote", OUT/"food101-mobilenet-v2.bin", "bytes", len(blob))
