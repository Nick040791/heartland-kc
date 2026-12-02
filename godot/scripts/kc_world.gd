extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const LandmarksBuilder = preload("res://scripts/landmarks_builder.gd")
const PropsBuilder = preload("res://scripts/props_builder.gd")
const DebrisPool = preload("res://scripts/debris_pool.gd")
## Real Downtown Kansas City map builder.
##
## Ported from KC.buildCity (js/world.js). Reads data/kc_downtown.json
## (1,691 buildings, 2,495 roads, 180 parks, 17 landmarks), builds real terrain
## + collision, terrain-draped roads/parks, chunked buildings & colliders,
## trees, lamps, landmarks, street props, and Act I residential neighborhood.

const DATA_PATH := "res://data/kc_downtown.json"
const CHUNK_SIZE := 220.0
# A bounded 2 x 3 x 2 grid per affected building; four cells always survive.
const MAX_DAMAGED_BUILDINGS := 32
const SECTION_COUNT := 12
const ROOF_SECTION_COUNT := 4
const MAX_REMOVED_SECTIONS := 8
const SECTION_DAMAGE := 100.0

var data: Dictionary = {}
var buildings: Array = []
var landmarks: Dictionary = {}
var zones: Array = []
var attachment_pickups: Array = []

var terrain: Node3D
var chunk_root: Node3D
var chunks: Dictionary = {}          # "cx,cz" -> Node3D
var chunk_meshes: Array = []         # one entry per chunk, for culling
var chunk_filter = null              # optional {x, z, radius}
var terrain_min := Vector2.ZERO
var terrain_max := Vector2.ZERO
var terrain_n := 0
var terrain_h: Array = []

var spawn_points: Dictionary = {"player": [], "enemy": []}
var ped_spots: Array = []
var traffic_spots: Array = []
var parked_spots: Array = []
var vehicle_spots: Array = []
var updaters: Array = []
var mission_props: Array = []

var _chunk_materials: Dictionary = {}
var _mp_zones_root: Node3D = null
var view_distance := 900.0
var _elapsed := 0.0
var _building_chunks: Array = []
var _debris_pool: Node3D
var _mp_manager: Node = null
var _damaged_buildings := 0
var _section_mesh: BoxMesh
var _section_material: StandardMaterial3D


func load_data() -> bool:
	var file := FileAccess.open(DATA_PATH, FileAccess.READ)
	if file == null:
		push_error("Cannot open %s" % DATA_PATH)
		return false
	var text := file.get_as_text()
	file.close()
	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("kc_downtown.json did not parse into a dictionary")
		return false
	data = parsed
	buildings = data.get("buildings", [])
	return true


func build() -> void:
	if not load_data():
		return
	_build_terrain()
	_build_ground_surfaces()
	_build_buildings()
	_build_map_signs()
	_build_trees_and_lamps()
	_build_landmarks()
	_populate_spots()
	LandmarksBuilder.build(self)
	PropsBuilder.build(self)
	print("[map] built %d buildings, %d roads + %d station fragments, %d chunk groups" % [
		buildings.size(), data.get("roads", []).size(), data.get("station_roads", []).size(), chunk_meshes.size()
	])


func update_world(dt: float) -> void:
	_elapsed += dt
	for fn in updaters:
		(fn as Callable).call(_elapsed)


# ---------------------------------------------------------------- terrain ----
func _build_terrain() -> void:
	var grid: Dictionary = data.get("terrain", {})
	terrain_n = int(grid.get("n", 0))
	terrain_h = grid.get("h", [])
	terrain_h.reverse()
	if terrain_n < 2 or terrain_h.is_empty():
		push_warning("Terrain grid missing; the city will be flat.")
		terrain_n = 2
		terrain_h = [[0.0, 0.0], [0.0, 0.0]]

	var bounds: Dictionary = data.get("meta", {}).get("bounds", {})
	var bx: Array = bounds.get("x", [-100.0, 100.0])
	var bz: Array = bounds.get("z", [-100.0, 100.0])
	terrain_min = Vector2(minf(float(bx[0]), float(bx[1])), minf(float(bz[0]), float(bz[1])))
	terrain_max = Vector2(maxf(float(bx[0]), float(bx[1])), maxf(float(bz[0]), float(bz[1])))

	terrain = Node3D.new()
	terrain.name = "Terrain"
	add_child(terrain)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var segs := terrain_n - 1
	for iz in range(segs):
		for ix in range(segs):
			var u0 := float(ix) / float(segs)
			var u1 := float(ix + 1) / float(segs)
			var v0 := float(iz) / float(segs)
			var v1 := float(iz + 1) / float(segs)
			var p00 := _terrain_point(u0, v0)
			var p10 := _terrain_point(u1, v0)
			var p01 := _terrain_point(u0, v1)
			var p11 := _terrain_point(u1, v1)
			# CW winding when seen from above (Godot front-face).
			_add_tri(st, p00, p10, p01)
			_add_tri(st, p10, p11, p01)
	st.generate_normals()
	var mesh := st.commit()
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 0.97
	mat.metallic = 0.02
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var mi := MeshInstance3D.new()
	mi.name = "Ground"
	mi.mesh = mesh
	mi.material_override = mat
	terrain.add_child(mi)

	var body := StaticBody3D.new()
	body.name = "GroundBody"
	body.collision_layer = 1
	body.collision_mask = 1
	var col := CollisionShape3D.new()
	col.name = "GroundShape"
	col.shape = mesh.create_trimesh_shape()
	body.add_child(col)
	terrain.add_child(body)


func _terrain_point(u: float, v: float) -> Vector3:
	var x: float = lerpf(terrain_min.x, terrain_max.x, u)
	var z: float = lerpf(terrain_min.y, terrain_max.y, v)
	return Vector3(x, get_terrain_height(x, z), z)


func _add_tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, custom_col: Color = Color(-1, 0, 0)) -> void:
	var col := custom_col
	if col.r < 0.0:
		var n := (c - a).cross(b - a).normalized()
		var shade := clampf(0.55 + absf(n.y) * 0.35, 0.30, 1.0)
		col = Color(shade * 0.34, shade * 0.40, shade * 0.28)
	for p in [a, b, c]:
		st.set_color(col)
		st.add_vertex(p)


func get_terrain_height(x: float, z: float) -> float:
	if terrain_h.is_empty():
		return 0.0
	if x < terrain_min.x or x > terrain_max.x or z < terrain_min.y or z > terrain_max.y:
		return 0.0
	var segs := terrain_n - 1
	var u := (x - terrain_min.x) / maxf(0.001, terrain_max.x - terrain_min.x)
	var v := (z - terrain_min.y) / maxf(0.001, terrain_max.y - terrain_min.y)
	var fx := u * float(segs)
	var fz := v * float(segs)
	var ix := clampi(int(fx), 0, segs - 1)
	var iz := clampi(int(fz), 0, segs - 1)
	var tx := fx - float(ix)
	var tz := fz - float(iz)
	var h00: float = float(terrain_h[iz][ix])
	var h10: float = float(terrain_h[iz][ix + 1])
	var h01: float = float(terrain_h[iz + 1][ix])
	var h11: float = float(terrain_h[iz + 1][ix + 1])
	return lerpf(lerpf(h00, h10, tx), lerpf(h01, h11, tx), tz)


# Height of the rendered heightfield triangles (the public sampler is bilinear
# and remains unchanged for existing building/physics alignment).
func _terrain_mesh_height(x: float, z: float) -> float:
	if terrain_h.is_empty() or x < terrain_min.x or x > terrain_max.x or z < terrain_min.y or z > terrain_max.y:
		return 0.0
	var segs := terrain_n - 1
	var fx := (x - terrain_min.x) / (terrain_max.x - terrain_min.x) * float(segs)
	var fz := (z - terrain_min.y) / (terrain_max.y - terrain_min.y) * float(segs)
	var ix := clampi(int(floor(fx)), 0, segs - 1)
	var iz := clampi(int(floor(fz)), 0, segs - 1)
	var tx := fx - float(ix); var tz := fz - float(iz)
	var h00: float = float(terrain_h[iz][ix]); var h10: float = float(terrain_h[iz][ix + 1])
	var h01: float = float(terrain_h[iz + 1][ix]); var h11: float = float(terrain_h[iz + 1][ix + 1])
	if tx + tz <= 1.0:
		return h00 + (h10 - h00) * tx + (h01 - h00) * tz
	return h11 + (h01 - h11) * (1.0 - tx) + (h10 - h11) * (1.0 - tz)


# ------------------------------------------------------------- city mesh ----
func _chunk_for(x: float, z: float) -> Node3D:
	var cx := int(floor(x / CHUNK_SIZE))
	var cz := int(floor(z / CHUNK_SIZE))
	var key := "%d,%d" % [cx, cz]
	if chunks.has(key):
		return chunks[key]
	var node := Node3D.new()
	node.name = "Chunk_%d_%d" % [cx, cz]
	node.set_meta("cx", cx)
	node.set_meta("cz", cz)
	chunk_root.add_child(node)
	chunks[key] = node
	chunk_meshes.append(node)
	return node


func _material(key: String, color: Color, roughness: float = 0.9) -> StandardMaterial3D:
	if _chunk_materials.has(key):
		return _chunk_materials[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	_chunk_materials[key] = mat
	return mat


func _build_buildings() -> void:
	chunk_root = Node3D.new()
	chunk_root.name = "City"
	add_child(chunk_root)
	add_to_group("city_destruction")
	_section_mesh = BoxMesh.new()
	_section_mesh.size = Vector3.ONE
	_section_material = _material("damaged_facade", Color(0.30, 0.29, 0.27), 0.95)
	_debris_pool = DebrisPool.new()
	_debris_pool.name = "CityDebrisPool"
	add_child(_debris_pool)

	var facade_cols := [
		Color(0.55, 0.52, 0.47), Color(0.54, 0.36, 0.30), Color(0.60, 0.63, 0.66),
		Color(0.44, 0.54, 0.58), Color(0.63, 0.54, 0.43), Color(0.56, 0.57, 0.53)
	]

	# Group buildings by spatial chunk so update_streaming() culls whole blocks.
	var chunk_buckets: Dictionary = {}  # key -> Array[Dictionary]
	for b in buildings:
		var bx := float(b.get("x", 0.0))
		var bz := float(b.get("z", 0.0))
		var cnode := _chunk_for(bx, bz)
		var key := cnode.name
		if not chunk_buckets.has(key):
			chunk_buckets[key] = {"node": cnode, "list": []}
		chunk_buckets[key]["list"].append(b)

	var roof_mat := _material("roof", Color(0.17, 0.17, 0.20), 0.9)

	for entry in chunk_buckets.values():
		var cnode: Node3D = entry["node"]
		var list: Array = entry["list"]

		var style_buckets: Array = []
		for _i in range(facade_cols.size()):
			style_buckets.append([])
		for building_index in range(list.size()):
			var b: Dictionary = list[building_index]
			var idx := absi(int(float(b.get("x", 0.0)) * 7.0 + float(b.get("z", 0.0)) * 13.0)) % facade_cols.size()
			style_buckets[idx].append(building_index)
		var records: Array = []
		for _b in list:
			records.append({})

		for i in range(facade_cols.size()):
			var sb: Array = style_buckets[i]
			if sb.is_empty():
				continue
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			var box := BoxMesh.new()
			box.size = Vector3.ONE
			mm.mesh = box
			mm.instance_count = sb.size()
			for k in range(sb.size()):
				var building_index: int = sb[k]
				var b: Dictionary = list[building_index]
				records[building_index]["facade"] = mm
				records[building_index]["instance"] = k
				var base := float(b.get("f", 0.0))
				var h := maxf(2.4, float(b.get("h", 8.0)))
				var basis := Basis(Vector3.UP, deg_to_rad(float(b.get("r", 0.0))))
				basis = Basis(basis.x * float(b.get("w", 8.0)), basis.y * h, basis.z * float(b.get("d", 8.0)))
				mm.set_instance_transform(k, Transform3D(basis, Vector3(float(b.get("x", 0.0)), base + h * 0.5, float(b.get("z", 0.0)))))
			var mmi := MultiMeshInstance3D.new()
			mmi.name = "Facades_%d" % i
			mmi.multimesh = mm
			mmi.material_override = _material("facade_%d" % i, facade_cols[i], 0.82)
			cnode.add_child(mmi)

		# Roof caps per chunk.
		var r_mm := MultiMesh.new()
		r_mm.transform_format = MultiMesh.TRANSFORM_3D
		var r_box := BoxMesh.new()
		r_box.size = Vector3.ONE
		r_mm.mesh = r_box
		r_mm.instance_count = list.size()
		for k in range(list.size()):
			var b: Dictionary = list[k]
			var base := float(b.get("f", 0.0))
			var h := maxf(2.4, float(b.get("h", 8.0)))
			var basis := Basis(Vector3.UP, deg_to_rad(float(b.get("r", 0.0))))
			basis = Basis(basis.x * float(b.get("w", 8.0)), basis.y * 0.3, basis.z * float(b.get("d", 8.0)))
			r_mm.set_instance_transform(k, Transform3D(basis, Vector3(float(b.get("x", 0.0)), base + h + 0.12, float(b.get("z", 0.0)))))
		var r_mi := MultiMeshInstance3D.new()
		r_mi.name = "Roofs"
		r_mi.multimesh = r_mm
		r_mi.material_override = roof_mat
		cnode.add_child(r_mi)

		# Single StaticBody3D per chunk holding one CollisionShape3D per building.
		var body := StaticBody3D.new()
		body.name = "BuildingBody"
		body.set_meta("surface_type", "concrete")
		body.collision_layer = 1
		body.collision_mask = 1
		cnode.add_child(body)
		for building_index in range(list.size()):
			var b: Dictionary = list[building_index]
			var base := float(b.get("f", 0.0))
			var h := maxf(2.4, float(b.get("h", 8.0)))
			var w := float(b.get("w", 8.0))
			var d := float(b.get("d", 8.0))
			var col := CollisionShape3D.new()
			var bsh := BoxShape3D.new()
			bsh.size = Vector3(w, h, d)
			col.shape = bsh
			col.position = Vector3(float(b.get("x", 0.0)), base + h * 0.5, float(b.get("z", 0.0)))
			col.rotation.y = deg_to_rad(float(b.get("r", 0.0)))
			body.add_child(col)
			var rec: Dictionary = records[building_index]
			rec.merge({"shape": col, "roof": r_mm, "roof_index": building_index, "height": h, "base": base, "size": Vector3(w, h, d), "chunk": cnode})
			col.set_meta("building_record", rec)
		var margin := 0.0
		for rec in records:
			var size: Vector3 = rec["size"]
			margin = maxf(margin, Vector2(size.x, size.z).length() * 0.5)
		_building_chunks.append({"node": cnode, "records": records, "margin": margin})


func damage_building_shape(body: StaticBody3D, shape_index: int, amount: float, point: Vector3) -> void:
	var owner_id := body.shape_find_owner(shape_index)
	var shape_node = body.shape_owner_get_owner(owner_id)
	if is_instance_valid(shape_node) and shape_node.has_meta("building_record"):
		var rec = shape_node.get_meta("building_record")
		_damage_building(rec, amount, point)
		_notify_building_damage(rec, amount, point)


## Single entry point used by projectiles for any collider in this destruction
## root. Returns true when the collider belonged to this world.
func apply_hit_damage(collider: StaticBody3D, shape_index: int, amount: float, point: Vector3) -> bool:
	if not is_instance_valid(collider) or collider.shape_find_owner(shape_index) < 0:
		return false
	var shape_node = collider.shape_owner_get_owner(collider.shape_find_owner(shape_index))
	if not is_instance_valid(shape_node) or not shape_node.has_meta("building_record"):
		return false
	var rec = shape_node.get_meta("building_record")
	if rec.get("chunk") == null or (rec["chunk"] as Node).get_parent() != chunk_root:
		return false
	_damage_building(rec, amount, point)
	_notify_building_damage(rec, amount, point)
	return true


func damage_buildings_blast(at: Vector3, radius: float, amount: float, notify: bool = true) -> void:
	if radius <= 0.0 or amount <= 0.0:
		return
	for bucket in _building_chunks:
		var chunk: Node3D = bucket["node"]
		var cx := (float(chunk.get_meta("cx")) + 0.5) * CHUNK_SIZE
		var cz := (float(chunk.get_meta("cz")) + 0.5) * CHUNK_SIZE
		var margin: float = bucket["margin"]
		if absf(at.x - cx) > CHUNK_SIZE * 0.5 + radius + margin or absf(at.z - cz) > CHUNK_SIZE * 0.5 + radius + margin:
			continue
		for rec in bucket["records"]:
			var col: CollisionShape3D = rec["shape"]
			var local: Vector3 = Basis(Vector3.UP, -col.rotation.y) * (chunk.to_local(at) - col.position)
			var half: Vector3 = rec["size"] * 0.5
			var closest := Vector3(clampf(local.x, -half.x, half.x), clampf(local.y, -half.y, half.y), clampf(local.z, -half.z, half.z))
			var distance := local.distance_to(closest)
			if distance <= radius:
				var dmg := amount * (1.0 - 0.75 * distance / radius)
				_damage_building(rec, dmg, at)
				if notify:
					_notify_building_damage(rec, dmg, at)


## Build a stable id for a building record so multiplayer peers can agree on
## which building was hit. The record dict itself is not a stable key across
## peers; the chunk name + shape index inside the chunk body is.
func building_id(rec: Dictionary) -> int:
	var chunk: Node3D = rec["chunk"]
	var col: CollisionShape3D = rec["shape"]
	var body := col.get_parent() as StaticBody3D
	var shape_index := -1
	if body:
		for oi in body.get_shape_owners():
			if body.shape_owner_get_owner(oi) == col:
				shape_index = body.shape_find_owner(oi)
				break
	var chunk_key := String(chunk.name).hash()
	return (chunk_key & 0xffff) * 65536 + (shape_index & 0xffff)


func _notify_building_damage(rec: Dictionary, amount: float, at: Vector3) -> void:
	# Resolve through the scene tree to avoid a hard dependency cycle.
	if _mp_manager == null and is_inside_tree():
		for n in get_tree().get_nodes_in_group("multiplayer_manager"):
			_mp_manager = n
			break
	if _mp_manager and _mp_manager.get("is_active") and _mp_manager.get("is_host"):
		_mp_manager.broadcast_building_damage(building_id(rec), amount, at)


## Apply a remotely-reported building hit. Returns true if any damage state changed.
func apply_remote_building_damage(id: int, amount: float, at: Vector3) -> bool:
	for bucket in _building_chunks:
		for rec in bucket["records"]:
			if building_id(rec) == id:
				var before: int = int(rec["damage"]["removed"]) if rec.has("damage") else -1
				_damage_building(rec, amount, at)
				var after: int = int(rec["damage"]["removed"]) if rec.has("damage") else -1
				return after != before
	return false


func get_building_damage_state() -> Dictionary:
	# id -> removed mask, for initial sync to late joiners.
	var state := {}
	for bucket in _building_chunks:
		for rec in bucket["records"]:
			if rec.has("damage"):
				state[building_id(rec)] = int(rec["damage"]["mask"])
	return state


func apply_building_damage_state(state: Dictionary) -> void:
	for id in state.keys():
		var id_i := int(id)
		for bucket in _building_chunks:
			for rec in bucket["records"]:
				if building_id(rec) == id_i:
					_apply_mask(rec, int(state[id]))


func _apply_mask(rec: Dictionary, mask: int) -> void:
	if not rec.has("damage") and not _start_building_damage(rec):
		return
	var st: Dictionary = rec["damage"]
	st["mask"] = mask
	st["removed"] = 0
	for i in range(SECTION_COUNT):
		if (mask & (1 << i)) != 0:
			st["removed"] = int(st["removed"]) + 1
	var mm: MultiMesh = st["mesh"]
	for i in range(SECTION_COUNT):
		var trans := _section_transform(rec, i)
		if (mask & (1 << i)) != 0:
			trans.basis = Basis.from_scale(Vector3.ZERO)
		mm.set_instance_transform(i, trans)
	var size: Vector3 = rec["size"]
	var col: CollisionShape3D = rec["shape"]
	var rot := Basis(Vector3.UP, col.rotation.y)
	for i in range(ROOF_SECTION_COUNT):
		var trans := _section_transform(rec, i + 8)
		trans.origin.y = float(rec["base"]) + size.y + 0.12
		trans.basis = Basis(rot.x * size.x * 0.5, rot.y * 0.3, rot.z * size.z * 0.5)
		if (mask & (1 << (i + 8))) != 0:
			trans.basis = Basis.from_scale(Vector3.ZERO)
		mm.set_instance_transform(SECTION_COUNT + i, trans)
	var facade: MultiMesh = rec["facade"]
	facade.set_instance_transform(rec["instance"], Transform3D(Basis.from_scale(Vector3.ZERO), col.position))
	var roof: MultiMesh = rec["roof"]
	roof.set_instance_transform(rec["roof_index"], Transform3D(Basis.from_scale(Vector3.ZERO), col.position))
	if not st["pending"]:
		st["pending"] = true
		call_deferred("_sync_building_collision", rec)


func _section_transform(rec: Dictionary, index: int) -> Transform3D:
	var col: CollisionShape3D = rec["shape"]
	var size: Vector3 = rec["size"]
	var cell := Vector3(size.x / 2.0, size.y / 3.0, size.z / 2.0)
	var x := index % 2
	var z := (index / 2) % 2
	var y := index / 4
	var offset := Vector3((float(x) - 0.5) * cell.x, (float(y) - 1.0) * cell.y, (float(z) - 0.5) * cell.z)
	var rot := Basis(Vector3.UP, col.rotation.y)
	return Transform3D(Basis(rot.x * cell.x, rot.y * cell.y, rot.z * cell.z), col.position + rot * offset)


func _start_building_damage(rec: Dictionary) -> bool:
	if _damaged_buildings >= MAX_DAMAGED_BUILDINGS:
		return false
	_damaged_buildings += 1
	var points := PackedFloat32Array()
	points.resize(SECTION_COUNT)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = _section_mesh
	mm.instance_count = SECTION_COUNT + ROOF_SECTION_COUNT
	var instance := MultiMeshInstance3D.new()
	instance.name = "DamagedSections"
	instance.multimesh = mm
	instance.material_override = _section_material
	(rec["chunk"] as Node3D).add_child(instance)
	var rubble := MeshInstance3D.new()
	rubble.name = "BuildingRubble"
	rubble.mesh = _section_mesh
	rubble.material_override = _section_material
	var col: CollisionShape3D = rec["shape"]
	var size: Vector3 = rec["size"]
	rubble.transform = Transform3D(Basis(Vector3.UP, col.rotation.y).scaled(Vector3(size.x * 0.55, 0.35, size.z * 0.55)), Vector3(col.position.x, float(rec["base"]) + 0.18, col.position.z))
	(rec["chunk"] as Node3D).add_child(rubble)
	rec["damage"] = {"points": points, "mask": 0, "removed": 0, "mesh": mm, "shapes": [], "pending": false}
	var facade: MultiMesh = rec["facade"]
	facade.set_instance_transform(rec["instance"], Transform3D(Basis.from_scale(Vector3.ZERO), col.position))
	var roof: MultiMesh = rec["roof"]
	roof.set_instance_transform(rec["roof_index"], Transform3D(Basis.from_scale(Vector3.ZERO), col.position))
	return true


func _damage_building(rec: Dictionary, amount: float, at: Vector3) -> void:
	if amount <= 0.0:
		return
	if not rec.has("damage") and not _start_building_damage(rec):
		return
	var state: Dictionary = rec["damage"]
	if int(state["removed"]) >= MAX_REMOVED_SECTIONS:
		return
	var chunk: Node3D = rec["chunk"]
	var local_hit := chunk.to_local(at)
	var order: Array = []
	for i in range(SECTION_COUNT):
		if (int(state["mask"]) & (1 << i)) == 0:
			order.append({"index": i, "dist": _section_transform(rec, i).origin.distance_squared_to(local_hit)})
	order.sort_custom(func(a, b): return a["dist"] < b["dist"])
	var points: PackedFloat32Array = state["points"]
	var remaining := amount
	var changed := false
	for candidate in order:
		if remaining <= 0.0 or int(state["removed"]) >= MAX_REMOVED_SECTIONS:
			break
		var i: int = candidate["index"]
		var applied := minf(remaining, SECTION_DAMAGE - points[i])
		points[i] += applied
		remaining -= applied
		if points[i] >= SECTION_DAMAGE:
			state["mask"] = int(state["mask"]) | (1 << i)
			state["removed"] = int(state["removed"]) + 1
			changed = true
	state["points"] = points
	var mm: MultiMesh = state["mesh"]
	for i in range(SECTION_COUNT):
		var trans := _section_transform(rec, i)
		if (int(state["mask"]) & (1 << i)) != 0:
			trans.basis = Basis.from_scale(Vector3.ZERO)
		mm.set_instance_transform(i, trans)
	# Four roof caps share the section batch; only a removed top cell loses its cap.
	var size: Vector3 = rec["size"]
	var col: CollisionShape3D = rec["shape"]
	var rot := Basis(Vector3.UP, col.rotation.y)
	for i in range(ROOF_SECTION_COUNT):
		var trans := _section_transform(rec, i + 8)
		trans.origin.y = float(rec["base"]) + size.y + 0.12
		trans.basis = Basis(rot.x * size.x * 0.5, rot.y * 0.3, rot.z * size.z * 0.5)
		if (int(state["mask"]) & (1 << (i + 8))) != 0:
			trans.basis = Basis.from_scale(Vector3.ZERO)
		mm.set_instance_transform(SECTION_COUNT + i, trans)
	if not state["pending"]:
		state["pending"] = true
		call_deferred("_sync_building_collision", rec)
	if changed:
		_debris_pool.burst(at, Vector3(0.8, 0.5, 0.6), 4, false, chunk)


func _sync_building_collision(rec: Dictionary) -> void:
	var col: CollisionShape3D = rec["shape"]
	if not is_instance_valid(col):
		return
	var state: Dictionary = rec["damage"]
	state["pending"] = false
	col.disabled = true
	var shapes: Array = state["shapes"]
	if shapes.is_empty():
		var size: Vector3 = rec["size"]
		var cell_shape := BoxShape3D.new()
		cell_shape.size = Vector3(size.x / 2.0, size.y / 3.0, size.z / 2.0)
		for i in range(SECTION_COUNT):
			var section := CollisionShape3D.new()
			section.shape = cell_shape
			var trans := _section_transform(rec, i)
			section.position = trans.origin
			section.rotation.y = col.rotation.y
			section.set_meta("building_record", rec)
			col.get_parent().add_child(section)
			shapes.append(section)
	for i in range(SECTION_COUNT):
		(shapes[i] as CollisionShape3D).disabled = (int(state["mask"]) & (1 << i)) != 0


func _build_ground_surfaces() -> void:
	var surf := Node3D.new()
	surf.name = "Surfaces"
	add_child(surf)

	_build_roads(surf)
	_build_bridges(surf)
	_build_crosswalks(surf)
	_build_rails(surf)
	_build_water(surf)

	# Parks draped onto real terrain elevation.
	var pst := SurfaceTool.new()
	pst.begin(Mesh.PRIMITIVE_TRIANGLES)
	var park_verts := 0
	var park_col := Color(0.24, 0.36, 0.22)
	for g in data.get("greens", []):
		var poly: Array = g.get("p", [])
		if poly.size() < 3:
			continue
		if g.get("osm", "") == "way/132573664":
			var ring := PackedVector2Array()
			for p in poly: ring.append(Vector2(float(p[0]), float(p[1])))
			if ring.size() > 2 and ring[0] == ring[ring.size() - 1]: ring.remove_at(ring.size() - 1)
			var triangles := Geometry2D.triangulate_polygon(ring)
			for i in range(0, triangles.size(), 3):
				park_verts += _add_draped_park_tri(pst, ring[triangles[i]], ring[triangles[i + 1]], ring[triangles[i + 2]], park_col)
			continue
		var center := Vector2.ZERO
		var pts2d: Array = []
		for p in poly:
			var v := Vector2(float(p[0]), float(p[1]))
			pts2d.append(v)
			center += v
		center /= float(poly.size())
		var cy := get_terrain_height(center.x, center.y) + 0.05
		for i in range(pts2d.size()):
			var va: Vector2 = pts2d[i]
			var vb: Vector2 = pts2d[(i + 1) % pts2d.size()]
			var ya := get_terrain_height(va.x, va.y) + 0.05
			var yb := get_terrain_height(vb.x, vb.y) + 0.05
			_add_tri(pst, Vector3(center.x, cy, center.y), Vector3(vb.x, yb, vb.y), Vector3(va.x, ya, va.y), park_col)
			park_verts += 3

	if park_verts > 0:
		pst.generate_normals()
		var park_mesh := pst.commit()
		if park_mesh and park_mesh.get_surface_count() > 0:
			var pmi := MeshInstance3D.new()
			pmi.name = "Parks"
			pmi.mesh = park_mesh
			var pmat := _material("park", Color(0.24, 0.36, 0.22), 0.97)
			pmat.cull_mode = BaseMaterial3D.CULL_DISABLED
			pmi.material_override = pmat
			surf.add_child(pmi)


# Subdivide the park footprint so it follows the actual terrain triangles rather
# than spanning an entire uneven city block as one triangle.
func _add_draped_park_tri(st: SurfaceTool, a: Vector2, b: Vector2, c: Vector2, color: Color) -> int:
	if maxf(a.distance_to(b), maxf(b.distance_to(c), c.distance_to(a))) > 10.0:
		var ab := (a + b) * 0.5
		var bc := (b + c) * 0.5
		var ca := (c + a) * 0.5
		return _add_draped_park_tri(st, a, ab, ca, color) + _add_draped_park_tri(st, ab, b, bc, color) + _add_draped_park_tri(st, ca, bc, c, color) + _add_draped_park_tri(st, ab, bc, ca, color)
	var va := Vector3(a.x, _terrain_mesh_height(a.x, a.y) + 0.12, a.y)
	var vb := Vector3(b.x, _terrain_mesh_height(b.x, b.y) + 0.12, b.y)
	var vc := Vector3(c.x, _terrain_mesh_height(c.x, c.y) + 0.12, c.y)
	_add_tri(st, va, vb, vc, color)
	return 3


# One surface per road class, with 64px repeating procedural markings. No
# per-dash geometry: the same subdivision count as the original road mesh.
func _road_class(kind: String) -> String:
	match kind:
		"motorway": return "motorway"
		"primary", "secondary": return "arterial"
		"tertiary", "residential", "unclassified": return "street"
		"pedestrian": return "pedestrian"
		_: return "service"


func _road_texture(kind: String) -> ImageTexture:
	var image := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	var base := Color(0.19, 0.20, 0.21)
	match kind:
		"motorway": base = Color(0.25, 0.26, 0.27)
		"arterial": base = Color(0.20, 0.21, 0.22)
		"street": base = Color(0.23, 0.23, 0.23)
		"service": base = Color(0.24, 0.23, 0.22)
		"pedestrian": base = Color(0.39, 0.38, 0.35)
	for y in range(64):
		for x in range(64):
			var grain := float((x * 13 + y * 17 + x * y * 3) % 9 - 4) * 0.002
			var c := Color(base.r + grain, base.g + grain, base.b + grain)
			if kind == "street" or kind == "arterial":
				if x < 5 or x > 58: c = Color(0.43, 0.42, 0.39) # curb/sidewalk hint
				elif x == 5 or x == 58: c = Color(0.54, 0.52, 0.47)
				elif (x == 31 or x == 33) and (kind == "arterial" or y < 28): c = Color(0.72, 0.60, 0.30)
			elif kind == "motorway":
				if x < 4 or x > 59: c = Color(0.33, 0.33, 0.32) # shoulder
				elif x == 5 or x == 58: c = Color(0.72, 0.71, 0.66)
				elif (x == 21 or x == 42) and y < 28: c = Color(0.70, 0.70, 0.66)
			image.set_pixel(x, y, c)
	image.generate_mipmaps()
	return ImageTexture.create_from_image(image)


func _road_material(kind: String) -> StandardMaterial3D:
	var mat := _material("road_" + kind, Color.WHITE, 0.95)
	if mat.albedo_texture == null:
		mat.albedo_texture = _road_texture(kind)
		mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		mat.texture_repeat = true
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


func _strip_tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, ua: Vector2, ub: Vector2, uc: Vector2) -> void:
	st.set_uv(ua); st.add_vertex(a)
	st.set_uv(ub); st.add_vertex(b)
	st.set_uv(uc); st.add_vertex(c)


func _clip_to_terrain(a: Vector2, b: Vector2) -> Array:
	var d := b - a
	var ps := [-d.x, d.x, -d.y, d.y]
	var qs := [a.x - terrain_min.x, terrain_max.x - a.x, a.y - terrain_min.y, terrain_max.y - a.y]
	var lo := 0.0; var hi := 1.0
	for i in range(4):
		var p: float = ps[i]; var q: float = qs[i]
		if absf(p) < 0.00001:
			if q < 0.0: return []
		else:
			var t := q / p
			if p < 0.0: lo = maxf(lo, t)
			else: hi = minf(hi, t)
			if lo > hi: return []
	return [a + d * lo, a + d * hi]


func _append_strip(st: SurfaceTool, pts: Array, width: float, lift: float, clip: bool = false) -> int:
	var vertices := 0
	var distance := 0.0
	for i in range(pts.size() - 1):
		var a := Vector2(float(pts[i][0]), float(pts[i][1]))
		var b := Vector2(float(pts[i + 1][0]), float(pts[i + 1][1]))
		if clip:
			var clipped := _clip_to_terrain(a, b)
			if clipped.is_empty(): continue
			a = clipped[0]; b = clipped[1]
		var length := a.distance_to(b)
		if length < 0.05: continue
		var direction := (b - a) / length
		var side := Vector2(-direction.y, direction.x) * width * 0.5
		var steps := maxi(1, int(ceil(length / 14.0)))
		for s in range(steps):
			var t0 := float(s) / float(steps)
			var t1 := float(s + 1) / float(steps)
			var p := a.lerp(b, t0)
			var q := a.lerp(b, t1)
			var l0 := p - side; var r0 := p + side
			var l1 := q - side; var r1 := q + side
			var v0 := Vector3(l0.x, _terrain_mesh_height(l0.x, l0.y) + lift, l0.y)
			var v1 := Vector3(r0.x, _terrain_mesh_height(r0.x, r0.y) + lift, r0.y)
			var v2 := Vector3(l1.x, _terrain_mesh_height(l1.x, l1.y) + lift, l1.y)
			var v3 := Vector3(r1.x, _terrain_mesh_height(r1.x, r1.y) + lift, r1.y)
			var u0 := (distance + length * t0) / 12.0
			var u1 := (distance + length * t1) / 12.0
			_strip_tri(st, v0, v1, v2, Vector2(0, u0), Vector2(1, u0), Vector2(0, u1))
			_strip_tri(st, v1, v3, v2, Vector2(1, u0), Vector2(1, u1), Vector2(0, u1))
			vertices += 6
		distance += length
	return vertices


func _all_roads() -> Array:
	return data.get("roads", []) + data.get("station_roads", [])


func _build_roads(parent: Node3D) -> void:
	var kinds := ["motorway", "arterial", "street", "service", "pedestrian"]
	var tools: Dictionary = {}; var counts: Dictionary = {}
	for kind in kinds:
		var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
		tools[kind] = st; counts[kind] = 0
	for road in _all_roads():
		if road.get("bridge", false):
			continue
		var kind := _road_class(str(road.get("k", "service")))
		var lift: float = {"motorway": 0.14, "arterial": 0.12, "street": 0.10, "service": 0.08, "pedestrian": 0.07}[kind]
		counts[kind] += _append_strip(tools[kind], road.get("p", []), maxf(2.0, float(road.get("w", 7.0))), lift, road.has("osm"))
	var mesh := ArrayMesh.new()
	for kind in kinds:
		if counts[kind] == 0: continue
		var st: SurfaceTool = tools[kind]
		st.generate_normals()
		st.set_material(_road_material(kind))
		st.commit(mesh)
	var instance := MeshInstance3D.new()
	instance.name = "Roads"; instance.mesh = mesh
	parent.add_child(instance)


# OSM bridge=yes segments are rendered above the heightfield rather than being
# draped through the obstacle they cross. The clearance and approach grades are
# playable approximations; OSM supplies the bridge alignment, not its surveyed
# elevation. Each deck has a matching static collision mesh for infantry/vehicles.
func _build_bridges(parent: Node3D) -> void:
	var root := Node3D.new()
	root.name = "Bridges"
	parent.add_child(root)
	var bridge_index := 0
	for road in _all_roads():
		if not road.get("bridge", false):
			continue
		var points: Array = road.get("p", [])
		if points.size() < 2:
			continue
		var kind := _road_class(str(road.get("k", "service")))
		var clearance := _bridge_clearance(kind)
		var ramp_length := clearance * 10.0
		var first := Vector2(float(points[0][0]), float(points[0][1]))
		var second := Vector2(float(points[1][0]), float(points[1][1]))
		var penultimate := Vector2(float(points[points.size() - 2][0]), float(points[points.size() - 2][1]))
		var last := Vector2(float(points[points.size() - 1][0]), float(points[points.size() - 1][1]))
		var start_dir := (second - first).normalized()
		var end_dir := (last - penultimate).normalized()
		var start_ramp := first - start_dir * ramp_length
		var end_ramp := last + end_dir * ramp_length
		start_ramp.x = clampf(start_ramp.x, terrain_min.x, terrain_max.x)
		start_ramp.y = clampf(start_ramp.y, terrain_min.y, terrain_max.y)
		end_ramp.x = clampf(end_ramp.x, terrain_min.x, terrain_max.x)
		end_ramp.y = clampf(end_ramp.y, terrain_min.y, terrain_max.y)
		var sections: Array = [{"p": start_ramp, "lift": 0.0}]
		for point in points:
			sections.append({"p": Vector2(float(point[0]), float(point[1])), "lift": clearance})
		sections.append({"p": end_ramp, "lift": 0.0})
		var width := maxf(2.0, float(road.get("w", 7.0)))
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var distance := 0.0
		var collision_sections: Array = []
		for i in range(sections.size() - 1):
			var a: Vector2 = sections[i]["p"]
			var b: Vector2 = sections[i + 1]["p"]
			var length := a.distance_to(b)
			if length < 0.05:
				continue
			var direction := (b - a) / length
			var side := Vector2(-direction.y, direction.x) * width * 0.5
			var lift_a := float(sections[i]["lift"])
			var lift_b := float(sections[i + 1]["lift"])
			var steps := maxi(1, int(ceil(length / 10.0)))
			for step in range(steps):
				var t0 := float(step) / float(steps)
				var t1 := float(step + 1) / float(steps)
				var p := a.lerp(b, t0)
				var q := a.lerp(b, t1)
				var l0 := p - side; var r0 := p + side
				var l1 := q - side; var r1 := q + side
				var lift0 := lerpf(lift_a, lift_b, t0)
				var lift1 := lerpf(lift_a, lift_b, t1)
				var v0 := Vector3(l0.x, _terrain_mesh_height(l0.x, l0.y) + lift0 + 0.12, l0.y)
				var v1 := Vector3(r0.x, _terrain_mesh_height(r0.x, r0.y) + lift0 + 0.12, r0.y)
				var v2 := Vector3(l1.x, _terrain_mesh_height(l1.x, l1.y) + lift1 + 0.12, l1.y)
				var v3 := Vector3(r1.x, _terrain_mesh_height(r1.x, r1.y) + lift1 + 0.12, r1.y)
				var center0 := Vector3(p.x, _terrain_mesh_height(p.x, p.y) + lift0 + 0.12, p.y)
				var center1 := Vector3(q.x, _terrain_mesh_height(q.x, q.y) + lift1 + 0.12, q.y)
				var forward := (center1 - center0).normalized()
				var across := Vector3.UP.cross(forward).normalized()
				if across.length_squared() < 0.001:
					across = Vector3.RIGHT
				var normal := forward.cross(across).normalized()
				var collider_transform := Transform3D(Basis(across, normal, forward), (center0 + center1) * 0.5 - normal * 0.15)
				collision_sections.append({"size": Vector3(width, 0.30, center0.distance_to(center1) + 0.15), "transform": collider_transform})
				var u0 := (distance + length * t0) / 12.0
				var u1 := (distance + length * t1) / 12.0
				_strip_tri(st, v0, v1, v2, Vector2(0, u0), Vector2(1, u0), Vector2(0, u1))
				_strip_tri(st, v1, v3, v2, Vector2(1, u0), Vector2(1, u1), Vector2(0, u1))
			distance += length
		st.generate_normals()
		st.set_material(_road_material(kind))
		var mesh := st.commit()
		if mesh == null or mesh.get_surface_count() == 0:
			continue
		var bridge := Node3D.new()
		bridge.name = "Bridge_%d" % bridge_index
		bridge.set_meta("osm", str(road.get("osm", "")))
		bridge.set_meta("clearance", clearance)
		var deck := MeshInstance3D.new()
		deck.name = "Deck"
		deck.mesh = mesh
		bridge.add_child(deck)
		var body := StaticBody3D.new()
		body.name = "DeckBody"
		body.collision_layer = 1
		body.collision_mask = 1
		for section_index in range(collision_sections.size()):
			var collider := CollisionShape3D.new()
			collider.name = "DeckShape_%03d" % section_index
			var box := BoxShape3D.new()
			box.size = collision_sections[section_index]["size"]
			collider.shape = box
			collider.transform = collision_sections[section_index]["transform"]
			body.add_child(collider)
		bridge.add_child(body)
		root.add_child(bridge)
		bridge_index += 1
	if bridge_index == 0:
		root.queue_free()


func _bridge_clearance(kind: String) -> float:
	match kind:
		"motorway", "arterial": return 4.8
		"street": return 4.2
		"pedestrian": return 2.4
		_: return 3.6


# Zebra markings are schematic, not mapped crosswalk inventories. Only shared
# vertices of two named surface streets qualify; bridge-tagged roads are skipped.
func _build_crosswalks(parent: Node3D) -> void:
	var junctions: Dictionary = {}
	for road in _all_roads():
		var kind := _road_class(str(road.get("k", "service")))
		var name := str(road.get("n", ""))
		if name.is_empty() or road.get("bridge", false) or (kind != "street" and kind != "arterial"):
			continue
		var pts: Array = road.get("p", [])
		for i in range(pts.size() - 1):
			var a := Vector2(float(pts[i][0]), float(pts[i][1]))
			var b := Vector2(float(pts[i + 1][0]), float(pts[i + 1][1]))
			if a.distance_to(b) < 1.0: continue
			for endpoint in [[a, b], [b, a]]:
				var pos: Vector2 = endpoint[0]
				if pos.x < terrain_min.x or pos.x > terrain_max.x or pos.y < terrain_min.y or pos.y > terrain_max.y: continue
				var key := Vector2i(roundi(pos.x), roundi(pos.y))
				if not junctions.has(key): junctions[key] = []
				junctions[key].append({"name": name, "dir": (endpoint[1] - pos).normalized(), "width": float(road.get("w", 7.0))})
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var count := 0
	for key in junctions:
		var arms: Array = junctions[key]
		var emitted: Array = []
		for arm in arms:
			var other_width := 0.0
			for other in arms:
				if arm.name != other.name and absf(arm.dir.dot(other.dir)) < 0.7:
					other_width = maxf(other_width, other.width)
			if other_width == 0.0: continue
			var repeated := false
			for old in emitted:
				if arm.dir.dot(old) > 0.94: repeated = true; break
			if repeated: continue
			emitted.append(arm.dir)
			var direction: Vector2 = arm.dir
			var side := Vector2(-direction.y, direction.x)
			var center := Vector2(key) + direction * (other_width * 0.5 + 2.0)
			var stripes := maxi(2, int((float(arm.width) - 2.0) / 1.5))
			for i in range(stripes):
				var offset := (float(i) - float(stripes - 1) * 0.5) * 1.5
				var c := center + side * offset
				var corners := [c - direction * 1.1 - side * 0.35, c - direction * 1.1 + side * 0.35, c + direction * 1.1 - side * 0.35, c + direction * 1.1 + side * 0.35]
				var verts: Array = []
				for pt in corners:
					verts.append(Vector3(pt.x, _terrain_mesh_height(pt.x, pt.y) + 0.32, pt.y))
				_strip_tri(st, verts[0], verts[1], verts[2], Vector2.ZERO, Vector2.ZERO, Vector2.ZERO)
				_strip_tri(st, verts[1], verts[3], verts[2], Vector2.ZERO, Vector2.ZERO, Vector2.ZERO)
				count += 6
	if count == 0: return
	st.generate_normals()
	var mat := _material("crosswalk", Color(0.84, 0.83, 0.76), 0.95)
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	st.set_material(mat)
	var mi := MeshInstance3D.new(); mi.name = "Crosswalks"; mi.mesh = st.commit()
	parent.add_child(mi)


func _build_rails(parent: Node3D) -> void:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var count := 0
	for line in data.get("rails", []):
		count += _append_strip(st, line, 3.2, 0.16, true)
	if count == 0: return
	st.generate_normals()
	var image := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	for y in range(64):
		for x in range(64):
			var c := Color(0.30, 0.29, 0.27)
			if y % 8 < 2: c = Color(0.21, 0.17, 0.13)
			if x == 19 or x == 44: c = Color(0.57, 0.56, 0.53)
			image.set_pixel(x, y, c)
	image.generate_mipmaps()
	var mat := _material("rail", Color.WHITE)
	mat.albedo_texture = ImageTexture.create_from_image(image)
	mat.texture_repeat = true
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	st.set_material(mat)
	var mi := MeshInstance3D.new(); mi.name = "Rails"; mi.mesh = st.commit()
	parent.add_child(mi)


func _build_water(parent: Node3D) -> void:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var count := 0
	var polygons: Array = []
	polygons.append_array(data.get("waters", []))
	for water in data.get("named_waters", []):
		polygons.append(water.get("p", []))
	polygons.append_array(data.get("rivers", []))
	for polygon in polygons:
		var points := PackedVector2Array()
		for p in polygon: points.append(Vector2(float(p[0]), float(p[1])))
		if points.size() > 2 and points[0] == points[points.size() - 1]: points.remove_at(points.size() - 1)
		var triangles := Geometry2D.triangulate_polygon(points)
		for i in range(0, triangles.size(), 3):
			var verts: Array = []
			for j in range(3):
				var p: Vector2 = points[triangles[i + j]]
				verts.append(Vector3(p.x, _terrain_mesh_height(p.x, p.y) + 0.25, p.y))
			_add_tri(st, verts[0], verts[1], verts[2], Color.WHITE)
			count += 3
	if count == 0: return
	st.generate_normals()
	var mat := _material("water", Color(0.20, 0.34, 0.39), 0.36)
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	st.set_material(mat)
	var mi := MeshInstance3D.new(); mi.name = "Water"; mi.mesh = st.commit()
	parent.add_child(mi)


func _build_map_signs() -> void:
	# Shared OSM vertices identify real crossings, not inferred street positions.
	var major := ["Main Street", "Grand Boulevard", "Walnut Street", "Baltimore Avenue", "Truman Road", "East Truman Road", "Independence Avenue", "East 12th Street", "West 12th Street", "East 18th Street", "West 18th Street", "Broadway Boulevard", "Southwest Boulevard", "The Paseo", "Troost Avenue", "East Pershing Road", "West Pershing Road", "East 22nd Street", "22nd Street", "Oak Street"]
	var intersections: Dictionary = {}
	for road in _all_roads():
		var name := str(road.get("n", ""))
		if not major.has(name): continue
		for p in road.get("p", []):
			var key := Vector2i(roundi(float(p[0])), roundi(float(p[1])))
			if not intersections.has(key): intersections[key] = []
			if not intersections[key].has(name): intersections[key].append(name)
	var used: Array = []
	var north_signs := 0
	var south_signs := 0
	for key in intersections:
		var names: Array = intersections[key]
		if names.size() < 2: continue
		# East/West continuations of one street are not an intersection.
		var distinct: Array = []
		var normalized: Array = []
		for name in names:
			var canonical: String = str(name).trim_prefix("East ").trim_prefix("West ")
			if not normalized.has(canonical):
				normalized.append(canonical); distinct.append(name)
		if distinct.size() < 2: continue
		var nearby := false
		for old in used:
			if Vector2(key).distance_to(Vector2(old)) < 45.0: nearby = true; break
		if nearby: continue
		if key.y >= 640:
			if south_signs >= 12: continue
			south_signs += 1
		else:
			if north_signs >= 24: continue
			north_signs += 1
		used.append(key)
		_add_map_label(str(distinct[0]).to_upper() + " / " + str(distinct[1]).to_upper(), float(key.x) + 5.0, float(key.y) + 5.0, 4.2, 180.0)
	_build_sign_posts(used)
	var park: Dictionary = landmarks.get("Washington Square Park", data.get("meta", {}).get("anchors", {}).get("Washington Square Park", {}))
	if not park.is_empty():
		_add_map_label("WASHINGTON SQUARE PARK", float(park["x"]), float(park["z"]), 8.0, 260.0)
	for place in data.get("meta", {}).get("map_places", []):
		_add_map_label(str(place["name"]).to_upper(), float(place["x"]), float(place["z"]), 8.0, 260.0)
	# The named OSM building records have measured positions; do not fabricate
	# additional hotel or district coordinates when no source record exists.
	var names := ["Hilton President Kansas City", "Marriott-Kansas City Downtown", "Hotel Phillips", "Kansas City Public Library Central", "Loews Kansas City Hotel", "Crossroads Hotel"]
	for b in buildings:
		if names.has(str(b.get("n", ""))):
			_add_map_label(str(b["n"]).to_upper(), float(b["x"]), float(b["z"]), 8.0, 240.0)


func _build_sign_posts(points: Array) -> void:
	# One instanced post mesh per populated chunk; labels are distance-limited.
	var groups: Dictionary = {}
	for key in points:
		var x: float = float(key.x) + 5.0
		var z: float = float(key.y) + 5.0
		var chunk := _chunk_for(x, z)
		if not groups.has(chunk): groups[chunk] = []
		groups[chunk].append(Vector3(x, get_terrain_height(x, z) + 1.8, z))
	var box := BoxMesh.new(); box.size = Vector3(0.12, 3.6, 0.12)
	for chunk in groups:
		var points_in_chunk: Array = groups[chunk]
		var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = box; mm.instance_count = points_in_chunk.size()
		for i in range(points_in_chunk.size()):
			mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, points_in_chunk[i]))
		var posts := MultiMeshInstance3D.new(); posts.name = "StreetSignPosts"
		posts.multimesh = mm; posts.material_override = _material("street_sign_post", Color(0.24, 0.27, 0.25))
		chunk.add_child(posts)


func _add_map_label(text: String, x: float, z: float, height: float, distance: float) -> void:
	var label := Label3D.new()
	label.name = "MapSign"
	label.text = text.replace(" / ", "\n")
	label.font_size = 48
	label.pixel_size = 0.045
	label.outline_size = 7
	label.modulate = Color(1.0, 1.0, 0.95)
	label.outline_modulate = Color(0.015, 0.035, 0.025)
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.visibility_range_end = distance
	label.visibility_range_end_margin = 20.0
	label.position = Vector3(x, get_terrain_height(x, z) + height, z)
	_chunk_for(x, z).add_child(label)


func _build_trees_and_lamps() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261129
	var trunk_xf: Array = []
	var crown_xf: Array = []

	for g in data.get("greens", []):
		var poly: Array = g.get("p", [])
		if poly.is_empty():
			continue
		var min_x := 1e9
		var max_x := -1e9
		var min_z := 1e9
		var max_z := -1e9
		for p in poly:
			min_x = minf(min_x, float(p[0]))
			max_x = maxf(max_x, float(p[0]))
			min_z = minf(min_z, float(p[1]))
			max_z = maxf(max_z, float(p[1]))
		var cnt := clampi(int(round((max_x - min_x) * (max_z - min_z) / 360.0)), 2, 30)
		for _i in range(cnt):
			var tx := rng.randf_range(min_x, max_x)
			var tz := rng.randf_range(min_z, max_z)
			if tx < terrain_min.x or tx > terrain_max.x or tz < terrain_min.y or tz > terrain_max.y:
				continue
			if g.get("osm", "") == "way/132573664":
				var ring := PackedVector2Array()
				for p in poly: ring.append(Vector2(float(p[0]), float(p[1])))
				if not Geometry2D.is_point_in_polygon(Vector2(tx, tz), ring): continue
			var sc := rng.randf_range(0.8, 1.25)
			var y := get_terrain_height(tx, tz)
			var th := 2.2 * sc
			trunk_xf.append(Transform3D(Basis().scaled(Vector3(sc, th, sc)), Vector3(tx, y + th * 0.5, tz)))
			crown_xf.append(Transform3D(Basis().scaled(Vector3(1.5 * sc, 2.4 * sc, 1.5 * sc)), Vector3(tx, y + th + 1.0 * sc, tz)))

	if not trunk_xf.is_empty():
		var t_mm := MultiMesh.new()
		t_mm.transform_format = MultiMesh.TRANSFORM_3D
		var tc := CylinderMesh.new()
		tc.top_radius = 0.16
		tc.bottom_radius = 0.22
		tc.height = 1.0
		tc.radial_segments = 5
		t_mm.mesh = tc
		t_mm.instance_count = trunk_xf.size()
		for i in range(trunk_xf.size()):
			t_mm.set_instance_transform(i, trunk_xf[i])
		var t_mi := MultiMeshInstance3D.new()
		t_mi.name = "TreeTrunks"
		t_mi.multimesh = t_mm
		t_mi.material_override = _material("trunk", Color(0.28, 0.21, 0.14), 0.95)
		add_child(t_mi)

		var c_mm := MultiMesh.new()
		c_mm.transform_format = MultiMesh.TRANSFORM_3D
		var cc := CylinderMesh.new()
		cc.top_radius = 0.0
		cc.bottom_radius = 1.0
		cc.height = 1.0
		cc.radial_segments = 6
		c_mm.mesh = cc
		c_mm.instance_count = crown_xf.size()
		for i in range(crown_xf.size()):
			c_mm.set_instance_transform(i, crown_xf[i])
		var c_mi := MultiMeshInstance3D.new()
		c_mi.name = "TreeCrowns"
		c_mi.multimesh = c_mm
		c_mi.material_override = _material("leaf", Color(0.16, 0.28, 0.15), 0.92)
		add_child(c_mi)


func _populate_spots() -> void:
	ped_spots.clear()
	traffic_spots.clear()
	parked_spots.clear()
	vehicle_spots.clear()
	var rng := RandomNumberGenerator.new()
	rng.seed = 9001
	var car_cols := [0xb23a2f, 0x2f4a6b, 0xd8d2c4, 0x30302f, 0x6b6f74, 0x8a6a35, 0x3f5a45]
	for road in _all_roads():
		if float(road.get("w", 0.0)) < 2.2:
			continue
		var pts: Array = road.get("p", [])
		for i in range(pts.size() - 1):
			var x1 := float(pts[i][0])
			var z1 := float(pts[i][1])
			var x2 := float(pts[i + 1][0])
			var z2 := float(pts[i + 1][1])
			var seg_len := Vector2(x2 - x1, z2 - z1).length()
			if seg_len < 18.0:
				continue
			var mx := (x1 + x2) * 0.5
			var mz := (z1 + z2) * 0.5
			if ped_spots.size() < 160:
				ped_spots.append({"x": mx + 4.0, "z": mz + 4.0})
			if seg_len >= 50.0 and traffic_spots.size() < 40:
				var hd := atan2(-(x2 - x1), -(z2 - z1))
				traffic_spots.append({"x": mx, "z": mz, "heading": hd, "color": car_cols[traffic_spots.size() % car_cols.size()], "style": "car"})

	# Parked cars + police cars near downtown landmarks.
	var anchor_list := landmarks.values()
	for i in range(mini(anchor_list.size(), 12)):
		var a: Dictionary = anchor_list[i]
		var px := float(a["x"]) + 14.0
		var pz := float(a["z"]) + 16.0
		parked_spots.append({
			"x": px, "z": pz, "heading": rng.randf_range(0.0, TAU),
			"color": car_cols[i % car_cols.size()],
			"style": "police" if i % 4 == 0 else ("humvee" if i % 4 == 2 else "car"),
		})

	var pl: Dictionary = landmarks.get("Power & Light", {"x": 0.0, "z": -380.0})
	var sx := float(pl["x"]) + 8.0
	var sz := float(pl["z"]) + 22.0
	spawn_points["player"] = [{"x": sx, "z": sz}, {"x": sx - 10.0, "z": sz + 10.0}]
	var rm: Dictionary = landmarks.get("River Market", {"x": sx - 80.0, "z": sz - 240.0})
	var ex := float(rm["x"]) + 6.0
	var ez := float(rm["z"]) + 10.0
	spawn_points["enemy"] = [
		{"x": ex, "z": ez},
		{"x": ex - 10.0, "z": ez - 8.0},
		{"x": ex + 10.0, "z": ez - 8.0},
	]
	vehicle_spots.append({"type": "heli", "x": sx + 30.0, "z": sz + 30.0, "heading": 0.6, "color": 0x2b4b7a})


# ------------------------------------------------------------- landmarks ----
func _build_landmarks() -> void:
	var anchors: Dictionary = data.get("meta", {}).get("anchors", {})
	landmarks = anchors
	var root := Node3D.new()
	root.name = "Landmarks"
	add_child(root)
	for lm_name in anchors.keys():
		var a: Dictionary = anchors[lm_name]
		var marker := Marker3D.new()
		marker.name = str(lm_name).replace(" ", "_").replace("&", "and")
		var lx := float(a.get("x", 0.0))
		var lz := float(a.get("z", 0.0))
		marker.position = Vector3(lx, get_terrain_height(lx, lz), lz)
		root.add_child(marker)


# ---------------------------------------------------------- neighborhood ----
func clear_mission_props() -> void:
	for p in mission_props:
		if is_instance_valid(p):
			(p as Node).queue_free()
	mission_props.clear()


func build_neighbourhood(cx: float, cz: float, radius: float = 60.0) -> void:
	clear_mission_props()
	var root := Node3D.new()
	root.name = "Neighbourhood"
	add_child(root)
	mission_props.append(root)

	var col_body := StaticBody3D.new()
	col_body.name = "NeighbourhoodColliders"
	root.add_child(col_body)

	var bricks := [
		_material("nb_b0", WeaponsData.hex(0x8a4b37), 0.92),
		_material("nb_b1", WeaponsData.hex(0x6d4230), 0.94),
		_material("nb_b2", WeaponsData.hex(0x9a7d5c), 0.90),
	]
	var roof_mat := _material("nb_roof", WeaponsData.hex(0x3a3238), 0.88)
	var trim_mat := _material("nb_trim", WeaponsData.hex(0xd8d2c4), 0.85)
	var yard_mat := _material("nb_yard", WeaponsData.hex(0x3f5a37), 0.97)
	var road_mat := _material("nb_road", WeaponsData.hex(0x2f3138), 0.95)
	var win_mat := StandardMaterial3D.new()
	win_mat.albedo_color = WeaponsData.hex(0x1b2733)
	win_mat.emission_enabled = true
	win_mat.emission = WeaponsData.hex(0xffc06a)
	win_mat.emission_energy_multiplier = 0.35

	var street_y := get_terrain_height(cx, cz) + 0.06
	_add_nb_box(root, Vector3(radius * 2.4, 0.12, 11.0), road_mat, Vector3(cx, street_y, cz))

	var lots := [
		Vector2(-38, -26), Vector2(-12, -26), Vector2(14, -26), Vector2(38, -26),
		Vector2(-38, 26), Vector2(-12, 26), Vector2(14, 26), Vector2(38, 26),
	]
	for i in range(lots.size()):
		var lot: Vector2 = lots[i]
		var ox: float = lot.x
		var oz: float = lot.y
		var x: float = cx + ox
		var z: float = cz + oz
		var y := get_terrain_height(x, z)
		var w := 9.0 + float(int(absf(ox)) % 3)
		var d := 8.5
		var h := 4.2 + float(int(absf(oz)) % 2) * 0.7

		_add_nb_box(root, Vector3(w + 7.0, 0.08, d + 8.0), yard_mat, Vector3(x, y + 0.04, z))
		_add_nb_box(root, Vector3(w, h, d), bricks[i % bricks.size()], Vector3(x, y + h * 0.5, z))
		var roof := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.0
		cm.bottom_radius = w * 0.78
		cm.height = 2.4
		cm.radial_segments = 4
		roof.mesh = cm
		roof.material_override = roof_mat
		roof.rotation.y = PI * 0.25
		roof.position = Vector3(x, y + h + 1.2, z)
		root.add_child(roof)

		var porch_z: float = (z - d * 0.5 - 1.2) if oz > 0.0 else (z + d * 0.5 + 1.2)
		_add_nb_box(root, Vector3(4.6, 0.22, 2.4), trim_mat, Vector3(x, y + 0.55, porch_z))
		for px in [-1.9, 1.9]:
			_add_nb_box(root, Vector3(0.18, 2.4, 0.18), trim_mat, Vector3(x + px, y + 1.75, porch_z + (0.9 if oz > 0.0 else -0.9)))
		var front_z: float = z + (-d * 0.5 - 0.08 if oz > 0.0 else d * 0.5 + 0.08)
		for wx in [-w * 0.26, w * 0.26]:
			_add_nb_box(root, Vector3(1.3, 1.2, 0.12), win_mat, Vector3(x + wx, y + 2.5, front_z))
		_add_nb_box(root, Vector3(1.1, 2.1, 0.14), trim_mat, Vector3(x, y + 1.1, front_z))

		var col := CollisionShape3D.new()
		var bsh := BoxShape3D.new()
		bsh.size = Vector3(w, h, d)
		col.shape = bsh
		col.position = Vector3(x, y + h * 0.5, z)
		col_body.add_child(col)


func _add_nb_box(parent: Node3D, size: Vector3, mat: Material, pos: Vector3) -> void:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)


# --------------------------------------------------------------- culling ----
func set_area_focus(focus) -> void:
	chunk_filter = focus
	if focus != null:
		update_streaming(float(focus["x"]), float(focus["z"]), focus)


func update_streaming(px: float, pz: float, focus = null) -> void:
	var f = focus if focus != null else chunk_filter
	for node in chunk_meshes:
		var cnode := node as Node3D
		var cx := (float(cnode.get_meta("cx", 0)) + 0.5) * CHUNK_SIZE
		var cz := (float(cnode.get_meta("cz", 0)) + 0.5) * CHUNK_SIZE
		var vis := Vector2(cx - px, cz - pz).length() <= view_distance + CHUNK_SIZE * 0.7
		if vis and f != null:
			var rad := float(f.get("radius", 380.0))
			vis = Vector2(cx - float(f["x"]), cz - float(f["z"])).length() <= rad + CHUNK_SIZE * 0.7
		cnode.visible = vis


func clear_mp_zones() -> void:
	if is_instance_valid(_mp_zones_root):
		_mp_zones_root.queue_free()
	_mp_zones_root = null
	zones.clear()


func build_mp_zones() -> void:
	clear_mp_zones()
	_mp_zones_root = Node3D.new()
	_mp_zones_root.name = "UrbanMPZones"
	add_child(_mp_zones_root)

	var pl: Dictionary = landmarks.get("Power & Light", {"x": 0.0, "z": -380.0})
	var px0 := float(pl.get("x", 0.0))
	var pz0 := float(pl.get("z", -380.0))
	var defs: Array = [
		{"code": "A", "anchor": "Power & Light", "name": "POWER & LIGHT", "owner": "player", "fx": px0, "fz": pz0},
		{"code": "B", "anchor": "T-Mobile Center", "name": "T-MOBILE CENTER", "owner": "neutral", "fx": px0 + 95.0, "fz": pz0 - 55.0},
		{"code": "C", "anchor": "Union Station", "name": "UNION STATION", "owner": "neutral", "fx": px0 + 30.0, "fz": pz0 + 185.0},
		{"code": "D", "anchor": "Kauffman Center", "name": "KAUFFMAN CENTER", "owner": "neutral", "fx": px0 - 110.0, "fz": pz0 + 90.0},
		{"code": "E", "anchor": "River Market", "name": "RIVER MARKET", "owner": "enemy", "fx": px0 - 80.0, "fz": pz0 - 240.0},
	]
	for zd in defs:
		var anchor_name := String(zd["anchor"])
		var pos: Dictionary = landmarks.get(anchor_name, {"x": zd["fx"], "z": zd["fz"]})
		var zx := float(pos.get("x", zd["fx"]))
		var zz := float(pos.get("z", zd["fz"]))
		var zy := get_terrain_height(zx, zz)
		var owner := String(zd["owner"])
		var rad := 18.0
		var col_hex := 0x4a90d9 if owner == "player" else (0xd94a4a if owner == "enemy" else 0x9aa4b2)

		var ring_mat := StandardMaterial3D.new()
		ring_mat.albedo_color = WeaponsData.hex(col_hex, 0.45)
		ring_mat.emission_enabled = true
		ring_mat.emission = WeaponsData.hex(col_hex)
		ring_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		var ring := MeshInstance3D.new()
		var rcyl := CylinderMesh.new()
		rcyl.top_radius = rad
		rcyl.bottom_radius = rad
		rcyl.height = 0.08
		rcyl.radial_segments = 24
		ring.mesh = rcyl
		ring.material_override = ring_mat
		ring.position = Vector3(zx, zy + 0.08, zz)
		_mp_zones_root.add_child(ring)

		var pole := MeshInstance3D.new()
		var pcyl := CylinderMesh.new()
		pcyl.top_radius = 0.14
		pcyl.bottom_radius = 0.18
		pcyl.height = 9.0
		pcyl.radial_segments = 6
		pole.mesh = pcyl
		var pmat := StandardMaterial3D.new()
		pmat.albedo_color = WeaponsData.hex(0x3a4048)
		pole.material_override = pmat
		pole.position = Vector3(zx, zy + 4.5, zz)
		_mp_zones_root.add_child(pole)

		var flag_mat := StandardMaterial3D.new()
		flag_mat.albedo_color = WeaponsData.hex(col_hex)
		flag_mat.emission_enabled = true
		flag_mat.emission = WeaponsData.hex(col_hex)
		flag_mat.emission_energy_multiplier = 1.4
		var flag := MeshInstance3D.new()
		var fbox := BoxMesh.new()
		fbox.size = Vector3(3.4, 2.0, 0.12)
		flag.mesh = fbox
		flag.material_override = flag_mat
		flag.position = Vector3(zx + 1.75, zy + 7.8, zz)
		_mp_zones_root.add_child(flag)

		zones.append({
			"code": String(zd["code"]),
			"name": String(zd["name"]),
			"label": String(zd["name"]),
			"x": zx, "z": zz, "y": zy, "radius": rad,
			"owner": owner,
			"progress": 1.0 if owner == "player" else (-1.0 if owner == "enemy" else 0.0),
			"ring": ring, "ring_mat": ring_mat, "flag": flag, "flag_mat": flag_mat,
		})
