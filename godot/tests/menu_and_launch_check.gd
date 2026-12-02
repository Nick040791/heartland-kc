extends SceneTree
## Verification of Menu Flows (Campaign, Free-Roam, Multiplayer, Loadout, Settings),
## Persistence (user://), AI Doctrines & Suppression, Vehicle GDD §9 Armor/Tracks/Repair,
## and ENet Full State Sync (health, third_person, in_vehicle).

const MultiplayerManager = preload("res://scripts/multiplayer_manager.gd")

class FullSyncMockPlayer extends CharacterBody3D:
	var head: Node3D
	var crouching := false
	var prone := false
	var aiming := true
	var reloading := false
	var armed := true
	var bf_mode := true
	var lean_amount := 0.5
	var sliding := false
	var in_cover := false
	var health := 72.0
	var third_person := true
	var active_vehicle = null
	func _init() -> void:
		head = Node3D.new()
		add_child(head)
	func current_weapon_spec() -> Dictionary:
		return {"rig_slot": 1}


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for _i in range(6):
		await physics_frame

	var player = main.get_node("Player")
	var campaign = main.get_node("Campaign")
	var modes = main.get_node("Modes")
	var menu = main.get_node("MenuUI")
	var npc_mgr = main.get_node("NPCs")
	var veh_mgr = main.get_node("Vehicles")

	campaign.clear_save()
	player.clear_profile()

	# 1. Verify Tabbed Menu structure & Campaign + Continue + Free-Roam launches
	menu.open_menu("campaign")
	assert(menu.visible and menu.tab_containers.size() == 4, "Menu must open with 4 tabs")
	assert(menu.buttons["continue_campaign"].disabled, "Continue button disabled before any save exists")

	# Start Campaign via button, advance to scene 1 so user:// save writes scene_index=1
	menu.buttons["new_campaign"].pressed.emit()
	await process_frame
	assert(not menu.visible and campaign.active and modes.mode == "campaign", "New Campaign button must close menu & start Act I")
	campaign.go_to_scene(1)
	assert(campaign.has_saved_progress(), "Scene transition checkpoint must persist campaign progress")

	# Re-open menu -> Continue button now enabled; switch to Freeroam then back to Continue
	menu.open_menu("campaign")
	assert(not menu.buttons["continue_campaign"].disabled, "Continue button must enable when campaign save exists")
	menu.buttons["freeroam"].pressed.emit()
	await process_frame
	assert(modes.mode == "freeroam", "Free-Roam button must launch freeroam mode")

	menu.open_menu("campaign")
	menu.buttons["continue_campaign"].pressed.emit()
	await process_frame
	assert(modes.mode == "campaign" and campaign.active and campaign.scene_index == 1, "Continue Campaign must resume saved scene 1")
	print("MENU_CHECK campaign_continue_freeroam=OK scene=%d" % campaign.scene_index)

	# 2. Launch each of the 4 Multiplayer modes across maps via Multiplayer tab buttons
	for pair in [
		["mode_conquest", "map_gtb", "conquest", "gtb"],
		["mode_tdm", "map_quarry", "tdm", "quarry"],
		["mode_ctf", "map_heartland", "ctf", "heartland"],
		["mode_base_defense", "map_guam", "base_defense", "guam"],
	]:
		menu.open_menu("multiplayer")
		menu.buttons[pair[0]].pressed.emit()
		menu.buttons[pair[1]].pressed.emit()
		menu.buttons["deploy_mp"].pressed.emit()
		await process_frame
		await process_frame
		assert(modes.mode == pair[2] and modes.map_id == pair[3], "MP menu deploy mismatch for %s on %s" % [pair[2], pair[3]])
		assert(not menu.visible and player.armed and player.bf_mode, "Player must deploy armed in BF mode")
	print("MENU_CHECK mp_all_4_modes_via_ui=OK")

	# 3. Loadout Tab: 5-slot Gunsmith and unavailable appearance controls
	menu.open_menu("loadout")
	for key in ["skin", "hair_style", "hair_color", "outfit", "accessory", "shirt_color", "accent_color", "pants_color", "camo"]:
		assert(menu.buttons[key].disabled, "Fixed character appearance controls must be disabled")
	menu.buttons["optic"].pressed.emit()
	menu.buttons["barrel"].pressed.emit()
	menu.buttons["muzzle"].pressed.emit()
	menu.buttons["underbarrel"].pressed.emit()
	menu.buttons["magazine"].pressed.emit()
	assert(String(player.optic_id) == "holo", "Optic button should cycle to holo")
	assert(player.custom_cfg["attachments"].has("heavy_barrel"), "Barrel slot should equip heavy_barrel")
	assert(player.custom_cfg["attachments"].has("silencer"), "Muzzle slot should equip silencer")
	assert(player.custom_cfg["attachments"].has("grip"), "Underbarrel slot should equip grip")
	assert(player.custom_cfg["attachments"].has("extmag"), "Mag slot should equip extmag")
	print("MENU_CHECK loadout_5_slots=OK atts=%s" % str(player.custom_cfg["attachments"]))

	# 4. Settings Tab: FOV, sensitivity, environment & user:// profile save/reload
	menu.open_menu("settings")
	menu.buttons["fov"].pressed.emit()
	menu.buttons["sens"].pressed.emit()
	menu.buttons["save_settings"].pressed.emit()
	var saved_fov := float(player.base_fov)
	var saved_sens := float(player.mouse_sensitivity)
	player.base_fov = 70.0
	player.mouse_sensitivity = 0.0022
	assert(player.load_profile(), "Saved player profile must reload")
	assert(is_equal_approx(player.base_fov, saved_fov) and is_equal_approx(player.mouse_sensitivity, saved_sens), "Reloaded profile must restore FOV & sensitivity")
	menu.buttons["resume"].pressed.emit()
	assert(not menu.visible, "Resume button must close menu")
	print("MENU_CHECK settings_profile_save=OK fov=%.0f sens=%.4f" % [player.base_fov, player.mouse_sensitivity])

	# 5. AI Doctrines & Suppression
	var dprk = npc_mgr.spawn_actor({"type": "thug", "team": "enemy", "military": true, "doctrine": "dprk", "x": 10.0, "z": 10.0, "hp": 100.0})
	var rus = npc_mgr.spawn_actor({"type": "thug", "team": "enemy", "military": true, "doctrine": "russia", "x": 14.0, "z": 10.0, "hp": 100.0})
	assert(is_equal_approx(dprk.max_health, 90.0) and is_equal_approx(rus.max_health, 115.0), "Doctrines must scale DPRK(90) vs Russia(115) HP")
	rus.suppress(Vector3(14.0, 0.0, 20.0))
	assert(rus.suppression_timer > 1.5 and rus.crouching, "Suppressing NPC must trigger crouch & suppression timer")
	dprk.queue_free()
	rus.queue_free()
	print("MENU_CHECK ai_doctrines_suppression=OK")

	# 6. Vehicle GDD §9 HP, Directional Armor, Track Damage & Repair
	var tank = veh_mgr.spawn_vehicle({"type": "tank", "x": 0.0, "z": 0.0})
	var ifv = veh_mgr.spawn_vehicle({"type": "armored", "style": "armored", "x": 10.0, "z": 0.0})
	var mrap = veh_mgr.spawn_vehicle({"type": "humvee", "style": "humvee", "x": 20.0, "z": 0.0})
	assert(tank.max_health == 1000.0 and ifv.max_health == 500.0 and mrap.max_health == 250.0, "Vehicle GDD HP mismatch (1000/500/250)")
	var front_pt: Vector3 = tank.global_position + Vector3(0.0, 0.5, -3.0)
	tank.take_damage(100.0, front_pt)
	var after_front := float(tank.health)
	assert(is_equal_approx(after_front, 945.0), "Tank front armor must reduce 100 dmg to 55 (got hp=%.1f)" % after_front)
	var rear_pt: Vector3 = tank.global_position + Vector3(0.0, 0.5, 3.0)
	tank.take_damage(100.0, rear_pt)
	assert(is_equal_approx(tank.health, 780.0), "Tank rear armor must amplify 100 dmg to 165 (got hp=%.1f)" % tank.health)
	tank.take_damage(300.0, Vector3(0.0, tank.global_position.y + 0.3, 3.0))
	assert(tank.tracks_damaged, "Low hits depleting track_hp must mark tracks_damaged")
	var hp_before_repair: float = tank.health
	assert(tank.repair(300.0) and not tank.tracks_damaged and tank.health > hp_before_repair, "Vehicle repair() must restore HP and clear tracks_damaged")
	print("MENU_CHECK vehicle_armor_tracks_repair=OK")

	# 7. ENet Full State Sync (health, third_person, in_vehicle)
	campaign.clear_save()
	player.clear_profile()
	main.queue_free()
	await process_frame

	var hb := Node3D.new()
	hb.name = "HB"
	root.add_child(hb)
	set_multiplayer(SceneMultiplayer.new(), hb.get_path())
	var cb := Node3D.new()
	cb.name = "CB"
	root.add_child(cb)
	set_multiplayer(SceneMultiplayer.new(), cb.get_path())

	var hp := FullSyncMockPlayer.new()
	hb.add_child(hp)
	var cp := FullSyncMockPlayer.new()
	cp.health = 42.0
	cp.third_person = true
	var hmp := MultiplayerManager.new()
	hmp.name = "Multiplayer"
	hb.add_child(hmp)
	hmp.player = hp
	var cmp := MultiplayerManager.new()
	cmp.name = "Multiplayer"
	cb.add_child(cmp)
	cmp.player = cp
	# Simulate active vehicle with valid Node
	var dummy_v := Node3D.new()
	cb.add_child(dummy_v)
	cp.active_vehicle = dummy_v

	assert(hmp.host_server(17791, "H", "blue", "conquest", "heartland", "core") == OK)
	assert(cmp.join_server("127.0.0.1", 17791, "C", "red") == OK)

	var ok := false
	for _s in range(80):
		hmp.multiplayer.poll()
		cmp.multiplayer.poll()
		await physics_frame
		if hmp.remote_peers.size() == 1:
			var ent: Dictionary = hmp.remote_peers.values()[0]
			if is_equal_approx(float(ent.get("health", 0.0)), 42.0) and bool(ent.get("third_person", false)) and bool(ent.get("in_vehicle", false)):
				ok = true
				break
	assert(ok, "ENet must sync health, third_person, and in_vehicle state")
	cmp.disconnect_session()
	hmp.disconnect_session()
	print("MENU_CHECK enet_health_cam_vehicle=OK")
	quit()
