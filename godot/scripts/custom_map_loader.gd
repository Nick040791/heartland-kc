extends RefCounted

const Props = preload("res://scripts/props_builder.gd")
const MAX_MAP_BYTES := 1048576
const TYPES := ["wall", "crate", "sandbags", "building", "hydrant", "bench", "dumpster", "spawn", "sector"]
const SIZES := {"wall": Vector3(3, 1, 0.35), "crate": Vector3(1, 1, 1), "sandbags": Vector3(2, 0.8, 0.6), "building": Vector3(6, 4, 6), "hydrant": Vector3(0.5, 0.9, 0.5), "bench": Vector3(2, 0.9, 0.8), "dumpster": Vector3(2.1, 1.4, 1.4)}
## Destructible object types (registered with the map's DestructibleProps).
const DESTRUCTIBLE_TYPES := ["d_wall", "d_crate", "d_sandbags", "d_barrel", "d_mesh"]
const D_SIZE := {"d_wall": Vector3(3, 1, 0.35), "d_crate": Vector3(1, 1, 1), "d_sandbags": Vector3(2, 0.8, 0.6), "d_barrel": Vector3(0.84, 1.1, 0.84), "d_mesh": Vector3(2, 2, 2)}
const D_HP := {"d_wall": 200.0, "d_crate": 60.0, "d_sandbags": 90.0, "d_barrel": 40.0, "d_mesh": 260.0}
const D_COLOR := {"d_wall": Color(0.48, 0.48, 0.43), "d_crate": Color(0.42, 0.28, 0.15), "d_sandbags": Color(0.53, 0.49, 0.34), "d_barrel": Color(0.55, 0.30, 0.20), "d_mesh": Color(0.46, 0.44, 0.40)}
## Base maps a custom map can be authored on. Downtown KC and GTB are excluded:
## they are too heavy to load just to edit, and the editor ships arena-scale
## maps only.
const BASE_MAPS := ["north_sea", "quarry", "crossroads", "kharkiv", "guam", "yellow_sea", "heartland"]
const DEFAULT_BASE_MAP := "north_sea"
## Still accepted when loading older files authored before the list narrowed.
const LEGACY_BASE_MAPS := ["kc_downtown", "gtb"]

var base_map := DEFAULT_BASE_MAP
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
	var data := {"version": 1, "base_map": base_map, "objects": objects}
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
	if not data is Dictionary or data.get("version") != 1 or not (BASE_MAPS.has(String(data.get("base_map", ""))) or LEGACY_BASE_MAPS.has(String(data.get("base_map", "")))) or not data.get("objects") is Array:
		error = "Invalid map format or base map."
		return false
	if data.objects.size() > 5000:
		error = "Map exceeds 5000 objects."
		return false
	for object in data.objects:
		if not object is Dictionary or not (TYPES.has(object.get("type")) or DESTRUCTIBLE_TYPES.has(object.get("type"))) or not object.get("position") is Array or not object.get("scale") is Array:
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

func populate(parent: Node3D, data: Dictionary, props = null) -> Node3D:
	var group := Node3D.new()
	group.name = "CustomMap"
	parent.add_child(group)
	for object in data.objects:
		create_object(group, object, props)
	return group

func create_object(parent: Node3D, object: Dictionary, props = null) -> Node3D:
	var kind: String = object.type
	var root := Node3D.new()
	root.name = kind.capitalize()
	root.position = vec(object.position)
	root.rotation.y = float(object.rotation)
	root.scale = vec(object.scale)
	parent.add_child(root)
	if DESTRUCTIBLE_TYPES.has(kind):
		_register_destructible(root, object, props)
		return root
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


## Adds a destructible prop for a custom-map object. The prop is registered with
## the active world's DestructibleProps so bullets, blasts and vehicles damage
## it; the placement node stays as the record's anchor for selection.
func _register_destructible(root: Node3D, object: Dictionary, props) -> void:
	var kind: String = object.type
	var scale: Vector3 = vec(object.scale)
	var size: Vector3 = D_SIZE[kind] * scale
	var pos: Vector3 = vec(object.position) + Vector3(0, size.y * 0.5, 0)
	var color: Color = D_COLOR[kind]
	var hp: float = D_HP[kind]
	if props == null:
		# No destruction root (e.g. preview without a world): show a static box.
		root.add_child(_destructible_preview(size, color))
		return
	if kind == "d_mesh":
		var mesh_path: String = String(object.get("mesh", ""))
		var found: Array = _mesh_from_path(mesh_path)
		if not found.is_empty():
			var xf := Transform3D(Basis(Vector3.UP, float(object.rotation)).scaled(scale), pos)
			var mat: Material = found[1]
			if mat == null:
				mat = StandardMaterial3D.new()
				(mat as StandardMaterial3D).albedo_color = color
			props.add_mesh_prop(found[0], xf, mat, hp, _stable_id(root, pos))
			return
	props.add_prop(size, pos, float(object.rotation), color, hp, _stable_id(root, pos))


## Resolves a mesh path to [Mesh, Material?]. Handles .glb/.tscn (PackedScene)
## as well as direct .mesh/.res Mesh resources.
static func _mesh_from_path(path: String) -> Array:
	if path == "" or not ResourceLoader.exists(path):
		return []
	var res = load(path)
	if res is Mesh:
		return [res, null]
	if res is PackedScene:
		var inst := (res as PackedScene).instantiate()
		for n in inst.find_children("*", "MeshInstance3D", true, false):
			var mi := n as MeshInstance3D
			if mi.mesh != null:
				var mat: Material = mi.material_override
				if mat == null and mi.mesh.get_surface_count() > 0:
					mat = mi.mesh.surface_get_material(0)
				var mesh_out: Mesh = mi.mesh
				inst.queue_free()
				return [mesh_out, mat]
		inst.queue_free()
	return []


## Deterministic id for custom-map destructibles so every peer and every reload
## agrees on which prop a damage message means.
func _stable_id(root: Node3D, pos: Vector3) -> int:
	var seed := "%s|%.2f|%.2f|%.2f" % [String(root.name), pos.x, pos.y, pos.z]
	return absi(seed.hash())


func _destructible_preview(size: Vector3, color: Color) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mi.mesh = box
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mi.material_override = mat
	return mi
