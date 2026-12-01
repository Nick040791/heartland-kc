extends SceneTree
## Comprehensive verification of the full Godot 4 port:
## - 1P Viewmodel & 3P Rig + 2-bone IK across Primary / Sidearm / Special categories
## - All 7 Battlefield maps (Missouri Riverfront + 6 arenas)
## - Armed NPCs (militia + hostiles) with weapons in hands & damage/death
## - All 7 vehicle types (car, police, humvee, tank, heli, plane, boat)
## - Campaign Act I scenes (0->1->2->3) and checkpoint rewind
## - Free-Roam & Conquest modes

const CharacterRig = preload("res://scripts/character_rig.gd")
const WeaponsData = preload("res://scripts/weapons_data.gd")

func _init() -> void:
	var packed: PackedScene = load("res://scenes/main.tscn")
	var main = packed.instantiate()
	root.add_child(main)
	for _i in range(10):
		await physics_frame

	var player = main.get_node("Player")
	var campaign = main.get_node("Campaign")
	var world_mgr = main.get_node("WorldManager")
	var npc_mgr = main.get_node("NPCs")
	var veh_mgr = main.get_node("Vehicles")
	var modes = main.get_node("Modes")

	# 1. Verify 1P Viewmodel & 3P Rig weapon switching + hand IK alignment
	player.set_bf_mode(false, true)
	for i in range(3):
		player.select_weapon(i, true)
		player.third_person = false
		await process_frame
		await process_frame
		assert(player.viewmodel.visible, "1P viewmodel must be visible for street category %d" % i)
		var vm_slot := WeaponsData.get_viewmodel_index(false, i)
		assert(player.viewmodel.street_models[vm_slot]["root"].visible, "1P street model for slot %d must be visible" % i)
		player.third_person = true
		await process_frame
		await process_frame
		assert(player.rig.visible and player.rig.weapon_anchor.visible, "3P rig weapon must be visible for street category %d" % i)
		var r_grip: Vector3 = player.rig.weapon_anchor.to_global(Vector3(0.0, -0.05, -0.02))
		var r_err: float = player.rig.right_hand.global_position.distance_to(r_grip)
		assert(r_err < 0.12, "Player right hand IK err too high (%f) on street category %d" % [r_err, i])

	player.set_bf_mode(true, true)
	for i in range(3):
		player.select_weapon(i, true)
		player.third_person = false
		await process_frame
		await process_frame
		var bf_vm_slot := WeaponsData.get_viewmodel_index(true, i)
		assert(player.viewmodel.visible and player.viewmodel.bf_models[bf_vm_slot]["root"].visible, "1P BF model for category %d must be visible" % i)
		player.third_person = true
		await process_frame
		await process_frame
		assert(player.rig.visible and player.rig.weapon_anchor.visible, "3P BF rig weapon must be visible for slot %d" % i)
	print("FULL_CHECK weapons_1p_and_3p=OK player_slots=3+3 visual_catalogs=6+9")

	# 2. Verify all 7 Battlefield maps build with terrain, zones, and colliders
	var bf_maps := ["heartland", "north_sea", "quarry", "crossroads", "kharkiv", "guam", "yellow_sea"]
	for mp in bf_maps:
		var w = world_mgr.switch_map(mp)
		assert(w != null, "Failed to switch to map %s" % mp)
		assert(w.zones.size() >= 3, "Map %s should have capture zones, got %d" % [mp, w.zones.size()])
		var h: float = world_mgr.get_terrain_height(0.0, 0.0)
		assert(is_finite(h), "Terrain height invalid on %s" % mp)
		print("FULL_CHECK map=", mp, " zones=", w.zones.size(), " center_h=", snappedf(h, 0.01))

	# 3. Verify armed NPCs (militia + hostiles) hold weapons & can be killed
	npc_mgr.clear_all()
	var allies: Array = npc_mgr.spawn_allies_near(0.0, 0.0, 2, true)
	var enemies: Array = npc_mgr.spawn_hostiles(2, 15.0, 0.0, true)
	await physics_frame
	assert(allies.size() == 2 and enemies.size() == 2, "Expected 2 militia + 2 hostiles")
	var militia_actor = allies[0]
	assert(militia_actor.rig.weapon_anchor.visible, "Militia NPC must have weapon visible in hands")
	var m_grip: Vector3 = militia_actor.rig.weapon_anchor.to_global(Vector3(0.0, -0.05, -0.02))
	var m_err: float = militia_actor.rig.right_hand.global_position.distance_to(m_grip)
	assert(m_err < 0.12, "Militia right hand not gripping weapon: %f" % m_err)
	var enemy_actor = enemies[0]
	var killed: bool = enemy_actor.take_damage(200.0, Vector3.ZERO, "head")
	assert(killed and not enemy_actor.alive, "Hostile NPC should die on lethal damage")
	print("FULL_CHECK npcs_armed_and_damage=OK militia_ik_err=", snappedf(m_err, 0.001))

	# 4. Verify all 7 vehicle kinds instantiate cleanly
	veh_mgr.clear_all()
	for vk in ["car", "police", "humvee", "tank", "heli", "plane", "boat"]:
		var v = veh_mgr.spawn_vehicle({"type": vk, "style": vk, "x": 10.0, "z": 10.0})
		assert(v != null and v.alive, "Vehicle %s failed to spawn" % vk)
	assert(veh_mgr.vehicles.size() == 7, "Expected 7 vehicles")
	print("FULL_CHECK vehicles=7/7 OK")

	# 5. Verify Campaign Act I scenes 0->1->2->3 and checkpoint rewind
	main.start_campaign()
	await physics_frame
	for s_idx in [0, 1, 2, 3]:
		campaign.go_to_scene(s_idx)
		await process_frame
		assert(campaign.scene_index == s_idx, "Expected scene %d" % s_idx)
	campaign.on_player_died()
	await process_frame
	assert(player.health == 100.0, "Checkpoint rewind should restore health")
	print("FULL_CHECK campaign_scenes_and_rewind=OK")

	# 6. Verify Free-Roam & Conquest modes initialize cleanly
	main.start_freeroam()
	await physics_frame
	assert(modes.mode == "freeroam", "Expected freeroam mode")
	main.start_battlefield("conquest", "quarry", "core")
	await physics_frame
	assert(modes.mode == "conquest" and world_mgr.active_map_id == "quarry", "Expected conquest on quarry")
	print("FULL_CHECK modes_freeroam_and_conquest=OK")

	main.queue_free()
	await process_frame
	quit(0)
