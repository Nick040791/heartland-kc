extends SceneTree
## Guards the part-assembled Abrams: turret proportions and the procedural tracks.
##
## Three defects this catches:
##   * the hull is authored long in X, but the turret and tracks were both sized
##     against `hull_aabb.size.z` - the hull's WIDTH - so the turret came out a
##     third of its real size and the tracks a third of the hull's length;
##   * the track links were never laid out at build time. That was left entirely
##     to _scroll_tracks(), which was only called from _step_heli(), so a tank
##     spawned with all its links stacked at one point and they never moved;
##   * the scroll phase was divided by the link count twice, so even once the
##     loop was drawn the band crept along at a fraction of ground speed.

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
	push_error("VEHICLE_TRACK_CHECK " + message)
	quit(1)


## Extent of the laid-out link instances for one track loop.
func _link_box(track: Dictionary) -> AABB:
	var node: Node3D = track["node"]
	var mm: MultiMesh = track["multimesh"]
	var size: Vector3 = track["link_size"]
	var out := AABB()
	var first := true
	for i in range(mm.instance_count):
		var xf: Transform3D = mm.get_instance_transform(i)
		for corner in [Vector3(-0.5, -0.5, -0.5), Vector3(0.5, 0.5, 0.5)]:
			var p: Vector3 = node.global_transform * (xf * (corner * size))
			if first:
				out = AABB(p, Vector3.ZERO)
				first = false
			else:
				out = out.expand(p)
	return out


func _init() -> void:
	var holder := Node3D.new()
	root.add_child(holder)
	var parts: Dictionary = VehicleModel.build_parts(holder, "tank")
	if parts.is_empty():
		_fail("abrams failed to assemble")
		return
	var model: Node3D = parts["root"]
	var hull: Node3D = model.get_node("Hull")
	var hull_box: AABB = _world_box(hull)
	var hull_long: float = maxf(hull_box.size.x, hull_box.size.z)

	# --- Turret proportions -------------------------------------------------
	var turret: Node3D = parts.get("cupola")
	if turret == null:
		_fail("expected an assembled turret")
		return
	var turret_box: AABB = _world_box(turret)
	# An Abrams turret is a large fraction of the hull length; the width-axis bug
	# left it near a third. Allow a band either side of the authored 0.58.
	var turret_ratio: float = maxf(turret_box.size.x, turret_box.size.z) / maxf(hull_long, 0.001)
	if turret_ratio < 0.45 or turret_ratio > 0.80:
		_fail("turret is not scaled to the hull length: %.2f of hull (want ~0.58)" % turret_ratio)
		return

	# --- Tracks wrap the wheels ---------------------------------------------
	var tracks: Array = parts.get("tracks", [])
	if tracks.size() != 2:
		_fail("expected two track loops, got %d" % tracks.size())
		return
	for track in tracks:
		var box: AABB = _link_box(track)
		var loop_long: float = maxf(box.size.x, box.size.z)
		if loop_long < hull_long * 0.7:
			_fail("track loop is too short: %.2f m against a %.2f m hull" % [loop_long, hull_long])
			return
		# The loop wraps the road wheels, so it must be a small fraction of the
		# hull's height - not taller than the wheels it runs around.
		if box.size.y > hull_box.size.y * 0.55:
			_fail("track loop is too tall: %.2f m against a %.2f m hull" % [box.size.y, hull_box.size.y])
			return
		if box.size.y < hull_box.size.y * 0.12:
			_fail("track loop is too thin to read as tracks: %.2f m" % box.size.y)
			return
		# It must sit out near the hull's sides, not inboard of the wheels.
		var lateral: float = absf(box.get_center().x - hull_box.get_center().x)
		if lateral < hull_box.size.x * 0.25:
			_fail("track loop is inboard of the hull: centre at %.2f, hull half-width %.2f" % [lateral, hull_box.size.x * 0.5])
			return

	# --- Links are laid out, not stacked ------------------------------------
	var first_track: Dictionary = tracks[0]
	var mm: MultiMesh = first_track["multimesh"]
	var spread := 0.0
	var origin0: Vector3 = mm.get_instance_transform(0).origin
	for i in range(1, mm.instance_count):
		spread = maxf(spread, origin0.distance_to(mm.get_instance_transform(i).origin))
	if spread < 0.1:
		_fail("all %d track links are stacked at one point (spread %.3f)" % [mm.instance_count, spread])
		return

	# --- Scrolling actually moves the band, and at ground speed -------------
	var phase_before := float(first_track.get("phase", 0.0))
	var before: Vector3 = mm.get_instance_transform(0).origin
	first_track["phase"] = phase_before + 1.0
	VehicleModel._layout_track_links(first_track)
	var after: Vector3 = mm.get_instance_transform(0).origin
	if before.is_equal_approx(after):
		_fail("advancing the phase by one link did not move the band")
		return

	# One link of phase must advance the band by one link's spacing along the
	# loop, which is what keeps the tread locked to ground speed. The spacing is
	# the loop perimeter divided by the link count - NOT the link's own length,
	# because the links are spaced slightly apart around the loop.
	var centre: PackedVector3Array = first_track["centre"]
	var perim := 0.0
	for i in range(1, centre.size()):
		perim += centre[i - 1].distance_to(centre[i])
	# `get_instance_transform` returns positions in the MultiMesh's own space -
	# which is the model holder's authored space - so both sides of this
	# comparison stay in authored units. No scale factor applies.
	var moved: float = before.distance_to(after)
	var expected: float = perim / float(mm.instance_count)
	# The entry must also expose that spacing, because _scroll_tracks drives the
	# band from it. Using the link's own length instead made the tread run at
	# twice ground speed.
	var stored := float(first_track.get("pitch", -1.0))
	if stored < 0.0:
		_fail("the track entry does not expose its link pitch")
		return
	if absf(stored - expected) > expected * 0.05:
		_fail("track pitch is %.4f but links are spaced %.4f apart" % [stored, expected])
		return
	if absf(moved - expected) > expected * 0.35:
		_fail("one link of phase moved %.3f m, expected about %.3f m" % [moved, expected])
		return

	print("VEHICLE_TRACK_CHECK turret scaled to hull length and tracks wrap, scroll at pitch OK")
	quit(0)
