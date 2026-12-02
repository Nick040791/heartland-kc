extends SceneTree
## Confirms the player ends up standing on the real terrain height.
func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(90):
		await physics_frame
	var world_manager = main.get_node("WorldManager")
	var player = main.get_node("Player")
	var p: Vector3 = player.global_position
	var ground: float = world_manager.get_terrain_height(p.x, p.z)
	print("SPAWN map=", world_manager.active_map_id, " pos=", p)
	print("SPAWN terrain=", ground, " delta=", p.y - ground, " on_floor=", player.is_on_floor())
	quit(0)
