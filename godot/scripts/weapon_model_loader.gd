extends RefCounted
## Loads the weapon GLBs from res://assets/weapons and normalizes them into the
## game's weapon frame: barrel along -Z (muzzle at front_z), stock towards +Z
## (rear_z), up = +Y, centered on X. Orientation is auto-detected from the mesh
## shape (long axis = barrel, middle = height, short = width); FLIPS holds
## per-asset corrections for models the heuristic can't resolve.

const WeaponsData = preload("res://scripts/weapons_data.gd")
const MAX_TEX := 256

# path-suffix -> {"fwd": bool flips muzzle direction, "up": bool flips up axis}
const FLIPS := {}


# Godot 4.0 has no static vars and const Dictionaries are read-only; keep caches in Engine meta.
static func _cache(kind: String) -> Dictionary:
	if not Engine.has_meta("weapon_model_cache"):
		Engine.set_meta("weapon_model_cache", {"scenes": {}, "tex": {}, "info": {}})
	return (Engine.get_meta("weapon_model_cache") as Dictionary)[kind]


static func glb_path(weapon_key: String) -> String:
	return String(WeaponsData.WEAPON_GLB_PATHS.get(weapon_key, ""))


static func _scene(path: String) -> PackedScene:
	if _cache("scenes").has(path):
		return _cache("scenes")[path]
	var s = null
	if path != "" and ResourceLoader.exists(path):
		s = load(path)
	var sc: Dictionary = _cache("scenes")
	sc[path] = s as PackedScene
	return sc[path]


static func _collect(n: Node, xf: Transform3D, out: Array) -> void:
	var t := xf
	if n is Node3D:
		t = xf * (n as Node3D).transform
	if n is MeshInstance3D and (n as MeshInstance3D).mesh != null:
		out.append({"mi": n, "xf": t})
	for c in n.get_children():
		_collect(c, t, out)


static func _vertices(meshes: Array, basis: Basis = Basis.IDENTITY) -> PackedVector3Array:
	var pts := PackedVector3Array()
	for d in meshes:
		var mi: MeshInstance3D = d["mi"]
		var xf: Transform3D = d["xf"]
		for s in range(mi.mesh.get_surface_count()):
			var arr := mi.mesh.surface_get_arrays(s)
			if arr.size() <= Mesh.ARRAY_VERTEX or arr[Mesh.ARRAY_VERTEX] == null:
				continue
			for v in (arr[Mesh.ARRAY_VERTEX] as PackedVector3Array):
				pts.append(basis * (xf * v))
	return pts


static func _bounds(pts: PackedVector3Array) -> AABB:
	var lo := pts[0]
	var hi := pts[0]
	for p in pts:
		lo = Vector3(minf(lo.x, p.x), minf(lo.y, p.y), minf(lo.z, p.z))
		hi = Vector3(maxf(hi.x, p.x), maxf(hi.y, p.y), maxf(hi.z, p.z))
	return AABB(lo, hi - lo)


static func _axis(i: int) -> Vector3:
	return [Vector3.RIGHT, Vector3.UP, Vector3.BACK][i]


## Rotation taking the raw model into the weapon frame, plus the raw length.
static func orientation(path: String, pts: PackedVector3Array) -> Dictionary:
	if _cache("info").has(path):
		return _cache("info")[path]
	var box := _bounds(pts)
	var ext := [box.size.x, box.size.y, box.size.z]
	var idx := [0, 1, 2]
	idx.sort_custom(func(a, b): return ext[a] > ext[b])
	var e_l := _axis(idx[0])
	var e_u := _axis(idx[1])
	var flips: Dictionary = {}
	for k in FLIPS:
		if path.ends_with(k):
			flips = FLIPS[k]
	var fwd_sign := -1.0 if flips.get("fwd", false) else 1.0
	var up_sign := -1.0 if flips.get("up", false) else 1.0
	if not FLIPS.has(path.get_file()) and flips.is_empty():
		var l_min: float = box.position[idx[0]]
		var l_len: float = ext[idx[0]]
		var h_front := Vector2(1e9, -1e9)
		var h_rear := Vector2(1e9, -1e9)
		for p in pts:
			var t: float = (p[idx[0]] - l_min) / maxf(l_len, 1e-6)
			if t < 0.2:
				h_front = Vector2(minf(h_front.x, p[idx[1]]), maxf(h_front.y, p[idx[1]]))
			elif t > 0.8:
				h_rear = Vector2(minf(h_rear.x, p[idx[1]]), maxf(h_rear.y, p[idx[1]]))
		# The muzzle end is the slimmer one (stock/grip end is taller).
		var front_slim := (h_front.y - h_front.x) < (h_rear.y - h_rear.x)
		fwd_sign = -1.0 if front_slim else 1.0
		# Grip/magazine hang below the bore, so the side that reaches further from the
		# median height of the rear half is "down".
		var us: Array = []
		for p in pts:
			var t2: float = (p[idx[0]] - l_min) / maxf(l_len, 1e-6)
			if fwd_sign < 0.0:
				t2 = 1.0 - t2
			if t2 < 0.55:
				us.append(p[idx[1]])
		us.sort()
		var med: float = us[us.size() / 2]
		var below: float = med - float(us[0])
		var above: float = float(us[us.size() - 1]) - med
		up_sign = 1.0 if below >= above else -1.0
	var f := e_l * fwd_sign
	var u := e_u * up_sign
	var r := f.cross(u)
	var model_basis := Basis(f, u, r)
	var target := Basis(Vector3(0, 0, -1), Vector3.UP, Vector3.RIGHT)
	var rot := target * model_basis.inverse()
	var info := {"rot": rot, "length": ext[idx[0]]}
	var ic: Dictionary = _cache("info")
	ic[path] = info
	return info


static func _small_texture(tex: Texture2D) -> Texture2D:
	if tex == null:
		return null
	var key := tex.resource_path if tex.resource_path != "" else str(tex.get_instance_id())
	if _cache("tex").has(key):
		return _cache("tex")[key]
	var out: Texture2D = tex
	if maxi(tex.get_width(), tex.get_height()) > MAX_TEX:
		var img := tex.get_image()
		if img != null:
			if img.is_compressed():
				img.decompress()
			img.resize(MAX_TEX, MAX_TEX, Image.INTERPOLATE_BILINEAR)
			out = ImageTexture.create_from_image(img)
	var tc: Dictionary = _cache("tex")
	tc[key] = out
	return out


static func _share_materials(meshes: Array) -> void:
	# All weapon GLB meshes are single-surface. Godot 4.0 spams renderer
	# "!material" errors when per-surface override materials are assigned while
	# the mesh is being built, so apply one shared Material per mesh instead.
	var fallback_col := Color(0.30, 0.30, 0.28)
	for d in meshes:
		var mi: MeshInstance3D = d["mi"]
		if mi.mesh == null or mi.mesh.get_surface_count() == 0:
			continue
		var m := mi.get_active_material(0)
		if m is StandardMaterial3D:
			var sm := (m as StandardMaterial3D).duplicate() as StandardMaterial3D
			sm.albedo_texture = _small_texture(sm.albedo_texture)
			sm.normal_enabled = false
			sm.normal_texture = null
			sm.metallic_texture = null
			sm.roughness_texture = null
			sm.metallic = minf(sm.metallic, 0.4)
			sm.roughness = maxf(sm.roughness, 0.45)
			sm.cull_mode = BaseMaterial3D.CULL_DISABLED
			mi.material_override = sm
		elif m == null:
			var fb := StandardMaterial3D.new()
			fb.albedo_color = fallback_col
			fb.roughness = 0.7
			fb.metallic = 0.25
			fb.cull_mode = BaseMaterial3D.CULL_DISABLED
			mi.material_override = fb


## Returns a Node3D in the weapon frame, or null if the asset can't be loaded.
## front_z/rear_z: muzzle tip and stock end; top_y: top of the model (receiver top).
static func build(weapon_key: String, front_z: float, rear_z: float, top_y: float) -> Node3D:
	var path := glb_path(weapon_key)
	var ps := _scene(path)
	if ps == null:
		return null
	var inst := ps.instantiate()
	var meshes: Array = []
	_collect(inst, Transform3D.IDENTITY, meshes)
	if meshes.is_empty():
		inst.queue_free()
		return null
	var pts := _vertices(meshes)
	if pts.size() < 3:
		inst.queue_free()
		return null
	var info := orientation(path, pts)
	var rot: Basis = info["rot"]
	var oriented := _bounds(_vertices(meshes, rot))
	var length := maxf(oriented.size.z, 1e-6)
	var s := absf(rear_z - front_z) / length
	var wrap := Node3D.new()
	wrap.name = "GLB_" + weapon_key
	var holder := Node3D.new()
	holder.name = "Model"
	wrap.add_child(holder)
	# Strip anything that is not geometry (cameras, lights, animation).
	for n in inst.find_children("*", "", true, false):
		if n is Camera3D or n is Light3D or n is AnimationPlayer:
			n.queue_free()
	holder.add_child(inst)
	var cx := oriented.position.x + oriented.size.x * 0.5
	# After rotation: front (muzzle) is at min z, top at max y.
	var origin := Vector3(-cx * s, top_y - (oriented.position.y + oriented.size.y) * s, front_z - oriented.position.z * s)
	holder.transform = Transform3D(rot * s, origin)
	_share_materials(meshes)
	for d in meshes:
		(d["mi"] as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	wrap.set_meta("glb_path", path)
	wrap.set_meta("glb_size", oriented.size * s)
	return wrap
