extends SceneTree
## Focused downtown surface, provenance, signage and streaming regression check.

func _init() -> void:
	var world = load("res://scripts/kc_world.gd").new()
	root.add_child(world)
	world.build()
	await process_frame
	await physics_frame
	var surfaces = world.get_node("Surfaces")
	var roads: MeshInstance3D = surfaces.get_node("Roads")
	assert(roads.mesh.get_surface_count() == 5, "Road classes must remain batched into five surfaces")
	for i in range(roads.mesh.get_surface_count()):
		var mat: StandardMaterial3D = roads.mesh.surface_get_material(i)
		assert(mat != null and mat.albedo_texture != null, "Missing road class texture")
		assert(mat.albedo_texture.get_width() <= 128 and mat.albedo_texture.get_height() <= 128, "Road texture exceeds budget")
	assert(world._road_class("motorway") != world._road_class("secondary"))
	assert(world._road_class("pedestrian") != world._road_class("service"))
	var south_osm_buildings := 0
	for building in world.buildings:
		if str(building.get("osm", "")).begins_with("way/") and float(building.get("z", 0.0)) >= 650.0:
			south_osm_buildings += 1
	assert(south_osm_buildings >= 1300, "Missing sourced southern OSM building coverage")
	assert(int(world.data.get("meta", {}).get("counts", {}).get("buildings", 0)) == world.buildings.size())
	var bridge_roads: Array = []
	for road in world._all_roads():
		if road.get("bridge", false): bridge_roads.append(road)
	var bridges: Node3D = surfaces.get_node("Bridges")
	assert(bridges.get_child_count() == bridge_roads.size() and not bridge_roads.is_empty(), "Tagged bridges must build collision-backed decks")
	var selected_road: Dictionary = {}
	var selected_bridge: Node3D = null
	for road in bridge_roads:
		if road.get("osm", "") == "way/505206833":
			selected_road = road
	for bridge in bridges.get_children():
		if bridge.get_meta("osm", "") == "way/505206833": selected_bridge = bridge
	assert(not selected_road.is_empty() and selected_bridge != null, "Missing mapped West Pennway bridge deck")
	var bridge_body: StaticBody3D = selected_bridge.get_node("DeckBody")
	var bridge_shape: CollisionShape3D = bridge_body.get_node("DeckShape")
	assert(bridge_shape.shape != null and selected_bridge.get_node("Deck").mesh != null, "Bridge deck must include geometry and collision")
	var sample: Array = selected_road.get("p", [])
	var sample_point: Array = sample[int(sample.size() / 2)]
	var test_x := float(sample_point[0])
	var test_z := float(sample_point[1])
	var ground_y: float = world._terrain_mesh_height(test_x, test_z)
	var ray_from := Vector3(test_x, ground_y + 20.0, test_z)
	var ray_to := Vector3(test_x, ground_y - 2.0, test_z)
	var query := PhysicsRayQueryParameters3D.create(ray_from, ray_to, 1)
	var excluded: Array[RID] = []
	_collect_other_static_bodies(world, bridge_body, excluded)
	query.exclude = excluded
	var hit: Dictionary = world.get_world_3d().direct_space_state.intersect_ray(query)
	print("BRIDGE_RAY hit=", hit, " expected=", bridge_body.name, " at=", ray_from, " -> ", ray_to)
	assert(hit.get("collider") == bridge_body, "Bridge deck collision should be queryable above the terrain")
	assert(float(hit.get("position", Vector3.ZERO).y) > ground_y + 3.0, "Bridge collision should remain elevated above the heightfield")
	var station_roads: Array = world.data.get("station_roads", [])
	assert(station_roads.size() > 100, "Missing southern street extract")
	var station_names: Array = []
	for road in station_roads:
		assert(road.has("osm"), "Station roads must retain source way IDs")
		if not station_names.has(road.n): station_names.append(road.n)
	for name in ["Main Street", "Grand Boulevard", "East Pershing Road", "West Pershing Road"]:
		assert(station_names.has(name), "Missing station street: " + name)
	var park_found := false
	for park in world.data.get("greens", []):
		if park.get("osm", "") == "way/132573664":
			park_found = park.get("p", []).size() >= 4
	assert(park_found, "Missing sourced Washington Square Park polygon")
	assert(world.data.get("named_waters", [])[0].osm == "way/50902100", "Missing Crown Center fountain")
	var crossings: MeshInstance3D = surfaces.get_node("Crosswalks")
	var crossing_vertices: PackedVector3Array = crossings.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var station_crossing := false
	for vertex in crossing_vertices:
		if Vector2(vertex.x, vertex.z).distance_to(Vector2(16.5, 968.3)) < 250.0:
			station_crossing = true
			break
	assert(station_crossing, "Missing crosswalk near Washington Square")
	var rails: MeshInstance3D = surfaces.get_node("Rails")
	var rail_mat: StandardMaterial3D = rails.mesh.surface_get_material(0)
	assert(rail_mat.albedo_texture.get_width() <= 128 and rail_mat.albedo_texture.get_height() <= 128)
	assert(surfaces.get_node("Water").mesh.get_surface_count() > 0)
	assert(world.data.get("rails", []).size() == 26 and world.data.get("waters", []).size() >= 4)
	assert(world.data.get("rivers", []).size() > 0, "Missing OSM Missouri River cells")
	assert(world.data.get("meta", {}).get("map_places", []).size() >= 10)
	assert(world.landmarks["Washington Square Park"]["osm"] == "way/132573664")
	var clipped: Array = world._clip_to_terrain(Vector2(world.terrain_min.x - 100, 0), Vector2(world.terrain_min.x + 100, 0))
	assert(clipped.size() == 2 and is_equal_approx(clipped[0].x, world.terrain_min.x))
	assert(world._clip_to_terrain(Vector2(world.terrain_min.x - 200, 0), Vector2(world.terrain_min.x - 100, 0)).is_empty())
	for name in ["River Market", "Power & Light", "Union Station", "Liberty Memorial", "Kauffman Center", "Crossroads Arts", "Columbus Park"]:
		assert(world.landmarks.has(name), "Missing anchor: " + name)
	var labels: Array = []
	for c in world.chunk_meshes:
		for n in c.get_children():
			if n is Label3D: labels.append(n)
	assert(labels.size() >= 10, "Expected named intersections and buildings")
	var label: Label3D = labels[0]
	assert(label.font_size >= 48 and label.pixel_size >= 0.045 and label.visibility_range_end >= 180.0, "Map label readability settings regressed")
	var park_label := false
	for sign in labels:
		if sign.text == "WASHINGTON SQUARE PARK": park_label = true
	assert(park_label, "Missing Washington Square label")
	var chunk: Node3D = label.get_parent()
	world.update_streaming(100000.0, 100000.0)
	assert(not chunk.visible, "Signs should follow chunk streaming")
	world.update_streaming(label.position.x, label.position.z)
	assert(chunk.visible, "Nearby sign chunk should be visible")
	print("MAP_CHECK buildings=", world.buildings.size(), " south_osm=", south_osm_buildings, " bridges=", bridges.get_child_count(), " collision=OK road_surfaces=5 textures<=128 rails=", world.data.get("rails", []).size(), " waters=", world.data.get("waters", []).size(), " river_cells=", world.data.get("rivers", []).size(), " map_signs=", labels.size(), " streaming=OK")
	world.queue_free()
	await process_frame
	quit(0)


func _collect_other_static_bodies(node: Node, keep: StaticBody3D, result: Array[RID]) -> void:
	for child in node.get_children():
		if child is StaticBody3D and child != keep:
			result.append(child.get_rid())
		_collect_other_static_bodies(child, keep, result)
