extends RefCounted
const WeaponsData = preload("res://scripts/weapons_data.gd")
## Street props and atmospheric skyline clouds for Downtown KC.
##
## Port of js/props.js. Places street benches, hydrants, dumpsters, transit
## shelters along major roads and adds drifting low-poly volumetric clouds.


static func build(world: Node3D) -> void:
	var root := Node3D.new()
	root.name = "Props"
	world.add_child(root)

	var rng := RandomNumberGenerator.new()
	rng.seed = 20261201

	var dark_metal := _mat(0x24232a, 0.50, 0.72)
	var hydrant_mat := _mat(0xa8322a, 0.65, 0.25)
	var wood_mat := _mat(0x4a3427, 0.95)
	var dumpster_mat := _mat(0x264b3b, 0.85, 0.20)
	var glass_mat := _mat(0x6ea8c9, 0.25, 0.50, 0.45)

	var col_body := StaticBody3D.new()
	col_body.name = "PropColliders"
	root.add_child(col_body)

	# Place street props along ped_spots (sampled along real roads).
	var spots: Array = world.ped_spots if world.get("ped_spots") != null else []
	var max_props := mini(spots.size(), 90)
	for i in range(0, max_props, 3):
		var sp: Dictionary = spots[i]
		var x := float(sp["x"]) + rng.randf_range(-2.5, 2.5)
		var z := float(sp["z"]) + rng.randf_range(-2.5, 2.5)
		var y: float = world.get_terrain_height(x, z)
		var roll := i % 9
		if roll == 0:
			_add_hydrant(root, col_body, hydrant_mat, Vector3(x, y, z))
		elif roll == 3:
			_add_bench(root, col_body, wood_mat, dark_metal, Vector3(x, y, z), rng.randf_range(0.0, PI))
		elif roll == 6:
			_add_dumpster(root, col_body, dumpster_mat, dark_metal, Vector3(x, y, z), rng.randf_range(0.0, PI))

	# Streetcar transit shelters near Power & Light and Union Station.
	for anchor_name in ["Power & Light", "Union Station", "Kauffman Center", "River Market"]:
		if world.landmarks.has(anchor_name):
			var a: Dictionary = world.landmarks[anchor_name]
			var sx := float(a["x"]) + 10.0
			var sz := float(a["z"]) + 14.0
			var sy: float = world.get_terrain_height(sx, sz)
			_add_shelter(root, col_body, dark_metal, glass_mat, Vector3(sx, sy, sz))

	# 16 drifting low-poly clouds.
	var cloud_mat := _mat(0xdce4f2, 0.95, 0.0, 0.55)
	var clouds: Array = []
	for i in range(16):
		var cg := Node3D.new()
		var puffs := rng.randi_range(3, 5)
		for p in range(puffs):
			var mi := MeshInstance3D.new()
			var sp := SphereMesh.new()
			sp.radius = rng.randf_range(6.0, 11.0)
			sp.height = sp.radius * 0.9
			sp.radial_segments = 6
			sp.rings = 3
			mi.mesh = sp
			mi.material_override = cloud_mat
			mi.position = Vector3((float(p) - 1.5) * rng.randf_range(5.5, 8.5), rng.randf_range(-1.2, 1.8), rng.randf_range(-3.5, 3.5))
			mi.scale = Vector3(1.3, 0.52, 1.0)
			cg.add_child(mi)
		var ang := (float(i) / 16.0) * TAU
		var dist := rng.randf_range(120.0, 480.0)
		cg.position = Vector3(cos(ang) * dist, rng.randf_range(125.0, 165.0), sin(ang) * dist)
		root.add_child(cg)
		clouds.append({"node": cg, "speed": rng.randf_range(1.2, 2.4)})

	world.updaters.append(func(t: float) -> void:
		for c in clouds:
			var n: Node3D = c["node"]
			n.position.x = fmod(n.position.x + float(c["speed"]) * 0.016 + 600.0, 1200.0) - 600.0
			n.position.y += sin(t * 0.3 + n.position.z * 0.01) * 0.002
	)


static func _mat(col_hex: int, rough: float = 0.85, metal: float = 0.0, alpha: float = 1.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_hex, alpha)
	m.roughness = rough
	m.metallic = metal
	if alpha < 0.99:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	return m


static func _box(parent: Node3D, size: Vector3, mat: Material, pos: Vector3) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi


static func _col_box(col_body: StaticBody3D, size: Vector3, pos: Vector3) -> void:
	var col := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = size
	col.shape = sh
	col.position = pos
	col_body.add_child(col)


static func _add_hydrant(root: Node3D, col_body: StaticBody3D, mat: Material, pos: Vector3) -> void:
	var g := Node3D.new()
	g.position = pos
	root.add_child(g)
	var base := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.16
	c.bottom_radius = 0.20
	c.height = 0.65
	c.radial_segments = 6
	base.mesh = c
	base.material_override = mat
	base.position.y = 0.33
	g.add_child(base)
	_box(g, Vector3(0.50, 0.10, 0.10), mat, Vector3(0.0, 0.45, 0.0))
	_col_box(col_body, Vector3(0.5, 0.9, 0.5), pos + Vector3(0.0, 0.45, 0.0))


static func _add_bench(root: Node3D, col_body: StaticBody3D, wood: Material, metal: Material, pos: Vector3, ry: float) -> void:
	var g := Node3D.new()
	g.position = pos
	g.rotation.y = ry
	root.add_child(g)
	_box(g, Vector3(2.0, 0.12, 0.55), wood, Vector3(0.0, 0.48, 0.0))
	_box(g, Vector3(2.0, 0.45, 0.10), wood, Vector3(0.0, 0.75, -0.22))
	for ox in [-0.75, 0.75]:
		_box(g, Vector3(0.10, 0.48, 0.50), metal, Vector3(ox, 0.24, 0.0))
	_col_box(col_body, Vector3(1.8, 0.9, 0.8), pos + Vector3(0.0, 0.45, 0.0))


static func _add_dumpster(root: Node3D, col_body: StaticBody3D, mat: Material, lid_mat: Material, pos: Vector3, ry: float) -> void:
	var g := Node3D.new()
	g.position = pos
	g.rotation.y = ry
	root.add_child(g)
	_box(g, Vector3(2.1, 1.3, 1.4), mat, Vector3(0.0, 0.65, 0.0))
	_box(g, Vector3(2.2, 0.12, 1.5), lid_mat, Vector3(0.0, 1.35, 0.0))
	_col_box(col_body, Vector3(2.1, 1.4, 1.4), pos + Vector3(0.0, 0.7, 0.0))


static func _add_shelter(root: Node3D, col_body: StaticBody3D, metal: Material, glass: Material, pos: Vector3) -> void:
	var g := Node3D.new()
	g.position = pos
	root.add_child(g)
	_box(g, Vector3(3.4, 0.12, 1.6), metal, Vector3(0.0, 2.55, 0.0))
	_box(g, Vector3(3.2, 2.4, 0.08), glass, Vector3(0.0, 1.3, -0.7))
	for ox in [-1.5, 1.5]:
		_box(g, Vector3(0.1, 2.5, 0.1), metal, Vector3(ox, 1.25, -0.7))
		_box(g, Vector3(0.1, 2.5, 0.1), metal, Vector3(ox, 1.25, 0.7))
	var lbl := Label3D.new()
	lbl.text = "KC STREETCAR"
	lbl.modulate = WeaponsData.hex(0x57e6c2)
	lbl.font_size = 36
	lbl.pixel_size = 0.015
	lbl.position = Vector3(0.0, 2.4, 0.82)
	g.add_child(lbl)
	_col_box(col_body, Vector3(3.4, 2.6, 1.6), pos + Vector3(0.0, 1.3, 0.0))
