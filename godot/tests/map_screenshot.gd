extends SceneTree
## Optional graphical inspection: run with a display / Xvfb (not --headless).
func _init() -> void:
	var world = load("res://scripts/kc_world.gd").new()
	root.add_child(world)
	world.build()
	var env := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color(0.58, 0.66, 0.72)
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color(0.78, 0.8, 0.83)
	environment.ambient_light_energy = 0.8
	env.environment = environment
	root.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, -30, 0)
	root.add_child(sun)
	var camera := Camera3D.new()
	root.add_child(camera)
	camera.current = true
	await process_frame
	var views := {"intersection": Vector2(138, -664), "river_market": Vector2(44, -1735), "riverbank": Vector2(-200, -2120), "union_station": Vector2(-268, 1045), "washington_square": Vector2(16, 968), "crown_center": Vector2(90, 1235), "highway": Vector2(-134, -262), "west_pennway_bridge": Vector2(-714, 999)}
	for name in views:
		var p: Vector2 = views[name]
		var ground: float = world.get_terrain_height(p.x, p.y)
		world.update_streaming(p.x, p.y)
		camera.position = Vector3(p.x + 45, ground + 65, p.y + 75)
		camera.look_at(Vector3(p.x, ground + 1, p.y), Vector3.UP)
		for i in range(6): await process_frame
		await RenderingServer.frame_post_draw
		var image := root.get_texture().get_image()
		var path: String = "/tmp/kc_map_" + str(name) + ".png"
		var error := image.save_png(path)
		print("MAP_SHOT ", path, " error=", error)
	quit()
