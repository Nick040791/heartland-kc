extends SceneTree
## Headless check for the editor's map selector, base-map-aware custom maps and
## the destructible-mesh placement + damage path.
const Editor = preload("res://scripts/map_editor.gd")
const Loader = preload("res://scripts/custom_map_loader.gd")


func _init() -> void:
	var editor = load("res://scenes/map_editor.tscn").instantiate()
	root.add_child(editor)
	for i in range(4):
		await process_frame

	# Default base map must be a small arena, not downtown KC.
	print("EDITOR base=", editor.base_map)
	assert(editor.base_map == Loader.DEFAULT_BASE_MAP, "editor must default to a small map")
	assert(editor.base_map != "kc_downtown" and editor.base_map != "gtb")
	assert(editor.world != null and editor.world.name == "ArenaWorld", "arena world must be built")
	assert(editor.props != null, "arena world must expose a destruction root")
	var initial_props: int = editor.props._props.size()
	print("EDITOR arena_props=", initial_props)

	# Map selector lists every base map and switching rebuilds the world.
	assert(editor.map_select.item_count == Loader.BASE_MAPS.size())
	var quarry_idx := Loader.BASE_MAPS.find("quarry")
	editor.map_select.select(quarry_idx)
	editor._on_map_selected(quarry_idx)
	await process_frame
	assert(editor.base_map == "quarry", "selector must switch base map")
	assert(editor.world.get_terrain_height(0, 0) == editor.manager.get_terrain_height(0, 0))

	# Destructible placement registers with the world's props.
	editor.d_hp = 120.0
	editor.d_scale = 1.0
	editor.place_object("d_wall", Vector3(6, 0, 6))
	assert(editor.objects.size() == 1 and editor.objects[0].type == "d_wall")
	editor.rebuild()
	await process_frame
	var placed_props: int = editor.props._props.size()
	print("EDITOR placed_props=", placed_props, " base_props=", initial_props)
	assert(placed_props > 0, "placed destructible must register a prop")

	# Damage it through the shared path and confirm it collapses.
	var target: Dictionary = editor.props._props[placed_props - 1]
	editor.props._damage_prop(target, 1000.0, target["pos"])
	assert(not target["alive"], "editor-placed destructible must take damage")
	await process_frame
	assert((target["shape"] as CollisionShape3D).disabled, "collapsed prop collider disabled")

	# Save + reload round-trips the base map and destructible entry.
	editor.name_edit.text = "editor_dest_test_%d" % Time.get_ticks_usec()
	assert(editor.save_current())
	var saved: Dictionary = editor.loader.load_map(editor.name_edit.text)
	assert(String(saved.get("base_map", "")) == "quarry", "saved base map must be the selected one")
	assert(String(saved["objects"][0]["type"]) == "d_wall")
	var hp_reloaded: float = float(saved["objects"][0].get("hp", 0.0))
	assert(is_equal_approx(hp_reloaded, 120.0), "destructible HP must round-trip")

	# Loading a map authored on another base map must switch the world.
	var other = Loader.new()
	other.base_map = "north_sea"
	assert(other.save_map(editor.name_edit.text + "_b", [{"type": "d_crate", "position": [2.0, 0.0, 2.0], "rotation": 0.0, "scale": [1.0, 1.0, 1.0], "hp": 60.0}]))
	editor.name_edit.text = editor.name_edit.text + "_b"
	assert(editor.load_current())
	await process_frame
	assert(editor.base_map == "north_sea", "loading must adopt the saved base map")
	assert(editor.objects.size() == 1 and editor.objects[0].type == "d_crate")

	# A destructive mesh entry validates and loads through the game's populate path.
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for i in range(6):
		await physics_frame
	main.menu_ui.close_menu()
	var mesh_data := {"version": 1, "base_map": "quarry", "objects": [
		{"type": "d_mesh", "mesh": "", "hp": 150.0, "position": [4.0, 0.0, 4.0], "rotation": 0.0, "scale": [1.0, 1.0, 1.0]},
	]}
	main.start_freeroam("quarry")
	await physics_frame
	var props_before: int = main.world.get("props")._props.size() if main.world.get("props") else -1
	main.populate_custom_map(mesh_data)
	await physics_frame
	var props_after: int = main.world.get("props")._props.size() if main.world.get("props") else -1
	print("EDITOR game freeroam props ", props_before, " -> ", props_after)
	assert(props_after > props_before, "custom destructible must register in freeroam")

	print("EDITOR_CHECK OK")
	quit(0)
