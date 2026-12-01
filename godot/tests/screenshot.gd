extends SceneTree
## Renders the built city to a PNG so the port can be eyeballed headlessly.
##   godot --path godot --script res://tests/screenshot.gd

func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for i in range(90):
		await physics_frame
	for i in range(4):
		await process_frame
	await RenderingServer.frame_post_draw
	var img := root.get_texture().get_image()
	if img:
		img.save_png("/tmp/godot_city.png")
		print("SHOT saved /tmp/godot_city.png ", img.get_width(), "x", img.get_height())
	else:
		print("SHOT failed: no viewport texture")
	quit(0)
