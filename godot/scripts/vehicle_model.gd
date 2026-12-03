extends RefCounted
## Authored vehicle meshes (res://assets/vehicles) replacing the procedural bodies.
##
## Kinds listed in PARTS are assembled from separate part meshes (hull, wheel,
## turret cupola, machine gun) so wheels spin, front wheels steer, and the cupola
## + gun traverse/elevate. Everything else uses one merged EXTERIOR mesh.
##
## Two authoring conventions are in play and both are measured, not assumed:
##   * merged models (Abrams/F-22) have their nose at -X
##   * the M-ATV part set is modelled nose-at-+Z with the hull ~1 unit long and
##     each part normalised to ~1 unit, so parts need their own basis and scale.
## Interiors are cockpit meshes seated on the cockpit cam.

const EXTERIOR := {
	"tank": "res://assets/vehicles/m1-abrams/m1-abrams-exterioir.glb",
	"plane": "res://assets/vehicles/f-22/f-22_exterior.glb",
}

## Vehicles built from loose parts. `hull_len` is the hull's authored length
## along its long axis (+Z), used to scale the whole assembly into `footprint_z`.
## `axles` are authored hull-local hub positions: [x, y, z] with x mirrored for
## the opposite side. `wheel_radius` is in authored hull units.
const PARTS := {
	"humvee": {
		"hull": "res://assets/vehicles/m-atv/m-atv_hull.glb",
		"wheel": "res://assets/vehicles/m-atv/m-atv_wheel.glb",
		"cupola": "res://assets/vehicles/m-atv/m-atv_turret_cupola.glb",
		"gun": "res://assets/vehicles/m-atv/m-atv_machine_gun.glb",
		"hull_len": 1.0,
		"wheel_radius": 0.104,
		# Measured from hull vertex clusters: front axle +Z, rear axle -Z.
		"axles": [
			{"side": "front", "x": 0.185, "y": -0.151, "z": 0.315},
			{"side": "rear", "x": 0.185, "y": -0.151, "z": -0.262},
		],
		"cupola_at": Vector3(0.0, 0.198, -0.075),
		# Each loose part is authored normalised to ~1 unit, so these are the
		# part's size in HULL units (hull is 1.0 long), not world metres.
		"cupola_size": 0.30,
		"gun_size": 0.34,
		# Authored barrel points +X; the holder yaws 180 deg, so the gun needs
		# to face -X in its own space to point along the vehicle's forward.
		"gun_dir": 1.0,
	},
}
## Cockpit meshes. The Humvee has no authored cockpit right now (its old
## `m-atv_interior.glb` was replaced by the part set), so it falls back to the
## procedural dashboard in `vehicle.gd` until a new interior mesh is supplied.
const INTERIOR := {
	"tank": "res://assets/vehicles/m1-abrams/m1-abrams_interior.glb",
	"plane": "res://assets/vehicles/f-22/f-22_interior.glb",
}
## Footprint each model is scaled into (length along -Z, width, height).
const FOOTPRINT := {
	"tank": Vector3(3.5, 2.6, 7.4),
	"armored": Vector3(2.5, 2.1, 5.4),
	"humvee": Vector3(2.5, 2.1, 5.4),
	"plane": Vector3(9.5, 2.0, 8.6),
}
## Yaw so the authored nose (-X, verified with marker renders for all three
## models) maps onto the game's forward (-Z).
const MODEL_YAW := {
	"tank": -PI * 0.5,
	"armored": -PI * 0.5,
	"humvee": -PI * 0.5,
	"plane": -PI * 0.5,
}
## Turret/barrel offsets per kind, relative to the vehicle origin.
const TURRET := {
	"tank": {"pos": Vector3(0, 1.62, 0.30), "barrel": Vector3(0, 0.05, -2.15)},
	"armored": {"pos": Vector3(0, 1.78, 0.10), "barrel": Vector3(0, 0.10, -1.35)},
	"humvee": {"pos": Vector3(0, 1.78, 0.10), "barrel": Vector3(0, 0.10, -1.35)},
}
## Cockpit seat used by the interior mesh: offsets are in the interior's own
## space, so each kind only needs the eye height and how deep to sit.
## Cockpit eye as a fraction of the interior mesh's own AABB. `zf` runs from the
## mesh's -Z end (0) to +Z end (1); the meshes are yawed 180 deg, so +Z is the
## vehicle's front. `yf` runs floor (0) to roof (1). Values were measured by
## raycasting a raft of forward rays from a grid of candidate points and taking
## the highest-clearance position that is still inside the hull.
const SEAT := {
	"tank": {"zf": 0.55, "yf": 1.10, "scale": 2.0},
	"armored": {"zf": 0.50, "yf": 0.82, "scale": 2.6, "xf": -0.22},
	"humvee": {"zf": 0.50, "yf": 0.82, "scale": 2.6, "xf": -0.22},
	"plane": {"zf": 0.42, "yf": 0.82, "scale": 2.6},
}


static func has_exterior(kind: String) -> bool:
	return EXTERIOR.has(kind) or PARTS.has(kind)


static func is_part_vehicle(kind: String) -> bool:
	return PARTS.has(kind)


static func has_interior(kind: String) -> bool:
	var path := String(INTERIOR.get(kind, ""))
	return path != "" and ResourceLoader.exists(path)


## Adds the exterior mesh under `parent` and returns [node, footprint].
## Materials get their shadow-casting and layer set by the caller.
static func build_exterior(parent: Node3D, kind: String) -> Array:
	var path := String(EXTERIOR.get(kind, ""))
	if path == "" or not ResourceLoader.exists(path):
		return []
	var ps: PackedScene = load(path)
	if ps == null:
		return []
	var inst := ps.instantiate()
	var holder := Node3D.new()
	holder.name = "ModelHolder"
	holder.rotation.y = float(MODEL_YAW.get(kind, -PI * 0.5))
	holder.add_child(inst)
	parent.add_child(holder)

	var fp: Vector3 = FOOTPRINT[kind]
	# Longest authored axis is the length; scale it into the footprint length.
	var aabb := _aabb_of(inst)
	var authored_len := maxf(aabb.size.x, 1e-4)
	var s := fp.z / authored_len
	holder.scale = Vector3.ONE * s
	# Seat the wheels/tracks on the ground and centre the footprint.
	holder.position = Vector3(0.0, -aabb.position.y * s, 0.0)
	_shadow_off_and_material(inst)
	return [holder, fp]


## Adds the cockpit interior mesh under `parent` (the cockpit-cam anchor) and
## offsets it so the driver's eye sits at that anchor's origin.
static func build_interior(parent: Node3D, kind: String) -> Node3D:
	var path := String(INTERIOR.get(kind, ""))
	if path == "" or not ResourceLoader.exists(path):
		return null
	var ps: PackedScene = load(path)
	if ps == null:
		return null
	var inst := ps.instantiate()
	var holder := Node3D.new()
	holder.name = "InteriorModel"
	# Interiors are authored with the dashboard ahead (+Z-facing) of the seat,
	# which already matches the game's forward (-Z). No yaw needed.
	holder.rotation.y = 0.0
	holder.add_child(inst)
	parent.add_child(holder)

	var seat: Dictionary = SEAT[kind]
	var s := float(seat["scale"])
	holder.scale = Vector3.ONE * s
	var aabb := _aabb_of(inst)
	# `xf` shifts the eye sideways onto the driver's seat where the canopy has
	# a centre pillar (ATV/Humvee dash), so the view is not split by it.
	var eye_local := Vector3(
		aabb.size.x * float(seat.get("xf", 0.0)),
		aabb.position.y + aabb.size.y * float(seat["yf"]),
		aabb.position.z + aabb.size.z * float(seat["zf"]))
	# The holder is yawed and scaled, so the eye offset goes through its basis;
	# a plain negate would mirror the seat along X and Z.
	# eye_local is already in mesh units; the holder scale is applied by the basis.
	holder.position = -(holder.transform.basis * eye_local)
	_shadow_off_and_material(inst)
	return holder


static func _aabb_of(root: Node) -> AABB:
	var out := AABB()
	var first := true
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		if mi.mesh == null:
			continue
		var b: AABB = mi.transform * mi.mesh.get_aabb()
		out = b if first else out.merge(b)
		first = false
	return out


static func _shadow_off_and_material(root: Node) -> void:
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		# A material-less surface spams renderer "!material" errors.
		if mi.mesh == null:
			continue
		for s in range(mi.mesh.get_surface_count()):
			if mi.material_override == null and mi.get_surface_override_material(s) == null and mi.mesh.surface_get_material(s) == null:
				var fb := StandardMaterial3D.new()
				fb.albedo_color = Color(0.32, 0.33, 0.28)
				fb.roughness = 0.7
				mi.material_override = fb
				break


## Builds a part-assembled vehicle. Returns:
##   { root, hull, scale, wheels: [{node, front, radius}], cupola, gun }
## `root` is added under `parent` and scaled/rotated so -Z is forward.
static func build_parts(parent: Node3D, kind: String) -> Dictionary:
	var spec: Dictionary = PARTS[kind]
	var hull_ps: PackedScene = load(String(spec["hull"]))
	if hull_ps == null:
		return {}
	var footprint: Vector3 = FOOTPRINT[kind]
	# The hull is authored nose-at-+Z; scale it into the footprint length and
	# yaw 180 deg so +Z becomes the game's forward (-Z).
	var s := footprint.z / maxf(float(spec["hull_len"]), 1e-4)

	# Everything is placed in AUTHORED hull units inside `root`; `root` carries
	# the single yaw + scale, so one ground height applies to hull and wheels.
	var root := Node3D.new()
	root.name = "ModelHolder"
	root.rotation.y = PI
	root.scale = Vector3.ONE * s
	parent.add_child(root)

	var hull: Node3D = hull_ps.instantiate()
	hull.name = "Hull"
	root.add_child(hull)
	_ensure_materials(hull)

	# Seat the whole assembly from the hull's authored AABB: its lowest point
	# becomes the vehicle origin. Children stay in authored space and only the
	# root is shifted, so parts never drift apart.
	var hull_aabb := _aabb_of(hull)
	var ground_y := hull_aabb.position.y
	root.position.y = -ground_y * s

	var wheels: Array = []
	var wheel_ps: PackedScene = load(String(spec["wheel"]))
	if wheel_ps != null:
		# The wheel mesh is authored at the origin, axle along X, ~1 unit across.
		var probe: Node = wheel_ps.instantiate()
		var w_aabb := _aabb_of(probe)
		probe.free()
		var authored_r := maxf(w_aabb.size.y * 0.5, 1e-4)
		var radius := maxf(float(spec["wheel_radius"]), authored_r * 0.1)
		# Normalised wheel -> wanted radius, in hull units.
		var w_scale := radius / authored_r
		for axle in spec["axles"]:
			for side in [-1.0, 1.0]:
				var holder := Node3D.new()
				holder.name = "Wheel_%s_%s" % [String(axle["side"]), "L" if side < 0.0 else "R"]
				# Authored hub position, mirrored in X for the opposite side.
				holder.position = Vector3(float(axle["x"]) * side, float(axle["y"]), float(axle["z"]))
				root.add_child(holder)
				var w: Node3D = wheel_ps.instantiate()
				# Mirror the far-side wheel so its hub faces outward.
				w.scale = Vector3(side * w_scale, w_scale, w_scale)
				holder.add_child(w)
				_ensure_materials(w)
				wheels.append({"node": holder, "front": String(axle["side"]) == "front", "radius": radius})

	var cupola: Node3D = null
	var gun: Node3D = null
	# Cupola sits on the hull roof unless the spec overrides the height.
	var cupola_at: Vector3 = spec.get("cupola_at", Vector3.ZERO)
	if not spec.has("cupola_at"):
		cupola_at = Vector3(0.0, hull_aabb.end.y, -0.075)
	if spec.has("cupola") and ResourceLoader.exists(String(spec["cupola"])):
		cupola = (load(String(spec["cupola"])) as PackedScene).instantiate()
		cupola.name = "Cupola"
		cupola.position = cupola_at
		# `cupola_size` is the wanted width in hull units; the mesh is ~1 unit.
		var cupola_authored := maxf(_aabb_of(cupola).size.x, 1e-4)
		cupola.scale = Vector3.ONE * (float(spec.get("cupola_size", 0.3)) / cupola_authored)
		root.add_child(cupola)
		_ensure_materials(cupola)
	if spec.has("gun") and ResourceLoader.exists(String(spec["gun"])):
		gun = (load(String(spec["gun"])) as PackedScene).instantiate()
		gun.name = "Gun"
		var gun_authored := maxf(_aabb_of(gun).size.x, 1e-4)
		gun.scale = Vector3.ONE * (float(spec.get("gun_size", 0.34)) / gun_authored)
		# Mount the gun on the cupola so it inherits the traverse.
		if cupola != null:
			gun.position = Vector3(0.0, 0.08, 0.0)
			# Turn the authored +X barrel to point out of the cupola's front.
			gun.rotation.y = 0.0 if float(spec.get("gun_dir", 1.0)) > 0.0 else PI
			cupola.add_child(gun)
		else:
			gun.position = cupola_at + Vector3(0.0, 0.10, 0.0)
			root.add_child(gun)
		_ensure_materials(gun)

	return {
		"root": root,
		"hull": hull,
		"scale": s,
		"ground_y": ground_y,
		"wheels": wheels,
		"cupola": cupola,
		"gun": gun,
		"muzzle_local": Vector3(0.0, 0.10, -0.55),
	}


## Assigns a material to any surface that has none (empty surfaces spam
## renderer "!material" errors every frame).
static func _ensure_materials(root: Node) -> void:
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		if mi.mesh == null:
			continue
		for si in range(mi.mesh.get_surface_count()):
			if mi.material_override != null or mi.get_surface_override_material(si) != null:
				continue
			if mi.mesh.surface_get_material(si) == null:
				var fb := StandardMaterial3D.new()
				fb.albedo_color = Color(0.42, 0.40, 0.31)
				fb.roughness = 0.72
				mi.material_override = fb
				break
