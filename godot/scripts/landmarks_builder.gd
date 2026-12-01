extends RefCounted
const WeaponsData = preload("res://scripts/weapons_data.gd")
## Low-poly Kansas City iconic landmarks seated on real terrain elevation.
##
## Port of js/landmarks.js. Builds Power & Light, Kauffman Center, Union Station,
## Liberty Memorial (with animated flame), T-Mobile Center, River Market,
## 18th & Vine (with BBQ smoke), Westport, Crown Center, Bartle Hall,
## Berkley Riverfront, West Bottoms (Brewery silos + smokestack), Country Club
## Plaza (Giralda Tower + fountain), East Crossroads (Roasterie DC-3 airplane),
## and Columbus Park.


static func build(world: Node3D) -> void:
	var anchors: Dictionary = world.landmarks
	if anchors.is_empty():
		return

	var root := Node3D.new()
	root.name = "LandmarkModels"
	world.add_child(root)

	var stone := _mat(0x6b5c4d, 0.90, 0.05)
	var pale := _mat(0x8c7d68, 0.82, 0.05)
	var brick := _mat(0x55352f, 0.95)
	var dark_brick := _mat(0x3c2927, 0.96)
	var shell_mat := _mat(0xc9c3b3, 0.35, 0.32, 0x26323a, 0.28)
	var arena_mat := _mat(0x2b2d38, 0.38, 0.65)
	var glass_mat := _mat(0x243b4a, 0.18, 0.72, 0x162e3d, 0.35)
	var roof_mat := _mat(0x262830, 0.85)
	var dark_metal := _mat(0x24262d, 0.50, 0.65)
	var silo_mat := _mat(0xaab4c2, 0.28, 0.78)
	var plane_mat := _mat(0xd0d7e2, 0.25, 0.82)
	var grass_mat := _mat(0x283d2d, 0.98)
	var path_mat := _mat(0x57545a, 0.95)

	var gold_glow := _emissive(0xffc25e)
	var red_glow := _emissive(0xff4b3a)
	var teal_glow := _emissive(0x57e6c2)
	var pink_glow := _emissive(0xff5f8f)
	var green_glow := _emissive(0x35e06c)
	var warm_win := _emissive(0xffcf85)

	var col_body := StaticBody3D.new()
	col_body.name = "LandmarkColliders"
	root.add_child(col_body)

	# 1. Power & Light
	if anchors.has("Power & Light"):
		var a: Dictionary = anchors["Power & Light"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box(root, Vector3(26, 0.1, 26), _mat(0x242128, 0.85), Vector3(cx, gy + 0.06, cz))
		_box(root, Vector3(2.4, 2.4, 2.4), green_glow, Vector3(cx + 10.2, gy + 25.5, cz + 3.0))
		_sign(root, "POWER & LIGHT", 0xffb13b, Vector3(cx, gy + 9.2, cz - 6.4), 0.0, 26)
		_sign(root, "H&R BLOCK HQ", 0x35e06c, Vector3(cx + 11.5, gy + 21.0, cz + 3.0), -PI * 0.5, 22)

	# 2. Kauffman Center
	if anchors.has("Kauffman Center"):
		var a: Dictionary = anchors["Kauffman Center"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box_col(root, col_body, Vector3(26, 4.0, 20), glass_mat, Vector3(cx, gy + 2.0, cz))
		_box(root, Vector3(27, 0.3, 21), pale, Vector3(cx, gy + 4.15, cz))
		_box(root, Vector3(24, 0.12, 18), teal_glow, Vector3(cx, gy + 4.32, cz))
		for sx in [-4.7, 4.7]:
			var shell := MeshInstance3D.new()
			var sp := SphereMesh.new()
			sp.radius = 8.6
			sp.height = 14.0
			sp.radial_segments = 14
			sp.rings = 6
			shell.mesh = sp
			shell.material_override = shell_mat
			shell.position = Vector3(cx + sx, gy + 4.3, cz)
			shell.rotation.y = 0.38 if sx < 0.0 else -0.38
			shell.scale = Vector3(1.22, 0.92, 1.05)
			root.add_child(shell)
		_sign(root, "KAUFFMAN CENTER", 0x57e6c2, Vector3(cx, gy + 3.1, cz + 10.4), 0.0, 28)

	# 3. Union Station
	if anchors.has("Union Station"):
		var a: Dictionary = anchors["Union Station"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box_col(root, col_body, Vector3(28, 10, 14), stone, Vector3(cx, gy + 5.0, cz))
		_box_col(root, col_body, Vector3(10, 18, 11), pale, Vector3(cx, gy + 9.0, cz + 1.0))
		_box(root, Vector3(29, 0.5, 15), roof_mat, Vector3(cx, gy + 10.25, cz))
		for ox in [-11.5, -6.5, 0.0, 6.5, 11.5]:
			_box(root, Vector3(1.1, 10, 1.1), pale, Vector3(cx + ox, gy + 5.0, cz - 7.2))
		for ox in [-8.2, 0.0, 8.2]:
			_box(root, Vector3(4.2, 5.5, 0.2), warm_win, Vector3(cx + ox, gy + 5.2, cz - 7.15))
		_sign(root, "UNION STATION", 0xffc77a, Vector3(cx, gy + 11.6, cz - 7.4), PI, 30)

	# 4. Liberty Memorial (animated eternal flame + point light)
	if anchors.has("Liberty Memorial"):
		var a: Dictionary = anchors["Liberty Memorial"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box(root, Vector3(27, 0.12, 27), grass_mat, Vector3(cx, gy + 0.08, cz))
		_box(root, Vector3(2.2, 0.08, 26), path_mat, Vector3(cx, gy + 0.14, cz))
		_box(root, Vector3(26, 0.08, 2.2), path_mat, Vector3(cx, gy + 0.14, cz))
		_box_col(root, col_body, Vector3(8, 4, 8), stone, Vector3(cx, gy + 2.0, cz))
		_box(root, Vector3(5.5, 3, 5.5), pale, Vector3(cx, gy + 4.8, cz))
		_cyl_col(root, col_body, 1.7, 2.3, 31.0, pale, Vector3(cx, gy + 22.0, cz), 8)
		_box(root, Vector3(5.2, 2.2, 5.2), pale, Vector3(cx, gy + 38.6, cz))
		_box(root, Vector3(3.2, 1.4, 3.2), stone, Vector3(cx, gy + 40.4, cz))
		var flame := _cone(root, 1.25, 4.0, _emissive(0xff8a2a), Vector3(cx, gy + 43.2, cz), 7)
		var f_light := OmniLight3D.new()
		f_light.light_color = WeaponsData.hex(0xff7b2a)
		f_light.light_energy = 4.0
		f_light.omni_range = 45.0
		f_light.position = Vector3(cx, gy + 43.5, cz)
		root.add_child(f_light)
		world.updaters.append(func(t: float) -> void:
			var f := 0.85 + sin(t * 9.2) * 0.09 + sin(t * 17.7) * 0.05
			flame.scale = Vector3(f, 0.85 + sin(t * 7.1) * 0.15, f)
			flame.rotation.y = t * 0.7
			f_light.light_energy = 3.6 + sin(t * 10.5) * 0.8
		)
		_sign(root, "LIBERTY MEMORIAL", 0xffb13b, Vector3(cx, gy + 6.2, cz - 9.6), PI, 28)

	# 5. T-Mobile Center
	if anchors.has("T-Mobile Center"):
		var a: Dictionary = anchors["T-Mobile Center"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_cyl_col(root, col_body, 13.0, 13.0, 11.0, arena_mat, Vector3(cx, gy + 5.5, cz), 16)
		_cyl(root, 11.4, 13.2, 2.8, roof_mat, Vector3(cx, gy + 12.2, cz), 16)
		var ring := MeshInstance3D.new()
		var tor := TorusMesh.new()
		tor.inner_radius = 12.95
		tor.outer_radius = 13.25
		tor.rings = 32
		tor.ring_segments = 4
		ring.mesh = tor
		ring.material_override = pink_glow
		ring.position = Vector3(cx, gy + 10.8, cz)
		root.add_child(ring)
		_sign(root, "T-MOBILE CENTER", 0xff5f8f, Vector3(cx, gy + 7.3, cz + 13.4), 0.0, 32)

	# 6. River Market
	if anchors.has("River Market"):
		var a: Dictionary = anchors["River Market"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		var canopies := [red_glow, teal_glow, gold_glow, pink_glow]
		for i in range(4):
			var sx := cx - 7.5 + float(i % 2) * 5.0
			var sz := cz + 2.0 + float(i / 2) * 5.0
			var sy: float = world.get_terrain_height(sx, sz)
			_box_col(root, col_body, Vector3(3.8, 0.9, 2.6), brick, Vector3(sx, sy + 0.45, sz))
			_box(root, Vector3(4.3, 0.18, 3.1), canopies[i], Vector3(sx, sy + 1.8, sz))
		_sign(root, "RIVER MARKET", 0x57e6c2, Vector3(cx, gy + 6.2, cz + 12.0), 0.0, 28)

	# 7. 18th & Vine (Arthur Bryant's & Gates BBQ)
	if anchors.has("18th & Vine"):
		var a: Dictionary = anchors["18th & Vine"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box(root, Vector3(8.6, 0.45, 10.6), red_glow, Vector3(cx + 7.0, gy + 7.35, cz + 6.0))
		_cyl(root, 0.45, 0.55, 3.2, dark_brick, Vector3(cx - 1.2, gy + 8.8, cz - 6.5), 6)
		_add_smoke_plume(root, world, Vector3(cx - 1.2, gy + 10.5, cz - 6.5), 1.0)
		_box_col(root, col_body, Vector3(12, 2.6, 0.5), dark_brick, Vector3(cx, gy + 1.3, cz + 7.4))
		_sign(root, "18TH & VINE", 0xff5f8f, Vector3(cx, gy + 3.5, cz + 7.2), 0.0, 26)

	# 8. Crossroads Arts / Westport canopy
	if anchors.has("Crossroads Arts"):
		var a: Dictionary = anchors["Crossroads Arts"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box(root, Vector3(7.2, 0.32, 4.4), teal_glow, Vector3(cx - 2.5, gy + 3.9, cz + 8.5))
		for ox in [-5.2, 0.2]:
			_cyl(root, 0.14, 0.14, 3.7, pale, Vector3(cx + ox, gy + 1.95, cz + 8.5), 5)
		_sign(root, "CROSSROADS ARTS", 0xffb13b, Vector3(cx, gy + 6.0, cz + 12.5), 0.0, 26)

	# 9. Crown Center
	if anchors.has("Crown Center"):
		var a: Dictionary = anchors["Crown Center"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box(root, Vector3(4.0, 2.6, 8.0), glass_mat, Vector3(cx, gy + 18.5, cz + 1.0))
		_sign(root, "CROWN CENTER", 0xffb13b, Vector3(cx, gy + 5.5, cz + 15.2), 0.0, 28)

	# 10. Bartle Hall (4 Sky Stations)
	if anchors.has("Bartle Hall"):
		var a: Dictionary = anchors["Bartle Hall"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		_box_col(root, col_body, Vector3(27, 7, 22), arena_mat, Vector3(cx, gy + 3.5, cz))
		var blue_glow := _emissive(0x65b8ff)
		for ox in [-9.5, -3.2, 3.2, 9.5]:
			_cyl(root, 0.85, 1.35, 34.0, pale, Vector3(cx + ox, gy + 20.5, cz), 6)
			_box(root, Vector3(3.4, 2.2, 1.6), blue_glow, Vector3(cx + ox, gy + 35.5, cz))
		_sign(root, "BARTLE HALL", 0x65b8ff, Vector3(cx, gy + 5.6, cz + 11.4), 0.0, 28)

	# 11. West Bottoms (Boulevard Brewing Silos + Smokestack)
	if anchors.has("West Bottoms"):
		var a: Dictionary = anchors["West Bottoms"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		for i in range(4):
			_cyl(root, 1.25, 1.25, 11.5, silo_mat, Vector3(cx + 4.5 + float(i % 2) * 3.1, gy + 5.8, cz - 8.5 + float(i / 2) * 3.1), 8)
		_cyl_col(root, col_body, 0.75, 1.1, 24.0, brick, Vector3(cx - 11.0, gy + 12.0, cz - 10.0), 8)
		_add_smoke_plume(root, world, Vector3(cx - 11.0, gy + 24.3, cz - 10.0), 1.35)
		_sign(root, "WEST BOTTOMS", 0xffb13b, Vector3(cx - 2.0, gy + 10.6, cz + 7.7), 0.0, 26)

	# 12. East Crossroads (Roasterie DC-3 Airplane with spinning propellers)
	if anchors.has("East Crossroads"):
		var a: Dictionary = anchors["East Crossroads"]
		var cx := float(a["x"])
		var cz := float(a["z"])
		var gy: float = world.get_terrain_height(cx, cz)
		var plane_grp := Node3D.new()
		plane_grp.position = Vector3(cx - 6.0, gy + 12.2, cz - 5.0)
		plane_grp.rotation = Vector3(0.24, 0.45, -0.08)
		root.add_child(plane_grp)
		var fuse := _cyl(plane_grp, 0.68, 0.48, 8.6, plane_mat, Vector3.ZERO, 8)
		fuse.rotation.x = PI * 0.5
		_box(plane_grp, Vector3(11.2, 0.16, 1.65), plane_mat, Vector3(0.0, -0.1, -0.6))
		_box(plane_grp, Vector3(0.16, 1.8, 1.4), red_glow, Vector3(0.0, 0.9, 3.6))
		_box(plane_grp, Vector3(3.4, 0.12, 1.0), plane_mat, Vector3(0.0, 0.2, 3.7))
		var props: Array = []
		for wx in [-2.4, 2.4]:
			var eng := _cyl(plane_grp, 0.36, 0.32, 1.4, plane_mat, Vector3(wx, -0.15, -1.35), 6)
			eng.rotation.x = PI * 0.5
			var prop := _box(plane_grp, Vector3(1.45, 0.14, 0.04), dark_metal, Vector3(wx, -0.15, -2.08))
			props.append(prop)
		_cyl(root, 0.12, 0.18, 3.2, dark_metal, Vector3(cx - 6.0, gy + 10.6, cz - 5.0), 4)
		world.updaters.append(func(t: float) -> void:
			for pr in props:
				(pr as Node3D).rotation.z = t * 14.0
		)
		_sign(root, "EAST CROSSROADS", 0xff5f8f, Vector3(cx, gy + 5.6, cz + 11.8), 0.0, 26)

	# 13. City Hall / Municipal Auditorium / Columbus Park / Ilus Davis Park / Washington Square Park
	for extra_name in ["City Hall", "Municipal Auditorium", "Columbus Park", "Ilus Davis Park", "Washington Square Park"]:
		if anchors.has(extra_name):
			var a: Dictionary = anchors[extra_name]
			var cx := float(a["x"])
			var cz := float(a["z"])
			var gy: float = world.get_terrain_height(cx, cz)
			_sign(root, extra_name.to_upper(), 0x57e6c2, Vector3(cx, gy + 8.0, cz + 12.0), 0.0, 24)


static func _mat(col_hex: int, rough: float = 0.85, metal: float = 0.0, emit_hex: int = -1, emit_e: float = 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_hex)
	m.roughness = rough
	m.metallic = metal
	if emit_hex >= 0:
		m.emission_enabled = true
		m.emission = WeaponsData.hex(emit_hex)
		m.emission_energy_multiplier = emit_e
	return m


static func _emissive(col_hex: int) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_hex)
	m.emission_enabled = true
	m.emission = WeaponsData.hex(col_hex)
	m.emission_energy_multiplier = 1.6
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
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


static func _box_col(parent: Node3D, col_body: StaticBody3D, size: Vector3, mat: Material, pos: Vector3) -> MeshInstance3D:
	var mi := _box(parent, size, mat, pos)
	var col := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = size
	col.shape = sh
	col.position = pos
	col_body.add_child(col)
	return mi


static func _cyl(parent: Node3D, rt: float, rb: float, h: float, mat: Material, pos: Vector3, segs: int = 8) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = rt
	c.bottom_radius = rb
	c.height = h
	c.radial_segments = segs
	c.rings = 1
	mi.mesh = c
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi


static func _cyl_col(parent: Node3D, col_body: StaticBody3D, rt: float, rb: float, h: float, mat: Material, pos: Vector3, segs: int = 8) -> MeshInstance3D:
	var mi := _cyl(parent, rt, rb, h, mat, pos, segs)
	var col := CollisionShape3D.new()
	var sh := CylinderShape3D.new()
	sh.radius = maxf(rt, rb)
	sh.height = h
	col.shape = sh
	col.position = pos
	col_body.add_child(col)
	return mi


static func _cone(parent: Node3D, r: float, h: float, mat: Material, pos: Vector3, segs: int = 7) -> MeshInstance3D:
	return _cyl(parent, 0.0, r, h, mat, pos, segs)


static func _sign(parent: Node3D, text: String, col_hex: int, pos: Vector3, rot_y: float, font_px: int = 24) -> Label3D:
	var lbl := Label3D.new()
	lbl.text = text
	lbl.modulate = WeaponsData.hex(col_hex)
	lbl.font_size = font_px * 3
	lbl.pixel_size = 0.025
	lbl.outline_size = 6
	lbl.outline_modulate = Color(0.04, 0.05, 0.08, 0.9)
	lbl.position = pos
	lbl.rotation.y = rot_y
	parent.add_child(lbl)
	return lbl


static func _add_smoke_plume(parent: Node3D, world: Node3D, origin: Vector3, sc: float) -> void:
	var grp := Node3D.new()
	grp.position = origin
	parent.add_child(grp)
	var pmat := StandardMaterial3D.new()
	pmat.albedo_color = WeaponsData.hex(0xd8d2c9, 0.42)
	pmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pmat.roughness = 1.0
	var puffs: Array = []
	for i in range(4):
		var mi := MeshInstance3D.new()
		var sp := SphereMesh.new()
		sp.radius = 0.42 * sc
		sp.height = 0.72 * sc
		sp.radial_segments = 6
		sp.rings = 3
		mi.mesh = sp
		mi.material_override = pmat
		grp.add_child(mi)
		puffs.append({"mesh": mi, "phase": float(i) * 0.25})
	world.updaters.append(func(t: float) -> void:
		for p in puffs:
			var ph := float(p["phase"])
			var cyc := fmod(t * 0.42 + ph, 1.0)
			var m: Node3D = p["mesh"]
			m.position = Vector3(sin(t * 1.4 + ph * 6.0) * 0.35 * cyc, cyc * 3.8 * sc, cos(t * 1.1 + ph * 6.0) * 0.35 * cyc)
			var s := (0.55 + cyc * 1.35) * (1.0 - cyc * 0.35)
			m.scale = Vector3.ONE * s
			m.rotation.y = t * 0.8 + ph * 3.0
	)
