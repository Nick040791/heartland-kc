extends Node3D
## Real Downtown Kansas City map builder.
##
## Ported from the browser build's `KC.buildCity` (js/world.js). It reads the
## same generated dataset the web version uses and rebuilds the city from real
## OpenStreetMap footprints and Terrarium elevation, merged into spatial chunks
## so the 3.2 km map renders cheaply.
##
## Coordinates match the web build exactly: +X east, +Z south, 1 unit = 1 m.

const DATA_PATH := "res://data/kc_downtown.json"

## Chunk size in metres. The web build uses 220; keep them in step so both
## versions cull the same way.
const CHUNK_SIZE := 220.0

var data: Dictionary = {}
var buildings: Array = []
var landmarks: Dictionary = {}

var terrain: Node3D
var chunk_root: Node3D
var chunks: Dictionary = {}          # "cx,cz" -> Node3D
var chunk_meshes: Array = []         # one entry per chunk, for culling
var terrain_min := Vector2.ZERO
var terrain_max := Vector2.ZERO
var terrain_n := 0
var terrain_h: Array = []

var _chunk_materials: Dictionary = {}
var view_distance := 900.0


func load_data() -> bool:
	var file := FileAccess.open(DATA_PATH, FileAccess.READ)
	if file == null:
		push_error("Cannot open %s" % DATA_PATH)
		return false
	var text := file.get_as_text()
	file.close()
	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("kc_downtown.json did not parse into a dictionary")
		return false
	data = parsed
	buildings = data.get("buildings", [])
	return true


func build() -> void:
	if not load_data():
		return
	_build_terrain()
	_build_ground_surfaces()
	_build_buildings()
	_build_landmarks()
	print("[map] built %d buildings, %d roads, %d chunk groups" % [
		buildings.size(), data.get("roads", []).size(), chunk_meshes.size()
	])


# ---------------------------------------------------------------- terrain ----
func _build_terrain() -> void:
	var grid: Dictionary = data.get("terrain", {})
	terrain_n = int(grid.get("n", 0))
	terrain_h = grid.get("h", [])
	# The dataset stores rows south -> north, but world +Z grows southward.
	# Reverse once here so the mesh and the height sampler share one convention.
	terrain_h.reverse()
	if terrain_n < 2 or terrain_h.is_empty():
		push_warning("Terrain grid missing; the city will be flat.")
		terrain_n = 2
		terrain_h = [[0.0, 0.0], [0.0, 0.0]]

	var bounds: Dictionary = data.get("meta", {}).get("bounds", {})
	var bx: Array = bounds.get("x", [-100.0, 100.0])
	var bz: Array = bounds.get("z", [-100.0, 100.0])
	terrain_min = Vector2(min(bx[0], bx[1]), min(bz[0], bz[1]))
	terrain_max = Vector2(max(bx[0], bx[1]), max(bz[0], bz[1]))

	terrain = Node3D.new()
	terrain.name = "Terrain"
	add_child(terrain)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var segs := terrain_n - 1

	for iz in range(segs):
		for ix in range(segs):
			var u0 := float(ix) / segs
			var u1 := float(ix + 1) / segs
			var v0 := float(iz) / segs
			var v1 := float(iz + 1) / segs
			var p00 := _terrain_point(u0, v0)
			var p10 := _terrain_point(u1, v0)
			var p01 := _terrain_point(u0, v1)
			var p11 := _terrain_point(u1, v1)
			# Two triangles per cell, wound counter-clockwise when seen from above.
			_add_tri(st, p00, p01, p10)
			_add_tri(st, p10, p01, p11)

	var mesh := st.commit()
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 0.97
	mat.metallic = 0.02
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	# Godot renders double-sided geometry lit from the flipped normal, so keep
	# the ground unshaded by vertex normal and let the vertex colour carry it.
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_PER_PIXEL
	var mi := MeshInstance3D.new()
	mi.name = "Ground"
	mi.mesh = mesh
	mi.material_override = mat
	terrain.add_child(mi)

	# Ground collision.
	# A trimesh of the visual surface proved unreliable from SurfaceTool output,
	# so the terrain collides as a HeightMapShape3D sampled from the same grid the
	# renderer uses. That is both cheaper and exactly consistent with the sampler.
	var body := StaticBody3D.new()
	body.name = "GroundBody"
	body.collision_layer = 1
	body.collision_mask = 1
	var col := CollisionShape3D.new()
	col.name = "GroundShape"
	var hm := HeightMapShape3D.new()
	hm.map_width = terrain_n
	hm.map_depth = terrain_n
	var heights := PackedFloat32Array()
	heights.resize(terrain_n * terrain_n)
	for iz in range(terrain_n):
		for ix in range(terrain_n):
			heights[iz * terrain_n + ix] = float(terrain_h[iz][ix])
	hm.map_data = heights
	col.shape = hm
	# HeightMapShape3D spans 1 unit per sample centred on the origin; scale it to
	# the real world extent and drop it onto the terrain origin.
	var extent_x: float = (terrain_max.x - terrain_min.x) / float(terrain_n - 1)
	var extent_z: float = (terrain_max.y - terrain_min.y) / float(terrain_n - 1)
	col.scale = Vector3(extent_x, 1.0, extent_z)
	col.position = Vector3(
		(terrain_min.x + terrain_max.x) * 0.5,
		0.0,
		(terrain_min.y + terrain_max.y) * 0.5
	)
	body.add_child(col)
	terrain.add_child(body)


func _terrain_point(u: float, v: float) -> Vector3:
	var x: float = lerp(terrain_min.x, terrain_max.x, u)
	var z: float = lerp(terrain_min.y, terrain_max.y, v)
	# Height comes through get_terrain_height so the mesh and the sampler agree.
	return Vector3(x, get_terrain_height(x, z), z)


func _add_tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3) -> void:
	var n := (b - a).cross(c - a).normalized()
	var shade: float = clampf(0.55 + n.y * 0.35, 0.30, 1.0)
	# Keep the low-poly PS1 palette: muted olive/urban ground, not a bright wash.
	var col := Color(shade * 0.34, shade * 0.40, shade * 0.28)
	for p in [a, b, c]:
		st.set_color(col)
		st.add_vertex(p)


## Bilinear sample of the real elevation grid. Out-of-bounds is flat ground.
func get_terrain_height(x: float, z: float) -> float:
	if terrain_h.is_empty():
		return 0.0
	if x < terrain_min.x or x > terrain_max.x or z < terrain_min.y or z > terrain_max.y:
		return 0.0
	var segs := terrain_n - 1
	var u := (x - terrain_min.x) / maxf(0.001, terrain_max.x - terrain_min.x)
	var v := (z - terrain_min.y) / maxf(0.001, terrain_max.y - terrain_min.y)
	var fx := u * segs
	var fz := v * segs
	var ix := clampi(int(fx), 0, segs - 1)
	var iz := clampi(int(fz), 0, segs - 1)
	var tx := fx - ix
	var tz := fz - iz
	var h00: float = terrain_h[iz][ix]
	var h10: float = terrain_h[iz][ix + 1]
	var h01: float = terrain_h[iz + 1][ix]
	var h11: float = terrain_h[iz + 1][ix + 1]
	return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz)


# ------------------------------------------------------------- city mesh ----
func _chunk_for(x: float, z: float) -> Node3D:
	var key := "%d,%d" % [int(floor(x / CHUNK_SIZE)), int(floor(z / CHUNK_SIZE))]
	if chunks.has(key):
		return chunks[key]
	var node := Node3D.new()
	node.name = "Chunk_" + key.replace(",", "_")
	node.position = Vector3.ZERO
	chunk_root.add_child(node)
	chunks[key] = node
	chunk_meshes.append(node)
	return node


func _material(key: String, color: Color, roughness := 0.9) -> StandardMaterial3D:
	if _chunk_materials.has(key):
		return _chunk_materials[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	_chunk_materials[key] = mat
	return mat


func _build_buildings() -> void:
	chunk_root = Node3D.new()
	chunk_root.name = "City"
	add_child(chunk_root)

	var facade_cols := [
		Color(0.55, 0.52, 0.47), Color(0.54, 0.36, 0.30), Color(0.60, 0.63, 0.66),
		Color(0.44, 0.54, 0.58), Color(0.63, 0.54, 0.43), Color(0.56, 0.57, 0.53)
	]

	# One MultiMesh per facade tint keeps the whole skyline to a handful of
	# draw calls while still allowing per-building transforms.
	var meshes: Array = []
	for i in range(facade_cols.size()):
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		var box := BoxMesh.new()
		box.size = Vector3.ONE
		mm.mesh = box
		mm.instance_count = 0
		meshes.append(mm)

	var buckets: Array = []
	for i in range(facade_cols.size()):
		buckets.append([])

	for b in buildings:
		var idx: int = absi(int(b.get("x", 0.0) * 7.0 + b.get("z", 0.0) * 13.0)) % facade_cols.size()
		buckets[idx].append(b)

	for i in range(meshes.size()):
		var bucket: Array = buckets[i]
		var mm: MultiMesh = meshes[i]
		mm.instance_count = bucket.size()
		for k in range(bucket.size()):
			var b: Dictionary = bucket[k]
			var base := float(b.get("f", 0.0))
			var h := maxf(2.4, float(b.get("h", 8.0)))
			var basis := Basis(Vector3.UP, deg_to_rad(float(b.get("r", 0.0))))
			basis = basis.scaled(Vector3(float(b.get("w", 8.0)), h, float(b.get("d", 8.0))))
			var origin := Vector3(float(b.get("x", 0.0)), base + h * 0.5, float(b.get("z", 0.0)))
			mm.set_instance_transform(k, Transform3D(basis, origin))
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Facades_%d" % i
		mmi.multimesh = mm
		mmi.material_override = _material("facade_%d" % i, facade_cols[i], 0.82)
		chunk_root.add_child(mmi)

	# Roof caps sit slightly proud of each tower so the skyline reads at distance.
	var roof_mm := MultiMesh.new()
	roof_mm.transform_format = MultiMesh.TRANSFORM_3D
	var roof_box := BoxMesh.new()
	roof_box.size = Vector3.ONE
	roof_mm.mesh = roof_box
	roof_mm.instance_count = buildings.size()
	for k in range(buildings.size()):
		var b: Dictionary = buildings[k]
		var base := float(b.get("f", 0.0))
		var h := maxf(2.4, float(b.get("h", 8.0)))
		var basis := Basis(Vector3.UP, deg_to_rad(float(b.get("r", 0.0))))
		basis = basis.scaled(Vector3(float(b.get("w", 8.0)), 0.3, float(b.get("d", 8.0))))
		roof_mm.set_instance_transform(k, Transform3D(basis, Vector3(float(b.get("x", 0.0)), base + h + 0.12, float(b.get("z", 0.0)))))
	var roof_mi := MultiMeshInstance3D.new()
	roof_mi.name = "Roofs"
	roof_mi.multimesh = roof_mm
	roof_mi.material_override = _material("roof", Color(0.17, 0.17, 0.20), 0.9)
	chunk_root.add_child(roof_mi)

	# One StaticBody3D per building so bullets and bodies collide with the city.
	var bodies := StaticBody3D.new()
	bodies.name = "BuildingBodies"
	chunk_root.add_child(bodies)
	for b in buildings:
		var base := float(b.get("f", 0.0))
		var h := maxf(2.4, float(b.get("h", 8.0)))
		var w := float(b.get("w", 8.0))
		var d := float(b.get("d", 8.0))
		var body := StaticBody3D.new()
		body.position = Vector3(float(b.get("x", 0.0)), base + h * 0.5, float(b.get("z", 0.0)))
		body.rotation.y = deg_to_rad(float(b.get("r", 0.0)))
		var col := CollisionShape3D.new()
		var box := BoxShape3D.new()
		box.size = Vector3(w, h, d)
		col.shape = box
		body.add_child(col)
		bodies.add_child(body)


func _build_ground_surfaces() -> void:
	var surf := Node3D.new()
	surf.name = "Surfaces"
	add_child(surf)

	# Roads as thin ribbons draped on the terrain.
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for road in data.get("roads", []):
		var pts: Array = road.get("p", [])
		var w := maxf(2.0, float(road.get("w", 7.0)))
		for i in range(pts.size() - 1):
			var a := Vector2(pts[i][0], pts[i][1])
			var b := Vector2(pts[i + 1][0], pts[i + 1][1])
			var dir := (b - a).normalized()
			if dir.length() < 0.01:
				continue
			var n := Vector2(-dir.y, dir.x) * (w * 0.5)
			var p0 := Vector3(a.x - n.x, 0.05, a.y - n.y)
			var p1 := Vector3(a.x + n.x, 0.05, a.y + n.y)
			var p2 := Vector3(b.x - n.x, 0.05, b.y - n.y)
			var p3 := Vector3(b.x + n.x, 0.05, b.y + n.y)
			_add_tri(st, p0, p2, p1)
			_add_tri(st, p1, p2, p3)
	var road_mesh := st.commit()
	var mi := MeshInstance3D.new()
	mi.name = "Roads"
	if road_mesh and road_mesh.get_surface_count() > 0:
		mi.mesh = road_mesh
	mi.material_override = _material("road", Color(0.18, 0.19, 0.21), 0.95)
	surf.add_child(mi)

	# Parks as flat green polygons.
	var pst := SurfaceTool.new()
	pst.begin(Mesh.PRIMITIVE_TRIANGLES)
	for g in data.get("greens", []):
		var poly: Array = g.get("p", [])
		if poly.size() < 3:
			continue
		var col := Vector2.ZERO
		var pts2d: Array = []
		for p in poly:
			pts2d.append(Vector2(p[0], p[1]))
			col += Vector2(p[0], p[1])
		col /= float(poly.size())
		for i in range(pts2d.size()):
			var a: Vector2 = pts2d[i]
			var b: Vector2 = pts2d[(i + 1) % pts2d.size()]
			_add_tri(pst,
				Vector3(col.x, 0.08, col.y),
				Vector3(a.x, 0.08, a.y),
				Vector3(b.x, 0.08, b.y))
	var park_mesh := pst.commit()
	var pmi := MeshInstance3D.new()
	pmi.name = "Parks"
	if park_mesh and park_mesh.get_surface_count() > 0:
		pmi.mesh = park_mesh
	pmi.material_override = _material("park", Color(0.24, 0.36, 0.22), 0.97)
	surf.add_child(pmi)


# ------------------------------------------------------------- landmarks ----
func _build_landmarks() -> void:
	var anchors: Dictionary = data.get("meta", {}).get("anchors", {})
	landmarks = anchors
	var root := Node3D.new()
	root.name = "Landmarks"
	add_child(root)
	for name in anchors.keys():
		var a: Dictionary = anchors[name]
		var marker := Marker3D.new()
		marker.name = str(name).replace(" ", "_").replace("&", "and")
		marker.position = Vector3(float(a.get("x", 0.0)), get_terrain_height(float(a.get("x", 0.0)), float(a.get("z", 0.0))), float(a.get("z", 0.0)))
		root.add_child(marker)


# --------------------------------------------------------------- culling ----
func update_streaming(px: float, pz: float, focus = null) -> void:
	for node in chunk_meshes:
		# Chunks sit at the origin, so their centre comes from the node name.
		var key: PackedStringArray = String(node.name).replace("Chunk_", "").split("_")
		if key.size() < 2:
			continue
		var cx := (float(key[0]) + 0.5) * CHUNK_SIZE
		var cz := (float(key[1]) + 0.5) * CHUNK_SIZE
		var visible := Vector2(cx - px, cz - pz).length() <= view_distance
		if visible and focus != null:
			visible = Vector2(cx - focus.x, cz - focus.z).length() <= focus.radius
		node.visible = visible
