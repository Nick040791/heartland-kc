extends RefCounted
## Authored vehicle meshes (res://assets/vehicles) replacing the procedural bodies.
##
## Models face +X at yaw 0 and are ~1 unit long, origin-centred, so each is
## yawed to -Z (the game's forward) and scaled to a per-kind footprint.
## Interiors are cockpit meshes that face +Z and are seated on the cockpit cam.

const EXTERIOR := {
	"tank": "res://assets/vehicles/m1-abrams/m1-abrams-exterioir.glb",
	"armored": "res://assets/vehicles/m-atv/m-atv_exterioir.glb",
	"humvee": "res://assets/vehicles/m-atv/m-atv_exterioir.glb",
	"plane": "res://assets/vehicles/f-22/f-22_exterior.glb",
}
const INTERIOR := {
	"tank": "res://assets/vehicles/m1-abrams/m1-abrams_interior.glb",
	"armored": "res://assets/vehicles/m-atv/m-atv_interior.glb",
	"humvee": "res://assets/vehicles/m-atv/m-atv_interior.glb",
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
	return EXTERIOR.has(kind)


static func has_interior(kind: String) -> bool:
	return INTERIOR.has(kind)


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
