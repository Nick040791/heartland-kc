extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const WorldManager = preload("res://scripts/world_manager.gd")
const ProjectileManager = preload("res://scripts/projectiles.gd")
const NPCManager = preload("res://scripts/npc_manager.gd")
const VehicleManager = preload("res://scripts/vehicle_manager.gd")
const DayNightWeather = preload("res://scripts/day_night_weather.gd")
const CinematicCamera = preload("res://scripts/cinematic_camera.gd")
const ModesManager = preload("res://scripts/modes_manager.gd")
const MultiplayerManager = preload("res://scripts/multiplayer_manager.gd")
const MenuUI = preload("res://scripts/menu_ui.gd")
const JoypadMapper = preload("res://scripts/joypad_mapper.gd")
const CustomMapLoader = preload("res://scripts/custom_map_loader.gd")
## Entry point for the Godot 4 port of HEARTLAND 26.
##
## Bootstraps KCWorld, WorldManager, Player (1P Viewmodel + 3P IK Rig),
## NPCManager, VehicleManager, ProjectileManager, DayNightWeather,
## CinematicCamera, Campaign Act I, ModesManager, MultiplayerManager,
## HUD, MenuUI, and AudioManager.

var world: Node3D
var world_manager: WorldManager
var player: CharacterBody3D
var campaign: Node
var modes: ModesManager
var mp_manager: MultiplayerManager
var npc_manager: NPCManager
var vehicle_manager: VehicleManager
var projectiles: ProjectileManager
var day_weather: DayNightWeather
var cinematic: CinematicCamera
var hud: CanvasLayer
var menu_ui: MenuUI
var joypad_mapper: Node
var audio: Node
var active_custom_map_id := ""
var active_custom_map_data: Dictionary = {}


func _ready() -> void:
	world = $KCWorld
	player = $Player
	campaign = $Campaign
	hud = $HUD
	audio = $AudioManager

	world.build()

	world_manager = WorldManager.new()
	world_manager.name = "WorldManager"
	add_child(world_manager)
	world_manager.register_kc_world(world)

	projectiles = ProjectileManager.new()
	projectiles.name = "Projectiles"
	add_child(projectiles)

	npc_manager = NPCManager.new()
	npc_manager.name = "NPCs"
	add_child(npc_manager)

	vehicle_manager = VehicleManager.new()
	vehicle_manager.name = "Vehicles"
	add_child(vehicle_manager)

	day_weather = DayNightWeather.new()
	day_weather.name = "DayNightWeather"
	add_child(day_weather)
	day_weather.setup($Sun, $WorldEnvironment, audio)

	cinematic = CinematicCamera.new()
	cinematic.name = "CinematicCamera"
	add_child(cinematic)

	modes = ModesManager.new()
	modes.name = "Modes"
	add_child(modes)

	mp_manager = MultiplayerManager.new()
	mp_manager.name = "Multiplayer"
	mp_manager.add_to_group("multiplayer_manager")
	add_child(mp_manager)

	menu_ui = MenuUI.new()
	menu_ui.name = "MenuUI"
	add_child(menu_ui)

	joypad_mapper = JoypadMapper.new()
	joypad_mapper.name = "JoypadMapper"
	add_child(joypad_mapper)

	# Wire cross-system references.
	projectiles.audio = audio
	projectiles.world_manager = world_manager
	projectiles.campaign = campaign
	projectiles.modes_manager = modes
	projectiles.multiplayer_manager = mp_manager

	npc_manager.world_manager = world_manager
	npc_manager.projectiles = projectiles
	npc_manager.audio = audio

	vehicle_manager.world_manager = world_manager
	vehicle_manager.projectiles = projectiles
	vehicle_manager.audio = audio

	player.world = world
	player.world_manager = world_manager
	player.projectiles = projectiles
	player.audio = audio
	player.vehicle_manager = vehicle_manager

	cinematic.player = player

	campaign.world = world
	campaign.world_manager = world_manager
	campaign.player = player
	campaign.npc_manager = npc_manager
	campaign.vehicle_manager = vehicle_manager
	campaign.projectiles = projectiles
	campaign.audio = audio
	campaign.day_weather = day_weather
	campaign.cinematic = cinematic

	modes.world = world
	modes.player = player
	modes.npc_manager = npc_manager
	modes.vehicle_manager = vehicle_manager
	modes.campaign = campaign
	modes.multiplayer_manager = mp_manager

	mp_manager.player = player
	mp_manager.projectiles = projectiles
	mp_manager.modes_manager = modes
	mp_manager.world_manager = world_manager
	mp_manager.game = self

	menu_ui.player = player
	menu_ui.day_weather = day_weather
	menu_ui.audio = audio
	menu_ui.campaign = campaign
	menu_ui.joypad_mapper = joypad_mapper

	# Signal wiring.
	campaign.objective_changed.connect(hud.show_objective)
	campaign.subtitle.connect(hud.show_subtitle)
	campaign.banner.connect(_on_banner)
	modes.objective_changed.connect(hud.show_objective)
	modes.banner.connect(_on_banner)
	modes.bf_hud_updated.connect(hud.update_bf_bar)
	player.armed_changed.connect(_on_armed_changed)
	player.weapon_changed.connect(_on_weapon_changed)
	player.hit_confirmed.connect(hud.show_hitmarker)
	player.damaged_from.connect(_on_player_damaged_from)

	menu_ui.start_campaign_requested.connect(start_campaign)
	menu_ui.continue_campaign_requested.connect(continue_campaign)
	menu_ui.start_freeroam_requested.connect(start_freeroam)
	menu_ui.start_battlefield_requested.connect(start_battlefield)
	menu_ui.host_mp_requested.connect(_on_host_mp_requested)
	menu_ui.join_mp_requested.connect(_on_join_mp_requested)
	menu_ui.disconnect_mp_requested.connect(_on_disconnect_mp_requested)
	menu_ui.quit_game_requested.connect(_on_quit_requested)
	mp_manager.match_synced.connect(_on_mp_match_synced)
	mp_manager.session_changed.connect(_on_mp_session_changed)

	# Restore persisted player profile if present.
	if player.has_method("load_profile"):
		player.load_profile()
	if player.has_method("load_loadout"):
		player.load_loadout()
	if joypad_mapper and player and player.get("pad_axis_mode") != null:
		joypad_mapper.set_mode(String(player.get("pad_axis_mode")))

	# Initial downtown vehicles + start Act I (or Main Menu in windowed launch / CLI MP args).
	_place_player()
	vehicle_manager.spawn_from_world(world)
	_sync_ammo_hud()

	var launch := String(get_tree().root.get_meta("heartland_launch", ""))
	if get_tree().root.has_meta("heartland_launch"):
		get_tree().root.remove_meta("heartland_launch")
	if not _apply_cli_mp_args():
		if launch == "play_custom":
			var map_name := String(get_tree().root.get_meta("heartland_map", ""))
			get_tree().root.remove_meta("heartland_map")
			start_freeroam()
			var loader = load("res://scripts/custom_map_loader.gd").new()
			var data: Dictionary = loader.load_map(map_name)
			if not data.is_empty():
				loader.populate(world, data)
				var spawn: Variant = loader.player_spawn(data)
				if spawn is Vector3:
					player.global_position = spawn + Vector3(0, 1.2, 0)
					player.velocity = Vector3.ZERO
			else:
				push_error("Custom map load failed: " + loader.error)
			menu_ui.close_menu()
		elif launch == "campaign" or launch == "multiplayer" or launch == "settings":
			# A menu launch must not start Act I: doing so writes a checkpoint.
			menu_ui.from_launch = true
			menu_ui.open_menu(launch)
		else:
			campaign.start_act1()
			await get_tree().physics_frame
			_snap_player_to_ground()
			await get_tree().physics_frame
			await get_tree().physics_frame
			_snap_player_to_ground()
			if DisplayServer.get_name() != "headless":
				menu_ui.open_menu("campaign")


func _clear_custom_map() -> void:
	active_custom_map_id = ""
	active_custom_map_data.clear()
	var custom := world.get_node_or_null("CustomMap") if world else null
	if custom:
		world.remove_child(custom)
		custom.queue_free()


func _clear_player_bodies() -> void:
	for body in get_tree().get_nodes_in_group("player_bodies"):
		body.queue_free()


func start_campaign() -> void:
	_clear_player_bodies()
	_clear_custom_map()
	projectiles.clear_all()
	var w := world_manager.switch_map("kc_downtown")
	campaign.world = w
	player.world = w
	modes.mode = "campaign"
	hud.set_hardcore_mode(false)
	hud.update_bf_bar({"visible": false})
	vehicle_manager.spawn_from_world(w)
	campaign.start_act1()
	_snap_player_to_ground()


func continue_campaign() -> void:
	_clear_player_bodies()
	_clear_custom_map()
	projectiles.clear_all()
	var w := world_manager.switch_map("kc_downtown")
	campaign.world = w
	player.world = w
	modes.mode = "campaign"
	hud.set_hardcore_mode(false)
	hud.update_bf_bar({"visible": false})
	vehicle_manager.spawn_from_world(w)
	if not campaign.continue_act1():
		push_warning("Cannot continue: no valid campaign save")
		menu_ui.open_menu("campaign")
		return
	_snap_player_to_ground()


func _on_quit_requested() -> void:
	get_tree().quit()


func start_freeroam() -> void:
	_clear_player_bodies()
	_clear_custom_map()
	projectiles.clear_all()
	var w := world_manager.switch_map("kc_downtown")
	player.world = w
	hud.set_hardcore_mode(false)
	modes.start_freeroam(w)
	player.apply_armor_loadout()
	_snap_player_to_ground()


func start_battlefield(mode_id: String, map_id: String, ruleset_id: String, team: String = "blue") -> void:
	var custom_name := ""
	var custom_data: Dictionary = {}
	var active_map_id := map_id
	if map_id.begins_with("custom:"):
		custom_name = map_id.trim_prefix("custom:")
		var loader = CustomMapLoader.new()
		if mp_manager and mp_manager.is_active and not mp_manager.is_host:
			if mp_manager.received_custom_map_id == map_id:
				custom_data = mp_manager.received_custom_map
		else:
			custom_data = loader.load_map(custom_name)
		if custom_data.is_empty():
			push_error("Custom multiplayer map failed to load: " + loader.error)
			return
		active_map_id = "custom_" + custom_name
	_clear_player_bodies()
	projectiles.clear_all()
	_clear_custom_map()
	var w := world_manager.switch_map("kc_downtown" if custom_name != "" else active_map_id)
	if custom_name != "":
		active_custom_map_id = map_id
		active_custom_map_data = custom_data.duplicate(true)
		var custom_loader = CustomMapLoader.new()
		custom_loader.populate(w, custom_data)
	player.world = w
	hud.set_hardcore_mode(ruleset_id == "hardcore")
	modes.start_battlefield(mode_id, w, ruleset_id, active_map_id, team)
	if custom_name != "":
		var custom_spawn: Variant = CustomMapLoader.new().player_spawn(custom_data)
		if custom_spawn is Vector3:
			player.global_position = custom_spawn + Vector3(0, 1.2, 0)
			player.velocity = Vector3.ZERO
	player.load_loadout()
	player.apply_armor_loadout()
	_snap_player_to_ground()
	if mp_manager and mp_manager.is_active and mp_manager.is_host:
		mp_manager.broadcast_match_config(mode_id, map_id, ruleset_id)


func _on_host_mp_requested(p_port: int, p_callsign: String, p_team: String, mode_id: String, map_id: String, ruleset_id: String, max_players: int) -> void:
	if mp_manager and mp_manager.is_active and not mp_manager.is_host:
		mp_manager.disconnect_session()
	start_battlefield(mode_id, map_id, ruleset_id, p_team)
	if mp_manager:
		mp_manager.host_server(p_port, p_callsign, p_team, mode_id, map_id, ruleset_id, max_players)


func _on_join_mp_requested(address: String, p_port: int, p_callsign: String, p_team: String) -> void:
	if mp_manager:
		mp_manager.join_server(address, p_port, p_callsign, p_team)


func _on_disconnect_mp_requested() -> void:
	if mp_manager:
		mp_manager.disconnect_session()


func _on_mp_match_synced(mode_id: String, map_id: String, ruleset_id: String) -> void:
	var team := mp_manager.local_team if mp_manager else "blue"
	start_battlefield(mode_id, map_id, ruleset_id, team)


func _on_mp_session_changed(status_text: String, _peer_count: int) -> void:
	if menu_ui:
		menu_ui.set_network_status(status_text)
	_on_banner("MULTIPLAYER", status_text)


func _apply_cli_mp_args() -> bool:
	var args := OS.get_cmdline_user_args()
	if args.is_empty():
		return false
	var wants_mp := false
	var mp_mode := "conquest"
	var mp_map := "heartland"
	var mp_rules := "core"
	var mp_team := "blue"
	var mp_host := false
	var mp_join := ""
	var mp_port := 7777
	var mp_callsign := "PLAYER"
	for a in args:
		if a.begins_with("--mp-mode="):
			mp_mode = a.get_slice("=", 1)
			wants_mp = true
		elif a.begins_with("--mp-map="):
			mp_map = a.get_slice("=", 1)
			wants_mp = true
		elif a.begins_with("--mp-ruleset="):
			mp_rules = a.get_slice("=", 1)
		elif a.begins_with("--team="):
			mp_team = a.get_slice("=", 1)
		elif a == "--host":
			mp_host = true
			wants_mp = true
		elif a.begins_with("--join="):
			mp_join = a.get_slice("=", 1)
			wants_mp = true
		elif a.begins_with("--port="):
			mp_port = int(a.get_slice("=", 1))
		elif a.begins_with("--callsign="):
			mp_callsign = a.get_slice("=", 1)
	if not wants_mp:
		return false
	start_battlefield(mp_mode, mp_map, mp_rules, mp_team)
	if mp_host:
		mp_manager.host_server(mp_port, mp_callsign, mp_team, mp_mode, mp_map, mp_rules)
	elif mp_join != "":
		mp_manager.join_server(mp_join, mp_port, mp_callsign, mp_team)
	return true


func _snap_player_to_ground() -> void:
	if world_manager == null or player == null:
		return
	# Campaign scenes stage their own flat ground and place the player exactly.
	# Snapping to the raw terrain here drops Cole below the street diorama.
	if campaign and campaign.active:
		return
	var p: Vector3 = player.global_position
	p.y = world_manager.get_terrain_height(p.x, p.z) + 1.2
	player.global_position = p
	player.velocity = Vector3.ZERO


func _place_player() -> void:
	var spawn := Vector3(0, 0, -400)
	if world.landmarks.has("Power & Light"):
		var a: Dictionary = world.landmarks["Power & Light"]
		spawn = Vector3(float(a["x"]) + 8.0, 0.0, float(a["z"]) + 22.0)
	spawn.y = world.get_terrain_height(spawn.x, spawn.z) + 2.0
	player.global_position = spawn


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventJoypadButton and event.pressed:
		var jb := event as InputEventJoypadButton
		var back_held := false
		for pid in Input.get_connected_joypads():
			if Input.is_joy_button_pressed(pid, JOY_BUTTON_BACK):
				back_held = true
				break
		if back_held and day_weather:
			if jb.button_index == JOY_BUTTON_DPAD_UP:
				day_weather.toggle_vision_mode("nvg")
				if player: player._back_chord_used = true
				get_viewport().set_input_as_handled()
				return
			elif jb.button_index == JOY_BUTTON_DPAD_DOWN:
				day_weather.toggle_vision_mode("thermal")
				if player: player._back_chord_used = true
				get_viewport().set_input_as_handled()
				return
			elif jb.button_index == JOY_BUTTON_DPAD_LEFT:
				var w := day_weather.cycle_weather()
				_on_banner("WEATHER", w)
				if player: player._back_chord_used = true
				get_viewport().set_input_as_handled()
				return
			elif jb.button_index == JOY_BUTTON_DPAD_RIGHT:
				var t := day_weather.cycle_time_of_day()
				_on_banner("TIME OF DAY", t)
				if player: player._back_chord_used = true
				get_viewport().set_input_as_handled()
				return
	if event.is_action_pressed("cycle_weather") and day_weather:
		var w := day_weather.cycle_weather()
		_on_banner("WEATHER", w)
	elif event.is_action_pressed("cycle_time") and day_weather:
		var t := day_weather.cycle_time_of_day()
		_on_banner("TIME OF DAY", t)
	elif event.is_action_pressed("vision_nvg") and day_weather:
		day_weather.toggle_vision_mode("nvg")
	elif event.is_action_pressed("vision_thermal") and day_weather:
		day_weather.toggle_vision_mode("thermal")


func _process(delta: float) -> void:
	if world_manager == null or player == null:
		return
	world_manager.update_world(delta)
	world_manager.update_streaming(player.global_position.x, player.global_position.z)
	if day_weather:
		day_weather.follow_position(player.global_position)

	hud.update_vitals(player.health, player.armor)
	hud.update_vehicle(player.active_vehicle)
	hud.update_drone(player, delta)
	_sync_ammo_hud()

	var stance_txt: String = player.get_stance_pill() if player.has_method("get_stance_pill") else ("PRONE" if player.prone else ("CROUCH" if player.crouching else "STAND"))
	if player.get("bandaging"):
		stance_txt += " · BANDAGING"
	var w: Dictionary = player.current_weapon_spec()
	var optic := WeaponsData.optic_spec(player.optic_id, w)
	var show_scope: bool = player.aiming and player.ads_blend > 0.82 and String(optic.get("overlay", "")) == "lens"
	var near_veh := vehicle_manager.find_nearest(player.global_position, 5.2, true) if (vehicle_manager and player.active_vehicle == null) else null
	var hint := "[F] ENTER %s" % near_veh.kind.to_upper() if near_veh != null else ("[F] EXIT VEHICLE" if player.active_vehicle != null else "")
	var clock_txt := day_weather.get_clock_text() if day_weather else ""
	var show_crosshair: bool = not cinematic.active and ((player.active_vehicle == null and (player.third_person or player.ads_blend < 0.55)) or (player.active_vehicle != null and player.active_vehicle.has_native_weapons() and not (player.active_vehicle.kind == "tank" and not player.active_vehicle._third_person_cam)))
	hud.update_tactical(stance_txt, player.grenades, player.flashlight_on, String(optic.get("name", "IRON")), clock_txt, show_scope, show_crosshair, hint)

	var active_w := world_manager.active_world
	var lms: Dictionary = active_w.landmarks if (active_w and active_w.get("landmarks") != null) else {}
	hud.update_minimap(player.global_position, player.rotation.y, lms, npc_manager.allies, npc_manager.hostiles)


func _sync_ammo_hud() -> void:
	var w: Dictionary = player.current_weapon_spec()
	var cap: int = player._magazine_capacity()
	var count := int(player.ammo[player.weapon_index]) if player.weapon_index < player.ammo.size() else 0
	hud.update_ammo(WeaponsData.get_player_slot_name(player.weapon_index) + " · " + String(w["name"]), count, cap, player.armed, player.reloading)


func _on_banner(title: String, sub: String) -> void:
	if hud.has_method("show_banner"):
		hud.show_banner(title, sub, 3.0)


func _on_armed_changed(armed: bool) -> void:
	_sync_ammo_hud()
	if audio and armed:
		audio.reload("rifle", 0)


func _on_weapon_changed(_wname: String) -> void:
	_sync_ammo_hud()


func _on_player_damaged_from(source_pos: Vector3) -> void:
	if hud and hud.has_method("show_damage_direction") and player:
		var view := get_viewport().get_camera_3d()
		var yaw: float = view.global_rotation.y if view else player.rotation.y
		hud.show_damage_direction(player.global_position, yaw, source_pos)
