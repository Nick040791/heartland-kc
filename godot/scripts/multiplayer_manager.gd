extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
const Drone = preload("res://scripts/drone.gd")
const CustomMapLoader = preload("res://scripts/custom_map_loader.gd")
const MAP_CHUNK_BYTES := 8192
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
var _map_payload := PackedByteArray()
var received_custom_map: Dictionary = {}
var received_custom_map_id := ""
var _incoming_map: Dictionary = {}
var _last_loadout := ""
var _map_transfer_timer := 0.0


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
	if not _prepare_map(p_map):
		session_changed.emit("HOST FAILED: INVALID CUSTOM MAP", 0)
		return ERR_INVALID_DATA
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
	_incoming_map.clear()
	_map_transfer_timer = 0.0
	received_custom_map.clear()
	received_custom_map_id = ""
	_map_payload = PackedByteArray()
	_last_loadout = ""
	if _peer != null:
		_peer.close()
		_peer = null
	if multiplayer and multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer = null
	if was_active:
		session_changed.emit("OFFLINE // SINGLEPLAYER", 0)


func broadcast_match_config(mode_id: String, map_id: String, ruleset_id: String) -> void:
	if is_active and is_host and not _prepare_map(map_id):
		session_changed.emit("INVALID CUSTOM MAP; MATCH NOT SYNCED", 1 + remote_peers.size())
		return
	active_mode = mode_id
	active_map = map_id
	active_ruleset = ruleset_id
	if is_active and is_host and multiplayer and multiplayer.has_multiplayer_peer():
		for pid in remote_peers.keys():
			_send_match(int(pid))
		session_changed.emit("HOSTING PORT %d // %s (%s)" % [port, active_mode.to_upper(), active_map.to_upper()], 1 + remote_peers.size())


func _prepare_map(map_id: String) -> bool:
	_map_payload = PackedByteArray()
	if not map_id.begins_with("custom:"):
		return true
	var loader = CustomMapLoader.new()
	var data: Dictionary = {}
	if game != null and game.get("active_custom_map_id") == map_id:
		data = game.get("active_custom_map_data")
		if not loader.validate(data):
			data = {}
	else:
		data = loader.load_map(map_id.trim_prefix("custom:"))
	if data.is_empty():
		push_error("Cannot transfer custom map: " + loader.error)
		return false
	_map_payload = JSON.stringify(data).to_utf8_buffer()
	if _map_payload.size() > CustomMapLoader.MAX_MAP_BYTES:
		push_error("Custom map exceeds transfer limit")
		_map_payload = PackedByteArray()
		return false
	return true


func _send_match(peer_id: int) -> void:
	if not active_map.begins_with("custom:"):
		_rpc_sync_match.rpc_id(peer_id, active_mode, active_map, active_ruleset)
		return
	if _map_payload.is_empty():
		push_error("Custom map transfer has no validated payload")
		return
	var digest := _map_payload.get_string_from_utf8().sha256_text()
	_rpc_map_begin.rpc_id(peer_id, active_mode, active_map, active_ruleset, _map_payload.size(), digest)
	var offset := 0
	while offset < _map_payload.size():
		var end := mini(offset + MAP_CHUNK_BYTES, _map_payload.size())
		_rpc_map_chunk.rpc_id(peer_id, offset, _map_payload.slice(offset, end))
		offset = end
	_rpc_map_end.rpc_id(peer_id)


func _reject_map(reason: String) -> void:
	_incoming_map.clear()
	push_error("Custom map transfer rejected: " + reason)
	disconnect_session()
	session_changed.emit("CUSTOM MAP TRANSFER FAILED: " + reason, 0)


@rpc("authority", "reliable")
func _rpc_map_begin(mode_id: String, map_id: String, ruleset_id: String, size: int, digest: String) -> void:
	var loader = CustomMapLoader.new()
	if is_host or not map_id.begins_with("custom:") or not loader.valid_name(map_id.trim_prefix("custom:")) or size <= 0 or size > CustomMapLoader.MAX_MAP_BYTES or digest.length() != 64:
		_reject_map("invalid header")
		return
	_map_transfer_timer = 30.0
	_incoming_map = {"mode": mode_id, "map": map_id, "rules": ruleset_id, "size": size, "digest": digest, "bytes": PackedByteArray()}


@rpc("authority", "reliable")
func _rpc_map_chunk(offset: int, chunk: PackedByteArray) -> void:
	if _incoming_map.is_empty():
		_reject_map("unexpected chunk")
		return
	var bytes: PackedByteArray = _incoming_map["bytes"]
	if offset != bytes.size() or chunk.is_empty() or chunk.size() > MAP_CHUNK_BYTES or bytes.size() + chunk.size() > int(_incoming_map["size"]):
		_reject_map("invalid chunk")
		return
	bytes.append_array(chunk)
	_incoming_map["bytes"] = bytes


@rpc("authority", "reliable")
func _rpc_map_end() -> void:
	if _incoming_map.is_empty():
		_reject_map("missing header")
		return
	var bytes: PackedByteArray = _incoming_map["bytes"]
	var text := bytes.get_string_from_utf8()
	var loader = CustomMapLoader.new()
	if bytes.size() != int(_incoming_map["size"]) or text.to_utf8_buffer() != bytes or text.sha256_text() != String(_incoming_map["digest"]):
		_reject_map("size or digest mismatch")
		return
	var data: Dictionary = loader.parse_map(text)
	if data.is_empty():
		_reject_map(loader.error)
		return
	var err := DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("user://maps_cache"))
	if err != OK:
		_reject_map("cache directory unavailable")
		return
	var file := FileAccess.open("user://maps_cache/" + String(_incoming_map["digest"]) + ".json", FileAccess.WRITE)
	if file == null:
		_reject_map("cache write failed")
		return
	file.store_buffer(bytes)
	var write_error := file.get_error()
	file.close()
	if write_error != OK:
		_reject_map("cache write failed")
		return
	received_custom_map = data
	received_custom_map_id = String(_incoming_map["map"])
	var mode_id := String(_incoming_map["mode"])
	var map_id := received_custom_map_id
	var ruleset_id := String(_incoming_map["rules"])
	_incoming_map.clear()
	_map_transfer_timer = 0.0
	_rpc_sync_match(mode_id, map_id, ruleset_id)


func broadcast_weapon_fire(origin: Vector3, dir: Vector3, color_hex: int = 0xffd08a) -> void:
	if is_active and multiplayer and multiplayer.has_multiplayer_peer() and not remote_peers.is_empty():
		_rpc_weapon_fire.rpc(origin, dir, color_hex)


func broadcast_blast(at: Vector3, radius: float, damage: float) -> void:
	# Host-authoritative environment damage: everyone applies the same blast.
	if is_active and is_host and multiplayer and multiplayer.has_multiplayer_peer() and not remote_peers.is_empty():
		_rpc_blast.rpc(at, radius, damage)


func broadcast_prop_damage(prop_id: int, amount: float, at: Vector3) -> void:
	if is_active and is_host and multiplayer and multiplayer.has_multiplayer_peer() and not remote_peers.is_empty():
		_rpc_prop_damage.rpc(prop_id, amount, at)


func broadcast_building_damage(building_id: int, amount: float, at: Vector3) -> void:
	if is_active and is_host and multiplayer and multiplayer.has_multiplayer_peer() and not remote_peers.is_empty():
		_rpc_building_damage.rpc(building_id, amount, at)


func send_destruction_state(peer_id: int) -> void:
	# Initial world-damage sync for a freshly joined peer.
	if not (is_active and is_host) or peer_id <= 0:
		return
	var buildings := {}
	var props := {}
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.has_method("get_building_damage_state"):
			buildings.merge(city.get_building_damage_state())
		elif city.has_method("get_prop_damage_state"):
			props.merge(city.get_prop_damage_state())
	if not buildings.is_empty() or not props.is_empty():
		_rpc_destruction_state.rpc_id(peer_id, buildings, props)


func send_player_hit(target_peer_id: int, dmg: float, hit_pos: Vector3, zone: String, source_pos: Vector3 = Vector3.ZERO) -> void:
	if is_active and multiplayer and multiplayer.has_multiplayer_peer() and remote_peers.has(target_peer_id):
		_rpc_player_hit.rpc_id(target_peer_id, dmg, hit_pos, zone, source_pos)


func _on_peer_connected(peer_id: int) -> void:
	_ensure_peer_entry(peer_id)
	_last_loadout = ""
	if is_host:
		_send_match(peer_id)
		send_destruction_state(peer_id)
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
		"loadout": [],
	"special": "rpg",
	"drone": null,
	}
	remote_peers[peer_id] = entry
	return entry


func _free_peer(peer_id: int) -> void:
	if not remote_peers.has(peer_id):
		return
	var entry: Dictionary = remote_peers[peer_id]
	var remote_drone = entry.get("drone")
	if is_instance_valid(remote_drone):
		remote_drone.queue_free()
	var rig = entry.get("rig")
	if is_instance_valid(rig):
		(rig as Node).queue_free()


func _physics_process(delta: float) -> void:
	if not is_active:
		return
	if not _incoming_map.is_empty():
		_map_transfer_timer -= delta
		if _map_transfer_timer <= 0.0:
			_reject_map("timeout")
			return

	# Broadcast local player state at 15 Hz when peers exist
	_sync_timer += delta
	if _sync_timer >= 0.066 and player != null and multiplayer and multiplayer.has_multiplayer_peer():
		_sync_timer = 0.0
		if multiplayer.multiplayer_peer.get_connection_status() == MultiplayerPeer.CONNECTION_CONNECTED and not remote_peers.is_empty():
			var loadout := _local_loadout()
			var fingerprint := str(loadout)
			if fingerprint != _last_loadout:
				_rpc_loadout.rpc(loadout)
				_last_loadout = fingerprint
			var slots = player.get("slot_loadouts")
			var special := String(slots[2].get("weapon", "rpg")) if slots is Array and slots.size() == 3 and slots[2] is Dictionary else "rpg"
			var craft = player.get("drone")
			var flying := is_instance_valid(craft)
			_rpc_drone_state.rpc(special, flying, craft.global_position if flying else Vector3.ZERO, craft.rotation.y if flying else 0.0)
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
				callsign,
				int(player["shoulder_side"]) if player.get("shoulder_side") != null else 1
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
			var rig_slot := int(WeaponsData.get_equippable_weapons(bool(p.get("bf_mode", false)), String(p.get("special", "rpg")))[clampi(logical_slot, 0, 2)]["rig_slot"])
			var is_armed := bool(p["armed"])
			rig.set_weapon(rig_slot, is_armed)
			if is_instance_valid(p.get("drone")):
				rig.weapon_models[CharacterRig.SLOT_DRONE].visible = false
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
				"shoulderSide": float(p.get("shoulder", 1)),
				"sliding": bool(p.get("sliding", false)),
				"inCover": bool(p.get("in_cover", false)),
			})



@rpc("any_peer", "unreliable_ordered")
func _rpc_drone_state(special: String, flying: bool, pos: Vector3, yaw: float) -> void:
	var sender := multiplayer.get_remote_sender_id()
	if sender <= 0 or not remote_peers.has(sender) or special not in ["rpg", "drone"]:
		return
	if not is_finite(pos.x) or not is_finite(pos.y) or not is_finite(pos.z) or not is_finite(yaw):
		return
	var entry: Dictionary = remote_peers[sender]
	if String(entry["special"]) != special:
		entry["special"] = special
		_rebuild_remote(sender, entry)
	var replica = entry["drone"]
	if flying and special == "drone":
		if not is_instance_valid(replica):
			replica = Drone.new()
			replica.name = "RemoteDrone_%d" % sender
			add_child(replica)
			replica.set_physics_process(false)
			for mesh in replica.find_children("*", "MeshInstance3D", true, false):
				mesh.layers = 1
			entry["drone"] = replica
		replica.global_position = pos
		replica.rotation.y = yaw
	elif is_instance_valid(replica):
		replica.queue_free()
		entry["drone"] = null


@rpc("authority", "reliable")
func _rpc_sync_match(mode_id: String, map_id: String, ruleset_id: String) -> void:
	if map_id.begins_with("custom:") and (received_custom_map_id != map_id or received_custom_map.is_empty()):
		_reject_map("missing validated map")
		return
	active_mode = mode_id
	active_map = map_id
	active_ruleset = ruleset_id
	match_synced.emit(mode_id, map_id, ruleset_id)


@rpc("any_peer", "unreliable_ordered")
func _rpc_peer_state(pos: Vector3, yaw: float, pitch: float, crouching: bool, prone: bool, aiming: bool, reloading: bool, armed: bool, lean_val: float, sliding_val: bool, in_cover_val: bool, health_val: float, third_person_val: bool, in_vehicle_val: bool, vehicle_kind_val: String, weapon_slot: int, military: bool, peer_team: String, peer_callsign: String, shoulder_val: int = 1) -> void:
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
	entry["shoulder"] = clampi(shoulder_val, -1, 1) if shoulder_val != 0 else 1

	if bool(entry["military"]) != military:
		entry["military"] = military
		_rebuild_remote(sender, entry)

	var tag: Label3D = entry["tag"]
	if is_instance_valid(tag):
		tag.text = peer_callsign
		tag.modulate = WeaponsData.hex(0x5bc4ff if peer_team == local_team else 0xff5b5b)


# Compact appearance: armor preset, then three [finish, attachment bitmask, optic] triples.
func _local_loadout() -> Array:
	var armor = player.get("armor_loadout") if player else null
	var presets := ["standard", "light", "heavy"]
	var armor_index := maxi(0, presets.find(String(armor))) if armor != null else 0
	var slots = player.get("slot_loadouts") if player else null
	var result := [armor_index]
	for i in range(3):
		var cfg: Dictionary = slots[i] if slots is Array and slots.size() == 3 and slots[i] is Dictionary else {}
		var finish := 0
		for j in range(WeaponsData.WEAPON_FINISHES.size()):
			if String(WeaponsData.WEAPON_FINISHES[j]["id"]) == String(cfg.get("weaponFinish", "default")):
				finish = j
		var mask := 0
		var attachments = cfg.get("attachments", [])
		if attachments is Array:
			for j in range(WeaponsData.WEAPON_ATTACHMENTS.size()):
				if attachments.has(WeaponsData.WEAPON_ATTACHMENTS[j]):
					mask |= 1 << j
		result.append(finish)
		result.append(mask)
		var optics := ["default"] + WeaponsData.OPTIC_POOL
		result.append(maxi(0, optics.find(String(cfg.get("optic", "default")))))
	return result


func _valid_loadout(data: Array) -> bool:
	if data.size() != 10:
		return false
	for value in data:
		if not value is int:
			return false
	if data[0] < 0 or data[0] > 2:
		return false
	for i in range(3):
		if data[1 + i * 3] < 0 or data[1 + i * 3] >= WeaponsData.WEAPON_FINISHES.size() or data[2 + i * 3] < 0 or data[2 + i * 3] >= (1 << WeaponsData.WEAPON_ATTACHMENTS.size()) or data[3 + i * 3] < 0 or data[3 + i * 3] > WeaponsData.OPTIC_POOL.size():
			return false
	return true


@rpc("any_peer", "reliable")
func _rpc_loadout(data: Array) -> void:
	var sender := multiplayer.get_remote_sender_id()
	if sender <= 0 or not remote_peers.has(sender) or not _valid_loadout(data):
		return
	var entry: Dictionary = remote_peers[sender]
	if entry["loadout"] == data:
		return
	entry["loadout"] = data.duplicate()
	_rebuild_remote(sender, entry)


func _rebuild_remote(peer_id: int, entry: Dictionary) -> void:
	var rig: CharacterRig = entry["rig"]
	if not is_instance_valid(rig):
		return
	var data: Array = entry["loadout"]
	var armor: String = ["standard", "light", "heavy"][int(data[0])] if _valid_loadout(data) else "standard"
	var military := bool(entry["military"])
	var weapons := WeaponsData.get_equippable_weapons(military, String(entry.get("special", "rpg")))
	var rig_slot := int(weapons[clampi(int(entry["weapon_slot"]), 0, 2)]["rig_slot"])
	var tag: Label3D = entry["tag"]
	if is_instance_valid(tag):
		rig.remove_child(tag)
	rig.build({"military": military, "armorLoadout": armor, "drawn": bool(entry["armed"]), "weaponIndex": rig_slot, "carriedSlots": [int(weapons[0]["rig_slot"]), int(weapons[1]["rig_slot"]), int(weapons[2]["rig_slot"])]})
	if is_instance_valid(tag):
		rig.add_child(tag)
	if _valid_loadout(data):
		for i in range(3):
			var attachments := []
			var mask := int(data[2 + i * 3])
			for j in range(WeaponsData.WEAPON_ATTACHMENTS.size()):
				if mask & (1 << j):
					attachments.append(WeaponsData.WEAPON_ATTACHMENTS[j])
			var optics := ["default"] + WeaponsData.OPTIC_POOL
			attachments = WeaponsData.rig_attachments(attachments, String(optics[int(data[3 + i * 3])]))
			rig.apply_weapon_customization(String(WeaponsData.WEAPON_FINISHES[int(data[1 + i * 3])]["id"]), attachments, int(weapons[i]["rig_slot"]))
	for area in rig.find_children("*", "Area3D", true, false):
		if not area.is_queued_for_deletion():
			area.set_meta("remote_peer_id", peer_id)


@rpc("any_peer", "reliable")
func _rpc_blast(at: Vector3, radius: float, damage: float) -> void:
	# Remote (host) blast: apply environment damage locally without re-broadcasting.
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.can_process() and city.has_method("damage_buildings_blast"):
			city.damage_buildings_blast(at, radius, damage, false)


@rpc("any_peer", "reliable")
func _rpc_prop_damage(prop_id: int, amount: float, at: Vector3) -> void:
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.can_process() and city.has_method("apply_remote_prop_damage"):
			city.apply_remote_prop_damage(prop_id, amount, at)


@rpc("any_peer", "reliable")
func _rpc_building_damage(id: int, amount: float, at: Vector3) -> void:
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.can_process() and city.has_method("apply_remote_building_damage"):
			city.apply_remote_building_damage(id, amount, at)


@rpc("authority", "reliable")
func _rpc_destruction_state(buildings: Dictionary, props: Dictionary) -> void:
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.can_process():
			if not buildings.is_empty() and city.has_method("apply_building_damage_state"):
				city.apply_building_damage_state(buildings)
			elif not props.is_empty() and city.has_method("apply_prop_damage_state"):
				city.apply_prop_damage_state(props)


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
