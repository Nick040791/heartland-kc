extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
## Native Godot 4 ENet Multiplayer Manager (Host / Join / LAN / Direct IP).
##
## Synchronizes match config (mode, map, ruleset), 15 Hz player state
## (position, yaw, pitch, stance, weapon slot, armed state, 2-bone IK pose),
## weapon fire tracers, and remote hit damage using ENetMultiplayerPeer.

signal session_changed(status_text: String, peer_count: int)
signal match_synced(mode_id: String, map_id: String, ruleset_id: String)

var player: CharacterBody3D = null
var projectiles: Node = null
var modes_manager: Node = null
var world_manager: Node = null
var game: Node = null

var is_active := false
var is_host := false
var port := 7777
var max_players := 17
var host_address := "127.0.0.1"
var callsign := "ROOKIE"
var local_team := "blue"
var active_mode := "conquest"
var active_map := "heartland"
var active_ruleset := "core"

var remote_peers: Dictionary = {}      # peer_id (int) -> Dictionary
var _peer: ENetMultiplayerPeer = null
var _sync_timer := 0.0


func _bind_mp_signals() -> void:
	var mp := multiplayer
	if mp == null:
		return
	if not mp.peer_connected.is_connected(_on_peer_connected):
		mp.peer_connected.connect(_on_peer_connected)
	if not mp.peer_disconnected.is_connected(_on_peer_disconnected):
		mp.peer_disconnected.connect(_on_peer_disconnected)
	if not mp.connected_to_server.is_connected(_on_connected_to_server):
		mp.connected_to_server.connect(_on_connected_to_server)
	if not mp.connection_failed.is_connected(_on_connection_failed):
		mp.connection_failed.connect(_on_connection_failed)
	if not mp.server_disconnected.is_connected(_on_server_disconnected):
		mp.server_disconnected.connect(_on_server_disconnected)


func host_server(p_port: int = 7777, p_callsign: String = "HOST", p_team: String = "blue", p_mode: String = "conquest", p_map: String = "heartland", p_ruleset: String = "core", p_max_players: int = 17) -> int:
	disconnect_session()
	port = p_port
	callsign = p_callsign.strip_edges() if p_callsign.strip_edges() != "" else "HOST"
	local_team = "red" if p_team == "red" else "blue"
	active_mode = p_mode
	active_map = p_map
	active_ruleset = p_ruleset
	max_players = clampi(p_max_players, 2, 17)

	var enet := ENetMultiplayerPeer.new()
	var err := enet.create_server(port, max_players - 1)
	if err != OK:
		session_changed.emit("HOST FAILED (ERR %d ON PORT %d)" % [err, port], 0)
		return err

	_peer = enet
	multiplayer.multiplayer_peer = _peer
	_bind_mp_signals()
	is_active = true
	is_host = true
	session_changed.emit("HOSTING PORT %d // %s (%s)" % [port, active_mode.to_upper(), active_map.to_upper()], 1)
	return OK


func join_server(p_address: String = "127.0.0.1", p_port: int = 7777, p_callsign: String = "PLAYER", p_team: String = "blue") -> int:
	disconnect_session()
	host_address = p_address.strip_edges() if p_address.strip_edges() != "" else "127.0.0.1"
	port = p_port
	callsign = p_callsign.strip_edges() if p_callsign.strip_edges() != "" else "PLAYER"
	local_team = "red" if p_team == "red" else "blue"

	var enet := ENetMultiplayerPeer.new()
	var err := enet.create_client(host_address, port)
	if err != OK:
		session_changed.emit("CONNECT FAILED (ERR %d TO %s:%d)" % [err, host_address, port], 0)
		return err

	_peer = enet
	multiplayer.multiplayer_peer = _peer
	_bind_mp_signals()
	is_active = true
	is_host = false
	session_changed.emit("CONNECTING TO %s:%d..." % [host_address, port], 1)
	return OK


func disconnect_session() -> void:
	var was_active := is_active
	is_active = false
	is_host = false
	for pid in remote_peers.keys():
		_free_peer(int(pid))
	remote_peers.clear()
	if _peer != null:
		_peer.close()
		_peer = null
	if multiplayer and multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer = null
	if was_active:
		session_changed.emit("OFFLINE // SINGLEPLAYER", 0)


func broadcast_match_config(mode_id: String, map_id: String, ruleset_id: String) -> void:
	active_mode = mode_id
	active_map = map_id
	active_ruleset = ruleset_id
	if is_active and is_host and multiplayer and multiplayer.has_multiplayer_peer():
		_rpc_sync_match.rpc(mode_id, map_id, ruleset_id)
		session_changed.emit("HOSTING PORT %d // %s (%s)" % [port, active_mode.to_upper(), active_map.to_upper()], 1 + remote_peers.size())


func broadcast_weapon_fire(origin: Vector3, dir: Vector3, color_hex: int = 0xffd08a) -> void:
	if is_active and multiplayer and multiplayer.has_multiplayer_peer() and not remote_peers.is_empty():
		_rpc_weapon_fire.rpc(origin, dir, color_hex)


func send_player_hit(target_peer_id: int, dmg: float, hit_pos: Vector3, zone: String, source_pos: Vector3 = Vector3.ZERO) -> void:
	if is_active and multiplayer and multiplayer.has_multiplayer_peer() and remote_peers.has(target_peer_id):
		_rpc_player_hit.rpc_id(target_peer_id, dmg, hit_pos, zone, source_pos)


func _on_peer_connected(peer_id: int) -> void:
	_ensure_peer_entry(peer_id)
	if is_host:
		_rpc_sync_match.rpc_id(peer_id, active_mode, active_map, active_ruleset)
	_emit_status()


func _on_peer_disconnected(peer_id: int) -> void:
	_free_peer(peer_id)
	remote_peers.erase(peer_id)
	_emit_status()


func _on_connected_to_server() -> void:
	session_changed.emit("CONNECTED TO %s:%d" % [host_address, port], 1 + remote_peers.size())


func _on_connection_failed() -> void:
	disconnect_session()
	session_changed.emit("CONNECTION FAILED (%s:%d)" % [host_address, port], 0)


func _on_server_disconnected() -> void:
	disconnect_session()
	session_changed.emit("HOST DISCONNECTED", 0)


func _emit_status() -> void:
	var count := 1 + remote_peers.size()
	if is_host:
		session_changed.emit("HOSTING PORT %d // %d ONLINE" % [port, count], count)
	else:
		session_changed.emit("CONNECTED (%s:%d) // %d ONLINE" % [host_address, port, count], count)


func _ensure_peer_entry(peer_id: int) -> Dictionary:
	if remote_peers.has(peer_id):
		return remote_peers[peer_id]
	var rig := CharacterRig.new()
	rig.name = "RemotePeer_%d" % peer_id
	add_child(rig)
	rig.build({"military": true, "drawn": true, "weaponIndex": CharacterRig.SLOT_RIFLE})
	for area in rig.find_children("*", "Area3D", true, false):
		area.set_meta("remote_peer_id", peer_id)

	var tag := Label3D.new()
	tag.text = "PEER %d" % peer_id
	tag.modulate = WeaponsData.hex(0x5bc4ff)
	tag.font_size = 38
	tag.pixel_size = 0.012
	tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	tag.position = Vector3(0.0, 2.25, 0.0)
	rig.add_child(tag)

	var entry := {
		"id": peer_id,
		"rig": rig,
		"tag": tag,
		"pos": Vector3.ZERO,
		"target_pos": Vector3.ZERO,
		"yaw": 0.0,
		"pitch": 0.0,
		"crouching": false,
		"prone": false,
		"aiming": false,
		"reloading": false,
		"armed": true,
		"lean": 0.0,
		"sliding": false,
		"in_cover": false,
		"health": 100.0,
		"third_person": false,
		"in_vehicle": false,
		"vehicle_kind": "",
		"weapon_slot": 0,
		"bf_mode": false,
		"military": true,
		"team": "blue",
		"callsign": "PEER %d" % peer_id,
		"walk_phase": 0.0,
		"fire_timer": 0.0,
	}
	remote_peers[peer_id] = entry
	return entry


func _free_peer(peer_id: int) -> void:
	if not remote_peers.has(peer_id):
		return
	var entry: Dictionary = remote_peers[peer_id]
	var rig = entry.get("rig")
	if is_instance_valid(rig):
		(rig as Node).queue_free()


func _physics_process(delta: float) -> void:
	if not is_active:
		return

	# Broadcast local player state at 15 Hz when peers exist
	_sync_timer += delta
	if _sync_timer >= 0.066 and player != null and multiplayer and multiplayer.has_multiplayer_peer():
		_sync_timer = 0.0
		if multiplayer.multiplayer_peer.get_connection_status() == MultiplayerPeer.CONNECTION_CONNECTED and not remote_peers.is_empty():
			var player_slot_value = player.get("weapon_index")
			var slot := clampi(int(player_slot_value) if player_slot_value != null else 0, 0, 2)
			var pitch: float = float(player.head.rotation.x) if player.get("head") != null else 0.0
			var p_lean: float = float(player.get("lean_amount")) if player.get("lean_amount") != null else 0.0
			var p_slide: bool = bool(player.get("sliding")) if player.get("sliding") != null else false
			var p_cover: bool = bool(player.get("in_cover")) if player.get("in_cover") != null else false
			var p_hp: float = float(player.get("health")) if player.get("health") != null else 100.0
			var p_3p: bool = bool(player.get("third_person")) if player.get("third_person") != null else false
			var active_veh = player.get("active_vehicle")
			var p_in_veh: bool = active_veh != null and is_instance_valid(active_veh)
			var p_veh_kind: String = String(active_veh.get("kind")) if (p_in_veh and active_veh.get("kind") != null) else ""
			_rpc_peer_state.rpc(
				player.global_position,
				player.rotation.y,
				pitch,
				bool(player.crouching),
				bool(player.prone),
				bool(player.aiming),
				bool(player.reloading),
				bool(player.armed),
				p_lean,
				p_slide,
				p_cover,
				p_hp,
				p_3p,
				p_in_veh,
				p_veh_kind,
				slot,
				bool(player.bf_mode),
				local_team,
				callsign
			)

	# Smoothly interpolate remote peers and apply 2-bone weapon IK
	for pid in remote_peers.keys():
		var p: Dictionary = remote_peers[pid]
		var prev_pos: Vector3 = p["pos"]
		var tgt_pos: Vector3 = p["target_pos"]
		var cur_pos := prev_pos.lerp(tgt_pos, minf(1.0, delta * 14.0))
		p["pos"] = cur_pos
		var spd := Vector2(cur_pos.x - prev_pos.x, cur_pos.z - prev_pos.z).length() / maxf(0.001, delta)
		p["walk_phase"] = float(p["walk_phase"]) + delta * spd * 1.4
		p["fire_timer"] = maxf(0.0, float(p["fire_timer"]) - delta)

		var rig: CharacterRig = p["rig"]
		if is_instance_valid(rig):
			rig.visible = not bool(p.get("in_vehicle", false))
			rig.position = cur_pos
			rig.rotation.y = float(p["yaw"])
			var logical_slot := int(p["weapon_slot"])
			var rig_slot := int(WeaponsData.get_equippable_weapons(bool(p.get("bf_mode", false)))[clampi(logical_slot, 0, 2)]["rig_slot"])
			var is_armed := bool(p["armed"])
			rig.set_weapon(rig_slot, is_armed)
			rig.set_pose({
				"dt": delta,
				"walkPhase": float(p["walk_phase"]),
				"speedRatio": clampf(spd / 5.5, 0.0, 1.4),
				"crouching": 1.0 if bool(p["crouching"]) else 0.0,
				"prone": 1.0 if bool(p["prone"]) else 0.0,
				"aiming": 1.0 if bool(p["aiming"]) else 0.0,
				"reloading": bool(p["reloading"]),
				"firing": float(p["fire_timer"]) > 0.05,
				"weaponIndex": rig_slot,
				"hasWeapon": is_armed,
				"weaponLowered": not is_armed,
				"pitch": float(p["pitch"]),
				"lean": float(p.get("lean", 0.0)),
				"sliding": bool(p.get("sliding", false)),
				"inCover": bool(p.get("in_cover", false)),
			})


@rpc("authority", "reliable")
func _rpc_sync_match(mode_id: String, map_id: String, ruleset_id: String) -> void:
	active_mode = mode_id
	active_map = map_id
	active_ruleset = ruleset_id
	match_synced.emit(mode_id, map_id, ruleset_id)


@rpc("any_peer", "unreliable_ordered")
func _rpc_peer_state(pos: Vector3, yaw: float, pitch: float, crouching: bool, prone: bool, aiming: bool, reloading: bool, armed: bool, lean_val: float, sliding_val: bool, in_cover_val: bool, health_val: float, third_person_val: bool, in_vehicle_val: bool, vehicle_kind_val: String, weapon_slot: int, military: bool, peer_team: String, peer_callsign: String) -> void:
	var sender := multiplayer.get_remote_sender_id()
	if sender <= 0:
		return
	var entry := _ensure_peer_entry(sender)
	var first_sync := (entry["pos"] as Vector3) == Vector3.ZERO and pos != Vector3.ZERO
	entry["target_pos"] = pos
	if first_sync:
		entry["pos"] = pos
	entry["yaw"] = yaw
	entry["pitch"] = pitch
	entry["crouching"] = crouching
	entry["prone"] = prone
	entry["aiming"] = aiming
	entry["reloading"] = reloading
	entry["armed"] = armed
	entry["lean"] = lean_val
	entry["sliding"] = sliding_val
	entry["in_cover"] = in_cover_val
	entry["health"] = health_val
	entry["third_person"] = third_person_val
	entry["in_vehicle"] = in_vehicle_val
	entry["vehicle_kind"] = vehicle_kind_val
	entry["weapon_slot"] = clampi(weapon_slot, 0, 2)
	entry["bf_mode"] = military
	entry["team"] = peer_team
	entry["callsign"] = peer_callsign

	var rig: CharacterRig = entry["rig"]
	if bool(entry["military"]) != military and is_instance_valid(rig):
		entry["military"] = military
		var build_slot := int(WeaponsData.get_equippable_weapons(military)[clampi(weapon_slot, 0, 2)]["rig_slot"])
		rig.build({"military": military, "drawn": armed, "weaponIndex": build_slot})
		for area in rig.find_children("*", "Area3D", true, false):
			area.set_meta("remote_peer_id", sender)

	var tag: Label3D = entry["tag"]
	if is_instance_valid(tag):
		tag.text = peer_callsign
		tag.modulate = WeaponsData.hex(0x5bc4ff if peer_team == local_team else 0xff5b5b)


@rpc("any_peer", "unreliable")
func _rpc_weapon_fire(origin: Vector3, dir: Vector3, color_hex: int) -> void:
	var sender := multiplayer.get_remote_sender_id()
	if sender <= 0 or not remote_peers.has(sender):
		return
	var entry: Dictionary = remote_peers[sender]
	entry["fire_timer"] = 0.14
	var rig: CharacterRig = entry["rig"]
	if is_instance_valid(rig):
		rig.trigger_muzzle_flash()
	if projectiles and projectiles.has_method("spawn_bullet"):
		projectiles.spawn_bullet({
			"origin": origin,
			"dir": dir,
			"weapon": WeaponsData.get_weapon(true, 1),
			"shooter": null,
			"team": String(entry["team"]),
			"tracer_color": color_hex,
		})


@rpc("any_peer", "reliable")
func _rpc_player_hit(dmg: float, hit_pos: Vector3, zone: String, source_pos: Vector3 = Vector3.ZERO) -> void:
	if player and player.has_method("take_damage"):
		if player.has_signal("damaged_from"):
			player.take_damage(dmg, hit_pos, zone, source_pos)
		else:
			player.take_damage(dmg, hit_pos, zone)
