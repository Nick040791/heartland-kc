extends SceneTree

const SAVE_PATH := "user://heartland_campaign.json"
const MAP_PATH := "user://maps/menu_custom_fixture.json"

func _init() -> void:
	# Run with an isolated user data directory: this test replaces the save.
	var fixture := {"act": "act1", "scene_index": 1, "id": "intersection", "label": "TEST", "pos": [0, 0, 0]}
	var f := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	assert(f != null)
	f.store_string(JSON.stringify(fixture))
	f.close()
	var original := FileAccess.get_file_as_string(SAVE_PATH)
	root.set_meta("heartland_launch", "campaign")
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	var menu = main.menu_ui
	assert(menu.visible and menu.from_launch and menu.active_tab == "campaign")
	assert(not main.campaign.active and FileAccess.get_file_as_string(SAVE_PATH) == original)
	assert(not menu.buttons["continue_campaign"].disabled and menu.buttons["back"].visible)
	menu.buttons["new_campaign"].pressed.emit()
	await process_frame
	assert(menu._new_campaign_confirmation.visible and not main.campaign.active)
	menu._new_campaign_confirmation.hide()
	assert(FileAccess.get_file_as_string(SAVE_PATH) == original)
	menu.buttons["continue_campaign"].pressed.emit()
	await process_frame
	assert(main.campaign.active and main.campaign.scene_index == 1)
	menu.open_menu("campaign")
	menu.buttons["new_campaign"].pressed.emit()
	await process_frame
	assert(menu._new_campaign_confirmation.visible and main.campaign.scene_index == 1)
	menu._new_campaign_confirmation.confirmed.emit()
	menu._new_campaign_confirmation.hide()
	await process_frame
	assert(main.campaign.active and main.campaign.scene_index == 0)
	assert(main.campaign.load_saved_info().get("act") == "act1")
	var map_loader = load("res://scripts/custom_map_loader.gd").new()
	assert(map_loader.save_map("menu_custom_fixture", [{"type": "spawn", "position": [1.0, 0.0, 2.0], "scale": [1.0, 1.0, 1.0], "rotation": 0.0}]))
	menu.open_menu("multiplayer")
	menu._custom_map_edit.text = "menu_custom_fixture"
	menu.buttons["custom_map"].pressed.emit()
	assert(menu._selected_map == "custom:menu_custom_fixture")
	menu._max_players.value = 3
	menu._port_edit.text = "17992"
	menu.buttons["host_mp"].pressed.emit()
	await process_frame
	assert(main.mp_manager.is_host and main.mp_manager.max_players == 3)
	assert(main.mp_manager.active_map == "custom:menu_custom_fixture")
	assert(main.world.get_node_or_null("CustomMap") != null, "host should load its selected custom map")
	main.mp_manager.disconnect_session()
	DirAccess.remove_absolute(ProjectSettings.globalize_path(MAP_PATH))
	main.campaign.clear_save()
	menu.open_menu("campaign")
	assert(menu.buttons["continue_campaign"].disabled)
	var bad := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	bad.store_string("{}")
	bad.close()
	menu.refresh_campaign_save_state()
	assert(menu.buttons["continue_campaign"].disabled)
	menu.buttons["new_campaign"].pressed.emit()
	await process_frame
	assert(menu._new_campaign_confirmation.visible)
	menu._new_campaign_confirmation.hide()
	main.campaign.clear_save()
	print("CHECK campaign menu preserves save, confirmation and continue OK")
	menu.from_launch = true
	menu.open_menu("multiplayer")
	assert(menu.buttons["editor"].visible and menu.buttons["back"].visible)
	current_scene = main
	menu.buttons["back"].pressed.emit()
	await process_frame
	await process_frame
	assert(current_scene != null and current_scene.name == "MainMenu")
	assert(current_scene.find_children("*", "Button", true, false)[0].has_focus())
	print("CHECK launch Back restores focused main menu")
	quit(0)
