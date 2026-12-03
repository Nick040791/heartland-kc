extends SceneTree
## Guards the part-assembled helicopter's rotors. The rotor GLBs are each
## normalised into their own unit box, so the assembly has to derive the real
## span and spin axis from the mesh. When that was skipped, the main rotor's
## mast stood proud of the fuselage as a black column and the tail rotor
## floated in the air behind the tail fin.

const VehicleModel = preload("res://scripts/vehicle_model.gd")


## World-space AABB. VehicleModel._aabb_of measures a single parent level, which
## is fine for hull parts but wrong once a pivot carries scale and rotation.
func _world_box(node: Node) -> AABB:
	var out := AABB()
	var first := true
	for c in node.find_children("*", "MeshInstance3D", true, false):
		var mi := c as MeshInstance3D
		if mi.mesh == null:
			continue
		var b: AABB = mi.global_transform * mi.mesh.get_aabb()
		if first:
			out = b
			first = false
		else:
			out = out.merge(b)
	return out


## The blades only, in global space: the main rotor's mast hangs below its disc,
## so the whole node's AABB is not the disc. Keep the top slab above the pivot.
func _disc_box(node: Node3D, split_frac: float) -> AABB:
	if split_frac <= 0.0:
		return _world_box(node)
	var split: float = node.global_position.y
	var out := AABB()
	var first := true
	for c in node.find_children("*", "MeshInstance3D", true, false):
		var mi := c as MeshInstance3D
		if mi.mesh == null:
			continue
		var v: PackedVector3Array = mi.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
		for p in v:
			var w: Vector3 = mi.global_transform * p
			if w.y < split:
				continue
			if first:
				out = AABB(w, Vector3.ZERO)
				first = false
			else:
				out = out.expand(w)
	return out


func _init() -> void:
	var holder := Node3D.new()
	root.add_child(holder)
	var parts: Dictionary = VehicleModel.build_parts(holder, "heli")
	if parts.is_empty():
		push_error("ROTOR_CHECK heli failed to assemble")
		quit(1)
		return
	var model: Node3D = parts["root"]
	var main_rotor: Node3D = parts.get("main_rotor")
	var tail_rotor: Node3D = parts.get("tail_rotor")
	if main_rotor == null or tail_rotor == null:
		push_error("ROTOR_CHECK expected assembled main and tail rotor pivots")
		quit(1)
		return

	var hull: Node3D = model.get_node("Hull")
	var hull_box: AABB = _world_box(hull)
	# _world_box already carries the model transform, so these are world units.
	var hull_top: float = hull_box.end.y

	# The main rotor's pivot must sit on the hull's rotor head: the authored mast
	# hangs below the blades, so the pivot belongs at the fuselage top.
	var main_pivot_y: float = main_rotor.global_position.y
	if absf(main_pivot_y - hull_top) > 0.25:
		push_error("ROTOR_CHECK main rotor pivot is off the hull's rotor head: pivot y=%.3f, hull top y=%.3f" % [main_pivot_y, hull_top])
		quit(1)
		return

	# The blade disc must be horizontal: thin in Y, wide in X and Z.
	var disc: AABB = _disc_box(main_rotor, 0.72)
	if not (disc.size.y < minf(disc.size.x, disc.size.z) * 0.75):
		push_error("ROTOR_CHECK main rotor disc is not horizontal: size=%s" % disc.size)
		quit(1)
		return
	# The rotor should read at the real aircraft's proportions against fuselage
	# length (AH-1Z: 14.63 m rotor over 17.78 m fuselage = 0.82).
	var fuselage: float = hull_box.size.z
	var ratio: float = disc.size.z / maxf(fuselage, 0.001)
	if ratio < 0.65 or ratio > 1.0:
		push_error("ROTOR_CHECK main rotor diameter is off: %.2f of fuselage" % ratio)
		quit(1)
		return

	# The tail rotor disc must be vertical across the tail: thin in X.
	var tail_box: AABB = _world_box(tail_rotor)
	if not (tail_box.size.x < minf(tail_box.size.y, tail_box.size.z) * 0.75):
		push_error("ROTOR_CHECK tail rotor disc plane is wrong: size=%s" % tail_box.size)
		quit(1)
		return

	# The tail rotor must be mounted on the fin, not floating behind it.
	# The model holder yaws 180 deg so the authored nose (+Z) becomes the game's
	# forward (-Z); the tail therefore sits at the world AABB's +Z end.
	var model_tail: float = hull_box.end.z
	var tail_hub: Vector3 = tail_rotor.global_position
	if tail_hub.z > model_tail + 0.05 or tail_hub.z < model_tail - 1.4:
		push_error("ROTOR_CHECK tail rotor is detached from the fin: hub z=%.3f, hull tail z=%.3f" % [tail_hub.z, model_tail])
		quit(1)
		return
	if absf(tail_hub.x - model.global_position.x) > 0.45:
		push_error("ROTOR_CHECK tail rotor is off the fin laterally: hub x=%.3f" % tail_hub.x)
		quit(1)
		return
	# It must also be near the top of the fin, not slung underneath it.
	if tail_hub.y < hull_top - 0.75:
		push_error("ROTOR_CHECK tail rotor sits too low on the fin: hub y=%.3f, hull top y=%.3f" % [tail_hub.y, hull_top])
		quit(1)
		return

	# Spinning each rotor about its intended axis must not walk it off the hub.
	var disc_centre: Vector3 = disc.get_center()
	main_rotor.rotation.y = PI * 0.5
	if not _disc_box(main_rotor, 0.72).get_center().is_equal_approx(disc_centre):
		push_error("ROTOR_CHECK main rotor wobbles about its spin axis")
		quit(1)
		return
	var tail_centre: Vector3 = tail_box.get_center()
	tail_rotor.rotation.x = PI * 0.5
	if _world_box(tail_rotor).get_center().distance_to(tail_centre) > 0.02:
		push_error("ROTOR_CHECK tail rotor wobbles about its spin axis")
		quit(1)
		return

	# --- Size against the other vehicles on the map -------------------------
	# The Viper used to be a 6.2 m fuselage, barely longer than the 5.4 m M-ATV,
	# and read as a toy. An AH-1Z is more than twice an M-ATV's length, so pin a
	# floor here or the model silently shrinks again if the footprint is edited.
	var hull_len: float = maxf(hull_box.size.x, hull_box.size.z)
	var humvee_len: float = maxf(
		VehicleModel.FOOTPRINT["humvee"].x, VehicleModel.FOOTPRINT["humvee"].z)
	if hull_len < humvee_len * 1.6:
		push_error("ROTOR_CHECK helicopter is too small: %.2f m fuselage against a %.2f m M-ATV" % [hull_len, humvee_len])
		quit(1)
		return
	# ...but it still has to park on the map's helipads (8.5 m radius).
	if hull_len > 17.0:
		push_error("ROTOR_CHECK helicopter is too long for the helipads: %.2f m" % hull_len)
		quit(1)
		return

	print("VEHICLE_ROTOR_CHECK rotors placed and spinning, heli scaled against the fleet OK")
	quit(0)
