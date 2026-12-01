extends SceneTree
## Reports what the ported project actually contains at runtime.
func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(30):
		await physics_frame

	var world = main.get_node("KCWorld")
	var player = main.get_node("Player")
	var campaign = main.get_node("Campaign")

	var mesh_count := 0
	var bodies := 0
	var nodes := 0
	for n in world.find_children("*", "", true, false):
		nodes += 1
		if n is MeshInstance3D:
			mesh_count += 1
		if n is StaticBody3D:
			bodies += 1

	print("AUDIT buildings=", world.buildings.size())
	print("AUDIT landmarks=", world.landmarks.size())
	print("AUDIT world_meshes=", mesh_count, " static_bodies=", bodies, " nodes=", nodes)
	print("AUDIT player_on_floor=", player.is_on_floor(), " y=", snappedf(player.global_position.y, 0.1))
	print("AUDIT weapons_in_arsenal=", player.WEAPONS.size())
	print("AUDIT armed=", player.armed)
	print("AUDIT campaign_active=", campaign.active, " scene=", campaign.scene_index)
	print("AUDIT has_npcs=", main.has_node("NPCs"))
	print("AUDIT has_vehicles=", not main.find_children("*Vehicle*", "", true, false).is_empty())
	print("AUDIT weapon_viewmodel=", player.get_node_or_null("Head/Camera3D/Viewmodel") != null)
	quit(0)
