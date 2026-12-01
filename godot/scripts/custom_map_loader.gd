extends RefCounted

const Props = preload("res://scripts/props_builder.gd")
const MAX_MAP_BYTES := 1048576
const TYPES := ["wall", "crate", "sandbags", "building", "hydrant", "bench", "dumpster", "spawn", "sector"]
const SIZES := {"wall": Vector3(3, 1, 0.35), "crate": Vector3(1, 1, 1), "sandbags": Vector3(2, 0.8, 0.6), "building": Vector3(6, 4, 6), "hydrant": Vector3(0.5, 0.9, 0.5), "bench": Vector3(2, 0.9, 0.8), "dumpster": Vector3(2.1, 1.4, 1.4)}
var error := ""

func valid_name(map_name: String) -> bool:
	if map_name.is_empty() or map_name.length() > 64:
		return false
	for c in map_name:
		if not ((c >= "a" and c <= "z") or (c >= "A" and c <= "Z") or (c >= "0" and c <= "9") or c == "_" or c == "-"):
			return false
	return true

func save_map(map_name: String, objects: Array) -> bool:
	error = ""
	if not valid_name(map_name):
		error = "Name must contain only letters, numbers, _ or -."
		return false
	var data := {"version": 1, "base_map": "kc_downtown", "objects": objects}
	if not validate(data):
		return false
	var text := JSON.stringify(data, "  ")
	if text.to_utf8_buffer().size() > MAX_MAP_BYTES:
		error = "Map exceeds size limit."
		return false
	var err := DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("user://maps"))
	if err != OK:
		error = "Cannot create maps directory: %s" % err
		return false
	var file := FileAccess.open("user://maps/" + map_name + ".json", FileAccess.WRITE)
	if file == null:
		error = "Cannot write map: %s" % FileAccess.get_open_error()
		return false
	file.store_string(text)
	file.close()
	return true

func load_map(map_name: String) -> Dictionary:
	error = ""
	if not valid_name(map_name):
		error = "Invalid map name."
		return {}
	var file := FileAccess.open("user://maps/" + map_name + ".json", FileAccess.READ)
	if file == null:
		error = "Cannot open map: %s" % FileAccess.get_open_error()
		return {}
	if file.get_length() > MAX_MAP_BYTES:
		error = "Map exceeds size limit."
		return {}
	return parse_map(file.get_as_text())

func parse_map(text: String) -> Dictionary:
	error = ""
	if text.to_utf8_buffer().size() > MAX_MAP_BYTES:
		error = "Map exceeds size limit."
		return {}
	var json := JSON.new()
	if json.parse(text) != OK:
		error = "Invalid JSON: " + json.get_error_message()
		return {}
	if not validate(json.data):
		return {}
	return json.data

func validate(data: Variant) -> bool:
	if not data is Dictionary or data.get("version") != 1 or data.get("base_map") != "kc_downtown" or not data.get("objects") is Array:
		error = "Invalid map format or base map."
		return false
	if data.objects.size() > 5000:
		error = "Map exceeds 5000 objects."
		return false
	for object in data.objects:
		if not object is Dictionary or not TYPES.has(object.get("type")) or not object.get("position") is Array or not object.get("scale") is Array:
			error = "Invalid object."
			return false
		if object.position.size() != 3 or object.scale.size() != 3 or not (object.get("rotation") is float or object.get("rotation") is int):
			error = "Invalid object transform."
			return false
		for value in object.position + object.scale + [object.rotation]:
			if not (value is float or value is int) or not is_finite(float(value)) or absf(float(value)) > 100000:
				error = "Invalid transform value."
				return false
		for value in object.scale:
			if float(value) < 0.1 or float(value) > 20.0:
				error = "Scale must be between 0.1 and 20."
				return false
	return true

func populate(parent: Node3D, data: Dictionary) -> Node3D:
	var group := Node3D.new()
	group.name = "CustomMap"
	parent.add_child(group)
	for object in data.objects:
		create_object(group, object)
	return group

func create_object(parent: Node3D, object: Dictionary) -> Node3D:
	var kind: String = object.type
	var root := Node3D.new()
	root.name = kind.capitalize()
	root.position = vec(object.position)
	root.rotation.y = float(object.rotation)
	root.scale = vec(object.scale)
	parent.add_child(root)
	if kind == "spawn" or kind == "sector":
		var marker := MeshInstance3D.new()
		var mesh := CylinderMesh.new()
		mesh.top_radius = 0.6
		mesh.bottom_radius = 0.6
		mesh.height = 0.12
		marker.mesh = mesh
		marker.position.y = 0.06
		var material := StandardMaterial3D.new()
		material.albedo_color = Color(0.15, 0.7, 1.0) if kind == "spawn" else Color(1.0, 0.7, 0.1)
		marker.material_override = material
		root.add_child(marker)
		return root
	var size: Vector3 = SIZES[kind]
	var body := StaticBody3D.new()
	body.name = "CollisionBody"
	body.set_meta("surface_type", {"wall": "concrete", "crate": "wood", "sandbags": "sandbags", "building": "concrete", "hydrant": "steel", "bench": "wood", "dumpster": "sheet_metal"}[kind])
	body.collision_layer = 1
	body.collision_mask = 1
	root.add_child(body)
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	shape.shape = box
	shape.position.y = size.y / 2.0
	if kind not in ["hydrant", "bench", "dumpster"]:
		body.add_child(shape)
	else:
		shape.free()
	if kind == "hydrant":
		Props._add_hydrant(root, body, Props._mat(0xa8322a), Vector3.ZERO)
	elif kind == "bench":
		Props._add_bench(root, body, Props._mat(0x4a3427), Props._mat(0x24232a), Vector3.ZERO, 0.0)
	elif kind == "dumpster":
		Props._add_dumpster(root, body, Props._mat(0x264b3b), Props._mat(0x24232a), Vector3.ZERO, 0.0)
	else:
		var mesh := MeshInstance3D.new()
		var box_mesh := BoxMesh.new()
		box_mesh.size = size
		mesh.mesh = box_mesh
		mesh.position.y = size.y / 2.0
		var mat := StandardMaterial3D.new()
		mat.albedo_color = {"wall": Color(0.48, 0.48, 0.43), "crate": Color(0.42, 0.28, 0.15), "sandbags": Color(0.53, 0.49, 0.34), "building": Color(0.44, 0.42, 0.38)}[kind]
		mesh.material_override = mat
		root.add_child(mesh)
	return root

func player_spawn(data: Dictionary) -> Variant:
	for object in data.objects:
		if object.type == "spawn":
			return vec(object.position)
	return null

func vec(a: Array) -> Vector3:
	return Vector3(float(a[0]), float(a[1]), float(a[2]))
