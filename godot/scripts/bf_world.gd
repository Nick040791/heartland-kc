extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const DestructibleProps = preload("res://scripts/destructible_props.gd")
const DebrisPool = preload("res://scripts/debris_pool.gd")
## Missouri Riverfront combined-arms Battlefield map ("heartland").
##
## Port of KC.buildBattlefield (js/world.js:2202-3331). Builds the 6 tactical
## sectors (ALPHA..FOXTROT), Missouri River & piers, highway, airfield runway,
## helipads, bunkers, watchtowers, cover nests, pine groves, 14 attachment
## caches, and full vehicle roster.

var landmarks: Dictionary = {}
var zones: Array = []
var spawn_points: Dictionary = {
	"player": [{"x": 120.0, "z": 135.0}, {"x": 110.0, "z": 137.0}, {"x": 130.0, "z": 137.0}],
	"enemy": [{"x": -50.0, "z": -173.0}, {"x": -40.0, "z": -175.0}, {"x": -60.0, "z": -175.0}],
}
var parked_spots: Array = [
	{"x": 106.0, "z": 132.0, "heading": PI, "color": 0x4a5a3a, "style": "humvee"},
	{"x": 134.0, "z": 132.0, "heading": PI, "color": 0x3b4d38, "style": "humvee"},
	{"x": 118.0, "z": 122.0, "heading": PI, "color": 0x5c5b46, "style": "tank"},
	{"x": 112.0, "z": 168.0, "heading": 0.0, "color": 0x46543c, "style": "humvee"},
	{"x": 134.0, "z": 168.0, "heading": PI, "color": 0x504a38, "style": "humvee"},
	{"x": 126.0, "z": 163.0, "heading": PI * 0.5, "color": 0x55573f, "style": "tank"},
	{"x": 24.0, "z": 36.0, "heading": 0.0, "color": 0x7b6d4c, "style": "humvee"},
	{"x": 34.0, "z": -12.0, "heading": 0.0, "color": 0x4b5340, "style": "tank"},
	{"x": 16.0, "z": -56.0, "heading": PI, "color": 0x4a5240, "style": "humvee"},
	{"x": 124.0, "z": -105.0, "heading": PI * 0.5, "color": 0x5c533e, "style": "humvee"},
	{"x": -102.0, "z": 96.0, "heading": 0.0, "color": 0x3a4a5c, "style": "suv"},
	{"x": -96.0, "z": 126.0, "heading": PI * 0.5, "color": 0x46543c, "style": "humvee"},
	{"x": -34.0, "z": -176.0, "heading": 0.0, "color": 0x3f4338, "style": "tank"},
	{"x": -46.0, "z": -172.0, "heading": 0.0, "color": 0x3d3632, "style": "humvee"},
	{"x": -58.0, "z": -172.0, "heading": 0.0, "color": 0x4a3230, "style": "armored"},
]
var vehicle_spots: Array = [
	{"type": "heli", "x": 148.0, "z": 134.0, "heading": 0.0, "color": 0x324634},
	{"type": "heli", "x": 84.0, "z": 152.0, "heading": 0.35, "color": 0x2a3f54},
	{"type": "heli", "x": -88.0, "z": -192.0, "heading": PI, "color": 0x423838},
	{"type": "plane", "x": 212.0, "z": 92.0, "heading": 0.0, "color": 0x7a8590},
	{"type": "plane", "x": 212.0, "z": -42.0, "heading": PI, "color": 0x5c6654},
	{"type": "boat", "boatKind": "gunboat", "x": -168.0, "z": 100.0, "heading": 0.0, "color": 0x3a4a58},
	{"type": "boat", "boatKind": "gunboat", "x": -168.0, "z": 121.0, "heading": 0.0, "color": 0x4a5846},
	{"type": "boat", "boatKind": "speedboat", "x": -152.0, "z": 18.0, "heading": PI * 0.5, "color": 0x3e4c3a},
	{"type": "boat", "boatKind": "gunboat", "x": -166.0, "z": -20.0, "heading": PI, "color": 0x524444},
	{"type": "boat", "boatKind": "speedboat", "x": -166.0, "z": -142.0, "heading": PI, "color": 0x384654},
]
var ped_spots: Array = []
var traffic_spots: Array = []
var attachment_pickups: Array = []
var watchtower_ladders: Array = []
var ew_relay_pos := Vector3(10.0, 0.0, -34.0)
var has_ew_relay := true
var updaters: Array = []

var terrain_min := Vector2(-158.0, -380.0)
var terrain_max := Vector2(422.0, 380.0)
var terrain_nx := 77
var terrain_nz := 97
var terrain_h: Array = []
var _col_body: StaticBody3D
var _elapsed := 0.0
var props: DestructibleProps = null
var _debris: DebrisPool = null
var debris_pool_node: Node = null


func build() -> void:
	for c in get_children():
		c.queue_free()
	landmarks.clear()
	zones.clear()
	attachment_pickups.clear()
	watchtower_ladders.clear()
	updaters.clear()

	_col_body = StaticBody3D.new()
	_col_body.name = "BFColliders"
	_col_body.collision_layer = 1
	_col_body.collision_mask = 1
	add_child(_col_body)
	props = DestructibleProps.new()
	props.name = "BFProps"
	add_child(props)
	props.setup()
	props.owner_world = self
	_debris = DebrisPool.new()
	_debris.name = "BFDebrisPool"
	add_child(_debris)
	debris_pool_node = _debris

	_build_terrain()
	_build_river_and_roads()
	_build_sectors()
	_build_zones()
	_build_cover_trees_attachments()


func update_world(dt: float) -> void:
	_elapsed += dt
	for fn in updaters:
		(fn as Callable).call(_elapsed)


func update_streaming(_px: float, _pz: float, _focus = null) -> void:
	pass


func set_area_focus(_focus) -> void:
	pass


func _build_terrain() -> void:
	var c_grass := WeaponsData.hex(0x3d4c30)
	var c_mud := WeaponsData.hex(0x5a503a)
	var c_sand := WeaponsData.hex(0x9b8d69)
	var c_rock := WeaponsData.hex(0x706c64)
	var c_bed := WeaponsData.hex(0x282824)

	terrain_h = []
	var colors: Array = []
	for iz in range(terrain_nz):
		var row: Array = []
		var crow: Array = []
		var wz := lerpf(terrain_min.y, terrain_max.y, float(iz) / float(terrain_nz - 1))
		for ix in range(terrain_nx):
			var wx := lerpf(terrain_min.x, terrain_max.x, float(ix) / float(terrain_nx - 1))
			var y := -0.05
			var col := c_grass
			var na := sin(wx * 0.042 + wz * 0.031) * 0.5 + cos(wx * 0.023 - wz * 0.052) * 0.5
			if na > 0.25:
				col = col.lerp(c_mud, (na - 0.25) * 0.6)
			if wx < -130.0:
				var t := clampf((-130.0 - wx) / 26.0, 0.0, 1.0)
				y = -0.05 - t * t * 1.75
				col = c_sand.lerp(c_bed, clampf((t - 0.35) / 0.65, 0.0, 1.0))
			elif wx < -118.0:
				col = col.lerp(c_sand, clampf((-118.0 - wx) / 12.0, 0.0, 1.0) * 0.72)
			else:
				var hill_h := 0.0
				if wx > 236.0:
					var et := clampf((wx - 236.0) / 68.0, 0.0, 1.0)
					hill_h = maxf(hill_h, et * et * (16.0 + sin(wz * 0.032) * 6.5 + cos(wx * 0.05 + wz * 0.02) * 4.5))
				if absf(wz) > 232.0:
					var nt := clampf((absf(wz) - 232.0) / 64.0, 0.0, 1.0)
					hill_h = maxf(hill_h, nt * nt * (14.0 + cos(wx * 0.035) * 5.5 + sin(wz * 0.045) * 3.5))
				for mound in [[-90.0, -74.0, 22.0, 2.4], [58.0, -80.0, 22.0, 2.8], [48.0, 82.0, 20.0, 2.2]]:
					var dx := wx - float(mound[0])
					var dz := wz - float(mound[1])
					var r := float(mound[2])
					var q := maxf(0.0, 1.0 - (dx * dx + dz * dz) / (r * r))
					hill_h = maxf(hill_h, float(mound[3]) * q * q)
				if hill_h > 0.05:
					y = -0.05 + hill_h
					col = col.lerp(c_rock, clampf(hill_h / 12.0, 0.0, 0.85))
			row.append(y)
			crow.append(col)
		terrain_h.append(row)
		colors.append(crow)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for iz in range(terrain_nz - 1):
		for ix in range(terrain_nx - 1):
			var p00 := _tpt(ix, iz)
			var p10 := _tpt(ix + 1, iz)
			var p01 := _tpt(ix, iz + 1)
			var p11 := _tpt(ix + 1, iz + 1)
			var c: Color = colors[iz][ix]
			for tri in [[p00, p10, p01], [p10, p11, p01]]:
				for v in tri:
					st.set_color(c)
					st.add_vertex(v)
	st.generate_normals()
	var gmesh := st.commit()
	var gmat := StandardMaterial3D.new()
	gmat.vertex_color_use_as_albedo = true
	gmat.roughness = 0.96
	gmat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var gmi := MeshInstance3D.new()
	gmi.name = "BFGround"
	gmi.mesh = gmesh
	gmi.material_override = gmat
	add_child(gmi)

	var col_s := CollisionShape3D.new()
	col_s.shape = gmesh.create_trimesh_shape()
	_col_body.add_child(col_s)


func _tpt(ix: int, iz: int) -> Vector3:
	var x := lerpf(terrain_min.x, terrain_max.x, float(ix) / float(terrain_nx - 1))
	var z := lerpf(terrain_min.y, terrain_max.y, float(iz) / float(terrain_nz - 1))
	return Vector3(x, float(terrain_h[iz][ix]), z)


func get_terrain_height(x: float, z: float) -> float:
	if terrain_h.is_empty():
		return 0.0
	if x < terrain_min.x or x > terrain_max.x or z < terrain_min.y or z > terrain_max.y:
		return 0.0
	var fx := ((x - terrain_min.x) / (terrain_max.x - terrain_min.x)) * float(terrain_nx - 1)
	var fz := ((z - terrain_min.y) / (terrain_max.y - terrain_min.y)) * float(terrain_nz - 1)
	var ix := clampi(int(fx), 0, terrain_nx - 2)
	var iz := clampi(int(fz), 0, terrain_nz - 2)
	var tx := fx - float(ix)
	var tz := fz - float(iz)
	var h00 := float(terrain_h[iz][ix])
	var h10 := float(terrain_h[iz][ix + 1])
	var h01 := float(terrain_h[iz + 1][ix])
	var h11 := float(terrain_h[iz + 1][ix + 1])
	return maxf(0.0, lerpf(lerpf(h00, h10, tx), lerpf(h01, h11, tx), tz))


func _mat(col_hex: int, rough: float = 0.88, metal: float = 0.12, alpha: float = 1.0, emit_hex: int = -1) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_hex, alpha)
	m.roughness = rough
	m.metallic = metal
	if alpha < 0.99:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	if emit_hex >= 0:
		m.emission_enabled = true
		m.emission = WeaponsData.hex(emit_hex)
		m.emission_energy_multiplier = 1.4
	return m


func _box(size: Vector3, mat: Material, pos: Vector3, rot_y: float = 0.0, collide: bool = false) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	mi.mesh = b
	mi.material_override = mat
	mi.position = pos
	mi.rotation.y = rot_y
	add_child(mi)
	if collide:
		var col := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = size
		col.shape = sh
		col.position = pos
		col.rotation.y = rot_y
		_col_body.add_child(col)
	return mi


func _cyl(rt: float, rb: float, h: float, segs: int, mat: Material, pos: Vector3, collide: bool = false) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = rt
	c.bottom_radius = rb
	c.height = h
	c.radial_segments = segs
	mi.mesh = c
	mi.material_override = mat
	mi.position = pos
	add_child(mi)
	if collide:
		var col := CollisionShape3D.new()
		var sh := CylinderShape3D.new()
		sh.radius = maxf(rt, rb)
		sh.height = h
		col.shape = sh
		col.position = pos
		_col_body.add_child(col)
	return mi


func _build_river_and_roads() -> void:
	_box(Vector3(320, 0.2, 780), _mat(0x242622, 0.98), Vector3(-310.0, -1.82, 0.0))
	_box(Vector3(316, 0.12, 780), _mat(0x13384f, 0.2, 0.35, 0.85), Vector3(-296.0, -0.16, 0.0))
	var concrete_d := _mat(0x6e7278, 0.9)
	for seg in [[-200.0, 74.0], [-80.0, 78.0], [205.0, 110.0]]:
		_box(Vector3(2.2, 1.4, float(seg[1])), concrete_d, Vector3(-133.0, 0.65, float(seg[0])), 0.0, true)

	var road_m := _mat(0x3b3f47, 0.92)
	_box(Vector3(14, 0.1, 460), road_m, Vector3(20.0, 0.03, 0.0))
	_box(Vector3(340, 0.1, 14), road_m, Vector3(20.0, 0.035, 0.0))
	var spur_m := _mat(0x454952, 0.95)
	_box(Vector3(108, 0.08, 10), spur_m, Vector3(72.0, 0.02, 145.0))
	_box(Vector3(82, 0.08, 10), spur_m, Vector3(-15.0, 0.02, -185.0))
	_box(Vector3(134, 0.08, 10), spur_m, Vector3(-45.0, 0.02, 110.0))
	_box(Vector3(134, 0.08, 10), spur_m, Vector3(85.0, 0.02, -105.0))
	_box(Vector3(165, 0.08, 10), spur_m, Vector3(105.0, 0.02, 25.0))


func _build_sectors() -> void:
	var conc := _mat(0x65696e, 0.88)
	var conc_d := _mat(0x4b4f54, 0.90)
	var metal := _mat(0x38414a, 0.52, 0.65)
	var rust := _mat(0x5d3928, 0.88, 0.35)
	var wood := _mat(0x5e4833, 0.92)
	var olive := _mat(0x475237, 0.86)
	var sandbag := _mat(0x8b7b59, 0.96)
	var hill_m := _mat(0x6f765a, 0.96)
	var hangar := _mat(0x606967, 0.78, 0.35)
	var c_red := _mat(0x7a322c, 0.78, 0.35)
	var c_blue := _mat(0x2b4a68, 0.78, 0.35)
	var c_olive := _mat(0x425134, 0.78, 0.35)
	var c_tan := _mat(0x8b7854, 0.78, 0.35)

	var add_sb := func(x: float, z: float, length: float = 6.0, along_z: bool = false) -> void:
		# Sandbag walls are destructible cover (lower HP than concrete).
		props.add_prop(Vector3(0.9 if along_z else length, 1.15, length if along_z else 0.9), Vector3(x, 0.575, z), 0.0, sandbag.albedo_color, 90.0)

	var add_bunker := func(x: float, z: float, w: float, d: float, h: float, door_side: String) -> void:
		var t := 0.65
		_box(Vector3(w + 0.5, 0.55, d + 0.5), conc_d, Vector3(x, h + 0.25, z), 0.0, true)
		_box(Vector3(w, 0.14, d), conc, Vector3(x, 0.05, z))
		# Walls are destructible props so RPG/vehicle fire can collapse the bunker.
		if door_side == "north":
			props.add_prop(Vector3(w * 0.34, h, t), Vector3(x - w * 0.33, h * 0.5, z - d * 0.5), 0.0, conc.albedo_color)
			props.add_prop(Vector3(w * 0.34, h, t), Vector3(x + w * 0.33, h * 0.5, z - d * 0.5), 0.0, conc.albedo_color)
		else:
			props.add_prop(Vector3(w, h, t), Vector3(x, h * 0.5, z - d * 0.5), 0.0, conc.albedo_color)
		if door_side == "south":
			props.add_prop(Vector3(w * 0.34, h, t), Vector3(x - w * 0.33, h * 0.5, z + d * 0.5), 0.0, conc.albedo_color)
			props.add_prop(Vector3(w * 0.34, h, t), Vector3(x + w * 0.33, h * 0.5, z + d * 0.5), 0.0, conc.albedo_color)
		else:
			props.add_prop(Vector3(w, h, t), Vector3(x, h * 0.5, z + d * 0.5), 0.0, conc.albedo_color)
		props.add_prop(Vector3(t, h, d), Vector3(x - w * 0.5, h * 0.5, z), 0.0, conc.albedo_color)
		props.add_prop(Vector3(t, h, d), Vector3(x + w * 0.5, h * 0.5, z), 0.0, conc.albedo_color)

	var add_tower := func(x: float, z: float) -> void:
		for ox in [-1.7, 1.7]:
			for oz in [-1.7, 1.7]:
				_box(Vector3(0.32, 8.9, 0.32), wood, Vector3(x + ox, 4.45, z + oz), 0.0, true)
		_box(Vector3(4.2, 0.35, 4.2), wood, Vector3(x, 6.1, z), 0.0, true)
		_box(Vector3(4.2, 0.9, 0.2), wood, Vector3(x, 6.72, z - 2.0), 0.0, true)
		_box(Vector3(4.2, 0.9, 0.2), wood, Vector3(x, 6.72, z + 2.0), 0.0, true)
		_box(Vector3(0.2, 0.9, 4.2), wood, Vector3(x - 2.0, 6.72, z), 0.0, true)
		_box(Vector3(0.2, 0.9, 4.2), wood, Vector3(x + 2.0, 6.72, z), 0.0, true)
		_box(Vector3(4.8, 0.28, 4.8), metal, Vector3(x, 8.9, z), 0.0, true)
		watchtower_ladders.append({"x": x, "z": z, "height": 6.28})

	var add_helipad := func(x: float, z: float) -> void:
		_cyl(8.5, 8.8, 0.2, 12, conc_d, Vector3(x, 0.08, z))
		var h_m := _mat(0xe6b43c, 0.9, 0.0, 1.0, 0xe6b43c)
		for ox in [-1.8, 1.8]:
			_box(Vector3(0.9, 0.04, 5.2), h_m, Vector3(x + ox, 0.21, z))
		_box(Vector3(4.2, 0.04, 0.9), h_m, Vector3(x, 0.21, z))

	# 1. ALPHA (OPFOR)
	add_bunker.call(-68.0, -198.0, 14.0, 10.0, 4.2, "south")
	add_bunker.call(-32.0, -198.0, 12.0, 9.0, 3.8, "south")
	add_tower.call(-82.0, -168.0)
	add_tower.call(-18.0, -168.0)
	# Long concrete blast walls become destructible segments.
	props.add_prop(Vector3(22, 3.0, 1.0), Vector3(-74.0, 1.5, -162.0), 0.0, conc_d.albedo_color, 200.0)
	props.add_prop(Vector3(22, 3.0, 1.0), Vector3(-26.0, 1.5, -162.0), 0.0, conc_d.albedo_color, 200.0)
	add_sb.call(-50.0, -169.0, 8.0, false)
	add_helipad.call(-88.0, -192.0)

	# 2. BRAVO (Artillery Ridge)
	_box(Vector3(22, 7.5, 42), hill_m, Vector3(182.0, 3.6, -105.0), 0.0, true)
	_box(Vector3(14, 4.2, 34), hill_m, Vector3(168.0, 2.0, -105.0), 0.0, true)
	for az in [-118.0, -92.0]:
		add_sb.call(132.0, az, 9.0, true)
		_box(Vector3(2.6, 1.1, 3.2), olive, Vector3(144.0, 0.9, az), 0.0, true)
		var b := _cyl(0.22, 0.32, 7.2, 6, metal, Vector3(139.5, 2.1, az))
		b.rotation.z = PI * 0.42
	add_bunker.call(154.0, -124.0, 10.0, 8.0, 3.6, "south")
	add_tower.call(158.0, -84.0)

	# 3. CHARLIE (Rail Depot)
	var wh_x := -26.0
	var wh_z := -22.0
	_box(Vector3(24, 0.5, 20), conc_d, Vector3(wh_x, 7.2, wh_z), 0.0, true)
	for ox in [-9.0, 9.0]:
		_box(Vector3(6, 7.0, 0.8), conc, Vector3(wh_x + ox, 3.5, wh_z - 9.6), 0.0, true)
		_box(Vector3(6, 7.0, 0.8), conc, Vector3(wh_x + ox, 3.5, wh_z + 9.6), 0.0, true)
	for oz in [-6.8, 6.8]:
		_box(Vector3(0.8, 7.0, 5.5), conc, Vector3(wh_x - 11.6, 3.5, wh_z + oz), 0.0, true)
		_box(Vector3(0.8, 7.0, 5.5), conc, Vector3(wh_x + 11.6, 3.5, wh_z + oz), 0.0, true)
	for bz in [-42.0, 8.0, 48.0]:
		_box(Vector3(3.4, 3.6, 14.5), c_red if bz == 8.0 else rust, Vector3(-52.0, 2.0, bz), 0.0, true)
	_box(Vector3(3.0, 2.9, 8.2), c_blue, Vector3(-16.0, 1.45, 22.0), 0.0, true)
	_box(Vector3(3.0, 2.9, 8.2), c_red, Vector3(-16.0, 4.35, 22.0), 0.0, true)
	_box(Vector3(8.2, 2.9, 3.0), c_olive, Vector3(24.0, 1.45, 26.0), 0.0, true)
	_box(Vector3(3.0, 2.9, 8.2), c_tan, Vector3(34.0, 1.45, -24.0), 0.0, true)
	_box(Vector3(8.2, 2.9, 3.0), c_blue, Vector3(-28.0, 1.45, 36.0), 0.0, true)
	add_sb.call(0.0, -16.0, 8.0, false)
	add_sb.call(0.0, 16.0, 8.0, false)
	add_sb.call(-16.0, 0.0, 8.0, true)
	add_sb.call(16.0, 0.0, 8.0, true)
	add_tower.call(-102.0, 38.0)

	# EW masts
	for mast in [[10.0, -34.0, 0xff4b4b], [-10.0, -34.0, 0xffb13b]]:
		_box(Vector3(2.2, 0.45, 2.2), conc_d, Vector3(float(mast[0]), 0.22, float(mast[1])), 0.0, true)
		_cyl(0.28, 0.44, 10.5, 6, metal, Vector3(float(mast[0]), 5.45, float(mast[1])))
		_box(Vector3(0.9, 0.9, 0.9), _mat(int(mast[2]), 0.4, 0.2, 1.0, int(mast[2])), Vector3(float(mast[0]), 11.2, float(mast[1])))

	# 4. DELTA (River Docks)
	for tz in [82.0, 100.0, 118.0]:
		_cyl(5.2, 5.2, 8.5, 10, conc, Vector3(-90.0, 4.25, tz), true)
		_cyl(5.4, 5.4, 0.5, 10, rust, Vector3(-90.0, 8.6, tz))
	_box(Vector3(46, 0.45, 12), wood, Vector3(-154.0, 0.14, 110.0), 0.0, true)
	_box(Vector3(38, 0.45, 9), wood, Vector3(-151.0, 0.14, -20.0), 0.0, true)
	_box(Vector3(36, 0.45, 9), wood, Vector3(-150.0, 0.14, -142.0), 0.0, true)
	add_bunker.call(-114.0, 134.0, 12.0, 9.0, 4.0, "north")

	# 5. ECHO (Allied FOB)
	_box(Vector3(26, 2.8, 1.0), conc_d, Vector3(96.0, 1.4, 118.0), 0.0, true)
	_box(Vector3(26, 2.8, 1.0), conc_d, Vector3(144.0, 1.4, 118.0), 0.0, true)
	_box(Vector3(20, 2.8, 1.0), conc_d, Vector3(120.0, 1.4, 118.0), 0.0, true)
	_box(Vector3(1.0, 2.8, 42), conc_d, Vector3(166.0, 1.4, 146.0), 0.0, true)
	_box(Vector3(22, 2.8, 1.0), conc_d, Vector3(109.0, 1.4, 174.0), 0.0, true)
	_box(Vector3(18, 2.8, 1.0), conc_d, Vector3(145.0, 1.4, 174.0), 0.0, true)
	_box(Vector3(1.0, 2.8, 24), conc_d, Vector3(96.0, 1.4, 130.0), 0.0, true)
	_box(Vector3(1.0, 2.8, 26), conc_d, Vector3(96.0, 1.4, 161.0), 0.0, true)
	add_bunker.call(146.0, 158.0, 12.0, 9.0, 4.0, "north")
	_box(Vector3(10, 3.4, 7), olive, Vector3(103.0, 1.7, 160.0), 0.0, true)
	add_tower.call(84.0, 124.0)
	add_tower.call(160.0, 124.0)
	add_helipad.call(148.0, 134.0)
	add_helipad.call(84.0, 152.0)

	# 6. FOXTROT (Airfield)
	_box(Vector3(24, 0.1, 190), _mat(0x292c30, 0.9), Vector3(212.0, 0.04, 25.0))
	_box(Vector3(1.0, 7.5, 22), hangar, Vector3(152.0, 3.75, 48.0), 0.0, true)
	_box(Vector3(18, 7.5, 1.0), hangar, Vector3(161.0, 3.75, 59.0), 0.0, true)
	_box(Vector3(18, 7.5, 1.0), hangar, Vector3(161.0, 3.75, 37.0), 0.0, true)
	_box(Vector3(19, 0.6, 23), conc_d, Vector3(161.0, 7.6, 48.0), 0.0, true)
	_box(Vector3(6.5, 11, 6.5), conc, Vector3(164.0, 5.5, 6.0), 0.0, true)
	_box(Vector3(8.2, 2.8, 8.2), _mat(0x1e4c44, 0.25, 0.7, 1.0, 0x267565), Vector3(164.0, 12.2, 6.0))
	_box(Vector3(8.8, 0.5, 8.8), metal, Vector3(164.0, 13.8, 6.0))


func _build_zones() -> void:
	var zdefs := [
		{"name": "ALPHA", "code": "A", "label": "NORTH FORTRESS", "x": -50.0, "z": -185.0, "owner": "enemy", "color": 0xd94a4a},
		{"name": "BRAVO", "code": "B", "label": "ARTILLERY RIDGE", "x": 145.0, "z": -105.0, "owner": "neutral", "color": 0x9aa4b2},
		{"name": "CHARLIE", "code": "C", "label": "RAIL DEPOT", "x": 0.0, "z": 0.0, "owner": "neutral", "color": 0x9aa4b2},
		{"name": "DELTA", "code": "D", "label": "RIVER DOCKS", "x": -110.0, "z": 110.0, "owner": "neutral", "color": 0x9aa4b2},
		{"name": "ECHO", "code": "E", "label": "FOB POLYGONE", "x": 120.0, "z": 145.0, "owner": "player", "color": 0x4a90d9},
		{"name": "FOXTROT", "code": "F", "label": "AIRFIELD", "x": 185.0, "z": 25.0, "owner": "neutral", "color": 0x9aa4b2},
	]
	var conc_d := _mat(0x4b4f54, 0.9)
	var metal := _mat(0x38414a, 0.5, 0.6)
	for zd in zdefs:
		var zx := float(zd["x"])
		var zz := float(zd["z"])
		var col_hex := int(zd["color"])
		var ring_m := _mat(col_hex, 0.8, 0.0, 0.45, col_hex)
		var ring := _cyl(18.0, 18.0, 0.08, 28, ring_m, Vector3(zx, 0.06, zz))
		_cyl(0.9, 1.1, 0.35, 8, conc_d, Vector3(zx, 0.175, zz))
		_cyl(0.12, 0.16, 9.5, 6, metal, Vector3(zx, 4.9, zz))
		var flag_m := _mat(col_hex, 0.6, 0.0, 1.0, col_hex)
		var flag := _box(Vector3(3.8, 2.2, 0.12), flag_m, Vector3(zx + 1.95, 8.2, zz))
		zones.append({
			"code": zd["code"], "name": zd["name"], "label": zd["label"],
			"x": zx, "z": zz, "y": 0.0, "radius": 18.0,
			"owner": zd["owner"],
			"progress": 1.0 if zd["owner"] == "player" else (-1.0 if zd["owner"] == "enemy" else 0.0),
			"ring": ring, "ring_mat": ring_m, "flag": flag, "flag_mat": flag_m,
		})
		landmarks[zd["name"]] = {"x": zx, "z": zz, "label": "%s · %s" % [zd["code"], zd["name"]]}


func _build_cover_trees_attachments() -> void:
	var conc_d := _mat(0x4b4f54, 0.9)
	for rb in [
		[14.0, -72.0, 6.5, 0.9], [26.0, -48.0, 6.5, 0.9], [14.0, 54.0, 6.5, 0.9], [26.0, 82.0, 6.5, 0.9],
		[-64.0, -6.0, 0.9, 6.5], [76.0, 6.0, 0.9, 6.5], [58.0, -58.0, 7.0, 0.9], [-58.0, 68.0, 7.0, 0.9],
	]:
		_box(Vector3(float(rb[2]), 1.15, float(rb[3])), conc_d, Vector3(float(rb[0]), 0.575, float(rb[1])), 0.0, true)

	var pine1 := _mat(0x223822, 0.94)
	var pine2 := _mat(0x2c4628, 0.94)
	var trunk := _mat(0x433322, 0.95)
	var rng := RandomNumberGenerator.new()
	rng.seed = 2026
	for gc in [[-95, -90], [-85, -35], [-80, 42], [72, -165], [88, -42], [76, 78], [-35, 168], [32, -140], [132, -32], [-108, -142]]:
		for i in range(6):
			var tx := float(gc[0]) + rng.randf_range(-20.0, 20.0)
			var tz := float(gc[1]) + rng.randf_range(-20.0, 20.0)
			if tx < -126.0 or tx > 192.0 or absf(tx - 20.0) < 12.0 or absf(tz) < 12.0:
				continue
			var h := rng.randf_range(3.8, 6.2)
			_cyl(0.22, 0.34, h * 0.45, 5, trunk, Vector3(tx, h * 0.22, tz), true)
			_cyl(0.0, rng.randf_range(1.8, 2.8), h * 0.65, 6, pine1 if i % 2 == 0 else pine2, Vector3(tx, h * 0.58, tz))
			_cyl(0.0, rng.randf_range(1.2, 2.0), h * 0.50, 6, pine2, Vector3(tx, h * 0.92, tz))

	var att_cols := {"scope": 0x4a90d9, "grip": 0x57e6c2, "silencer": 0x9aa4b2, "extmag": 0xffb13b}
	for a in [
		[112, 138, "scope"], [128, 138, "grip"], [116, 156, "silencer"], [124, 156, "extmag"],
		[-18, -18, "extmag"], [14, 14, "grip"], [140, -96, "scope"], [152, -116, "silencer"],
		[-102, 104, "grip"], [-116, 122, "extmag"], [174, 42, "scope"], [174, 12, "silencer"],
		[-42, -176, "extmag"], [-62, -192, "scope"],
	]:
		var col := int(att_cols[a[2]])
		var crate := _box(Vector3(0.7, 0.45, 0.5), _mat(col, 0.35, 0.45, 1.0, col), Vector3(float(a[0]), 0.7, float(a[1])))
		attachment_pickups.append({"x": float(a[0]), "z": float(a[1]), "y": 0.0, "type": a[2], "mesh": crate, "picked": false})
