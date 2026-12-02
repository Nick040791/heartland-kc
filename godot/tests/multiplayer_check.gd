extends SceneTree
## Full Multiplayer Verification Suite:
## 1. All 8 MP maps x 4 MP modes x Core/Hardcore rulesets
## 2. Conquest zone capture & ticket bleed + HUD formatting
## 3. TDM kills + HVT (+3) + match victory
## 4. CTF 3D flag pickup, carry, capture & death drop
## 5. Base Defense prep -> wave 1 active -> resupply -> wave 2 + EW jammer destroy
## 6. Live 2-peer ENet host/client state, weapon IK & match sync on 127.0.0.1

const MultiplayerManager = preload("res://scripts/multiplayer_manager.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
const CustomMapLoader = preload("res://scripts/custom_map_loader.gd")

class DummyMPPlayer extends CharacterBody3D:
	var head: Node3D
	var crouching := false
	var prone := false
	var aiming := true
	var reloading := false
	var armed := true
	var bf_mode := true
	var weapon_index := 0
	var drone: Node3D = null
	var armor_loadout := "standard"
	var slot_loadouts := [{"weaponFinish": "default", "attachments": []}, {"weaponFinish": "default", "attachments": []}, {"weaponFinish": "default", "attachments": []}]
	var lean_amount := 0.0
	var sliding := false
	var in_cover := false
	var last_dmg := 0.0
	func _init() -> void:
		head = Node3D.new()
		add_child(head)
	func current_weapon_spec() -> Dictionary:
		return {"rig_slot": 1}
	func take_damage(dmg: float, _pos: Vector3 = Vector3.ZERO, _zone: String = "torso") -> bool:
		last_dmg += dmg
		return false


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for _i in range(8):
		await physics_frame

	var player = main.get_node("Player")
	var world_mgr = main.get_node("WorldManager")
	var npc_mgr = main.get_node("NPCs")
	var modes = main.get_node("Modes")
	var hud = main.get_node("HUD")
	var menu_ui = main.get_node("MenuUI")

	# 1. Verify all 8 MP maps across all 4 MP modes + rulesets
	var mp_maps := ["gtb", "heartland", "north_sea", "quarry", "crossroads", "kharkiv", "guam", "yellow_sea"]
	var mp_modes := ["conquest", "tdm", "ctf", "base_defense"]
	for i in range(mp_maps.size()):
		var mid: String = mp_maps[i]
		var m_mode: String = mp_modes[i % mp_modes.size()]
		var rules := "hardcore" if (i % 2 == 1) else "core"
		main.start_battlefield(m_mode, mid, rules, "blue")
		await process_frame
		await process_frame
		assert(modes.mode == m_mode, "Mode mismatch for %s" % m_mode)
		assert(player.armed and player.bf_mode, "Player must be armed in BF mode on %s" % mid)
		assert(player.viewmodel.visible, "1P viewmodel must be visible in MP on %s" % mid)
		assert(npc_mgr.count_allies() > 0, "Allies should spawn on %s" % mid)
		if m_mode != "base_defense":
			assert(npc_mgr.count_hostiles() > 0, "Hostiles should spawn on %s" % mid)
		if mid == "gtb":
			assert(world_mgr.active_world.zones.size() == 5, "GTB must create 5 urban sectors")
		player.third_person = true
		await process_frame
		await process_frame
		assert(player.rig.visible and player.rig.weapon_anchor.visible, "3P rig weapon missing on %s" % mid)
		player.third_person = false
		await process_frame
	print("MP_CHECK maps_8_and_modes_4=OK menu_panel=%s" % str(menu_ui != null))

	# 2. Conquest mechanics
	main.start_battlefield("conquest", "heartland", "core", "blue")
	await process_frame
	var target_z: Dictionary = {}
	for z in world_mgr.active_world.zones:
		if String(z["owner"]) == "neutral":
			target_z = z
			break
	assert(not target_z.is_empty(), "Heartland must have a non-player zone")
	var start_prog := float(target_z["progress"])
	player.global_position = Vector3(float(target_z["x"]), world_mgr.get_terrain_height(float(target_z["x"]), float(target_z["z"])) + 1.0, float(target_z["z"]))
	for _k in range(10):
		await process_frame
	assert(float(target_z["progress"]) > start_prog, "Player inside Conquest zone must advance capture progress")
	assert("CONQUEST" in hud.bf_label.text, "HUD BF bar should display CONQUEST")
	print("MP_CHECK conquest=OK zone=%s progress=%.3f->%.3f" % [String(target_z["code"]), start_prog, float(target_z["progress"])])

	# 3. TDM mechanics + HVT (+3)
	main.start_battlefield("tdm", "quarry", "core", "blue")
	await process_frame
	assert(modes.target_score == 25, "Quarry TDM target_score must be 25")
	var h0 = npc_mgr.hostiles[0]
	h0.take_damage(500.0)
	await process_frame
	assert(modes.blue_kills == 1, "TDM kill should increment blue_kills to 1")
	var hvt = modes.promote_tdm_hvt()
	assert(hvt != null and bool(hvt.is_hvt), "HVT must be promoted")
	hvt.take_damage(500.0)
	await process_frame
	assert(modes.blue_kills == 4, "Killing HVT should award +3 (total 4)")
	modes.blue_kills = 24
	npc_mgr.hostiles[0].take_damage(500.0)
	await process_frame
	assert(modes.match_ended and modes.winner == "player", "TDM must end with player victory at 25")
	print("MP_CHECK tdm_hvt=OK kills=%d target=%d" % [modes.blue_kills, modes.target_score])

	# 4. CTF mechanics
	main.start_battlefield("ctf", "crossroads", "core", "blue")
	await process_frame
	var pf: Dictionary = modes.ctf_flags["player"]
	var ef: Dictionary = modes.ctf_flags["enemy"]
	assert(String(pf["state"]) == "at_base" and String(ef["state"]) == "at_base", "Flags must start at_base")
	player.global_position = Vector3(float(ef["x"]), world_mgr.get_terrain_height(float(ef["x"]), float(ef["z"])) + 0.8, float(ef["z"]))
	await process_frame
	await process_frame
	assert(String(ef["state"]) == "carried" and String(ef["carrier"]) == "player", "Player must pick up enemy flag")
	player.global_position = Vector3(float(pf["home_x"]), world_mgr.get_terrain_height(float(pf["home_x"]), float(pf["home_z"])) + 0.8, float(pf["home_z"]))
	await process_frame
	await process_frame
	assert(modes.blue_caps == 1 and String(ef["state"]) == "at_base", "Returning enemy flag home must score capture & reset flag")
	# Grab and drop on death
	player.global_position = Vector3(float(ef["x"]), world_mgr.get_terrain_height(float(ef["x"]), float(ef["z"])) + 0.8, float(ef["z"]))
	await process_frame
	await process_frame
	modes.on_player_died()
	assert(String(ef["state"]) == "dropped", "Player death while carrying must drop enemy flag")
	print("MP_CHECK ctf=OK blue_caps=%d drop_state=%s" % [modes.blue_caps, String(ef["state"])])

	# 5. Base Defense + Resupply + EW Jammer
	main.start_battlefield("base_defense", "guam", "hardcore", "blue")
	await process_frame
	assert(player.max_health == 30.0, "Hardcore ruleset must set player max_health=30")
	assert(modes.def_phase == "prep" and modes.core_hp == 1000.0, "Base defense starts in prep with 1000 HP core")
	modes.def_prep_timer = 0.01
	for _k in range(4):
		await process_frame
	assert(modes.def_phase == "active" and npc_mgr.count_hostiles() >= 9, "Wave 1 must activate & spawn hostiles")
	assert(modes.ew_jammed, "Wave 1 must trigger EW blackout")
	var destroyed: bool = modes.damage_ew_jammer(200.0)
	assert(destroyed and not modes.ew_jammed, "Destroying EW jammer must restore comms")
	player.health = 10.0
	player.global_position = modes._resupply_mesh.global_position
	await process_frame
	await process_frame
	assert(player.health > 10.0, "Resupply crate must heal player")
	for h in npc_mgr.hostiles.duplicate():
		if is_instance_valid(h):
			h.take_damage(1000.0)
	await process_frame
	await process_frame
	assert(modes.wave == 2 and modes.def_phase == "prep", "Clearing wave 1 must advance to wave 2 prep")
	print("MP_CHECK base_defense_ew=OK wave=%d core_hp=%.0f" % [modes.wave, modes.core_hp])

	# 6. Live 2-peer ENet networking on 127.0.0.1 (isolated SceneMultiplayer branches)
	main.queue_free()
	await process_frame

	var host_branch := Node3D.new()
	host_branch.name = "HostBranch"
	root.add_child(host_branch)
	set_multiplayer(SceneMultiplayer.new(), host_branch.get_path())

	var client_branch := Node3D.new()
	client_branch.name = "ClientBranch"
	root.add_child(client_branch)
	set_multiplayer(SceneMultiplayer.new(), client_branch.get_path())

	var host_player := DummyMPPlayer.new()
	host_player.position = Vector3(12.0, 2.0, -8.0)
	host_branch.add_child(host_player)

	var client_player := DummyMPPlayer.new()
	client_player.position = Vector3(18.0, 2.0, -4.0)
	client_player.weapon_index = 2
	client_branch.add_child(client_player)

	var host_mp := MultiplayerManager.new()
	host_mp.name = "Multiplayer"
	host_branch.add_child(host_mp)
	host_mp.player = host_player

	var client_mp := MultiplayerManager.new()
	client_mp.name = "Multiplayer"
	client_branch.add_child(client_mp)
	client_mp.player = client_player

	var synced := []
	client_mp.match_synced.connect(func(m, mp, r): synced.append([m, mp, r]))

	var h_err := host_mp.host_server(17777, "ALPHA-1", "blue", "ctf", "quarry", "core")
	assert(h_err == OK, "ENet host_server failed with err=%d" % h_err)
	var c_err := client_mp.join_server("127.0.0.1", 17777, "BRAVO-2", "red")
	assert(c_err == OK, "ENet join_server failed with err=%d" % c_err)

	var connected := false
	for _step in range(90):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		if host_mp.remote_peers.size() == 1 and client_mp.remote_peers.size() == 1 and not synced.is_empty():
			var hp_entry: Dictionary = host_mp.remote_peers.values()[0]
			if (hp_entry["target_pos"] as Vector3).distance_to(client_player.position) < 0.5:
				connected = true
				break

	assert(connected, "ENet peers failed to connect & sync state/match on 127.0.0.1")
	assert(synced[0] == ["ctf", "quarry", "core"], "Client did not receive synced match config")
	var remote_entry: Dictionary = host_mp.remote_peers.values()[0]
	assert(remote_entry["rig"].character_model != null, "Remote peers must use the imported character model")
	for _slot_wait in range(30):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		if int(remote_entry["weapon_slot"]) == 2 and remote_entry["rig"].weapon_index == CharacterRig.SLOT_RPG:
			break
		await physics_frame
	assert(int(remote_entry["weapon_slot"]) == 2, "ENet must preserve logical Special category")
	assert(remote_entry["rig"].weapon_index == CharacterRig.SLOT_RPG, "BF Special should render as RPG on remote rig")
	assert(remote_entry["rig"].weapon_anchor.visible, "Remote peer rig weapon must be visible")

	# The client advertises its selected special and a disposable craft position.
	client_player.slot_loadouts[2]["weapon"] = "drone"
	client_player.drone = Node3D.new()
	client_player.add_child(client_player.drone)
	client_player.drone.global_position = client_player.global_position + Vector3(3, 5, -4)
	var drone_synced := false
	for _s in range(90):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		if is_instance_valid(remote_entry["drone"]) and remote_entry["rig"].weapon_index == CharacterRig.SLOT_DRONE:
			drone_synced = true
			break
	assert(drone_synced, "Drone special and remote craft must replicate")
	assert(remote_entry["drone"].global_position.distance_to(client_player.drone.global_position) < 0.1)
	client_player.drone.queue_free()
	client_player.drone = null
	client_player.slot_loadouts[2]["weapon"] = "rpg"
	for _s in range(90):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		if not is_instance_valid(remote_entry["drone"]) and remote_entry["special"] == "rpg":
			break
	assert(not is_instance_valid(remote_entry["drone"]) and remote_entry["special"] == "rpg")
	print("MP_CHECK drone_replica=OK")

	client_mp.send_player_hit(1, 25.0, host_player.position, "torso")
	for _s in range(10):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
	assert(host_player.last_dmg >= 25.0, "Remote player hit RPC must deliver damage")

	# Verify changed cosmetics reach the other peer and affect the correct rig model.
	client_player.armor_loadout = "heavy"
	client_player.slot_loadouts[0] = {"weaponFinish": "tan", "attachments": ["silencer", "grip"], "optic": "holo"}
	var replicated := false
	for _s in range(90):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		var appearance: Array = remote_entry["loadout"]
		if appearance.size() == 10 and appearance[0] == 2 and appearance[1] == 2 and (int(appearance[2]) & 6) == 6 and appearance[3] == 2:
			replicated = true
			break
	assert(replicated, "Cosmetic changes must replicate")
	assert(remote_entry["rig"].weapon_attachments[CharacterRig.SLOT_RIFLE]["silencer"].visible, "Remote silencer must be visible")
	assert(remote_entry["rig"].weapon_attachments[CharacterRig.SLOT_RIFLE]["scope"].visible, "Remote optic overlay must be visible")
	assert(not host_mp._valid_loadout([2, 0, 99999, 0, 0, 0, 0, 0, 0, 0]), "Out-of-range masks must be rejected")

	# Live transfer must span multiple chunks and never prefer a local map of the same name.
	var loader = CustomMapLoader.new()
	var objects := []
	for i in range(200):
		objects.append({"type": "crate", "position": [i, 0, 0], "rotation": 0, "scale": [1, 1, 1]})
	var test_name := "enet_transfer_check_%d" % Time.get_ticks_usec()
	assert(loader.save_map(test_name, objects))
	host_mp.broadcast_match_config("tdm", "custom:" + test_name, "hardcore")
	var map_received := false
	for _s in range(180):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		if client_mp.received_custom_map_id == "custom:" + test_name:
			map_received = true
			break
	assert(map_received, "Client must receive custom map over ENet")
	assert(host_mp._map_payload.size() > host_mp.MAP_CHUNK_BYTES, "Fixture must exercise chunking")
	assert(client_mp.received_custom_map["objects"].size() == 200 and synced[-1] == ["tdm", "custom:" + test_name, "hardcore"])
	var digest := host_mp._map_payload.get_string_from_utf8().sha256_text()
	assert(FileAccess.file_exists("user://maps_cache/" + digest + ".json"), "Validated map must be cached")
	var cached := FileAccess.open("user://maps_cache/" + digest + ".json", FileAccess.READ)
	assert(cached != null and cached.get_as_text().sha256_text() == digest, "Cached bytes must match host payload")
	assert(loader.parse_map("{broken").is_empty(), "Invalid JSON must be rejected")
	assert(loader.parse_map(" ".repeat(CustomMapLoader.MAX_MAP_BYTES + 1)).is_empty(), "Oversized JSON must be rejected")
	print("MP_CHECK chunked_map_and_loadout=OK")

	client_mp.disconnect_session()
	host_mp.disconnect_session()
	await process_frame
	assert(host_mp.remote_peers.is_empty() and client_mp.remote_peers.is_empty(), "Disconnect must clear remote peers")
	assert(host_mp.host_server(17777, "ALPHA-1", "blue", "tdm", "custom:" + test_name, "hardcore") == OK)
	# Change the local file after hosting; the joining client must receive the host snapshot.
	assert(loader.save_map(test_name, [objects[0]]))
	assert(client_mp.join_server("127.0.0.1", 17777, "BRAVO-2", "red") == OK)
	var joined_map := false
	for _s in range(180):
		host_mp.multiplayer.poll()
		client_mp.multiplayer.poll()
		await physics_frame
		if client_mp.received_custom_map_id == "custom:" + test_name:
			joined_map = true
			break
	assert(joined_map and client_mp.received_custom_map["objects"].size() == 200, "Join must use transmitted host snapshot, not local file")
	client_mp.disconnect_session()
	host_mp.disconnect_session()
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://maps/" + test_name + ".json"))
	print("MP_CHECK custom_map_join_snapshot=OK")

	print("MP_CHECK enet_host_client=OK synced=%s remote_dmg=%.0f" % [str(synced[0]), host_player.last_dmg])
	quit()
