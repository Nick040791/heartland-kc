extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const DestructibleProps = preload("res://scripts/destructible_props.gd")
const DebrisPool = preload("res://scripts/debris_pool.gd")
## Data-driven Battlefield Arena map builder.
##
## Port of KC.buildArenaMap (js/maps.js). Reads res://data/arena_maps.json
## and builds any of the 6 arena theatres: north_sea, quarry, crossroads,
## kharkiv, guam, yellow_sea.

const ARENA_PATH := "res://data/arena_maps.json"

var map_id := "quarry"
var def: Dictionary = {}
var landmarks: Dictionary = {}
var zones: Array = []
var spawn_points: Dictionary = {"player": [], "enemy": []}
var parked_spots: Array = []
var vehicle_spots: Array = []
var ped_spots: Array = []
var traffic_spots: Array = []
var attachment_pickups: Array = []
var watchtower_ladders: Array = []
var ew_relay_pos := Vector3.ZERO
var has_ew_relay := false
var updaters: Array = []

var terrain_min := Vector2.ZERO
var terrain_max := Vector2.ZERO
var terrain_n := 2
var terrain_h: Array = []
var _col_body: StaticBody3D
var props: DestructibleProps = null
var _debris: DebrisPool = null
var debris_pool_node: Node = null
var _elapsed := 0.0


static func load_all_defs() -> Dictionary:
	var f := FileAccess.open(ARENA_PATH, FileAccess.READ)
	if f == null:
		return {}
	var txt := f.get_as_text()
	f.close()
	var parsed = JSON.parse_string(txt)
	return parsed if typeof(parsed) == TYPE_DICTIONARY else {}


func build_map(id: String) -> bool:
	map_id = id
	var all := load_all_defs()
	var defs: Dictionary = all.get("defs", {})
	if not defs.has(id):
		push_error("ArenaWorld: unknown map_id '%s'" % id)
		return false
	def = defs[id]

	for c in get_children():
		c.queue_free()
	landmarks.clear()
	zones.clear()
	attachment_pickups.clear()
	watchtower_ladders.clear()
	updaters.clear()

	_col_body = StaticBody3D.new()
	_col_body.name = "ArenaColliders"
	_col_body.collision_layer = 1
	_col_body.collision_mask = 1
	add_child(_col_body)
	props = DestructibleProps.new()
	props.name = "ArenaProps"
	add_child(props)
	props.setup()
	props.owner_world = self
	_debris = DebrisPool.new()
	_debris.name = "ArenaDebrisPool"
	add_child(_debris)
	debris_pool_node = _debris

	var rng := RandomNumberGenerator.new()
	rng.seed = int(def.get("seed", 2026))

	var span := float(def.get("size", 280.0))
	var bounds := float(def.get("bounds", 120.0))
	var hilliness := float(def.get("hilliness", 0.0))
	var ocean_deck := bool(def.get("oceanDeck", false))
	var has_coastal := def.has("coastalWaterX")
	var coastal_x := float(def.get("coastalWaterX", -9999.0))

	_build_terrain(span, bounds, hilliness, ocean_deck, has_coastal, coastal_x, rng)
	_build_water_and_runway(span, bounds, ocean_deck, has_coastal, coastal_x)
	_build_roads(def.get("roads", []))
	_build_perimeter(bounds, float(def.get("wallHeight", 3.4)), ocean_deck, has_coastal)
	_build_structures(rng)
	_build_zones()
	_build_attachments()
	_build_spawns(bounds)
	return true


func update_world(dt: float) -> void:
	_elapsed += dt
	for fn in updaters:
		(fn as Callable).call(_elapsed)


func update_streaming(_px: float, _pz: float, _focus = null) -> void:
	pass


func set_area_focus(_focus) -> void:
	pass


# ---------------------------------------------------------------- terrain ----
func _build_terrain(span: float, bounds: float, hilliness: float, ocean_deck: bool, has_coastal: bool, coastal_x: float, rng: RandomNumberGenerator) -> void:
	var segs := 44
	terrain_n = segs + 1
	var half := span * 0.5
	terrain_min = Vector2(-half, -half)
	terrain_max = Vector2(half, half)

	var base_c := WeaponsData.hex(int(def.get("groundColor", 0x3b482e)))
	var alt_c := WeaponsData.hex(int(def.get("groundColorAlt", 0x2f3a25)))

	terrain_h = []
	var colors: Array = []
	for iz in range(terrain_n):
		var row: Array = []
		var crow: Array = []
		var wz := lerpf(-half, half, float(iz) / float(segs))
		for ix in range(terrain_n):
			var wx := lerpf(-half, half, float(ix) / float(segs))
			var edge := maxf(absf(wx), absf(wz)) / maxf(1.0, bounds)
			var in_water := has_coastal and wx < coastal_x - 2.0
			var y := 0.0
			if in_water:
				var d := minf(1.0, (coastal_x - 2.0 - wx) / 30.0)
				y = -0.35 - d * 2.2
			elif hilliness > 0.0 and not ocean_deck:
				y = sin(wx * 0.032) * cos(wz * 0.028) * hilliness + sin(wx * 0.075 + wz * 0.06) * (hilliness * 0.35)
				if absf(wx) < 30.0 and absf(wz) < 30.0:
					y *= 0.25
			if not ocean_deck and not in_water:
				y += maxf(0.0, edge - 0.86) * 9.0
			row.append(y)
			var drift := sin(wx * 0.045 + wz * 0.032) * 0.5 + cos(wx * 0.025 - wz * 0.055) * 0.5
			var t_col := clampf(0.5 + drift * 0.35 + clampf(y / 14.0, -0.15, 0.25), 0.0, 1.0)
			var c := base_c.lerp(alt_c, t_col)
			c.a = 1.0
			crow.append(c)
		terrain_h.append(row)
		colors.append(crow)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for iz in range(segs):
		for ix in range(segs):
			var p00 := _tpt(ix, iz)
			var p10 := _tpt(ix + 1, iz)
			var p01 := _tpt(ix, iz + 1)
			var p11 := _tpt(ix + 1, iz + 1)
			var c00: Color = colors[iz][ix]
			var c10: Color = colors[iz][ix + 1]
			var c01: Color = colors[iz + 1][ix]
			var c11: Color = colors[iz + 1][ix + 1]
			st.set_color(c00); st.add_vertex(p00)
			st.set_color(c10); st.add_vertex(p10)
			st.set_color(c01); st.add_vertex(p01)
			st.set_color(c10); st.add_vertex(p10)
			st.set_color(c11); st.add_vertex(p11)
			st.set_color(c01); st.add_vertex(p01)
	st.index()
	st.generate_normals()
	var gmesh := st.commit()
	var gmat := StandardMaterial3D.new()
	gmat.vertex_color_use_as_albedo = true
	gmat.roughness = 0.96
	gmat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var gmi := MeshInstance3D.new()
	gmi.name = "ArenaGround"
	gmi.mesh = gmesh
	gmi.material_override = gmat
	add_child(gmi)

	var col := CollisionShape3D.new()
	col.shape = gmesh.create_trimesh_shape()
	_col_body.add_child(col)


func _tpt(ix: int, iz: int) -> Vector3:
	var x := lerpf(terrain_min.x, terrain_max.x, float(ix) / float(terrain_n - 1))
	var z := lerpf(terrain_min.y, terrain_max.y, float(iz) / float(terrain_n - 1))
	return Vector3(x, float(terrain_h[iz][ix]), z)


func get_terrain_height(x: float, z: float) -> float:
	if terrain_h.is_empty():
		return 0.0
	if x < terrain_min.x or x > terrain_max.x or z < terrain_min.y or z > terrain_max.y:
		return 0.0
	var segs := terrain_n - 1
	var fx := ((x - terrain_min.x) / maxf(0.001, terrain_max.x - terrain_min.x)) * float(segs)
	var fz := ((z - terrain_min.y) / maxf(0.001, terrain_max.y - terrain_min.y)) * float(segs)
	var ix := clampi(int(fx), 0, segs - 1)
	var iz := clampi(int(fz), 0, segs - 1)
	var tx := fx - float(ix)
	var tz := fz - float(iz)
	var h00 := float(terrain_h[iz][ix])
	var h10 := float(terrain_h[iz][ix + 1])
	var h01 := float(terrain_h[iz + 1][ix])
	var h11 := float(terrain_h[iz + 1][ix + 1])
	return lerpf(lerpf(h00, h10, tx), lerpf(h01, h11, tx), tz)


# ----------------------------------------------------------- geometry --------
func _mat(col_hex: int, rough: float = 0.88, metal: float = 0.1, alpha: float = 1.0, emit_hex: int = -1) -> StandardMaterial3D:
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


func _build_water_and_runway(span: float, bounds: float, ocean_deck: bool, has_coastal: bool, coastal_x: float) -> void:
	if ocean_deck:
		var sea_m := _mat(0x0c1e2e, 0.32, 0.35)
		_box(Vector3(span * 2.4, 0.2, span * 2.4), sea_m, Vector3(0.0, -2.2, 0.0))
		var stripe_m := _mat(0xd9a83b, 0.8, 0.0, 1.0, 0xd9a83b)
		var z := -bounds + 14.0
		while z <= bounds - 14.0:
			_box(Vector3(0.9, 0.04, 6.5), stripe_m, Vector3(0.0, 0.06, z))
			z += 14.0
	if has_coastal:
		var sea_w := span * 0.8
		var sea_m := _mat(0x0e2a3d, 0.25, 0.42)
		_box(Vector3(sea_w, 0.2, span * 1.4), sea_m, Vector3(coastal_x - sea_w * 0.5 + 2.0, -0.35, 0.0))
		_box(Vector3(2.2, 2.2, bounds * 2.0), _mat(0x464a50, 0.9), Vector3(coastal_x + 1.1, 0.3, 0.0), 0.0, true)
	if def.has("runway"):
		var rw: Dictionary = def["runway"]
		var rx := float(rw["x"])
		var rz := float(rw["z"])
		var rww := float(rw["w"])
		var rwd := float(rw["d"])
		_box(Vector3(rww, 0.14, rwd), _mat(0x282b30, 0.92), Vector3(rx, 0.07, rz))
		var paint_m := _mat(0xede6d5, 0.9)
		var z := rz - rwd * 0.5 + 12.0
		while z <= rz + rwd * 0.5 - 12.0:
			_box(Vector3(0.9, 0.04, 8.5), paint_m, Vector3(rx, 0.15, z))
			z += 18.0


func _footprint_min_y(cx: float, cz: float, hw: float, hd: float) -> float:
	var m := get_terrain_height(cx, cz)
	for dx in [-hw, hw]:
		for dz in [-hd, hd]:
			m = minf(m, get_terrain_height(cx + dx, cz + dz))
	return m


func _build_roads(roads: Array) -> void:
	var asp := _mat(0x2d3036, 0.92)
	var grav := _mat(0x555246, 0.96)
	for r in roads:
		var w := float(r.get("w", 12.0))
		var x1 := float(r["x1"])
		var z1 := float(r["z1"])
		var x2 := float(r["x2"])
		var z2 := float(r["z2"])
		var total_len := Vector2(x2 - x1, z2 - z1).length()
		var segs := maxi(1, int(ceil(total_len / 14.0)))
		var horiz := absf(x2 - x1) > absf(z2 - z1)
		var mat: Material = grav if bool(r.get("gravel", false)) else asp
		for s in range(segs):
			var t0 := float(s) / float(segs)
			var t1 := float(s + 1) / float(segs)
			var sx := lerpf(x1, x2, (t0 + t1) * 0.5)
			var sz_pos := lerpf(z1, z2, (t0 + t1) * 0.5)
			var slen := total_len / float(segs) + 0.4
			var sz := Vector3(slen if horiz else w, 0.36, w if horiz else slen)
			var y := get_terrain_height(sx, sz_pos)
			_box(sz, mat, Vector3(sx, y - 0.12, sz_pos))


func _build_perimeter(b: float, wall_h: float, ocean_deck: bool, has_coastal: bool) -> void:
	var pmat := _mat(0x4f555e if ocean_deck else 0x62666b, 0.85, 0.35 if ocean_deck else 0.1)
	var min_n := _footprint_min_y(0.0, -b, b * 0.95, 1.0)
	var min_s := _footprint_min_y(0.0, b, b * 0.95, 1.0)
	var min_w := _footprint_min_y(-b, 0.0, 1.0, b * 0.95)
	var min_e := _footprint_min_y(b, 0.0, 1.0, b * 0.95)
	for wspec in [
		{"pos": Vector3(0.0, 0.0, -b), "w": b * 2.0, "d": 1.2, "my": min_n, "skip": false},
		{"pos": Vector3(0.0, 0.0, b), "w": b * 2.0, "d": 1.2, "my": min_s, "skip": false},
		{"pos": Vector3(-b, 0.0, 0.0), "w": 1.2, "d": b * 2.0, "my": min_w, "skip": has_coastal},
		{"pos": Vector3(b, 0.0, 0.0), "w": 1.2, "d": b * 2.0, "my": min_e, "skip": false},
	]:
		if bool(wspec["skip"]):
			continue
		var drop := maxf(0.4, -float(wspec["my"]) + 0.5)
		var h := wall_h + drop
		var p: Vector3 = wspec["pos"]
		# Perimeter walls are destructible in 14m segments so blasts punch holes.
		var seg_len := 14.0
		var total := float(wspec["w"]) if float(wspec["d"]) < float(wspec["w"]) else float(wspec["d"])
		var horiz := float(wspec["d"]) < float(wspec["w"])
		var nsegs := maxi(1, int(ceil(total / seg_len)))
		var pcol: Color = (pmat as StandardMaterial3D).albedo_color
		for s in range(nsegs):
			var t0 := float(s) / float(nsegs)
			var sx := p.x + (t0 - 0.5) * total if horiz else p.x
			var sz := p.z + (t0 - 0.5) * total if not horiz else p.z
			var slen := total / float(nsegs) + 0.3
			var ssize := Vector3(slen, h, float(wspec["d"])) if horiz else Vector3(float(wspec["w"]), h, slen)
			props.add_prop(ssize, Vector3(sx, wall_h * 0.5 - drop * 0.5, sz), 0.0, pcol, 160.0)


func _build_structures(_rng: RandomNumberGenerator) -> void:
	var concrete := _mat(0x64686d, 0.88, 0.1)
	var concrete_dark := _mat(0x464a50, 0.90, 0.12)
	var brick := _mat(0x693f34, 0.92)
	var metal := _mat(0x4f555e, 0.55, 0.62)
	var wood := _mat(0x6e543a, 0.92)
	var roof := _mat(0x2c3036, 0.88)
	var rust := _mat(0x6e412b, 0.88, 0.35)
	var sandbag := _mat(0x887956, 0.96)
	var win_m := _mat(0x88b4cc, 0.3, 0.4, 1.0, 0x3b6075)
	var cont_mats := [
		_mat(0x7a322c, 0.78, 0.35),
		_mat(0x2b4a68, 0.78, 0.35),
		_mat(0x425134, 0.78, 0.35),
		_mat(0x8b7854, 0.78, 0.35),
	]

	# Hollow enterable buildings with doorways.
	for spec in def.get("buildings", []):
		var w := float(spec["w"])
		var d := float(spec["d"])
		var h := float(spec["h"])
		var x := float(spec["x"])
		var z := float(spec["z"])
		var gy := get_terrain_height(x, z)
		var min_y := _footprint_min_y(x, z, w * 0.5, d * 0.5)
		var skirt_h := maxf(0.45, gy - min_y + 0.75)
		var st := String(spec.get("style", "concrete"))
		var wmat := brick if st == "brick" else (metal if st == "metal" else (wood if st == "wood" else concrete))
		var door_w := minf(float(spec.get("doorW", 5.0)), w - 4.0)
		var doors: Array = spec.get("doors", [spec.get("door", "south")])
		var t := 0.7

		_box(Vector3(w + 0.2, skirt_h, d + 0.2), concrete_dark, Vector3(x, gy + 0.08 - skirt_h * 0.5, z), 0.0, true)
		var walls := [
			{"axis": "x", "at": z - d * 0.5 + t * 0.5, "len": w, "side": "north"},
			{"axis": "x", "at": z + d * 0.5 - t * 0.5, "len": w, "side": "south"},
			{"axis": "z", "at": x - w * 0.5 + t * 0.5, "len": d, "side": "west"},
			{"axis": "z", "at": x + w * 0.5 - t * 0.5, "len": d, "side": "east"},
		]
		for ws in walls:
			var is_door := doors.has(ws["side"])
			var wlen := float(ws["len"])
			var wat := float(ws["at"])
			# Wall segments are destructible props (RPG/vehicle fire collapses them).
			var wall_col: Color = wmat.albedo_color if wmat is StandardMaterial3D else Color(0.5, 0.5, 0.5)
			if String(ws["axis"]) == "x":
				if is_door:
					var seg := (wlen - door_w) * 0.5
					props.add_prop(Vector3(seg, h, t), Vector3(x - wlen * 0.5 + seg * 0.5, gy + h * 0.5, wat), 0.0, wall_col)
					props.add_prop(Vector3(seg, h, t), Vector3(x + wlen * 0.5 - seg * 0.5, gy + h * 0.5, wat), 0.0, wall_col)
					_box(Vector3(door_w, 1.1, t), wmat, Vector3(x, gy + h - 0.55, wat))
				else:
					props.add_prop(Vector3(wlen, h, t), Vector3(x, gy + h * 0.5, wat), 0.0, wall_col)
			else:
				if is_door:
					var seg := (wlen - door_w) * 0.5
					props.add_prop(Vector3(t, h, seg), Vector3(wat, gy + h * 0.5, z - wlen * 0.5 + seg * 0.5), 0.0, wall_col)
					props.add_prop(Vector3(t, h, seg), Vector3(wat, gy + h * 0.5, z + wlen * 0.5 - seg * 0.5), 0.0, wall_col)
					_box(Vector3(t, 1.1, door_w), wmat, Vector3(wat, gy + h - 0.55, z))
				else:
					props.add_prop(Vector3(t, h, wlen), Vector3(wat, gy + h * 0.5, z), 0.0, wall_col)

		_box(Vector3(w + 0.6, 0.4, d + 0.6), roof, Vector3(x, gy + h + 0.2, z), 0.0, true)
		_box(Vector3(w + 0.8, 0.5, 0.3), roof, Vector3(x, gy + h + 0.6, z - d * 0.5))
		_box(Vector3(w + 0.8, 0.5, 0.3), roof, Vector3(x, gy + h + 0.6, z + d * 0.5))
		# Windows
		var cols := maxi(1, int(floor(w / 5.0)))
		for c in range(cols):
			var wx := x - w * 0.5 + (float(c) + 0.5) * (w / float(cols))
			for zz in [z - d * 0.5 - 0.03, z + d * 0.5 + 0.03]:
				_box(Vector3(1.9, 1.3, 0.08), win_m, Vector3(wx, gy + 2.1, zz))

	# Containers
	for c in def.get("containers", []):
		var cm: Material = cont_mats[absi(int(c.get("color", 0))) % cont_mats.size()]
		var h := float(c.get("h", 2.7))
		var length := float(c.get("len", 6.2))
		var cx := float(c["x"])
		var cz := float(c["z"])
		var cy := get_terrain_height(cx, cz)
		var drop := maxf(0.25, cy - _footprint_min_y(cx, cz, maxf(1.25, length * 0.5), maxf(1.25, length * 0.5)) + 0.45)
		_box(Vector3(2.5, h + drop, length), cm, Vector3(cx, cy + h * 0.5 + 0.02 - drop * 0.5, cz), float(c.get("rot", 0.0)), true)

	# Sandbags
	for sb in def.get("sandbags", []):
		var sx := float(sb["x"])
		var sz := float(sb["z"])
		var sy := get_terrain_height(sx, sz)
		var length := float(sb.get("len", 7.0))
		var along_z := bool(sb.get("alongZ", false))
		var hw := 0.55 if along_z else length * 0.5
		var hd := length * 0.5 if along_z else 0.55
		var drop := maxf(0.25, sy - _footprint_min_y(sx, sz, hw, hd) + 0.45)
		_box(Vector3(1.1 if along_z else length, 1.05 + drop, length if along_z else 1.1), sandbag, Vector3(sx, sy + 0.525 - drop * 0.5, sz), 0.0, true)

	# Barriers
	for br in def.get("barriers", []):
		var bx := float(br["x"])
		var bz := float(br["z"])
		var by := get_terrain_height(bx, bz)
		var length := float(br.get("len", 5.2))
		var along_z := bool(br.get("alongZ", false))
		var hw := 0.425 if along_z else length * 0.5
		var hd := length * 0.5 if along_z else 0.425
		var drop := maxf(0.25, by - _footprint_min_y(bx, bz, hw, hd) + 0.45)
		_box(Vector3(0.85 if along_z else length, 1.15 + drop, length if along_z else 0.85), concrete, Vector3(bx, by + 0.575 - drop * 0.5, bz), 0.0, true)

	# Crates & Barrels
	for cr in def.get("crates", []):
		var cx := float(cr["x"])
		var cz := float(cr["z"])
		var cy := get_terrain_height(cx, cz)
		var drop := maxf(0.20, cy - _footprint_min_y(cx, cz, 0.7, 0.7) + 0.35)
		# Crates are destructible cover props.
		props.add_prop(Vector3(1.2, 1.2 + drop, 1.2), Vector3(cx, cy + 0.62 - drop * 0.5, cz), float(cr.get("rot", 0.0)), (wood as StandardMaterial3D).albedo_color, 60.0)
		if bool(cr.get("stack", false)):
			_box(Vector3(1.0, 1.0, 1.0), wood, Vector3(cx + 0.2, cy + 1.72, cz - 0.1), 0.4)
	for br in def.get("barrels", []):
		var bx := float(br["x"])
		var bz := float(br["z"])
		var by := get_terrain_height(bx, bz)
		var drop := maxf(0.20, by - _footprint_min_y(bx, bz, 0.45, 0.45) + 0.35)
		# Barrels are destructible (and would explode if hit by blast — visual only here).
		props.add_prop(Vector3(0.84, 1.1 + drop, 0.84), Vector3(bx, by + 0.56 - drop * 0.5, bz), 0.0, (rust as StandardMaterial3D).albedo_color, 40.0)

	# Watchtowers
	for tw in def.get("towers", []):
		var tx := float(tw["x"])
		var tz := float(tw["z"])
		var ty := get_terrain_height(tx, tz)
		var th := 8.5
		for ox in [-2.4, 2.4]:
			for oz in [-2.4, 2.4]:
				var py := get_terrain_height(tx + ox, tz + oz)
				var post_bot := py - 0.5
				var post_top := ty + th
				var ph := maxf(1.0, post_top - post_bot)
				_box(Vector3(0.45, ph, 0.45), wood, Vector3(tx + ox, post_bot + ph * 0.5, tz + oz))
		_box(Vector3(6.2, 0.4, 6.2), wood, Vector3(tx, ty + th, tz), 0.0, true)
		_box(Vector3(6.2, 1.1, 0.3), wood, Vector3(tx, ty + th + 0.75, tz - 3.05))
		_box(Vector3(6.2, 1.1, 0.3), wood, Vector3(tx, ty + th + 0.75, tz + 3.05))
		_box(Vector3(0.3, 1.1, 6.2), wood, Vector3(tx - 3.05, ty + th + 0.75, tz))
		_box(Vector3(0.3, 1.1, 6.2), wood, Vector3(tx + 3.05, ty + th + 0.75, tz))
		watchtower_ladders.append({"x": tx, "z": tz, "height": ty + th})

	# Helipads, Radomes, Silos, Server Towers, Trees, Craters
	var hpad_paint := _mat(0xe6a13b, 0.9, 0.0, 1.0, 0xe6a13b)
	for hp in def.get("helipads", []):
		var hx := float(hp["x"])
		var hz := float(hp["z"])
		var hy := get_terrain_height(hx, hz)
		var drop := maxf(0.35, hy - _footprint_min_y(hx, hz, 7.0, 7.0) + 0.55)
		_box(Vector3(14, 0.18 + drop, 14), concrete_dark, Vector3(hx, hy + 0.09 - drop * 0.5, hz), 0.0, true)
		_box(Vector3(1.1, 0.04, 6.4), hpad_paint, Vector3(hx - 2.0, hy + 0.2, hz))
		_box(Vector3(1.1, 0.04, 6.4), hpad_paint, Vector3(hx + 2.0, hy + 0.2, hz))
		_box(Vector3(4.0, 0.04, 1.1), hpad_paint, Vector3(hx, hy + 0.2, hz))

	var radome_mat := _mat(0xe2e5e8, 0.65)
	for rd in def.get("radomes", []):
		var rx := float(rd["x"])
		var rz := float(rd["z"])
		var ry := get_terrain_height(rx, rz)
		var r := float(rd.get("r", 6.0))
		var drop := maxf(0.35, ry - _footprint_min_y(rx, rz, r, r) + 0.55)
		_cyl(r * 0.9, r * 1.05, 3.6 + drop, 8, concrete, Vector3(rx, ry + 1.8 - drop * 0.5, rz), true)
		var dome := MeshInstance3D.new()
		var sp := SphereMesh.new()
		sp.radius = r
		sp.height = r * 2.0
		sp.radial_segments = 10
		sp.rings = 6
		dome.mesh = sp
		dome.material_override = radome_mat
		dome.position = Vector3(rx, ry + 3.6 + r * 0.65, rz)
		add_child(dome)

	for sl in def.get("silos", []):
		var sx := float(sl["x"])
		var sz := float(sl["z"])
		var sy := get_terrain_height(sx, sz)
		var r := float(sl.get("r", 3.4))
		var h := float(sl.get("h", 14.0))
		var drop := maxf(0.35, sy - _footprint_min_y(sx, sz, r, r) + 0.55)
		_cyl(r, r, h + drop, 9, metal, Vector3(sx, sy + h * 0.5 - drop * 0.5, sz), true)
		_cyl(r * 0.4, r + 0.1, 2.0, 9, rust, Vector3(sx, sy + h + 1.0, sz))

	var server_glow := _mat(0x38d8ff, 0.4, 0.2, 1.0, 0x38d8ff)
	for st in def.get("serverTowers", []):
		var sx := float(st["x"])
		var sz := float(st["z"])
		var sy := get_terrain_height(sx, sz)
		var h := float(st.get("h", 13.0))
		var drop := maxf(0.35, sy - _footprint_min_y(sx, sz, 2.6, 2.6) + 0.55)
		_box(Vector3(5.2, h + drop, 5.2), concrete_dark, Vector3(sx, sy + h * 0.5 - drop * 0.5, sz), 0.0, true)
		_box(Vector3(5.4, h * 0.72, 0.35), server_glow, Vector3(sx, sy + h * 0.5, sz - 2.55))
		_box(Vector3(5.4, h * 0.72, 0.35), server_glow, Vector3(sx, sy + h * 0.5, sz + 2.55))

	var snow_pine := _mat(0xcbd8df, 0.9)
	var dark_pine := _mat(0x2a4530, 0.92)
	var palm_mat := _mat(0x3b7832, 0.88)
	for tr in def.get("trees", []):
		var tx := float(tr["x"])
		var tz := float(tr["z"])
		var ty := get_terrain_height(tx, tz)
		var h := float(tr.get("h", 7.5))
		_cyl(0.28, 0.42, h * 0.55, 6, wood, Vector3(tx, ty + h * 0.275, tz), true)
		if String(tr.get("style", "")) == "palm":
			for f in range(5):
				var ang := (float(f) / 5.0) * TAU + fmod(tx, 2.0)
				_box(Vector3(0.75, 0.18, 3.1), palm_mat, Vector3(tx + cos(ang) * 1.4, ty + h * 0.58, tz + sin(ang) * 1.4), ang)
		else:
			var fmat := snow_pine if String(tr.get("style", "")) == "snow_pine" else dark_pine
			_cyl(0.2, 2.2, 3.6, 6, fmat, Vector3(tx, ty + h * 0.52, tz))
			_cyl(0.1, 1.5, 2.8, 6, fmat, Vector3(tx, ty + h * 0.78, tz))

	var ash_mat := _mat(0x1b1918, 0.98)
	var ember_mat := _mat(0xc85522, 0.8, 0.0, 1.0, 0xff6b2b)
	for cr in def.get("craters", []):
		var cx := float(cr["x"])
		var cz := float(cr["z"])
		var cy := get_terrain_height(cx, cz)
		var r := float(cr.get("r", 4.2))
		_cyl(r, r, 0.1, 12, ash_mat, Vector3(cx, cy + 0.05, cz))
		_cyl(r * 0.38, r * 0.38, 0.12, 10, ember_mat, Vector3(cx, cy + 0.06, cz))

	# EW masts
	var masts: Array = def.get("ewMasts", [])
	has_ew_relay = not masts.is_empty()
	if has_ew_relay:
		ew_relay_pos = Vector3(float(masts[0]["x"]), get_terrain_height(float(masts[0]["x"]), float(masts[0]["z"])), float(masts[0]["z"]))
	for m in masts:
		var mx := float(m["x"])
		var mz := float(m["z"])
		var my := get_terrain_height(mx, mz)
		var mcol := int(m.get("color", 0xff4b4b))
		_cyl(0.22, 0.34, 9.5, 6, metal, Vector3(mx, my + 4.75, mz), true)
		_box(Vector3(0.8, 0.8, 0.8), _mat(mcol, 0.4, 0.2, 1.0, mcol), Vector3(mx, my + 9.8, mz))


func _build_zones() -> void:
	for z in def.get("zones", []):
		var zx := float(z["x"])
		var zz := float(z["z"])
		var zy := get_terrain_height(zx, zz)
		var rad := float(z.get("radius", 15.0))
		var owner := String(z.get("owner", "neutral"))
		var col_hex := int(z.get("color", 0x4a90d9 if owner == "player" else (0xd94a4a if owner == "enemy" else 0x9aa4b2)))

		var ring_mat := _mat(col_hex, 0.8, 0.0, 0.55, col_hex)
		var ring := _cyl(rad, rad, 0.08, 24, ring_mat, Vector3(zx, zy + 0.06, zz))
		_cyl(0.14, 0.18, 9.0, 6, _mat(0x3a4048, 0.5, 0.6), Vector3(zx, zy + 4.5, zz))
		var flag_mat := _mat(col_hex, 0.6, 0.0, 1.0, col_hex)
		var flag := _box(Vector3(3.4, 2.0, 0.12), flag_mat, Vector3(zx + 1.75, zy + 7.8, zz))

		zones.append({
			"code": String(z.get("code", "A")),
			"name": String(z.get("name", "ZONE")),
			"label": String(z.get("label", "")),
			"x": zx, "z": zz, "y": zy, "radius": rad,
			"owner": owner,
			"progress": 1.0 if owner == "player" else (-1.0 if owner == "enemy" else 0.0),
			"ring": ring, "ring_mat": ring_mat, "flag": flag, "flag_mat": flag_mat,
		})
		landmarks[String(z.get("name", "ZONE"))] = {"x": zx, "z": zz, "label": "%s · %s" % [z.get("code", ""), z.get("name", "")]}


func _build_attachments() -> void:
	var att_cols := {"scope": 0x4a90d9, "grip": 0x57e6c2, "silencer": 0x9aa4b2, "extmag": 0xffb13b}
	for a in def.get("attachments", []):
		var ax := float(a["x"])
		var az := float(a["z"])
		var ay := get_terrain_height(ax, az)
		var kind := String(a.get("type", "scope"))
		var col := int(att_cols.get(kind, 0x57e6c2))
		var crate := _box(Vector3(0.7, 0.45, 0.5), _mat(col, 0.35, 0.45, 1.0, col), Vector3(ax, ay + 0.55, az))
		attachment_pickups.append({"x": ax, "z": az, "y": ay, "type": kind, "mesh": crate, "picked": false})


func _build_spawns(bounds: float) -> void:
	var sp: Dictionary = def.get("spawn", {})
	var psp: Dictionary = sp.get("player", {"x": 0.0, "z": bounds - 18.0})
	var esp: Dictionary = sp.get("enemy", {"x": 0.0, "z": -(bounds - 18.0)})
	spawn_points["player"] = [
		{"x": float(psp["x"]), "z": float(psp["z"])},
		{"x": float(psp["x"]) - 6.0, "z": float(psp["z"]) + 4.0},
		{"x": float(psp["x"]) + 6.0, "z": float(psp["z"]) + 4.0},
	]
	spawn_points["enemy"] = [
		{"x": float(esp["x"]), "z": float(esp["z"])},
		{"x": float(esp["x"]) - 6.0, "z": float(esp["z"]) - 4.0},
		{"x": float(esp["x"]) + 6.0, "z": float(esp["z"]) - 4.0},
	]
	parked_spots = def.get("parkedSpots", []).duplicate(true)
	vehicle_spots = def.get("vehicleSpots", []).duplicate(true)
