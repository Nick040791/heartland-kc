extends SceneTree

func _init() -> void:
	var menu = load("res://scenes/main_menu.tscn").instantiate()
	root.add_child(menu)
	await process_frame
	assert(menu.get_child_count() > 0, "Menu must build")
	var menu_buttons: Array = menu.find_children("*", "Button", true, false)
	assert(menu_buttons.size() == 5 and menu_buttons[0].has_focus())
	menu.queue_free()
	await process_frame
	var editor = load("res://scenes/map_editor.tscn").instantiate()
	root.add_child(editor)
	await process_frame
	# The editor ships arena-scale base maps only (no downtown KC / GTB).
	assert(not editor.Loader.BASE_MAPS.has("kc_downtown") and not editor.Loader.BASE_MAPS.has("gtb"))
	editor.place_object("wall", Vector3(12.4, 0, -38.4))
	assert(editor.objects.size() == 1)
	assert(editor.object_root.get_child(0).has_node("Selection"))
	var move := InputEventKey.new()
	move.keycode = KEY_J
	move.pressed = true
	editor._unhandled_input(move)
	assert(float(editor.objects[0].position[0]) == 11.0)
	editor.undo()
	assert(float(editor.objects[0].position[0]) == 12.0)
	editor.selected = 0
	var original: Dictionary = editor.objects[0].duplicate(true)
	editor.name_edit.text = "menu_editor_test_%d" % Time.get_ticks_usec()
	assert(editor.save_current())
	editor.delete_selected()
	assert(editor.objects.is_empty())
	editor.undo()
	assert(editor.objects.size() == 1)
	editor.redo()
	assert(editor.objects.is_empty())
	assert(editor.load_current())
	assert(editor.objects[0].type == original.type)
	for i in range(3):
		assert(is_equal_approx(float(editor.objects[0].position[i]), float(original.position[i])))
		assert(is_equal_approx(float(editor.objects[0].scale[i]), float(original.scale[i])))
	var body: StaticBody3D = editor.object_root.get_child(0).get_node("CollisionBody")
	assert(body.collision_layer == 1 and body.get_child(0).shape is BoxShape3D)
	var test_name: String = editor.name_edit.text
	var map_data: Dictionary = editor.loader.load_map(test_name)
	var other := Node3D.new()
	root.add_child(other)
	var loaded: Node3D = editor.loader.populate(other, map_data)
	var loaded_body: StaticBody3D = loaded.get_child(0).get_node("CollisionBody")
	assert(loaded_body.collision_layer == 1)
	other.position = Vector3(0, 1000, 0)
	await physics_frame
	await physics_frame
	var p: Vector3 = other.position + Vector3(float(original.position[0]), float(original.position[1]), float(original.position[2]))
	var ray := PhysicsRayQueryParameters3D.create(p + Vector3(0, 3, 0), p + Vector3(0, -1, 0), 1)
	var hit: Dictionary = other.get_world_3d().direct_space_state.intersect_ray(ray)
	assert(hit.get("collider") == loaded_body, "Loaded collision must stop physics rays")
	editor.place_object("spawn", Vector3(20, 0, -48))
	assert(editor.save_current())
	root.set_meta("heartland_launch", "play_custom")
	root.set_meta("heartland_map", test_name)
	print("CHECK menu/editor JSON, undo/redo and layer 1 collision OK")
	other.queue_free()
	editor.queue_free()
	await process_frame
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for i in range(8):
		await physics_frame
	assert(main.modes.mode == "freeroam")
	assert(String(main.world.name).contains("ArenaWorld"), "custom map must load on its arena base")
	assert(main.world.has_node("CustomMap/Wall/CollisionBody"))
	assert(absf(main.player.global_position.x - 20.0) < 1.0 and absf(main.player.global_position.z + 48.0) < 1.0)
	# A connected client must populate the host payload, not a same-name local file.
	var client_map: Dictionary = map_data.duplicate(true)
	client_map["objects"][0]["type"] = "crate"
	client_map["base_map"] = String(map_data.get("base_map", "north_sea"))
	main.mp_manager.is_active = true
	main.mp_manager.is_host = false
	main.mp_manager.received_custom_map_id = "custom:" + test_name
	main.mp_manager.received_custom_map = client_map
	main.start_battlefield("tdm", "custom:" + test_name, "core", "blue")
	assert(main.world.has_node("CustomMap/Crate/CollisionBody") and not main.world.has_node("CustomMap/Wall"), "Client world must use transmitted data")
	main.mp_manager.is_active = false
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://maps/" + test_name + ".json"))
	main.start_freeroam()
	assert(not main.world.has_node("CustomMap"), "Built-in mode must clear custom collisions")
	print("CHECK custom-map gameplay route OK")
	main.queue_free()
	await process_frame
	root.set_meta("heartland_launch", "multiplayer")
	main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	assert(main.menu_ui.visible and main.menu_ui.active_tab == "multiplayer")
	assert(main.menu_ui.active_tab == "multiplayer")
	print("CHECK multiplayer tab opens")
	main.queue_free()
	await process_frame
	quit(0)
