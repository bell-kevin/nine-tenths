"""Makes the two PaddleOCR text models small enough to load on a phone.

    python shrink.py <PP-OCRv6_det_small.onnx> <PP-OCRv6_rec_small.onnx> <out folder>

The reading model knows 18,710 characters. A price sign needs about 80, so the
rest of its last layer goes. Then every large weight is stored in 8 bits, one
scale per channel; the arithmetic itself still runs in full precision.
"""

import gzip
import json
import re
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper, version_converter

KEEP = re.compile(r"[0-9A-Za-z.$¢/%+\-&° ]")


def drop_identities(graph):
    """Takes out the pass-through nodes, so the file and the loading are smaller."""
    outputs = {o.name for o in graph.output}
    rename = {}
    kept = []
    for node in graph.node:
        if node.op_type == "Identity" and node.output[0] not in outputs:
            rename[node.output[0]] = node.input[0]
        else:
            kept.append(node)

    def follow(name):
        while name in rename:
            name = rename[name]
        return name

    for node in kept:
        for i, name in enumerate(node.input):
            node.input[i] = follow(name)
    del graph.node[:]
    graph.node.extend(kept)


def keep_sign_letters(model):
    """Cuts the last layer down to the letters a sign can have. Returns them, in order."""
    letters = next(p.value for p in model.metadata_props if p.key == "character").split("\n") + [" "]
    rows = [0] + [i + 1 for i, letter in enumerate(letters) if len(letter) == 1 and KEEP.fullmatch(letter)]
    for tensor in model.graph.initializer:
        if tensor.dims and tensor.dims[-1] == len(letters) + 1:
            tensor.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(tensor)[..., rows], tensor.name))
    shape = model.graph.output[0].type.tensor_type.shape.dim
    shape[len(shape) - 1].dim_value = len(rows)
    del model.metadata_props[:]
    return [letters[i - 1] for i in rows[1:]]


def eight_bits(graph, least=2048):
    """Stores each large weight as whole numbers from -127 to 127 and a scale per channel."""
    used = {}
    for node in graph.node:
        for place, name in enumerate(node.input):
            used.setdefault(name, []).append((node.op_type, place))
    before, added = [], []
    for tensor in list(graph.initializer):
        value = numpy_helper.to_array(tensor)
        places = used.get(tensor.name, [])
        if value.dtype != np.float32 or value.size < least or value.ndim < 2:
            continue
        axis = 1 if any(op in ("MatMul", "ConvTranspose") for op, _ in places) and value.ndim > 1 else 0
        axis = value.ndim - 1 if any(op == "MatMul" for op, _ in places) else axis
        rest = tuple(i for i in range(value.ndim) if i != axis)
        scale = np.maximum(np.abs(value).max(axis=rest), 1e-9).astype(np.float32) / 127
        around = [1] * value.ndim
        around[axis] = -1
        whole = np.clip(np.round(value / scale.reshape(around)), -127, 127).astype(np.int8)
        graph.initializer.remove(tensor)
        added += [
            numpy_helper.from_array(whole, tensor.name + ":8"),
            numpy_helper.from_array(scale, tensor.name + ":scale"),
            numpy_helper.from_array(np.zeros(len(scale), np.int8), tensor.name + ":zero"),
        ]
        before.append(helper.make_node("DequantizeLinear", [tensor.name + s for s in (":8", ":scale", ":zero")], [tensor.name], axis=axis))
    graph.initializer.extend(added)
    nodes = before + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)


def main():
    find, read, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    for name, path in (("find", find), ("read", read)):
        model = version_converter.convert_version(onnx.load(path), 13)
        original = onnx.load(path)
        if not model.metadata_props:
            model.metadata_props.extend(original.metadata_props)
        drop_identities(model.graph)
        if name == "read":
            (out / "letters.json").write_text(json.dumps(keep_sign_letters(model), ensure_ascii=False))
        else:
            del model.metadata_props[:]
        del model.graph.value_info[:]
        eight_bits(model.graph)
        onnx.checker.check_model(model)
        onnx.save(model, out / f"{name}.onnx")
        packed = len(gzip.compress((out / f"{name}.onnx").read_bytes(), 9))
        print(name, (out / f"{name}.onnx").stat().st_size, "bytes,", packed, "packed")


main()
