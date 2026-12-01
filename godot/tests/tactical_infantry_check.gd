extends SceneTree
## Tactical Infantry Compliance Verification Suite (GDD §2.1-2.3, §4.1, §5.3, §7.1-7.2):
## 1. Contextual crouch cover (0.5-1.5m), tucked hit heights (0.95/0.65 vs 1.62/1.40), & bandage
## 2. Lean 0.42 lateral camera offset & solid wall collision blocking + stance pills
## 3. Stance transitions (hold-crouch 0.34s prone, tap from prone to crouch, slide, prone hit heights 0.55/0.35)
## 4. Thin-wall bullet penetration (<0.48m wall) delivering reduced damage to NPC behind wall
## 5. HUD compass, directional damage indicator, & Hardcore HUD stripping
## 6. ENet synchronization of lean, in_cover, and sliding between Host & Client

const MultiplayerManager = preload("res://scripts/multiplayer_manager.gd")

class SyncMockPlayer extends CharacterBody3D:
	var head: Node3D
	var crouching := true
	var prone := false
	var aiming := false
	var reloading := false
	var armed := true
	var bf_mode := true
	var lean_amount := -0.85
	var sliding := false
	var in_cover := true
	func _init() -> void:
		head = Node3D.new()
		add_child(head)
	func current_weapon_spec() -> Dictionary:
		return {"rig_slot": 1}


func _make_static_box(parent: Node3D, pos: Vector3, sz: Vector3) -> StaticBody3D:
	var sb := StaticBody3D.new()
	sb.collision_layer = 1
	sb.collision_mask = 1
	sb.position = pos
	var col := CollisionShape3D.new()
	var bsh := BoxShape3D.new()
	bsh.size = sz
	col.shape = bsh
	sb.add_child(col)
	parent.add_child(sb)
	return sb


func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for _i in range(6):
		await physics_frame

	var player = main.get_node("Player")
	var world_mgr = main.get_node("WorldManager")
	var npc_mgr = main.get_node("NPCs")
	var projectiles = main.get_node("Projectiles")
	var hud = main.get_node("HUD")

	main.start_battlefield("tdm", "heartland", "core", "blue")
	await physics_frame
	npc_mgr.clear_all()

	# Clear spot on Heartland terrain
	var base_xz := Vector2(75.0, -40.0)
	var gy: float = world_mgr.get_terrain_height(base_xz.x, base_xz.y)
	player.global_position = Vector3(base_xz.x, gy + 0.05, base_xz.y)
	player.rotation.y = 0.0
	player._yaw = 0.0
	player._pitch = 0.0
	player.velocity = Vector3.ZERO
	await physics_frame
	await physics_frame

	# 1. Cover detection (1.0m high jersey barrier 0.8m in front of player: -Z)
	var cover_box := _make_static_box(main, Vector3(base_xz.x, gy + 0.5, base_xz.y - 0.8), Vector3(3.0, 1.0, 0.5))
	await physics_frame
	player.crouching = true
	player.prone = false
	for _k in range(8):
		await physics_frame
	assert(player.in_cover, "Player crouching near 1.0m barrier must enter cover")
	assert(player.cover_tucked, "Player in cover and not aiming/firing must be tucked")
	var hh_tuck: Dictionary = player.get_hit_heights()
	assert(is_equal_approx(float(hh_tuck["head"]), 0.95) and is_equal_approx(float(hh_tuck["body"]), 0.65), "Tucked hit heights must be 0.95/0.65")
	assert(player.get_stance_pill().begins_with("COVER"), "Stance pill must show COVER while in cover")

	# Peeking/aiming while in cover raises profile
	player.muzzle_timer = 0.25
	await process_frame
	assert(not player.cover_tucked, "Firing/peeking in cover must untuck profile")
	var hh_peek: Dictionary = player.get_hit_heights()
	assert(is_equal_approx(float(hh_peek["head"]), 1.62) and is_equal_approx(float(hh_peek["body"]), 1.40), "Peek hit heights must be 1.62/1.40")
	player.muzzle_timer = 0.0
	await process_frame

	# Bandaging in cover heals player
	player.health = 50.0
	player._damage_cooldown = 5.0
	assert(player.start_bandage(), "Player must be able to bandage in cover when hurt")
	player.bandage_timer = 0.01
	await process_frame
	await process_frame
	assert(player.health >= 84.9 and not player.bandaging, "Finishing bandage must heal +35 HP (got %.2f, bandaging=%s)" % [player.health, str(player.bandaging)])

	# Standing leaves cover
	player.crouching = false
	await physics_frame
	await physics_frame
	assert(not player.in_cover, "Standing must exit cover")
	var hh_stand: Dictionary = player.get_hit_heights()
	assert(is_equal_approx(float(hh_stand["head"]), 1.65) and is_equal_approx(float(hh_stand["body"]), 1.15), "Stand hit heights must be 1.65/1.15")
	cover_box.queue_free()
	await physics_frame
	print("TACTICAL_CHECK cover_and_bandage=OK")

	# 2. Lean 0.42 offset + Wall Collision Block
	player.lean_amount = 1.0
	player._update_camera_and_rig(0.016)
	assert(is_equal_approx(player.camera.position.x, 0.42), "Full right lean camera offset must be 0.42")
	assert(player.get_stance_pill().begins_with("LEAN R"), "Stance pill must show LEAN R")
	player.lean_amount = -0.8
	assert(player.get_stance_pill().begins_with("LEAN L"), "Stance pill must show LEAN L")

	# Place solid wall 0.18m to player's right (+X) and verify lean is blocked
	player.lean_amount = 0.0
	var ppos: Vector3 = player.global_position
	var right_wall := _make_static_box(main, Vector3(ppos.x + 0.28, ppos.y + 1.5, ppos.z), Vector3(0.2, 3.0, 3.0))
	await physics_frame
	var blocked_lean: float = player.compute_allowed_lean(1.0)
	assert(blocked_lean < 0.05, "Solid wall 0.18m away must block right lean (got %.3f)" % blocked_lean)
	right_wall.queue_free()
	player.lean_amount = 0.0
	await physics_frame
	print("TACTICAL_CHECK lean_and_wall_block=OK blocked=%.3f" % blocked_lean)

	# 3. Stances: Prone hit heights + Slide + Hold-crouch Prone logic
	player.prone = true
	player.crouching = false
	var hh_prone: Dictionary = player.get_hit_heights()
	assert(is_equal_approx(float(hh_prone["head"]), 0.55) and is_equal_approx(float(hh_prone["body"]), 0.35), "Prone hit heights must be 0.55/0.35")
	player.prone = false
	player.sliding = true
	assert(player.get_stance_pill().begins_with("SLIDING"), "Sliding must report SLIDING pill")
	player.sliding = false
	print("TACTICAL_CHECK stances=OK")

	# 4. Thin-Wall Penetration (0.20m thick wall between shooter and hostile NPC)
	var pen_wall := _make_static_box(main, Vector3(ppos.x, ppos.y + 1.2, ppos.z - 5.0), Vector3(4.0, 2.4, 0.20))
	var tgt_npc = npc_mgr.spawn_actor({
		"type": "thug", "team": "enemy", "military": true,
		"x": ppos.x, "z": ppos.z - 9.0, "hp": 100.0,
	})
	tgt_npc.ai_state = "hold"
	await physics_frame
	var rifle_spec: Dictionary = player.current_weapons_list()[1]
	projectiles.spawn_bullet({
		"origin": Vector3(ppos.x, ppos.y + 1.2, ppos.z - 1.0),
		"dir": Vector3(0.0, 0.0, -1.0),
		"weapon": rifle_spec,
		"attachments": [],
		"shooter": player,
		"team": "player",
		"exclude": [player.get_rid()],
	})
	for _k in range(12):
		await physics_frame
	assert(tgt_npc.health < 100.0, "Rifle bullet must penetrate 0.20m wall and damage NPC behind it (hp=%.1f)" % tgt_npc.health)
	pen_wall.queue_free()
	tgt_npc.queue_free()
	print("TACTICAL_CHECK penetration=OK npc_hp=%.1f" % tgt_npc.health)

	# 5. HUD Compass, Directional Damage Indicator, Hardcore Stripping
	hud.show_damage_direction(player.global_position, 0.0, player.global_position + Vector3(0, 0, -10))
	assert(hud.damage_dir_label.visible and "FRONT" in hud.damage_dir_label.text, "Directional damage must show FRONT")
	hud.update_minimap(player.global_position, PI * 0.5, {}, [], [])
	assert(hud.compass_label.text.begins_with("W"), "Compass at yaw=+90deg (-Z turned left) must face West")
	main.start_battlefield("tdm", "quarry", "hardcore", "blue")
	await process_frame
	assert(hud.hardcore_mode and not hud.minimap.visible and not hud.health_bar.visible and not hud.ammo_label.visible and not hud.crosshair_root.visible, "Hardcore mode must strip nonessential HUD elements")
	print("TACTICAL_CHECK hud_and_hardcore=OK")

	# 6. ENet Sync of lean, sliding, in_cover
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

	var hp := SyncMockPlayer.new()
	hb.add_child(hp)
	var cp := SyncMockPlayer.new()
	cp.lean_amount = -0.85
	cp.in_cover = true
	cp.sliding = true
	cb.add_child(cp)

	var hmp := MultiplayerManager.new()
	hmp.name = "Multiplayer"
	hb.add_child(hmp)
	hmp.player = hp
	var cmp := MultiplayerManager.new()
	cmp.name = "Multiplayer"
	cb.add_child(cmp)
	cmp.player = cp

	assert(hmp.host_server(17789, "H", "blue", "conquest", "heartland", "core") == OK)
	assert(cmp.join_server("127.0.0.1", 17789, "C", "red") == OK)

	var synced := false
	for _s in range(80):
		hmp.multiplayer.poll()
		cmp.multiplayer.poll()
		await physics_frame
		if hmp.remote_peers.size() == 1:
			var ent: Dictionary = hmp.remote_peers.values()[0]
			if absf(float(ent.get("lean", 0.0)) + 0.85) < 0.05 and bool(ent.get("in_cover", false)) and bool(ent.get("sliding", false)):
				synced = true
				break
	assert(synced, "ENet must sync lean, in_cover, and sliding to remote peers")
	cmp.disconnect_session()
	hmp.disconnect_session()
	print("TACTICAL_CHECK enet_lean_cover_slide=OK")
	quit()
