extends SceneTree
## Headless smoke check: load the main scene, confirm the world and campaign
## came up, then quit. Run with:
##   godot --headless --path godot --script /tmp/shot_godot.gd

func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	if packed == null:
		push_error("main.tscn failed to load")
		quit(1)
		return
	var main = packed.instantiate()
	root.add_child(main)
	await process_frame
	await process_frame
	var world = main.get_node("KCWorld")
	var campaign = main.get_node("Campaign")
	var player = main.get_node("Player")
	print("CHECK buildings=", world.buildings.size())
	print("CHECK landmarks=", world.landmarks.size())
	print("CHECK campaign_active=", campaign.active)
	print("CHECK player_armed=", player.armed)
	print("CHECK terrain_h=", world.get_terrain_height(0, -400))
	print("CHECK player_pos=", player.global_position)
	quit(0)
