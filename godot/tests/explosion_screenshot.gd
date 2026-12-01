extends SceneTree
## Graphical inspection of the layered explosion FX: run with a display / Xvfb
## (not --headless). Writes PNG frames of a spawned explosion to /tmp/kc_explosion_*.png.
func _init() -> void:
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for i in range(8):
		await physics_frame
	var player = main.get_node("Player")
	var projectiles = main.get_node("Projectiles")
	var world_mgr = main.get_node("WorldManager")

	# Open ground in front of the player spawn.
	var at: Vector3 = player.global_position + Vector3(8.0, 0.3, -6.0)
	at.y = maxf(at.y, world_mgr.get_terrain_height(at.x, at.z) + 0.3)
	var cam: Camera3D = player.camera
	cam.current = true
	var cam_pos: Vector3 = at + Vector3(9.0, 4.5, 11.0)
	cam.global_position = cam_pos
	cam.look_at(at + Vector3(0.0, 1.0, 0.0), Vector3.UP)
	player.set_process(false)
	player.set_physics_process(false)

	projectiles.spawn_explosion(at, 1.6)
	var shots := [0, 3, 8, 16, 30]
	var idx := 0
	for i in range(45):
		await process_frame
		if idx < shots.size() and i == shots[idx]:
			await RenderingServer.frame_post_draw
			var image := root.get_texture().get_image()
			var path: String = "/tmp/kc_explosion_%02d.png" % idx
			print("EXPLOSION_SHOT ", path, " error=", image.save_png(path))
			idx += 1
	quit()
