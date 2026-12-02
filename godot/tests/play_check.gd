extends SceneTree
func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(120):
		await physics_frame
	var p = main.get_node("Player")
	print("PLAY mode=", OS.get_name(), " on_floor=", p.is_on_floor())
	print("PLAY pos=", p.global_position)
	print("PLAY velocity=", p.velocity)
	# Can we fire? Ammo should drop when armed + fired.
	p.armed = true
	var before: int = p.ammo[0]
	p._fire()
	print("PLAY ammo ", before, " -> ", p.ammo[0])
	# Mode and map should be live.
	print("PLAY mode=", main.modes.mode, " map=", main.world_manager.active_map_id)
	quit(0)
