#!/usr/bin/env python3
"""Download BodyParts3D 4.0 (CC BY 4.0) and convert OBJ meshes to GLB for Clinical OS.

Official source:
  https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
License:
  https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
  Attribution: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

Usage:
  python scripts/import-bodyparts3d.py
"""

from __future__ import annotations

import json
import math
import struct
import sys
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
CACHE = REPO / ".cache" / "bodyparts3d"
OUT = REPO / "apps" / "web-doctor" / "public" / "anatomy" / "bp3d"
BASE = "https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST"
ATTRIBUTION = (
    "BodyParts3D, © The Database Center for Life Science licensed under "
    "CC Attribution 4.0 International"
)
LICENSE_URL = "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html"

DOWNLOADS = [
    "isa_parts_list_e.txt",
    "partof_parts_list_e.txt",
    "isa_element_parts.txt",
    "partof_element_parts.txt",
    "isa_BP3D_4.0_obj_99.zip",
    "partof_BP3D_4.0_obj_99.zip",
]

# PART-OF roots used to assemble teaching kits.
KIT_ROOTS: dict[str, list[str]] = {
    "heart": ["heart"],
    "coronary": [
        "trunk of right coronary artery",
        "trunk of left coronary artery",
        "anterior interventricular branch of left coronary artery",
        "circumflex branch of left coronary artery",
        "posterior interventricular branch of right coronary artery",
        "coronary sinus",
    ],
    "lungs": ["right lung", "left lung", "trachea"],
    "abdomen": [
        "liver",
        "stomach",
        "pancreas",
        "gallbladder",
        "spleen",
        "right kidney",
        "left kidney",
        "small intestine",
        "large intestine",
        "urinary bladder",
    ],
    "brain": ["brain"],
    "body": [
        "heart",
        "right lung",
        "left lung",
        "liver",
        "stomach",
        "pancreas",
        "gallbladder",
        "spleen",
        "right kidney",
        "left kidney",
        "brain",
        "urinary bladder",
        "trachea",
        "diaphragm",
    ],
    "cardiovascular": ["cardiovascular system"],
    "respiratory": ["respiratory system"],
    "digestive": ["alimentary system"],
    "nervous": ["nervous system"],
    "musculoskeletal": ["musculoskeletal system"],
    "urinary": ["urinary system", "right kidney", "left kidney", "urinary bladder"],
    "endocrine": ["endocrine system"],
    "genital": ["genital system"],
    "integumentary": ["integumentary system"],
}

KIT_META = {
    "heart": ("Heart — BodyParts3D", "Real heart meshes: chambers, valves, and coronary vessels."),
    "coronary": ("Coronary vessels — BodyParts3D", "Coronary arteries and sinus on the BodyParts3D heart."),
    "lungs": ("Lungs — BodyParts3D", "Left/right lungs, lobes, and trachea."),
    "abdomen": ("Abdomen — BodyParts3D", "Upper and lower abdominal organs from the open atlas."),
    "brain": ("Brain — BodyParts3D", "Brain surface and internal divisions."),
    "body": ("Whole body overview — BodyParts3D", "Major organs in anatomical position."),
    "cardiovascular": ("Cardiovascular system — BodyParts3D", "Heart and named vessels."),
    "respiratory": ("Respiratory system — BodyParts3D", "Airways and lungs."),
    "digestive": ("Alimentary system — BodyParts3D", "GI tract and related organs."),
    "nervous": ("Nervous system — BodyParts3D", "Brain, cord, and named neural structures."),
    "musculoskeletal": ("Musculoskeletal system — BodyParts3D", "Bones and related structures in this atlas."),
    "urinary": ("Urinary system — BodyParts3D", "Kidneys, bladder, and urinary tract meshes."),
    "endocrine": ("Endocrine system — BodyParts3D", "Named endocrine organs available in BodyParts3D."),
    "genital": ("Genital system — BodyParts3D", "Genital meshes present in this BodyParts3D release."),
    "integumentary": ("Integument — BodyParts3D", "Skin surface mesh."),
    "atlas": ("Full BodyParts3D atlas", "Search and load any named structure from the open atlas."),
}

SYSTEM_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("cardiovascular", ("heart", "cardiac", "coronary", "aorta", "arter", "vein", "vena", "valve", "atrium", "ventric")),
    ("respiratory", ("lung", "bronch", "trachea", "pleura", "pulmonary")),
    ("digestive", ("liver", "stomach", "intestin", "colon", "pancrea", "gall", "bile", "esophag", "duoden", "cecum", "appendix", "rectum")),
    ("nervous", ("brain", "cerebr", "cerebell", "nerve", "spinal", "gangli", "medulla", "pons")),
    ("musculoskeletal", ("bone", "vertebr", "rib", "skull", "femur", "tibia", "muscle", "tendon", "ligament", "cartilage", "skeleton")),
    ("urinary", ("kidney", "ureter", "bladder", "ureth")),
    ("endocrine", ("thyroid", "adrenal", "pituitar", "parathyroid")),
    ("genital", ("testis", "ovar", "uter", "prostate", "penis", "genital")),
    ("integumentary", ("skin", "integument")),
]

PALETTE = [
    "#c45c5c",
    "#d4896a",
    "#c4a15c",
    "#7eae6a",
    "#5c9eae",
    "#5c7ec4",
    "#8a6bc4",
    "#c45c9a",
    "#6a8f7a",
    "#b07050",
]


def download(name: str) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    dest = CACHE / name
    if dest.exists() and dest.stat().st_size > 100:
        return dest
    url = f"{BASE}/{name}"
    print(f"download {url}")
    urllib.request.urlretrieve(url, dest)
    return dest


def unzip_obj(zip_name: str, folder: str) -> Path:
    zpath = download(zip_name)
    dest = CACHE / folder
    marker = dest / ".extracted"
    if not marker.exists():
        dest.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zpath) as zf:
            zf.extractall(dest)
        marker.write_text("ok", encoding="utf-8")
    objs = list(dest.rglob("*.obj"))
    if not objs:
        raise SystemExit(f"No OBJ files in {dest}")
    return objs[0].parent


def read_tsv(path: Path) -> list[list[str]]:
    rows = []
    for i, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines()):
        if i == 0 or not line.strip():
            continue
        rows.append(line.split("\t"))
    return rows


def classify_system(name: str) -> str:
    low = name.lower()
    for system, keys in SYSTEM_KEYWORDS:
        if any(k in low for k in keys):
            return system
    return "other"


def layer_for(name: str, kit_id: str) -> str:
    low = name.lower()
    if kit_id in ("heart", "coronary", "cardiovascular"):
        if any(k in low for k in ("arter", "vein", "aorta", "vena", "sinus", "trunk")):
            return "vessels"
        if "valve" in low:
            return "valves"
        return "heart"
    if kit_id in ("lungs", "respiratory"):
        if any(k in low for k in ("bronch", "trachea")):
            return "airway"
        return "lung"
    if kit_id == "brain" or kit_id == "nervous":
        return "neural"
    if kit_id == "musculoskeletal":
        return "bone"
    return classify_system(name)


def parse_obj(path: Path) -> tuple[list[tuple[float, float, float]], list[tuple[float, float, float]], list[tuple[int, int, int]]]:
    verts: list[tuple[float, float, float]] = []
    norms: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int]] = []
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if raw.startswith("v "):
            _, x, y, z = raw.split()[:4]
            verts.append((float(x), float(y), float(z)))
        elif raw.startswith("vn "):
            _, x, y, z = raw.split()[:4]
            norms.append((float(x), float(y), float(z)))
        elif raw.startswith("f "):
            idx = []
            for tok in raw.split()[1:]:
                v = tok.split("/")[0]
                idx.append(int(v) - 1)
            if len(idx) < 3:
                continue
            for i in range(1, len(idx) - 1):
                faces.append((idx[0], idx[i], idx[i + 1]))
    if not norms or len(norms) != len(verts):
        norms = [(0.0, 1.0, 0.0)] * len(verts)
    return verts, norms, faces


def to_y_up(p: tuple[float, float, float]) -> tuple[float, float, float]:
    # BodyParts3D millimetres, Z-up → metres, Y-up.
    x, y, z = p
    return (x * 0.001, z * 0.001, -y * 0.001)


def pad4(n: int) -> int:
    return (n + 3) & ~3


def write_glb(path: Path, meshes: list[dict]) -> int:
    """Write a GLB with one node per mesh. meshes: name, positions, normals, indices."""
    bin_parts: list[bytes] = []
    accessors = []
    buffer_views = []
    gltf_meshes = []
    nodes = []
    offset = 0

    def add_view(data: bytes, target: int) -> int:
        nonlocal offset
        pad = pad4(len(data)) - len(data)
        blob = data + (b"\x00" * pad)
        buffer_views.append(
            {"buffer": 0, "byteOffset": offset, "byteLength": len(data), "target": target}
        )
        bin_parts.append(blob)
        offset += len(blob)
        return len(buffer_views) - 1

    for mesh in meshes:
        positions: list[float] = mesh["positions"]
        normals: list[float] = mesh["normals"]
        indices: list[int] = mesh["indices"]
        nvert = len(positions) // 3
        pos_bytes = struct.pack("<" + "f" * len(positions), *positions)
        nrm_bytes = struct.pack("<" + "f" * len(normals), *normals)
        idx_bytes = struct.pack("<" + "I" * len(indices), *indices)
        xs = positions[0::3]
        ys = positions[1::3]
        zs = positions[2::3]
        pos_view = add_view(pos_bytes, 34962)
        nrm_view = add_view(nrm_bytes, 34962)
        idx_view = add_view(idx_bytes, 34963)
        pos_acc = len(accessors)
        accessors.append(
            {
                "bufferView": pos_view,
                "componentType": 5126,
                "count": nvert,
                "type": "VEC3",
                "min": [min(xs), min(ys), min(zs)],
                "max": [max(xs), max(ys), max(zs)],
            }
        )
        nrm_acc = len(accessors)
        accessors.append(
            {
                "bufferView": nrm_view,
                "componentType": 5126,
                "count": nvert,
                "type": "VEC3",
            }
        )
        idx_acc = len(accessors)
        accessors.append(
            {
                "bufferView": idx_view,
                "componentType": 5125,
                "count": len(indices),
                "type": "SCALAR",
            }
        )
        gltf_meshes.append(
            {
                "name": mesh["name"],
                "primitives": [
                    {
                        "attributes": {"POSITION": pos_acc, "NORMAL": nrm_acc},
                        "indices": idx_acc,
                        "mode": 4,
                    }
                ],
            }
        )
        nodes.append({"name": mesh["name"], "mesh": len(gltf_meshes) - 1})

    blob = b"".join(bin_parts)
    gltf = {
        "asset": {
            "version": "2.0",
            "generator": "Clinical OS BodyParts3D importer",
            "copyright": ATTRIBUTION,
        },
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": buffer_views,
        "accessors": accessors,
        "meshes": gltf_meshes,
        "nodes": nodes,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "scene": 0,
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_pad = pad4(len(json_bytes)) - len(json_bytes)
    json_bytes += b" " * json_pad
    total = 12 + 8 + len(json_bytes) + 8 + len(blob)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(blob), 0x004E4942))
        f.write(blob)
    return path.stat().st_size


def centroid(positions: list[float]) -> list[float]:
    n = max(len(positions) // 3, 1)
    return [
        sum(positions[0::3]) / n,
        sum(positions[1::3]) / n,
        sum(positions[2::3]) / n,
    ]


def main() -> int:
    for name in DOWNLOADS:
        download(name)

    isa_dir = unzip_obj("isa_BP3D_4.0_obj_99.zip", "isa_obj")
    # PART-OF meshes are a subset of ISA element files; ISA is the complete mesh set.
    obj_files = sorted(isa_dir.glob("FJ*.obj"))
    if not obj_files:
        raise SystemExit(f"No FJ*.obj in {isa_dir}")

    print(f"parsing {len(obj_files)} meshes")
    parsed: dict[str, dict] = {}
    min_c = [math.inf, math.inf, math.inf]
    max_c = [-math.inf, -math.inf, -math.inf]
    for obj in obj_files:
        verts, norms, faces = parse_obj(obj)
        yverts = [to_y_up(v) for v in verts]
        ynorms = [to_y_up(n) for n in norms]
        # renormalize normals after axis swap
        nn = []
        for nx, ny, nz in ynorms:
            length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            nn.append((nx / length, ny / length, nz / length))
        for x, y, z in yverts:
            min_c[0] = min(min_c[0], x)
            min_c[1] = min(min_c[1], y)
            min_c[2] = min(min_c[2], z)
            max_c[0] = max(max_c[0], x)
            max_c[1] = max(max_c[1], y)
            max_c[2] = max(max_c[2], z)
        parsed[obj.stem] = {"verts": yverts, "norms": nn, "faces": faces}

    center = [(min_c[i] + max_c[i]) / 2 for i in range(3)]
    print(f"body bbox center {center}")

    mesh_dir = OUT / "meshes"
    mesh_dir.mkdir(parents=True, exist_ok=True)

    mesh_catalog: dict[str, dict] = {}
    packed_geom: dict[str, dict] = {}
    total_bytes = 0
    for i, (fj, data) in enumerate(parsed.items(), 1):
        positions: list[float] = []
        normals: list[float] = []
        for (x, y, z), (nx, ny, nz) in zip(data["verts"], data["norms"]):
            positions.extend((x - center[0], y - center[1], z - center[2]))
            normals.extend((nx, ny, nz))
        indices: list[int] = []
        for a, b, c in data["faces"]:
            indices.extend((a, b, c))
        geom = {"name": fj, "positions": positions, "normals": normals, "indices": indices}
        packed_geom[fj] = geom
        glb_path = mesh_dir / f"{fj}.glb"
        size = glb_path.stat().st_size if glb_path.exists() else write_glb(glb_path, [geom])
        total_bytes += size
        mesh_catalog[fj] = {
            "id": fj,
            "file": f"meshes/{fj}.glb",
            "bytes": size,
            "vertices": len(positions) // 3,
            "triangles": len(indices) // 3,
            "centroid": centroid(positions),
            "label": fj,
        }
        if i % 200 == 0:
            print(f"  wrote {i}/{len(parsed)} meshes")
    print(f"individual GLB bytes {total_bytes}")

    isa_names = {r[0]: r[2] for r in read_tsv(CACHE / "isa_parts_list_e.txt") if len(r) >= 3}
    part_names = {r[0]: r[2] for r in read_tsv(CACHE / "partof_parts_list_e.txt") if len(r) >= 3}
    isa_repr = {r[0]: r[1] for r in read_tsv(CACHE / "isa_parts_list_e.txt") if len(r) >= 3}
    part_repr = {r[0]: r[1] for r in read_tsv(CACHE / "partof_parts_list_e.txt") if len(r) >= 3}

    def load_elements(path: Path) -> dict[str, list[str]]:
        m: dict[str, list[str]] = defaultdict(list)
        for row in read_tsv(path):
            if len(row) < 3:
                continue
            m[row[0]].append(row[2])
        return {k: sorted(set(v)) for k, v in m.items()}

    isa_el = load_elements(CACHE / "isa_element_parts.txt")
    part_el = load_elements(CACHE / "partof_element_parts.txt")

    # Prefer the most specific ISA name for each element mesh.
    fj_best: dict[str, tuple[int, str]] = {}
    for cid, elems in isa_el.items():
        name = isa_names.get(cid, cid)
        for fj in elems:
            prev = fj_best.get(fj)
            if prev is None or len(elems) < prev[0]:
                fj_best[fj] = (len(elems), name)
    for fj, (_n, label) in fj_best.items():
        if fj in mesh_catalog:
            mesh_catalog[fj]["label"] = label

    name_to_part_cid = {name.lower(): cid for cid, name in part_names.items()}
    name_to_isa_cid = {name.lower(): cid for cid, name in isa_names.items()}

    def elements_for_names(names: list[str]) -> list[str]:
        found: set[str] = set()
        missing = []
        for name in names:
            key = name.lower()
            cid = name_to_part_cid.get(key)
            if cid:
                found.update(part_el.get(cid, []))
                continue
            cid = name_to_isa_cid.get(key)
            if cid:
                found.update(isa_el.get(cid, []))
                continue
            missing.append(name)
        if missing:
            print("  missing atlas names:", ", ".join(missing))
        return sorted(found)

    kits = []
    kit_bytes = 0
    for kit_id, roots in KIT_ROOTS.items():
        elems = [fj for fj in elements_for_names(roots) if fj in packed_geom]
        title, tip = KIT_META[kit_id]
        parts = []
        layers = {}
        meshes = []
        for idx, fj in enumerate(elems):
            label = mesh_catalog[fj]["label"]
            layer = layer_for(label, kit_id)
            layers[layer] = layer.replace("_", " ").title()
            color = PALETTE[idx % len(PALETTE)]
            parts.append(
                {
                    "id": fj,
                    "label": label,
                    "layer": layer,
                    "color": color,
                    "centroid": mesh_catalog[fj]["centroid"],
                    "blurb": f"{label}. Open atlas structure from BodyParts3D ({fj}).",
                }
            )
            meshes.append(packed_geom[fj])
        if not meshes:
            print(f"kit {kit_id}: no meshes")
            continue
        # Kits reference per-mesh GLBs so the atlas is stored once.
        kits.append(
            {
                "id": kit_id,
                "title": title,
                "tip": tip,
                "file": None,
                "bytes": 0,
                "layers": [{"id": k, "label": v} for k, v in layers.items()],
                "parts": parts,
                "camera": [0.0, 0.15, 1.8] if kit_id != "body" else [0.0, 0.2, 2.6],
            }
        )
        print(f"kit {kit_id}: {len(parts)} meshes")

    # Full atlas kit is search-driven; no packed GLB of every mesh.
    kits.append(
        {
            "id": "atlas",
            "title": KIT_META["atlas"][0],
            "tip": KIT_META["atlas"][1],
            "file": None,
            "bytes": 0,
            "layers": [
                {"id": "cardiovascular", "label": "Cardiovascular"},
                {"id": "respiratory", "label": "Respiratory"},
                {"id": "digestive", "label": "Digestive"},
                {"id": "nervous", "label": "Nervous"},
                {"id": "musculoskeletal", "label": "Musculoskeletal"},
                {"id": "urinary", "label": "Urinary"},
                {"id": "endocrine", "label": "Endocrine"},
                {"id": "genital", "label": "Genital"},
                {"id": "integumentary", "label": "Integument"},
                {"id": "other", "label": "Other"},
            ],
            "parts": [],
            "camera": [0.0, 0.2, 2.6],
        }
    )

    structures = []
    kit_element_sets = {k["id"]: {p["id"] for p in k["parts"]} for k in kits if k["id"] != "atlas"}

    def add_structures(tree: str, names: dict[str, str], reprs: dict[str, str], elements: dict[str, list[str]]) -> None:
        for cid, name in names.items():
            elems = [fj for fj in elements.get(cid, []) if fj in mesh_catalog]
            if not elems:
                continue
            system = classify_system(name)
            kits_for = ["atlas"]
            eset = set(elems)
            for kit_id, kit_elems in kit_element_sets.items():
                if eset and eset.issubset(kit_elems):
                    kits_for.append(kit_id)
            structures.append(
                {
                    "id": f"{tree}:{cid}",
                    "tree": tree,
                    "conceptId": cid,
                    "representationId": reprs.get(cid),
                    "name": name,
                    "system": system,
                    "elements": elems,
                    "kits": kits_for,
                }
            )

    add_structures("isa", isa_names, isa_repr, isa_el)
    add_structures("partof", part_names, part_repr, part_el)

    catalog = {
        "source": "BodyParts3D / Anatomography",
        "version": "4.0",
        "license": "CC BY 4.0",
        "licenseUrl": LICENSE_URL,
        "attribution": ATTRIBUTION,
        "downloadUrl": "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html",
        "meshCount": len(mesh_catalog),
        "structureCount": len(structures),
        "center": center,
        "meshes": mesh_catalog,
        "structures": structures,
        "kits": kits,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "catalog.json").write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    (OUT / "ATTRIBUTION.txt").write_text(
        "\n".join(
            [
                ATTRIBUTION,
                f"License: {LICENSE_URL}",
                "Source: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html",
                "Adapted: OBJ element meshes converted to GLB, millimetre Z-up to metre Y-up, recentered.",
                "These files remain under CC BY 4.0.",
                "",
            ]
        ),
        encoding="utf-8",
    )
    print(f"structures {len(structures)} kits {len(kits)} kit GLB bytes {kit_bytes}")
    print(f"wrote {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
