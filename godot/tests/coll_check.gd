extends SceneTree
func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(4):
		await physics_frame
	var world = main.get_node("KCWorld")
	var gb = world.get_node_or_null("Terrain/GroundBody")
	print("RAY ground_body=", gb)
	if gb:
		print("RAY child_count=", gb.get_child_count(), " layer=", gb.collision_layer, " in_tree=", gb.is_inside_tree())
		var col = gb.get_child(0)
		print("RAY col_shape=", col.shape if col else "none", " disabled=", col.disabled if col else "?")
		print("RAY col_global_y=", col.global_position.y if col else 0)
	var x := -227.8
	var z := 974.6
	var space: PhysicsDirectSpaceState3D = world.get_world_3d().direct_space_state
	var query := PhysicsRayQueryParameters3D.create(Vector3(x, 400.0, z), Vector3(x, -50.0, z))
	query.exclude = [main.get_node("Player").get_rid()]
	print("RAY hit=", space.intersect_ray(query))
	quit(0)
