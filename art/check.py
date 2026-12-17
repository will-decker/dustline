"""Read back the saved source scenes and compare them to the delivered GLBs."""
from pathlib import Path
import bpy
import json
import struct

root = Path(__file__).resolve().parents[1]
result = {"blender": bpy.app.version_string, "scenes": []}
for scene_name, glb_name in [
    ("Meridian", "meridian"),
    ("Interceptor", "interceptor"),
    ("Hadley", "outpost"),
    ("DeepSpace", "deepspace"),
]:
    source = root / "art" / (scene_name + ".blend")
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == "MESH"]
    assert scene.camera and len(meshes) > 10
    assert not any(image.filepath and not image.packed_file and image.source == "FILE"
                   and not Path(bpy.path.abspath(image.filepath)).is_file() for image in bpy.data.images)
    data = (root / "public/geo" / (glb_name + ".glb")).read_bytes()
    magic, version, size, length = struct.unpack_from("<4sIII", data)
    assert magic == b"glTF" and version == 2 and len(data) == size
    doc = json.loads(data[20:20+length])
    assert "EXT_meshopt_compression" in doc["extensionsRequired"]
    assert doc["asset"]["generator"] == "DUSTLINE / Blender assembly bake"
    nodes = {n["name"] for n in doc["nodes"] if "mesh" in n}
    if glb_name == "meridian":
        for i in range(4):
            for part in ["Wheel", "Arm", "Spring"]:
                assert part + str(i) in nodes
        assert {"Body", "AerialRig", "HelmetRig", "Cargo", "GloveL", "GloveR"} <= nodes
    elif glb_name == "deepspace":
        assert {"Dish", "Gantry", "Wreck", "Launch", "Pad", "ReceiverA", "ReceiverB"} <= nodes
    elif glb_name == "interceptor":
        assert "Body" in nodes
    else:
        assert {"Tower", "Cabin", "Post", "Rock7", "Solar", "Scree0"} <= nodes
    info = dict(source=source.name, mesh_objects=len(meshes), unique_meshes=len({o.data.name for o in meshes}),
                materials=len(bpy.data.materials), collections=[c.name for c in scene.collection.children],
                glb=glb_name+".glb", bytes=size, exported_nodes=sorted(nodes))
    result["scenes"].append(info)
    print(source.name, info["mesh_objects"], "mesh objects,", len(nodes), "exported nodes")
evidence = root / "proof/expansion/checks"
evidence.mkdir(parents=True, exist_ok=True)
(evidence / "blender.json").write_text(json.dumps(result, indent=2) + "\n")
