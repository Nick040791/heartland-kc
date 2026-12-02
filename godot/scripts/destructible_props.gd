extends Node3D
## Shared destructible-prop system for multiplayer maps (heartland + arenas).
##
## Bunkers, arena building wall segments, and barricades register as
## destructible boxes with stable ids derived from their world position, so
## the host can broadcast hits and every client collapses the same prop.
## Visuals are per-prop meshes that swap for a rubble mound so a
## damaged prop swaps its whole mesh for a low rubble mound and drops its
## collider. Blasts affect every registered prop within the radius.

const SECTIONS_PER_PROP := 6

var chunk_root: Node3D
var _props: Array = []          # record dictionaries
var _prop_body: StaticBody3D
var _section_mesh: BoxMesh
var _section_mat: StandardMaterial3D
var _prop_mat: StandardMaterial3D
var _rubble_mat: StandardMaterial3D
var _debris: Node = null
var _mp_manager: Node = null
var owner_world: Node = null


func setup() -> void:
	chunk_root = Node3D.new()
	chunk_root.name = "Destructibles"
	add_child(chunk_root)
	add_to_group("city_destruction")
	_prop_body = StaticBody3D.new()
	_prop_body.name = "PropColliders"
	_prop_body.collision_layer = 1
	_prop_body.collision_mask = 1
	chunk_root.add_child(_prop_body)
	_section_mesh = BoxMesh.new()
	_section_mesh.size = Vector3.ONE
	_section_mat = StandardMaterial3D.new()
	_section_mat.albedo_color = Color(0.52, 0.50, 0.46, 0.96)
	_prop_mat = StandardMaterial3D.new()
	_prop_mat.albedo_color = Color(0.46, 0.44, 0.40, 0.98)
	_rubble_mat = StandardMaterial3D.new()
	_rubble_mat.albedo_color = Color(0.36, 0.35, 0.32, 1.0)


## Register a destructible box. Returns its stable prop id (or `id` when given).
func add_prop(size: Vector3, pos: Vector3, rot_y: float, color: Color, hp: float = 260.0, id: int = 0) -> int:
	var mi := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mi.mesh = box
	var mat := _prop_mat.duplicate() as StandardMaterial3D
	mat.albedo_color = color
	mi.material_override = mat
	mi.position = pos
	mi.rotation.y = rot_y
	chunk_root.add_child(mi)
	var col := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = size
	col.shape = sh
	# Shape positions are absolute world coords; the body root sits at origin.
	col.position = pos
	col.rotation.y = rot_y
	_prop_body.add_child(col)
	if id == 0:
		id = prop_id_for(pos, rot_y)
	var rec := {
		"id": id, "size": size, "pos": pos, "rot_y": rot_y,
		"mesh": mi, "mat": mat, "shape": col, "hp": hp, "alive": true,
	}
	col.set_meta("prop_record", rec)
	_props.append(rec)
	return id


static func prop_id_for(pos: Vector3, rot_y: float) -> int:
	return int((int(pos.x * 16.0) & 0xffff) << 16 | (int(pos.z * 16.0) & 0xffff)) ^ (int(rot_y * 100.0) & 0xff)


func damage_prop_shape(body: StaticBody3D, shape_index: int, amount: float, point: Vector3) -> void:
	var owner_id := body.shape_find_owner(shape_index)
	var shape_node = body.shape_owner_get_owner(owner_id)
	if is_instance_valid(shape_node) and shape_node.has_meta("prop_record"):
		var rec = shape_node.get_meta("prop_record")
		_damage_prop(rec, amount, point)
		_notify(rec, amount, point)


## Single entry point used by projectiles for any collider in this destruction
## root. Returns true when the collider belonged to this prop set.
func apply_hit_damage(collider: StaticBody3D, shape_index: int, amount: float, point: Vector3) -> bool:
	if not is_instance_valid(collider) or shape_index < 0:
		return false
	var owner_id := collider.shape_find_owner(shape_index)
	var shape_node = collider.shape_owner_get_owner(owner_id)
	if not is_instance_valid(shape_node) or not shape_node.has_meta("prop_record"):
		return false
	var rec = shape_node.get_meta("prop_record")
	_damage_prop(rec, amount, point)
	_notify(rec, amount, point)
	return true


func damage_buildings_blast(at: Vector3, radius: float, amount: float, notify: bool = false) -> void:
	if radius <= 0.0 or amount <= 0.0:
		return
	for rec in _props:
		if not rec["alive"]:
			continue
		var half: Vector3 = (rec["size"] as Vector3) * 0.5
		var local: Vector3 = Basis(Vector3.UP, -(rec["rot_y"] as float)) * (at - (rec["pos"] as Vector3))
		var closest := Vector3(clampf(local.x, -half.x, half.x), clampf(local.y, -half.y, half.y), clampf(local.z, -half.z, half.z))
		var dist := local.distance_to(closest)
		if dist <= radius:
			var dmg := amount * (1.0 - 0.75 * dist / radius)
			_damage_prop(rec, dmg, at)
			if notify:
				_notify(rec, dmg, at)


func _damage_prop(rec: Dictionary, amount: float, at: Vector3) -> void:
	if amount <= 0.0 or not rec["alive"]:
		return
	rec["hp"] = float(rec["hp"]) - amount
	if rec["hp"] > 0.0:
		# Chip visual: shrink slightly to telegraph damage.
		var mi: MeshInstance3D = rec["mesh"]
		var f := clampf(float(rec["hp"]) / 260.0, 0.55, 1.0)
		mi.scale = Vector3(f, f, f)
		return
	rec["alive"] = false
	_collapse(rec, at)


func _collapse(rec: Dictionary, at: Vector3) -> void:
	var mi: MeshInstance3D = rec["mesh"]
	mi.visible = false
	var col: CollisionShape3D = rec["shape"]
	col.disabled = true
	# Low rubble mound where the prop stood.
	var rubble := MeshInstance3D.new()
	var rb := BoxMesh.new()
	var rsize: Vector3 = rec["size"] as Vector3
	rb.size = Vector3(maxf(rsize.x * 0.8, 0.4), 0.35, maxf(rsize.z * 0.8, 0.4))
	rubble.mesh = rb
	rubble.material_override = _rubble_mat
	rubble.position = (rec["pos"] as Vector3) + Vector3(0, 0.17, 0)
	rubble.rotation.y = rec["rot_y"]
	chunk_root.add_child(rubble)
	if _debris == null and is_inside_tree():
		# Prefer the owning world's pool so debris is culled with its map.
		if owner_world != null:
			_debris = owner_world.get("debris_pool_node")
		if _debris == null:
			for n in get_tree().get_nodes_in_group("debris_pool"):
				_debris = n
				break
	if _debris and _debris.has_method("burst"):
		_debris.burst(at, Vector3(0.7, 0.5, 0.7), 5, false, chunk_root)


func _notify(rec: Dictionary, amount: float, at: Vector3) -> void:
	if _mp_manager == null and is_inside_tree():
		for n in get_tree().get_nodes_in_group("multiplayer_manager"):
			_mp_manager = n
			break
	if _mp_manager and _mp_manager.get("is_active") and _mp_manager.get("is_host"):
		_mp_manager.broadcast_prop_damage(int(rec["id"]), amount, at)


func apply_remote_prop_damage(id: int, amount: float, at: Vector3) -> bool:
	for rec in _props:
		if int(rec["id"]) == id:
			var was_alive: bool = rec["alive"]
			_damage_prop(rec, amount, at)
			return was_alive != bool(rec["alive"])
	return false


func get_prop_damage_state() -> Dictionary:
	var state := {}
	for rec in _props:
		if not rec["alive"]:
			state[int(rec["id"])] = 1
		elif float(rec["hp"]) < 260.0:
			state[int(rec["id"])] = int(float(rec["hp"]))
	return state


func apply_prop_damage_state(state: Dictionary) -> void:
	for id in state.keys():
		var id_i := int(id)
		var val := int(state[id])
		for rec in _props:
			if int(rec["id"]) == id_i:
				if val == 1:
					if rec["alive"]:
						rec["alive"] = false
						_collapse(rec, rec["pos"])
				else:
					rec["hp"] = float(val)
					var mi: MeshInstance3D = rec["mesh"]
					var f := clampf(float(val) / 260.0, 0.55, 1.0)
					mi.scale = Vector3(f, f, f)


## Register a destructible using any Mesh (GLB, ArrayMesh, …). Used by custom
## maps for authored destructible meshes; collision is a convex hull of the
## mesh (convex-only, so hollow meshes get a filled hull).
func add_mesh_prop(mesh: Mesh, xf: Transform3D, mat: Material, hp: float = 260.0, id: int = 0) -> int:
	if mesh == null:
		return 0
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	# Always supply a material: a material-less mesh spams "!material" errors.
	mi.material_override = mat
	mi.transform = xf
	chunk_root.add_child(mi)

	var col := CollisionShape3D.new()
	var sh: Shape3D = null
	if mesh.has_method("create_convex_shape"):
		sh = mesh.create_convex_shape(true, true)
	if sh == null:
		var bs := BoxShape3D.new()
		bs.size = mesh.get_aabb().size
		sh = bs
	col.shape = sh
	col.transform = xf
	_prop_body.add_child(col)

	if id == 0:
		id = prop_id_for(xf.origin, xf.basis.get_euler().y)
	var rec := {
		"id": id, "size": mesh.get_aabb().size, "pos": xf.origin,
		"rot_y": xf.basis.get_euler().y, "mesh": mi, "mat": mat,
		"shape": col, "hp": hp, "alive": true,
	}
	col.set_meta("prop_record", rec)
	_props.append(rec)
	return id
