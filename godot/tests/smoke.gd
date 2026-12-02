extends SceneTree
## Headless smoke check: boot the main scene on the default arena map and
## confirm the world, player and mode came up.

func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	if packed == null:
		push_error("main.tscn failed to load")
		quit(1)
		return
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(4):
		await physics_frame
	var world_manager = main.get_node("WorldManager")
	var player = main.get_node("Player")
	assert(world_manager.active_world != null, "a map must be active at boot")
	print("CHECK map=", world_manager.active_map_id)
	print("CHECK world=", world_manager.active_world.name)
	print("CHECK landmarks=", world_manager.active_world.landmarks.size())
	print("CHECK mode=", main.modes.mode)
	print("CHECK player_armed=", player.armed)
	print("CHECK terrain_h=", world_manager.get_terrain_height(0, 0))
	print("CHECK player_pos=", player.global_position)
	assert(main.modes.mode == "freeroam", "boot must land in freeroam")
	assert(String(world_manager.active_world.name).contains("ArenaWorld"), "default map must be an arena")
	quit(0)
