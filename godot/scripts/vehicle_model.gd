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
		# Measured from the hull: the cupola ring on the roof is centred at
		# (x -0.006, y 0.198, z -0.029) with an outer radius of 0.132, i.e.
		# 0.264 across. The previous z of -0.075 dropped the cupola onto the
		# cargo bed instead of into the ring.
		"cupola_at": Vector3(-0.006, 0.198, -0.029),
		"cupola_size": 0.264,
		"gun_size": 0.34,
		"gun_dir": 1.0,
		"gun_rise": 0.05,
	},
	"tank": {
		"hull": "res://assets/vehicles/m1-abrams/m1-abrams_hull.glb",
		# The Abrams is authored nose-at-+Z in Z and long in X, so it is yawed
		# 90 deg to put the length along +Z before the usual 180 deg.
		"hull_len": 1.0,
		"hull_yaw": PI * 0.5,
		"turret": "res://assets/vehicles/m1-abrams/m1-abrams_turret.glb",
		"turret_at": Vector3(0.0, 0.163, -0.045),
		"turret_size": 0.52,
		"turret_long": 0.58,
		"barrel": "res://assets/vehicles/m1-abrams/m1-abrams_barrell.glb",
		"barrel_len": 0.62,
		"barrel_from": Vector3(0.0, 0.02, -0.16),
		"barrel_forward": true,
		# The supplied track GLB is proportioned as a short unit (4.3 m long and
		# 2.05 m tall against a 7.4 x 2.4 m hull), so the tracks are built
		# procedurally from scrolling links instead of stretching that mesh.
		"procedural_tracks": true,
		"track_len_frac": 0.96,
		"track_height": 0.80,
		"track_width": 0.10,
		"track_inset": 0.06,
		"link_pitch": 0.075,
	},
	"heli": {
		"hull": "res://assets/vehicles/viper/viper_hull.glb",
		"hull_len": 1.0,
		# Measured from the hull mesh: the rotor head tops out at y 0.1643 over
		# z ~0.13, and the fin's hub boss is centred at (x +-0.021, y 0.100,
		# z -0.4785). `main_rotor_at` is the blade plane, so the mast hangs down
		# onto the roof rather than standing proud as a column.
		#
		# The main rotor is our own build, not the supplied GLB: that GLB's tall
		# gearbox stack reads as a black column once scaled to the hull. Diameter
		# is 14.63 m against a 17.78 m fuselage (0.82), in authored hull units.
		"main_rotor_procedural": true,
		"main_rotor_at": Vector3(0.0, 0.176, 0.132),
		"main_rotor_diameter": 0.823,
		"main_rotor_mast": 0.034,
		"main_rotor_blades": 4,
		"main_rotor_chord": 0.072,
		"tail_rotor": "res://assets/vehicles/viper/viper_tail_rotor.glb",
		"tail_rotor_at": Vector3(-0.021, 0.100, -0.4785),
		# Sized against the fin it mounts on (0.189 tall in this mesh), not just
		# the fuselage, so the blades read at the real AH-1Z's rotor/fin ratio
		# (~1.03 here vs 1.24 real) instead of looking undersized.
		"tail_rotor_size": 0.195,
		"tail_rotor_disc": "x",
		# Nose cannon, roughly where the procedural heli put its muzzle.
		"muzzle_local": Vector3(0.0, -0.10, 0.62),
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
	"heli": Vector3(2.4, 2.2, 6.2),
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

	# Some hulls are authored long along X (the Abrams); spin the hull itself so
	# the length lies along Z for the rest of the assembly.
	var hull: Node3D = hull_ps.instantiate()
	hull.name = "Hull"
	hull.rotation.y = float(spec.get("hull_yaw", 0.0))
	root.add_child(hull)
	_ensure_materials(hull)

	# Seat the whole assembly from the hull's authored AABB: its lowest point
	# becomes the vehicle origin. Children stay in authored space and only the
	# root is shifted, so parts never drift apart.
	var hull_aabb := _aabb_of(hull)
	var ground_y := hull_aabb.position.y
	root.position.y = -ground_y * s

	var wheels: Array = []
	var wheel_ps: PackedScene = null
	if spec.has("wheel"):
		wheel_ps = load(String(spec["wheel"]))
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

	var tracks: Array = []
	if bool(spec.get("procedural_tracks", false)):
		tracks = _build_tracks(root, spec, hull_aabb)

	var cupola: Node3D = null
	var gun: Node3D = null

	# Rotating parts (helicopter rotors). Each rotor GLB is normalised to its own
	# unit box, so it needs its real span and its authored disc axis re-derived:
	# the main rotor's mast hangs below its blades, and the tail rotor's disc is
	# authored in XY (axis Z) and must be yawed onto the fin's lateral boss.
	var main_rotor: Node3D = null
	var tail_rotor: Node3D = null
	if bool(spec.get("main_rotor_procedural", false)):
		main_rotor = _build_main_rotor(root, spec)
	elif spec.has("main_rotor") and ResourceLoader.exists(String(spec["main_rotor"])):
		main_rotor = _place_rotor(root, String(spec["main_rotor"]), spec, "main_rotor")
	if spec.has("tail_rotor") and ResourceLoader.exists(String(spec["tail_rotor"])):
		tail_rotor = _place_rotor(root, String(spec["tail_rotor"]), spec, "tail_rotor")

	# Traversing turret + elevating barrel (authored separate from the hull).
	if spec.has("turret") and ResourceLoader.exists(String(spec["turret"])):
		cupola = (load(String(spec["turret"])) as PackedScene).instantiate()
		cupola.name = "TurretModel"
		cupola.position = spec.get("turret_at", Vector3(0.0, 0.164, 0.0))
		var tr_aabb := _aabb_of(cupola)
		# The turret mesh already models the gun, so scale it by its LONG axis
		# against a fraction of the hull, not by its width.
		var tr_long := maxf(tr_aabb.size.x, maxf(tr_aabb.size.y, tr_aabb.size.z))
		var wanted := hull_aabb.size.z * float(spec.get("turret_long", 0.58))
		cupola.scale = Vector3.ONE * (wanted / maxf(tr_long, 1e-4))
		root.add_child(cupola)
		_ensure_materials(cupola)
		if spec.has("barrel") and ResourceLoader.exists(String(spec["barrel"])):
			var barrel: Node3D = (load(String(spec["barrel"])) as PackedScene).instantiate()
			barrel.name = "BarrelModel"
			var b_len := float(spec.get("barrel_len", 0.62))
			var b_scale := b_len / maxf(_aabb_of(barrel).size.z, 1e-4)
			barrel.scale = Vector3.ONE * b_scale
			# The barrel is authored centred and long in Z. `barrel_from` is the
			# mantlet position (in turret units) where its breech end should sit.
			var from: Vector3 = spec.get("barrel_from", Vector3(0.0, 0.02, -0.16))
			var back := 1.0 if bool(spec.get("barrel_forward", true)) else -1.0
			barrel.position = from + Vector3(0.0, 0.0, -back * b_len * 0.5)
			cupola.add_child(barrel)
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
		# The gun is authored barrel-along-+X (a receiver with a thin barrel out
		# to one side), so it must be yawed onto the vehicle's forward axis first
		# and its span measured AFTER that yaw - measuring the raw X extent and
		# then yawing leaves the gun scaled by its barrel length on the wrong axis.
		gun.rotation.y = -PI * 0.5 * float(spec.get("gun_dir", 1.0))
		var gun_box := _aabb_of(gun)
		var gun_span := maxf(maxf(gun_box.size.x, gun_box.size.z), 1e-4)
		var gun_scale := float(spec.get("gun_size", 0.34)) / gun_span
		# Mount the gun on the cupola so it inherits the traverse. The cupola is
		# already scaled for the hull, so divide that out or the gun inherits it
		# twice and lands a fraction of its intended size.
		if cupola != null:
			gun_scale /= maxf(cupola.scale.x, 1e-4)
		gun.scale = Vector3.ONE * gun_scale
		# The gun sits on the cupola's ring, so its own mesh centre is the mount.
		gun.position = spec.get("gun_at", Vector3(0.0, float(spec.get("gun_rise", 0.06)), 0.0))
		if cupola != null:
			cupola.add_child(gun)
		else:
			gun.position += cupola_at
			root.add_child(gun)
		_ensure_materials(gun)

	return {
		"root": root,
		"hull": hull,
		"scale": s,
		"ground_y": ground_y,
		"wheels": wheels,
		"tracks": tracks,
		"cupola": cupola,
		"gun": gun,
		"main_rotor": main_rotor,
		"tail_rotor": tail_rotor,
		"muzzle_local": spec.get("muzzle_local", Vector3(0.0, 0.10, -0.55)),
	}


## Builds our own main rotor instead of using the supplied GLB. The authored
## rotor carries a tall gearbox stack that reads as a black column once the hull
## scales it up, so this builds the whole assembly to the hull's real dimensions:
## a short mast seated on the fuselage roof, a hub, and low-poly tapered blades.
## `main_rotor_diameter` and `main_rotor_mast` are in AUTHORED hull units, so it
## scales with the model holder like every other part.
static func _build_main_rotor(root: Node3D, spec: Dictionary) -> Node3D:
	var dark := StandardMaterial3D.new()
	dark.albedo_color = Color(0.055, 0.058, 0.065)
	dark.roughness = 0.62
	dark.metallic = 0.25
	var hub_mat := StandardMaterial3D.new()
	hub_mat.albedo_color = Color(0.10, 0.105, 0.115)
	hub_mat.roughness = 0.5
	hub_mat.metallic = 0.45

	var pivot := Node3D.new()
	pivot.name = "MainRotor"
	pivot.position = spec.get("main_rotor_at", Vector3.ZERO)
	root.add_child(pivot)

	var radius := float(spec.get("main_rotor_diameter", 0.823)) * 0.5
	var mast := float(spec.get("main_rotor_mast", 0.035))
	var blades := int(spec.get("main_rotor_blades", 4))
	var chord := float(spec.get("main_rotor_chord", 0.085))

	# Mast: a short tapered drum sitting on the roof, hidden from the pivot down.
	if mast > 0.0:
		var mast_mesh := CylinderMesh.new()
		mast_mesh.top_radius = radius * 0.09
		mast_mesh.bottom_radius = radius * 0.13
		mast_mesh.height = mast
		mast_mesh.radial_segments = 6
		mast_mesh.rings = 1
		var mast_node := MeshInstance3D.new()
		mast_node.name = "Mast"
		mast_node.mesh = mast_mesh
		mast_node.material_override = hub_mat
		# The pivot is the blade plane, so the mast hangs below it.
		mast_node.position = Vector3(0.0, -mast * 0.5, 0.0)
		mast_node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		pivot.add_child(mast_node)

	# Hub: a flattened block the blade roots bolt into. Sized to cover the
	# rotor head the hull already models, so the assembly has no visible seam.
	var hub_mesh := BoxMesh.new()
	hub_mesh.size = Vector3(radius * 0.17, radius * 0.085, radius * 0.17)
	var hub_node := MeshInstance3D.new()
	hub_node.name = "Hub"
	hub_node.mesh = hub_mesh
	hub_node.material_override = hub_mat
	pivot.add_child(hub_node)

	# Blades: a low-poly tapered plank each, rotating about the hub. Built as one
	# convex prism so the silhouette stays faceted instead of reading as a plane.
	for i in range(blades):
		var blade := MeshInstance3D.new()
		blade.name = "Blade%d" % i
		blade.mesh = _blade_mesh(radius, chord)
		blade.material_override = dark
		var holder := Node3D.new()
		holder.rotation.y = TAU * float(i) / float(maxi(blades, 1))
		holder.add_child(blade)
		pivot.add_child(holder)
	return pivot


## One tapered rotor blade, authored along +X from the hub out to `radius`.
## A cambered, slightly coned plank with a swept tip, so it reads as a blade in
## silhouette rather than a flat card.
static func _blade_mesh(radius: float, chord: float) -> ArrayMesh:
	var r0 := radius * 0.14          # root, buried in the hub
	var thick := maxf(chord * 0.19, 0.006)
	var t := thick * 0.5
	var root_c := chord * 0.5
	var tip_c := chord * 0.26
	# Blades cone up a little as they run out, like a loaded rotor.
	var cone := radius * 0.03
	# Sweep the tip back so the disc is not a perfect cross.
	var sweep := -chord * 0.28
	# Section corners: leading/trailing edge at root and tip, doubled for thickness.
	var pts := [
		Vector3(r0, t, -root_c), Vector3(radius, cone + t * 0.6, -tip_c * 0.5 + sweep),
		Vector3(radius, cone + t * 0.6, tip_c + sweep), Vector3(r0, t, root_c),
		Vector3(r0, -t, root_c), Vector3(radius, cone - t * 0.6, tip_c + sweep),
		Vector3(radius, cone - t * 0.6, -tip_c * 0.5 + sweep), Vector3(r0, -t, -root_c),
	]
	# Quads around the blade, then the root cap. Wound so normals face out.
	var faces := [
		[0, 1, 2], [0, 2, 3],          # top
		[4, 5, 6], [4, 6, 7],          # bottom
		[3, 2, 5], [3, 5, 4],          # trailing edge
		[7, 6, 1], [7, 1, 0],          # leading edge
		[0, 3, 4], [0, 4, 7],          # root cap
		[1, 6, 5], [1, 5, 2],          # tip cap
	]
	var verts := PackedVector3Array()
	var normals := PackedVector3Array()
	for f in faces:
		var a: Vector3 = pts[f[0]]
		var b: Vector3 = pts[f[1]]
		var c: Vector3 = pts[f[2]]
		var n := (b - a).cross(c - a).normalized()
		verts.append(a); verts.append(b); verts.append(c)
		normals.append(n); normals.append(n); normals.append(n)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = normals
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


## Places one authored rotor mesh. The rotor GLBs are each normalised into
## their own unit box, so the assembly cannot assume a shared scale or axis:
##   * the main rotor's disc lies in XZ (spin about Y) with its mast hanging
##     below the blades, so the blades set the span and the mast centre is the
##     true pivot - otherwise the blades orbit off the hub;
##   * the tail rotor's disc is authored in XY (axis Z) and is yawed onto the
##     tail fin's lateral boss.
## Returns the pivot node; the vehicle spins it about `disc_axis`.
static func _place_rotor(root: Node3D, path: String, spec: Dictionary, key: String) -> Node3D:
	var spin_about_y := bool(spec.get(key + "_disc", "y") == "y")
	var mesh: Node3D = (load(path) as PackedScene).instantiate()
	var v: Array = _vertices(mesh)
	var aabb := _aabb_of(mesh)

	# Split the mesh into "disc" (the spinning blades) and everything below it
	# (the mast/gearbox). Only the main rotor has a meaningful split: its mast
	# hangs below the blades along Y. The tail rotor is a flat plate, so all of it
	# is disc.
	var split := aabb.position.y - 1.0
	if spin_about_y:
		split = aabb.position.y + aabb.size.y * 0.72
	var disc_lo := Vector3(9e9, 9e9, 9e9)
	var disc_hi := Vector3(-9e9, -9e9, -9e9)
	for p in v:
		if p.y < split:
			continue
		disc_lo.x = minf(disc_lo.x, p.x); disc_lo.y = minf(disc_lo.y, p.y); disc_lo.z = minf(disc_lo.z, p.z)
		disc_hi.x = maxf(disc_hi.x, p.x); disc_hi.y = maxf(disc_hi.y, p.y); disc_hi.z = maxf(disc_hi.z, p.z)

	var disc := disc_hi - disc_lo
	var span := disc.z if spin_about_y else disc.y
	var scale := float(spec.get(key + "_size", 1.0)) / maxf(span, 1e-4)

	# The pivot goes on the hub. Use the BLADE disc's centre in the plane it
	# turns in, not the whole mesh's: the authored gearbox adds a little
	# asymmetry to the mast, and offsetting the spin axis makes the blades orbit
	# off the hub instead of turning on it.
	var hub := (disc_lo + disc_hi) * 0.5
	if spin_about_y:
		# Seat the blade plane on the pivot so it turns in the horizontal plane.
		hub.y = disc_lo.y

	var pivot := Node3D.new()
	pivot.name = "MainRotor" if spin_about_y else "TailRotor"
	pivot.position = spec.get(key + "_at", Vector3.ZERO)
	pivot.rotation.y = float(spec.get(key + "_yaw", 0.0))
	pivot.scale = Vector3.ONE * scale
	root.add_child(pivot)
	# Undo the hub offset in authored units; the pivot's scale carries it.
	mesh.position = -hub
	if not spin_about_y:
		# Authored disc is XY (axis Z); the fin wants it in ZY (axis X).
		mesh.rotation.y = PI * 0.5
	pivot.add_child(mesh)
	_ensure_materials(mesh)
	return pivot

## All mesh vertices in `root`'s own space, used to measure authored parts.
static func _vertices(root: Node) -> Array:
	var out: Array = []
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		if mi.mesh == null:
			continue
		var xf := mi.transform
		for s in range(mi.mesh.get_surface_count()):
			for p in (mi.mesh.surface_get_arrays(s)[Mesh.ARRAY_VERTEX] as PackedVector3Array):
				out.append(xf * p)
	return out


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


## Builds a scrolling tank track out of instanced link boxes.
## Returns [{node, links: MultiMesh, link_pitch: float, speed: float}].
## The loop is a closed band in the ZY plane: straight top/bottom runs plus
## half-rounds at each end, so links wrap continuously and never distort.
static func _build_tracks(root: Node3D, spec: Dictionary, hull_aabb: AABB) -> Array:
	var hull_len := hull_aabb.size.z
	var hull_h := hull_aabb.size.y
	var track_len := hull_len * float(spec.get("track_len_frac", 0.96))
	var track_h := hull_h * float(spec.get("track_height", 0.80))
	var width := float(spec.get("track_width", 0.10))
	var half_x := maxf(hull_aabb.size.x * 0.5 - float(spec.get("track_inset", 0.06)), 0.01)

	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.13, 0.13, 0.14)
	mat.roughness = 0.82
	mat.metallic = 0.35

	# Perimeter walk: two straights + two half-circles.
	var r := track_h * 0.5
	var straight := maxf(track_len - track_h, 0.05)
	var perim := 2.0 * straight + TAU * r
	var pitch := float(spec.get("link_pitch", 0.075))
	var count := maxi(8, int(round(perim / pitch)))
	var link_size := Vector3(width, hull_h * 0.055, maxf(perim / float(count), 0.02))

	var out: Array = []
	for side in [-1.0, 1.0]:
		var holder := Node3D.new()
		holder.name = "Track_%s" % ("L" if side < 0.0 else "R")
		holder.position = Vector3(half_x * side, hull_aabb.position.y + track_h * 0.5, 0.0)
		root.add_child(holder)

		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		var box := BoxMesh.new()
		box.size = link_size
		mm.mesh = box
		mm.instance_count = count
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Links"
		mmi.multimesh = mm
		mmi.material_override = mat
		holder.add_child(mmi)

		# Precompute the loop's centreline so scrolling only rotates the phase.
		var centre := PackedVector3Array()
		var tangents := PackedVector3Array()
		for i in range(count + 1):
			var d := _track_point(float(i) / float(count), straight, r)
			centre.append(d[0])
			tangents.append(d[1])
		out.append({"node": holder, "multimesh": mm, "centre": centre, "tangents": tangents,
			"count": count, "link_size": link_size})
	return out


## Point + tangent at normalised distance `t` around the loop (0..1).
## Runs: bottom (front->rear), front half-round, top (rear->front), rear round.
static func _track_point(t: float, straight: float, r: float) -> Array:
	var arc := PI * r
	var leg := straight + arc
	var total := 2.0 * leg
	var d := fposmod(t, 1.0) * total
	# Bottom straight goes -Z (forward) at y = -r.
	if d < straight:
		return [Vector3(0, -r, d - straight * 0.5), Vector3(0, 0, 1)]
	d -= straight
	# Front half-round (from bottom to top around +Z end).
	if d < arc:
		var a := -PI * 0.5 + (d / arc) * PI
		return [Vector3(0, r * sin(a), straight * 0.5 + r * cos(a)), Vector3(0, cos(a), -sin(a))]
	d -= arc
	# Top straight goes +Z (rearward) at y = +r.
	if d < straight:
		return [Vector3(0, r, straight * 0.5 - d), Vector3(0, 0, -1)]
	d -= straight
	# Rear half-round.
	var a2 := PI * 0.5 + (d / arc) * PI
	return [Vector3(0, r * sin(a2), -straight * 0.5 + r * cos(a2)), Vector3(0, cos(a2), -sin(a2))]
