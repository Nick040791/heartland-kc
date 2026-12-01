extends Node
const WeaponsData = preload("res://scripts/weapons_data.gd")
## Non-campaign game modes: Free-Roam Downtown KC (contracts, wanted stars,
## pedestrians) + Battlefield / Multiplayer Modes (Conquest, TDM, CTF,
## Base Defense, Electronic Warfare Jammer).

signal objective_changed(title: String, detail: String)
signal banner(title: String, sub: String)
signal bf_hud_updated(data: Dictionary)
signal freeroam_updated(cash: int, wanted: int)

var mode := "campaign"          # "campaign", "freeroam", "conquest", "tdm", "ctf", "base_defense"
var map_id := "heartland"
var ruleset_id := "core"
var player_team := "blue"
var match_ended := false
var winner := ""
var target_score := 200

var world: Node3D = null
var player: CharacterBody3D = null
var npc_manager: Node = null
var vehicle_manager: Node = null
var campaign: Node = null
var multiplayer_manager: Node = null

var cash := 0
var wanted := 0
var max_tickets := 200.0
var blue_tickets := 200.0
var red_tickets := 200.0
var blue_kills := 0
var red_kills := 0
var blue_caps := 0
var red_caps := 0

# TDM High-Value Target
var tdm_hvt: Node3D = null
var _hvt_timer := 24.0

# Capture The Flag state
var ctf_flags: Dictionary = {}

# Base Defense state
var wave := 1
var max_waves := 5
var def_phase := "prep"
var def_prep_timer := 6.0
var core_hp := 1000.0
var core_max_hp := 1000.0
var core_pos := Vector3.ZERO
var wave_total := 0
var wave_remaining := 0
var _core_mesh: Node3D = null
var _core_crystal: Node3D = null
var _resupply_mesh: Node3D = null
var _resupply_timer := 0.0

# Electronic Warfare Jammer state
var ew_jammed := false
var ew_duration := 0.0
var ew_jammer_hp := 0.0
var ew_jammer_max_hp := 160.0
var ew_jammer_pos := Vector3.ZERO
var _ew_timer := 38.0
var _ew_jammer_node: Node3D = null
var _ew_dish_node: Node3D = null

var _contract_target := Vector3.ZERO
var _contract_name := ""
var _contract_stage := "idle"
var _contract_marker: Node3D = null
var _squad_timer := 0.0
var _objective_timer := 0.0
var _mode_objects: Array = []


func _ready() -> void:
	add_to_group("modes")


func _connect_npc_signals() -> void:
	if npc_manager and npc_manager.has_signal("actor_killed"):
		if not npc_manager.actor_killed.is_connected(on_npc_killed):
			npc_manager.actor_killed.connect(on_npc_killed)


func start_freeroam(p_world: Node3D) -> void:
	mode = "freeroam"
	map_id = "kc_downtown"
	match_ended = false
	winner = ""
	world = p_world
	if campaign:
		campaign.stop_act()
	_clear_mode_objects()
	_set_conquest_zone_visibility(false)
	wanted = 0
	if player:
		player.set_bf_mode(false, false)
		var sp_arr: Array = world.spawn_points["player"] if (world and world.get("spawn_points") != null and not world.spawn_points["player"].is_empty()) else []
		var sp: Dictionary = sp_arr[0] if not sp_arr.is_empty() else {"x": 0.0, "z": -380.0}
		var gx := float(sp["x"])
		var gz := float(sp["z"])
		var gy := float(world.get_terrain_height(gx, gz)) if world else 0.0
		player.global_position = Vector3(gx, gy + 1.2, gz)
	if npc_manager:
		npc_manager.clear_all()
		if world and world.get("ped_spots") != null:
			npc_manager.spawn_peds_from_world(world.ped_spots, 22)
	if vehicle_manager:
		vehicle_manager.spawn_from_world(world)
	_start_next_contract()
	freeroam_updated.emit(cash, wanted)
	banner.emit("DOWNTOWN KC", "FREE ROAM // CONTRACTS LIVE")


func start_battlefield(p_mode: String, p_world: Node3D, p_ruleset_id: String = "core", p_map_id: String = "heartland", p_team: String = "blue") -> void:
	mode = p_mode if p_mode in ["conquest", "tdm", "ctf", "base_defense"] else "conquest"
	world = p_world
	ruleset_id = p_ruleset_id
	map_id = p_map_id
	player_team = "red" if p_team == "red" else "blue"
	match_ended = false
	winner = ""
	if campaign:
		campaign.stop_act()
	_clear_mode_objects()
	_connect_npc_signals()

	max_tickets = 150.0 if map_id == "gtb" else 200.0
	if world and world.get("def") != null:
		var def_dict: Dictionary = world.get("def")
		if def_dict.has("tickets"):
			max_tickets = float(def_dict["tickets"])
	blue_tickets = max_tickets
	red_tickets = max_tickets
	blue_kills = 0
	red_kills = 0
	blue_caps = 0
	red_caps = 0
	tdm_hvt = null
	_hvt_timer = 24.0
	wave = 1
	def_phase = "prep"
	def_prep_timer = 6.0
	core_hp = 1000.0
	core_max_hp = 1000.0
	wave_total = 0
	wave_remaining = 0
	ew_jammed = false
	ew_duration = 0.0
	ew_jammer_hp = 0.0
	_ew_timer = 38.0
	_squad_timer = 4.0
	_objective_timer = 0.2

	_set_conquest_zone_visibility(mode == "conquest")
	_reset_zones()

	if mode == "tdm":
		target_score = 25 if map_id in ["quarry", "north_sea"] else (35 if map_id in ["crossroads", "kharkiv"] else 50)
	elif mode == "ctf":
		target_score = 3
		_init_ctf_flags()
	elif mode == "base_defense":
		target_score = max_waves
		_init_base_defense()
	else:
		target_score = int(max_tickets)

	if player:
		player.apply_ruleset(ruleset_id)
		player.set_bf_mode(true, true)
		_place_player_bf_spawn()

	if npc_manager:
		npc_manager.clear_all()
		_maintain_bf_squads()

	if vehicle_manager:
		var allow_vehicles := true
		if world and world.get("def") != null:
			var def_dict: Dictionary = world.get("def")
			var ps: Array = def_dict.get("parkedSpots", [])
			var vs: Array = def_dict.get("vehicleSpots", [])
			if ps.is_empty() and vs.is_empty():
				allow_vehicles = false
		if allow_vehicles:
			vehicle_manager.spawn_from_world(world)
		else:
			vehicle_manager.clear_all()

	objective_changed.emit(mode.to_upper(), _objective_summary())
	banner.emit("%s // %s" % [mode.to_upper(), map_id.to_upper()], "DEPLOYED TO THEATRE (%s)" % ruleset_id.to_upper())
	_emit_bf_hud()


func _reset_zones() -> void:
	if world == null or world.get("zones") == null:
		return
	for i in range(world.zones.size()):
		var z: Dictionary = world.zones[i]
		if not z.has("initial_owner"):
			z["initial_owner"] = String(z.get("owner", "neutral"))
		var own := String(z["initial_owner"])
		z["owner"] = own
		z["progress"] = 1.0 if own == "player" else (-1.0 if own == "enemy" else 0.0)
		_apply_zone_color(z, own)


func _apply_zone_color(z: Dictionary, own: String) -> void:
	var col_hex := 0x4a90d9 if own == "player" else (0xd94a4a if own == "enemy" else 0x9aa4b2)
	var col := WeaponsData.hex(col_hex)
	if z.has("flag_mat") and z["flag_mat"] is StandardMaterial3D:
		var fm: StandardMaterial3D = z["flag_mat"]
		fm.albedo_color = col
		fm.emission = col
	if z.has("ring_mat") and z["ring_mat"] is StandardMaterial3D:
		var rm: StandardMaterial3D = z["ring_mat"]
		rm.albedo_color = WeaponsData.hex(col_hex, 0.45)
		rm.emission = col


func _set_conquest_zone_visibility(vis: bool) -> void:
	if world == null or world.get("zones") == null:
		return
	for z in world.zones:
		var ring = z.get("ring")
		var flag = z.get("flag")
		if is_instance_valid(ring):
			(ring as Node3D).visible = vis
		if is_instance_valid(flag):
			(flag as Node3D).visible = vis


func _base_point(side: String) -> Vector3:
	if world and world.get("spawn_points") != null:
		var sps: Array = world.spawn_points.get("player" if side == "player" else "enemy", [])
		if not sps.is_empty():
			var sp: Dictionary = sps[0]
			var x := float(sp.get("x", 0.0))
			var z := float(sp.get("z", 60.0 if side == "player" else -60.0))
			var y := float(world.get_terrain_height(x, z))
			return Vector3(x, y, z)
	return Vector3(0.0, 0.0, 60.0 if side == "player" else -60.0)


func _place_player_bf_spawn() -> void:
	if player == null or world == null:
		return
	var p := _base_point("player")
	player.global_position = Vector3(p.x, p.y + 1.2, p.z)
	player.velocity = Vector3.ZERO


func on_player_died() -> void:
	if mode == "freeroam":
		wanted = 0
		if player:
			player.health = player.max_health
			player.armor = 50.0
			_place_player_bf_spawn()
		freeroam_updated.emit(cash, wanted)
		banner.emit("WASTED", "BACK ON THE STREET")
	elif mode != "campaign":
		if mode == "conquest" and not match_ended:
			blue_tickets = maxf(0.0, blue_tickets - 1.0)
		elif mode == "tdm" and not match_ended:
			red_kills += 1
		if mode == "ctf":
			var ef: Dictionary = ctf_flags.get("enemy", {})
			if ef.get("carrier") is String and String(ef["carrier"]) == "player":
				_drop_flag(ef, player.global_position.x, player.global_position.z)
		if player:
			player.health = player.max_health
			_place_player_bf_spawn()
		banner.emit("KIA", "REDEPLOYED TO FOB")


func on_npc_killed(actor: Node) -> void:
	if match_ended or actor == null:
		return
	var ateam := String(actor.get("team") if actor.get("team") != null else "")
	if mode == "conquest":
		if ateam == "enemy":
			red_tickets = maxf(0.0, red_tickets - 1.0)
		elif ateam == "player":
			blue_tickets = maxf(0.0, blue_tickets - 1.0)
	elif mode == "tdm":
		if ateam == "enemy":
			var pts := 3 if bool(actor.get("is_hvt")) else 1
			blue_kills += pts
			if tdm_hvt == actor:
				tdm_hvt = null
		elif ateam == "player":
			red_kills += 1
	elif mode == "ctf":
		for side in ["player", "enemy"]:
			if ctf_flags.has(side):
				var f: Dictionary = ctf_flags[side]
				if f.get("state") == "carried" and f.get("carrier") == actor and actor is Node3D:
					_drop_flag(f, (actor as Node3D).global_position.x, (actor as Node3D).global_position.z)
	elif mode == "base_defense":
		if ateam == "enemy" and npc_manager:
			wave_remaining = maxi(0, npc_manager.count_hostiles() - 1)


func _process(delta: float) -> void:
	if mode == "campaign":
		return
	if mode == "freeroam":
		_update_freeroam(delta)
	else:
		_update_battlefield(delta)


# ------------------------------------------------------------ Freeroam KC ----
func _start_next_contract() -> void:
	if world == null or world.landmarks.is_empty():
		return
	var keys: Array = world.landmarks.keys()
	_contract_name = String(keys[randi() % keys.size()])
	var a: Dictionary = world.landmarks[_contract_name]
	var cx := float(a["x"])
	var cz := float(a["z"])
	var cy := float(world.get_terrain_height(cx, cz))
	_contract_target = Vector3(cx, cy, cz)
	_contract_stage = "travel"
	if is_instance_valid(_contract_marker):
		_contract_marker.queue_free()
	_contract_marker = MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 1.2
	cm.bottom_radius = 1.6
	cm.height = 24.0
	_contract_marker.mesh = cm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = WeaponsData.hex(0x57e6c2, 0.28)
	mat.emission_enabled = true
	mat.emission = WeaponsData.hex(0x57e6c2)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_contract_marker.material_override = mat
	_contract_marker.position = _contract_target + Vector3(0.0, 12.0, 0.0)
	add_child(_contract_marker)
	objective_changed.emit("CONTRACT", "REACH %s" % _contract_name.to_upper())


func _update_freeroam(_dt: float) -> void:
	if player == null:
		return
	var pp := Vector2(player.global_position.x, player.global_position.z)
	var tp := Vector2(_contract_target.x, _contract_target.z)
	if _contract_stage == "travel" and pp.distance_to(tp) < 12.0:
		_contract_stage = "fight"
		if npc_manager:
			npc_manager.spawn_hostiles(4, _contract_target.x, _contract_target.z, false)
		objective_changed.emit("CONTRACT", "CLEAR HOSTILES AT %s" % _contract_name.to_upper())
	elif _contract_stage == "fight" and npc_manager and npc_manager.count_hostiles() == 0:
		cash += 1200
		freeroam_updated.emit(cash, wanted)
		banner.emit("CONTRACT COMPLETE", "+$1,200")
		_start_next_contract()


func add_wanted(stars: int = 1) -> void:
	if mode != "freeroam":
		return
	wanted = clampi(wanted + stars, 0, 5)
	freeroam_updated.emit(cash, wanted)
	if npc_manager and player and npc_manager.count_hostiles() < wanted * 2:
		npc_manager.spawn_cops(2, player.global_position.x + 20.0, player.global_position.z + 20.0)


# ----------------------------------------------------------- Battlefield MP ---
func _update_battlefield(delta: float) -> void:
	if match_ended:
		_emit_bf_hud()
		return

	_squad_timer -= delta
	if _squad_timer <= 0.0:
		_squad_timer = 5.0
		if mode != "base_defense":
			_maintain_bf_squads()

	_objective_timer -= delta
	if _objective_timer <= 0.0:
		_objective_timer = 1.5
		_assign_squad_objectives()

	# Check attachment crate pickups
	if player and world and world.get("attachment_pickups") != null:
		for ap in world.attachment_pickups:
			if bool(ap.get("picked", false)):
				continue
			var d := Vector2(player.global_position.x - float(ap["x"]), player.global_position.z - float(ap["z"])).length()
			if d < 2.2:
				ap["picked"] = true
				if is_instance_valid(ap.get("mesh")):
					(ap["mesh"] as Node).queue_free()
				var atype := String(ap["type"])
				var atts: Array = player.custom_cfg["attachments"]
				if not atts.has(atype):
					atts.append(atype)
					player.apply_customization({"attachments": atts})
				banner.emit("ATTACHMENT", atype.to_upper() + " EQUIPPED")

	if mode == "conquest":
		_update_conquest(delta)
	elif mode == "tdm":
		_update_tdm(delta)
	elif mode == "ctf":
		_update_ctf(delta)
	elif mode == "base_defense":
		_update_base_defense(delta)

	_update_ew(delta)
	_emit_bf_hud()


func _map_enemy_doctrine() -> String:
	if map_id == "quarry":
		return "dprk"
	if map_id in ["north_sea", "crossroads", "kharkiv"]:
		return "russia"
	return "pla"


func _maintain_bf_squads(min_allies: int = 6, min_hostiles: int = 8) -> void:
	if npc_manager == null or world == null:
		return
	var p0 := _base_point("player")
	var e0 := _base_point("enemy")
	if npc_manager.count_allies() < min_allies:
		npc_manager.spawn_allies_near(p0.x, p0.z, 3, false)
	if mode != "base_defense" and npc_manager.count_hostiles() < min_hostiles:
		npc_manager.spawn_hostiles(3, e0.x, e0.z, true, _map_enemy_doctrine())


func _assign_squad_objectives() -> void:
	if npc_manager == null:
		return
	var p_tgt := _base_point("enemy")
	var e_tgt := _base_point("player")
	if mode == "conquest" and world and world.get("zones") != null and not world.zones.is_empty():
		var e_targets: Array = []
		var p_targets: Array = []
		for z in world.zones:
			if String(z["owner"]) != "player":
				p_targets.append(z)
			if String(z["owner"]) != "enemy":
				e_targets.append(z)
		if p_targets.is_empty():
			p_targets = world.zones
		if e_targets.is_empty():
			e_targets = world.zones
		for i in range(npc_manager.allies.size()):
			var a = npc_manager.allies[i]
			if is_instance_valid(a) and a.has_method("set_objective"):
				var z: Dictionary = p_targets[i % p_targets.size()]
				a.set_objective(Vector3(float(z["x"]), float(z.get("y", 0.0)), float(z["z"])))
		for i in range(npc_manager.hostiles.size()):
			var h = npc_manager.hostiles[i]
			if is_instance_valid(h) and h.has_method("set_objective"):
				var z: Dictionary = e_targets[i % e_targets.size()]
				h.set_objective(Vector3(float(z["x"]), float(z.get("y", 0.0)), float(z["z"])))
	elif mode == "ctf" and ctf_flags.has("player") and ctf_flags.has("enemy"):
		var pf: Dictionary = ctf_flags["player"]
		var ef: Dictionary = ctf_flags["enemy"]
		for a in npc_manager.allies:
			if not is_instance_valid(a) or not a.has_method("set_objective"):
				continue
			if ef.get("carrier") == a:
				a.set_objective(Vector3(float(pf["home_x"]), 0.0, float(pf["home_z"])))
			elif pf.get("state") != "at_base":
				a.set_objective(Vector3(float(pf["x"]), 0.0, float(pf["z"])))
			else:
				a.set_objective(Vector3(float(ef["x"]), 0.0, float(ef["z"])))
		for h in npc_manager.hostiles:
			if not is_instance_valid(h) or not h.has_method("set_objective"):
				continue
			if pf.get("carrier") == h:
				h.set_objective(Vector3(float(ef["home_x"]), 0.0, float(ef["home_z"])))
			elif ef.get("state") != "at_base":
				h.set_objective(Vector3(float(ef["x"]), 0.0, float(ef["z"])))
			else:
				h.set_objective(Vector3(float(pf["x"]), 0.0, float(pf["z"])))
	elif mode == "base_defense":
		for i in range(npc_manager.allies.size()):
			var a = npc_manager.allies[i]
			if is_instance_valid(a) and a.has_method("set_objective"):
				var ang := float(i) * (TAU / maxf(1.0, float(npc_manager.allies.size())))
				a.set_objective(core_pos + Vector3(cos(ang) * 14.0, 0.0, sin(ang) * 14.0))
		for h in npc_manager.hostiles:
			if is_instance_valid(h) and h.has_method("set_objective"):
				h.set_objective(core_pos)
	else:
		# TDM: converge near center or HVT
		var center := _base_point("player").lerp(_base_point("enemy"), 0.5)
		if is_instance_valid(tdm_hvt):
			p_tgt = (tdm_hvt as Node3D).global_position
		else:
			p_tgt = center
		e_tgt = center
		for a in npc_manager.allies:
			if is_instance_valid(a) and a.has_method("set_objective"):
				a.set_objective(p_tgt)
		for h in npc_manager.hostiles:
			if is_instance_valid(h) and h.has_method("set_objective"):
				h.set_objective(e_tgt)


func _end_match(p_winner: String, sub: String) -> void:
	if match_ended:
		return
	match_ended = true
	winner = p_winner
	clear_ew_blackout(false)
	banner.emit("VICTORY" if p_winner == "player" else "DEFEAT", sub)


# --------------------------------------------------------------- Conquest ----
func _update_conquest(dt: float) -> void:
	if world == null or world.get("zones") == null:
		return
	var blue_owned := 0
	var red_owned := 0
	for z in world.zones:
		var zx := float(z["x"])
		var zz := float(z["z"])
		var rad := float(z["radius"])
		var b_cnt := 0
		var r_cnt := 0
		if player and Vector2(player.global_position.x - zx, player.global_position.z - zz).length() <= rad:
			b_cnt += 1
		if npc_manager:
			for a in npc_manager.allies:
				if is_instance_valid(a) and Vector2((a as Node3D).global_position.x - zx, (a as Node3D).global_position.z - zz).length() <= rad:
					b_cnt += 1
			for h in npc_manager.hostiles:
				if is_instance_valid(h) and Vector2((h as Node3D).global_position.x - zx, (h as Node3D).global_position.z - zz).length() <= rad:
					r_cnt += 1
		if b_cnt != r_cnt:
			z["progress"] = clampf(float(z["progress"]) + float(b_cnt - r_cnt) * 0.18 * dt, -1.0, 1.0)
			var prev := String(z["owner"])
			if float(z["progress"]) >= 0.99:
				z["owner"] = "player"
			elif float(z["progress"]) <= -0.99:
				z["owner"] = "enemy"
			elif absf(float(z["progress"])) < 0.2:
				z["owner"] = "neutral"
			if String(z["owner"]) != prev:
				_apply_zone_color(z, String(z["owner"]))
				var zname := "%s · %s" % [String(z.get("code", "")), String(z.get("name", "SECTOR"))]
				if z["owner"] == "player":
					banner.emit("SECTOR CAPTURED", zname)
				elif z["owner"] == "enemy":
					banner.emit("SECTOR LOST", zname)
		if z["owner"] == "player":
			blue_owned += 1
		elif z["owner"] == "enemy":
			red_owned += 1

	if blue_owned > red_owned:
		red_tickets = maxf(0.0, red_tickets - float(blue_owned - red_owned) * 0.65 * dt)
	elif red_owned > blue_owned:
		blue_tickets = maxf(0.0, blue_tickets - float(red_owned - blue_owned) * 0.65 * dt)
	red_tickets = maxf(0.0, red_tickets - float(blue_owned) * 0.05 * dt)
	blue_tickets = maxf(0.0, blue_tickets - float(red_owned) * 0.05 * dt)

	if red_tickets <= 0.0:
		_end_match("player", "BLUEFOR HOLDS THE SECTOR")
	elif blue_tickets <= 0.0:
		_end_match("enemy", "OPFOR OVERRAN THE LINE")


# -------------------------------------------------------------------- TDM ----
func promote_tdm_hvt() -> Node3D:
	if npc_manager == null or npc_manager.hostiles.is_empty():
		return null
	for h in npc_manager.hostiles:
		if is_instance_valid(h) and bool(h.get("alive")):
			h.is_hvt = true
			h.max_health = float(h.max_health) * 1.45
			h.health = h.max_health
			if h.has_method("set_tag_override"):
				h.set_tag_override("★ HVT (+3)", WeaponsData.hex(0xffb13b))
			tdm_hvt = h
			banner.emit("TDM INTEL", "HIGH-VALUE TARGET MARKED (+3 KILLS)")
			return h
	return null


func _update_tdm(dt: float) -> void:
	_hvt_timer -= dt
	if _hvt_timer <= 0.0 and not is_instance_valid(tdm_hvt):
		_hvt_timer = 38.0
		promote_tdm_hvt()
	if blue_kills >= target_score:
		_end_match("player", "TDM TARGET REACHED (%d KILLS)" % blue_kills)
	elif red_kills >= target_score:
		_end_match("enemy", "OPFOR REACHED %d KILLS" % target_score)


# -------------------------------------------------------------------- CTF ----
func _build_flag_node(col_hex: int, pos: Vector3) -> Dictionary:
	var root := Node3D.new()
	root.position = pos
	add_child(root)
	_mode_objects.append(root)

	var pole := MeshInstance3D.new()
	var pc := CylinderMesh.new()
	pc.top_radius = 0.08
	pc.bottom_radius = 0.11
	pc.height = 4.6
	pc.radial_segments = 6
	pole.mesh = pc
	var pmat := StandardMaterial3D.new()
	pmat.albedo_color = WeaponsData.hex(0xdfe5ec)
	pole.material_override = pmat
	pole.position.y = 2.3
	root.add_child(pole)

	var cloth := MeshInstance3D.new()
	var cbox := BoxMesh.new()
	cbox.size = Vector3(1.9, 1.15, 0.08)
	cloth.mesh = cbox
	var cmat := StandardMaterial3D.new()
	cmat.albedo_color = WeaponsData.hex(col_hex)
	cmat.emission_enabled = true
	cmat.emission = WeaponsData.hex(col_hex)
	cmat.emission_energy_multiplier = 1.6
	cloth.material_override = cmat
	cloth.position = Vector3(0.95, 3.9, 0.0)
	root.add_child(cloth)

	var ring := MeshInstance3D.new()
	var rc := CylinderMesh.new()
	rc.top_radius = 2.6
	rc.bottom_radius = 2.6
	rc.height = 0.06
	rc.radial_segments = 18
	ring.mesh = rc
	var rmat := StandardMaterial3D.new()
	rmat.albedo_color = WeaponsData.hex(col_hex, 0.45)
	rmat.emission_enabled = true
	rmat.emission = WeaponsData.hex(col_hex)
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ring.material_override = rmat
	ring.position.y = 0.05
	root.add_child(ring)

	return {"root": root, "ring": ring}


func _init_ctf_flags() -> void:
	var p0 := _base_point("player") + Vector3(5.0, 0.0, 0.0)
	var e0 := _base_point("enemy") + Vector3(-5.0, 0.0, 0.0)
	if world and world.has_method("get_terrain_height"):
		p0.y = float(world.get_terrain_height(p0.x, p0.z))
		e0.y = float(world.get_terrain_height(e0.x, e0.z))
	var pvis := _build_flag_node(0x4a90d9, p0)
	var evis := _build_flag_node(0xd94a4a, e0)
	ctf_flags = {
		"player": {
			"side": "player", "home_x": p0.x, "home_z": p0.z, "x": p0.x, "z": p0.z,
			"state": "at_base", "carrier": null, "drop_timer": 0.0,
			"mesh": pvis["root"], "ring": pvis["ring"],
		},
		"enemy": {
			"side": "enemy", "home_x": e0.x, "home_z": e0.z, "x": e0.x, "z": e0.z,
			"state": "at_base", "carrier": null, "drop_timer": 0.0,
			"mesh": evis["root"], "ring": evis["ring"],
		},
	}


func _drop_flag(flag: Dictionary, x: float, z: float) -> void:
	if flag.get("state") != "carried":
		return
	var car = flag.get("carrier")
	if car is Object and is_instance_valid(car) and car.get("carrying_flag") != null:
		car.set("carrying_flag", "")
	flag["carrier"] = null
	flag["state"] = "dropped"
	flag["drop_timer"] = 18.0
	flag["x"] = x
	flag["z"] = z
	var gy := float(world.get_terrain_height(x, z)) if (world and world.has_method("get_terrain_height")) else 0.0
	var mesh: Node3D = flag.get("mesh")
	if is_instance_valid(mesh):
		mesh.position = Vector3(x, gy, z)
		mesh.scale = Vector3.ONE
	var ring: Node3D = flag.get("ring")
	if is_instance_valid(ring):
		ring.visible = true
	banner.emit("CTF", "%s FLAG DROPPED!" % ("BLUEFOR" if flag["side"] == "player" else "OPFOR"))


func _return_flag_home(flag: Dictionary) -> void:
	var car = flag.get("carrier")
	if car is Object and is_instance_valid(car) and car.get("carrying_flag") != null:
		car.set("carrying_flag", "")
	flag["carrier"] = null
	flag["state"] = "at_base"
	flag["x"] = float(flag["home_x"])
	flag["z"] = float(flag["home_z"])
	var gy := float(world.get_terrain_height(float(flag["home_x"]), float(flag["home_z"]))) if (world and world.has_method("get_terrain_height")) else 0.0
	var mesh: Node3D = flag.get("mesh")
	if is_instance_valid(mesh):
		mesh.position = Vector3(float(flag["home_x"]), gy, float(flag["home_z"]))
		mesh.scale = Vector3.ONE
	var ring: Node3D = flag.get("ring")
	if is_instance_valid(ring):
		ring.visible = true


func _update_ctf(dt: float) -> void:
	if not ctf_flags.has("player") or not ctf_flags.has("enemy"):
		return
	_step_flag(ctf_flags["enemy"], ctf_flags["player"], "player", dt)
	_step_flag(ctf_flags["player"], ctf_flags["enemy"], "enemy", dt)
	if blue_caps >= target_score:
		_end_match("player", "ALL %d ENEMY FLAGS CAPTURED" % target_score)
	elif red_caps >= target_score:
		_end_match("enemy", "OPFOR CAPTURED %d FLAGS" % target_score)


func _step_flag(flag: Dictionary, home_flag: Dictionary, carrier_side: String, dt: float) -> void:
	var is_enemy_flag := (String(flag["side"]) == "enemy")
	var state := String(flag["state"])
	if state == "carried":
		var car = flag["carrier"]
		var cx := float(flag["x"])
		var cz := float(flag["z"])
		var cy := 0.0
		if car is String and String(car) == "player" and player:
			cx = player.global_position.x
			cz = player.global_position.z
			cy = player.global_position.y + 1.1
		elif car is Node3D and is_instance_valid(car) and bool(car.get("alive")):
			var cp := (car as Node3D).global_position
			cx = cp.x
			cz = cp.z
			cy = cp.y + 1.1
		else:
			_drop_flag(flag, cx, cz)
			return

		flag["x"] = cx
		flag["z"] = cz
		var mesh: Node3D = flag.get("mesh")
		if is_instance_valid(mesh):
			mesh.position = Vector3(cx, cy, cz)
			mesh.scale = Vector3.ONE * 0.65

		if String(home_flag["state"]) == "at_base":
			var d_home := Vector2(cx - float(home_flag["home_x"]), cz - float(home_flag["home_z"])).length()
			if d_home < 4.5:
				if carrier_side == "player":
					blue_caps += 1
					banner.emit("FLAG CAPTURED", "BLUEFOR SCORE %d/%d" % [blue_caps, target_score])
				else:
					red_caps += 1
					banner.emit("FLAG LOST", "OPFOR SCORE %d/%d" % [red_caps, target_score])
				_return_flag_home(flag)
		return

	if state == "dropped":
		flag["drop_timer"] = float(flag["drop_timer"]) - dt
		if float(flag["drop_timer"]) <= 0.0:
			_return_flag_home(flag)
			banner.emit("CTF", "%s FLAG AUTO-RETURNED" % ("BLUEFOR" if flag["side"] == "player" else "OPFOR"))
			return

	# Check grabs by opposing team
	var fx := float(flag["x"])
	var fz := float(flag["z"])
	if is_enemy_flag:
		if player and player.get("active_vehicle") == null:
			if Vector2(player.global_position.x - fx, player.global_position.z - fz).length() < 3.4:
				_assign_flag_carrier(flag, "player")
				return
		if npc_manager:
			for a in npc_manager.allies:
				if is_instance_valid(a) and bool(a.get("alive")) and String(a.get("carrying_flag")) == "":
					var ap := (a as Node3D).global_position
					if Vector2(ap.x - fx, ap.z - fz).length() < 3.4:
						_assign_flag_carrier(flag, a)
						return
	else:
		if npc_manager:
			for h in npc_manager.hostiles:
				if is_instance_valid(h) and bool(h.get("alive")) and String(h.get("carrying_flag")) == "":
					var hp := (h as Node3D).global_position
					if Vector2(hp.x - fx, hp.z - fz).length() < 3.4:
						_assign_flag_carrier(flag, h)
						return

	# Check returns if dropped
	if state == "dropped":
		if is_enemy_flag:
			if npc_manager:
				for h in npc_manager.hostiles:
					if is_instance_valid(h) and bool(h.get("alive")):
						var hp := (h as Node3D).global_position
						if Vector2(hp.x - fx, hp.z - fz).length() < 3.4:
							_return_flag_home(flag)
							banner.emit("CTF", "OPFOR FLAG RETURNED")
							return
		else:
			if player and Vector2(player.global_position.x - fx, player.global_position.z - fz).length() < 3.4:
				_return_flag_home(flag)
				banner.emit("CTF", "BLUEFOR FLAG RETURNED")
				return
			if npc_manager:
				for a in npc_manager.allies:
					if is_instance_valid(a) and bool(a.get("alive")):
						var ap := (a as Node3D).global_position
						if Vector2(ap.x - fx, ap.z - fz).length() < 3.4:
							_return_flag_home(flag)
							banner.emit("CTF", "BLUEFOR FLAG RETURNED")
							return


func _assign_flag_carrier(flag: Dictionary, carrier) -> void:
	flag["state"] = "carried"
	flag["carrier"] = carrier
	if carrier is Object and not (carrier is String):
		carrier.set("carrying_flag", String(flag["side"]))
	var ring: Node3D = flag.get("ring")
	if is_instance_valid(ring):
		ring.visible = false
	banner.emit("CTF", "BLUEFOR TOOK OPFOR FLAG!" if flag["side"] == "enemy" else "OPFOR TOOK BLUEFOR FLAG!")


# ----------------------------------------------------------- Base Defense ----
func _init_base_defense() -> void:
	core_pos = _base_point("player")
	if world and world.has_method("get_terrain_height"):
		core_pos.y = float(world.get_terrain_height(core_pos.x, core_pos.z))

	_core_mesh = Node3D.new()
	_core_mesh.position = core_pos
	add_child(_core_mesh)
	_mode_objects.append(_core_mesh)

	var base_box := MeshInstance3D.new()
	var bb := CylinderMesh.new()
	bb.top_radius = 1.6
	bb.bottom_radius = 2.0
	bb.height = 1.0
	base_box.mesh = bb
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = WeaponsData.hex(0x2a323d)
	base_box.material_override = bmat
	base_box.position.y = 0.5
	_core_mesh.add_child(base_box)

	_core_crystal = MeshInstance3D.new()
	var cb := BoxMesh.new()
	cb.size = Vector3(1.1, 1.8, 1.1)
	_core_crystal.mesh = cb
	var cmat := StandardMaterial3D.new()
	cmat.albedo_color = WeaponsData.hex(0x57e6c2)
	cmat.emission_enabled = true
	cmat.emission = WeaponsData.hex(0x57e6c2)
	cmat.emission_energy_multiplier = 2.0
	_core_crystal.material_override = cmat
	_core_crystal.position.y = 2.2
	_core_crystal.rotation = Vector3(0.4, 0.4, 0.4)
	_core_mesh.add_child(_core_crystal)

	_resupply_mesh = MeshInstance3D.new()
	var rb := BoxMesh.new()
	rb.size = Vector3(1.4, 0.9, 1.0)
	_resupply_mesh.mesh = rb
	var rmat := StandardMaterial3D.new()
	rmat.albedo_color = WeaponsData.hex(0x57e6c2)
	rmat.emission_enabled = true
	rmat.emission = WeaponsData.hex(0x267565)
	rmat.emission_energy_multiplier = 1.2
	_resupply_mesh.material_override = rmat
	var rx := core_pos.x + 4.5
	var rz := core_pos.z
	var ry := float(world.get_terrain_height(rx, rz)) if (world and world.has_method("get_terrain_height")) else core_pos.y
	_resupply_mesh.position = Vector3(rx, ry + 0.45, rz)
	add_child(_resupply_mesh)
	_mode_objects.append(_resupply_mesh)


func _spawn_defense_wave() -> void:
	def_phase = "active"
	wave_total = 6 + wave * 3
	wave_remaining = wave_total
	_maintain_bf_squads(8, 0)
	if wave == 1 or wave == 3 or wave == 5:
		trigger_ew_blackout("WAVE %d CYBER BLACKOUT" % wave)

	var spawn_src: Array = []
	if world and world.get("zones") != null:
		for z in world.zones:
			if String(z["owner"]) != "player":
				spawn_src.append(Vector3(float(z["x"]), float(z.get("y", 0.0)), float(z["z"])))
	if spawn_src.is_empty():
		spawn_src.append(_base_point("enemy"))

	if npc_manager:
		var doc := _map_enemy_doctrine()
		for i in range(wave_total):
			var src: Vector3 = spawn_src[i % spawn_src.size()]
			var spawned: Array = npc_manager.spawn_hostiles(1, src.x, src.z, true, doc)
			if not spawned.is_empty():
				var h = spawned[0]
				if h.has_method("set_objective"):
					h.set_objective(core_pos)
				if wave == max_waves and i == 0:
					h.is_boss = true
					h.max_health = 320.0
					h.health = 320.0
					if h.has_method("set_tag_override"):
						h.set_tag_override("★ WAVE BOSS", WeaponsData.hex(0xff5b5b))
	banner.emit("WAVE %d/%d" % [wave, max_waves], "DEFEND THE COMMAND CORE")


func _update_base_defense(dt: float) -> void:
	if is_instance_valid(_core_crystal):
		_core_crystal.rotation.y += dt * 1.6
	if is_instance_valid(_resupply_mesh):
		_resupply_mesh.rotation.y += dt * 1.4
		_resupply_timer = maxf(0.0, _resupply_timer - dt)
		if player and _resupply_timer <= 0.0 and player.global_position.distance_to(_resupply_mesh.global_position) < 3.5:
			_resupply_timer = 6.0
			player.health = minf(player.max_health, player.health + 45.0)
			player.armor = minf(100.0, player.armor + 45.0)
			player.grenades = maxi(player.grenades, 3)
			if player.weapon_index < player.ammo.size():
				player.ammo[player.weapon_index] = WeaponsData.get_magazine_capacity(player.current_weapon_spec(), player.custom_cfg["attachments"])
			banner.emit("RESUPPLY", "HEALTH, ARMOR & AMMO REPLENISHED")

	if def_phase == "prep":
		def_prep_timer -= dt
		if def_prep_timer <= 0.0:
			_spawn_defense_wave()
	else:
		var alive_hostiles: int = npc_manager.count_hostiles() if npc_manager else 0
		wave_remaining = alive_hostiles
		if npc_manager:
			for h in npc_manager.hostiles:
				if is_instance_valid(h) and bool(h.get("alive")):
					var d := Vector2((h as Node3D).global_position.x - core_pos.x, (h as Node3D).global_position.z - core_pos.z).length()
					if d <= 8.5:
						core_hp = maxf(0.0, core_hp - 14.0 * dt)
		if core_hp <= 0.0:
			_end_match("enemy", "COMMAND CORE DESTROYED")
			return
		if alive_hostiles <= 0:
			if wave >= max_waves:
				_end_match("player", "ALL %d ASSAULT WAVES REPELLED" % max_waves)
			else:
				wave += 1
				def_phase = "prep"
				def_prep_timer = 6.0
				clear_ew_blackout(false)
				banner.emit("WAVE CLEARED", "PREPARE FOR WAVE %d" % wave)


# ----------------------------------------------------------- EW Blackout -----
func trigger_ew_blackout(reason: String = "BLACKOUT EW PULSE DETECTED") -> bool:
	if ew_jammed:
		return false
	var jx := 0.0
	var jz := 0.0
	if world and world.get("has_ew_relay") and world.get("ew_relay_pos") != null:
		var ep: Vector3 = world.ew_relay_pos
		jx = ep.x + 2.5
		jz = ep.z
	elif world and world.get("zones") != null and not world.zones.is_empty():
		var z0: Dictionary = world.zones[0]
		jx = float(z0["x"]) + 6.0
		jz = float(z0["z"])
	var jy := float(world.get_terrain_height(jx, jz)) if (world and world.has_method("get_terrain_height")) else 0.0

	ew_jammed = true
	ew_duration = 28.0
	ew_jammer_hp = ew_jammer_max_hp
	ew_jammer_pos = Vector3(jx, jy, jz)

	_ew_jammer_node = Node3D.new()
	_ew_jammer_node.position = ew_jammer_pos
	add_child(_ew_jammer_node)

	var post := MeshInstance3D.new()
	var pc := CylinderMesh.new()
	pc.top_radius = 0.32
	pc.bottom_radius = 0.45
	pc.height = 3.6
	pc.radial_segments = 6
	post.mesh = pc
	var pmat := StandardMaterial3D.new()
	pmat.albedo_color = WeaponsData.hex(0x2d333d)
	post.material_override = pmat
	post.position.y = 1.8
	_ew_jammer_node.add_child(post)

	_ew_dish_node = MeshInstance3D.new()
	var dc := CylinderMesh.new()
	dc.top_radius = 0.05
	dc.bottom_radius = 1.1
	dc.height = 0.7
	dc.radial_segments = 8
	_ew_dish_node.mesh = dc
	var dmat := StandardMaterial3D.new()
	dmat.albedo_color = WeaponsData.hex(0xff3b3b)
	dmat.emission_enabled = true
	dmat.emission = WeaponsData.hex(0xff3b3b)
	dmat.emission_energy_multiplier = 2.2
	_ew_dish_node.material_override = dmat
	_ew_dish_node.position.y = 3.9
	_ew_jammer_node.add_child(_ew_dish_node)

	var hb := Area3D.new()
	hb.collision_layer = 8
	hb.collision_mask = 0
	hb.set_meta("ew_jammer", true)
	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(1.8, 4.4, 1.8)
	col.shape = box
	col.position.y = 2.2
	hb.add_child(col)
	_ew_jammer_node.add_child(hb)

	banner.emit("CYBER WARFARE", reason + " — DESTROY RED JAMMER")
	return true


func damage_ew_jammer(amount: float) -> bool:
	if not ew_jammed:
		return false
	ew_jammer_hp = maxf(0.0, ew_jammer_hp - amount)
	if ew_jammer_hp <= 0.0:
		clear_ew_blackout(true)
		return true
	return false


func check_ew_jammer_blast(at: Vector3, radius: float, dmg: float) -> void:
	if not ew_jammed:
		return
	var d := at.distance_to(ew_jammer_pos + Vector3(0.0, 2.0, 0.0))
	if d <= radius:
		var falloff := 1.0 - (d / maxf(0.1, radius)) * 0.75
		damage_ew_jammer(dmg * falloff)


func clear_ew_blackout(destroyed: bool) -> void:
	var was_active := ew_jammed
	ew_jammed = false
	ew_duration = 0.0
	ew_jammer_hp = 0.0
	if is_instance_valid(_ew_jammer_node):
		_ew_jammer_node.queue_free()
	_ew_jammer_node = null
	_ew_dish_node = null
	if was_active and destroyed:
		cash += 150
		freeroam_updated.emit(cash, wanted)
		banner.emit("EW COUNTERMEASURE", "JAMMER DESTROYED — GPS RESTORED")


func _update_ew(dt: float) -> void:
	if ew_jammed:
		ew_duration -= dt
		if is_instance_valid(_ew_dish_node):
			_ew_dish_node.rotation.y += dt * 3.5
		if ew_duration <= 0.0:
			clear_ew_blackout(false)
		return
	_ew_timer -= dt
	if _ew_timer <= 0.0:
		_ew_timer = 45.0
		trigger_ew_blackout("BLACKOUT EW JAMMER ACTIVE")


# ------------------------------------------------------------ HUD / Cleanup --
func _emit_bf_hud() -> void:
	var net_peers := 0
	if multiplayer_manager and multiplayer_manager.get("remote_peers") != null:
		net_peers = (multiplayer_manager.get("remote_peers") as Dictionary).size()

	var blue_val := int(round(blue_tickets))
	var red_val := int(round(red_tickets))
	var sub_status := ""
	if mode == "tdm":
		blue_val = blue_kills
		red_val = red_kills
		sub_status = "TO %d%s" % [target_score, " · ★HVT" if is_instance_valid(tdm_hvt) else ""]
	elif mode == "ctf":
		blue_val = blue_caps
		red_val = red_caps
		var pf_st := String(ctf_flags.get("player", {}).get("state", "at_base")).to_upper()
		var ef_st := String(ctf_flags.get("enemy", {}).get("state", "at_base")).to_upper()
		sub_status = "BLU:%s RED:%s" % [pf_st, ef_st]
	elif mode == "base_defense":
		blue_val = int(round((core_hp / maxf(1.0, core_max_hp)) * 100.0))
		red_val = wave_remaining
		sub_status = "WAVE %d/%d · %s" % [wave, max_waves, "PREP %.0fs" % maxf(0.0, def_prep_timer) if def_phase == "prep" else "ACTIVE"]
	else:
		if world and world.get("zones") != null:
			var parts: Array = []
			for z in world.zones:
				var own_ch := "B" if z["owner"] == "player" else ("R" if z["owner"] == "enemy" else "N")
				parts.append("%s:%s" % [String(z.get("code", "?")), own_ch])
			sub_status = " ".join(parts)

	bf_hud_updated.emit({
		"visible": true,
		"mode": mode.to_upper(),
		"map_id": map_id.to_upper(),
		"blue": blue_val,
		"red": red_val,
		"target": target_score,
		"sub_status": sub_status,
		"ew_jammed": ew_jammed,
		"net_peers": net_peers,
		"match_ended": match_ended,
		"winner": winner,
		"zones": world.zones if (world and world.get("zones") != null) else [],
	})


func _objective_summary() -> String:
	match mode:
		"conquest":
			return "CAPTURE & HOLD STRATEGIC SECTORS"
		"tdm":
			return "ELIMINATE OPPOSING FORCES (%d KILLS)" % target_score
		"ctf":
			return "CAPTURE ENEMY FLAG (%d CAPTURES)" % target_score
		"base_defense":
			return "DEFEND COMMAND CORE AGAINST %d WAVES" % max_waves
		_:
			return "FREE ROAM"


func _clear_mode_objects() -> void:
	if is_instance_valid(_contract_marker):
		_contract_marker.queue_free()
		_contract_marker = null
	clear_ew_blackout(false)
	for obj in _mode_objects:
		if is_instance_valid(obj):
			(obj as Node).queue_free()
	_mode_objects.clear()
	ctf_flags.clear()
	_core_mesh = null
	_core_crystal = null
	_resupply_mesh = null
	tdm_hvt = null
	bf_hud_updated.emit({"visible": false})
