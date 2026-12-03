extends SceneTree
## Guards the part-assembled Humvee's cupola and machine gun mount.
##
## Two bugs this catches:
##   * the gun GLB is authored barrel-along-+X. Mounted with no yaw it lay across
##     the vehicle and only a stub of receiver was visible, so the roof looked
##     like it had no gun at all.
##   * the gun was parented to the cupola, which is already scaled for the hull,
##     and its own scale had been measured from the same authored box - so it
##     inherited the hull scale twice and rendered at a fraction of its size.
##
## It also pins the cupola onto the hull's own ring: the ring on the m-atv hull
## is centred at (x -0.006, y 0.198, z -0.029) with a radius of 0.132, and the
## cupola had been placed at z -0.075, out over the cargo bed.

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


func _fail(message: String) -> void:
	push_error("VEHICLE_TURRET_CHECK " + message)
	quit(1)


func _init() -> void:
	var holder := Node3D.new()
	root.add_child(holder)
	var parts: Dictionary = VehicleModel.build_parts(holder, "humvee")
	if parts.is_empty():
		_fail("humvee failed to assemble")
		return
	var cupola: Node3D = parts.get("cupola")
	var gun: Node3D = parts.get("gun")
	if cupola == null or gun == null:
		_fail("expected an assembled cupola and gun")
		return
	if gun.get_parent() != cupola:
		_fail("the gun must be mounted on the cupola so it inherits the traverse")
		return

	var hull: Node3D = parts["root"].get_node("Hull")
	var hull_box: AABB = _world_box(hull)
	var model: Node3D = parts["root"]
	var scale: float = model.scale.x

	# The cupola must sit over the hull's own ring, not out behind it.
	var expected := Vector3(-0.006, 0.198, -0.029)
	var got: Vector3 = (cupola as Node3D).position
	if got.distance_to(expected) > 0.02:
		_fail("cupola is off the hull ring: at %s, ring is at %s" % [got, expected])
		return
	# And its footprint must cover that ring rather than dwarf it.
	var cup_box: AABB = _world_box(cupola)
	var ring_diameter: float = 0.264 * scale
	if absf(cup_box.size.x - ring_diameter) > ring_diameter * 0.45:
		_fail("cupola is not sized to the ring: %.2f m across vs ring %.2f m" % [cup_box.size.x, ring_diameter])
		return

	# The gun must point along the vehicle's forward axis, not across it. Compare
	# the gun's long horizontal axis against the hull's length axis.
	var gun_box: AABB = _world_box(gun)
	if gun_box.size.z <= gun_box.size.x:
		_fail("gun is lying across the vehicle: size=%s (Z must be the long axis)" % gun_box.size)
		return

	# The gun must be a believable size against the vehicle, not a stub. A
	# mounted machine gun is a good fraction of the cupola it sits on.
	if gun_box.size.z < cup_box.size.z * 0.9:
		_fail("gun is undersized: %.2f m long vs cupola %.2f m across" % [gun_box.size.z, cup_box.size.z])
		return
	if gun_box.size.z > cup_box.size.z * 3.5:
		_fail("gun is oversized: %.2f m long vs cupola %.2f m across" % [gun_box.size.z, cup_box.size.z])
		return

	# It must ride within the cupola's own envelope - mounted on the ring, not
	# dropped through the roof or hovering above the shields.
	if gun_box.position.y < cup_box.position.y - 0.02:
		_fail("gun hangs below the cupola: gun base y=%.2f, cupola base y=%.2f" % [gun_box.position.y, cup_box.position.y])
		return
	if gun_box.end.y > cup_box.end.y + 0.25:
		_fail("gun sits too high: gun top y=%.2f, cupola top y=%.2f" % [gun_box.end.y, cup_box.end.y])
		return

	# The gun must actually be inside the cupola's footprint, i.e. mounted on it.
	var cup_centre: Vector3 = cup_box.get_center()
	var gun_centre: Vector3 = gun_box.get_center()
	if absf(gun_centre.x - cup_centre.x) > cup_box.size.x * 0.5:
		_fail("gun is not centred on the cupola: gun x=%.2f, cupola x=%.2f" % [gun_centre.x, cup_centre.x])
		return

	# Traversing the cupola must not tilt it: the ring is a vertical-axis mount.
	var up_before: Vector3 = cupola.global_transform.basis.y.normalized()
	cupola.rotation.y = PI * 0.5
	var up_after: Vector3 = cupola.global_transform.basis.y.normalized()
	if up_before.distance_to(up_after) > 0.001:
		_fail("traversing the cupola tilts it: up went from %s to %s" % [up_before, up_after])
		return
	# ...and the gun must swing with it, staying level.
	var gun_up: Vector3 = gun.global_transform.basis.y.normalized()
	if rad_to_deg(gun_up.angle_to(Vector3.UP)) > 1.0:
		_fail("gun is not level after traverse: up=%s" % gun_up)
		return

	print("VEHICLE_TURRET_CHECK cupola seated on the ring and gun mounted, aimed and level OK")
	quit(0)
