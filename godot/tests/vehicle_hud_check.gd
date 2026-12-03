extends SceneTree

func _init() -> void:
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for i in range(3):
		await physics_frame
	var player = main.get_node("Player")
	var manager = main.get_node("Vehicles")
	var npcs = main.get_node("NPCs")
	var hud = main.get_node("HUD")
	var projectiles = main.get_node("Projectiles")
	npcs.clear_all()
	var base: Vector3 = player.global_position + Vector3(30, 0, 0)
	var v = manager.spawn_vehicle({"style": "humvee", "x": base.x, "z": base.z})
	player.global_position = v.global_position + Vector3(0, 0, 3)
	var other = manager.spawn_vehicle({"style": "car", "x": base.x + 20, "z": base.z})
	player.enter_vehicle(v)
	assert(v.driver == player)
	for area in player.rig.find_children("*", "Area3D", true, false):
		assert(area.collision_layer == 0)
	hud.update_vehicle(v)
	assert(hud.vehicle_box.visible and "RPM" in hud.vehicle_label.text)
	v.toggle_camera_mode()
	assert(v._interior.visible and v._steering_wheel != null)
	Input.action_press("move_left")
	v._step_ground(0.1)
	Input.action_release("move_left")
	assert(v._steering_wheel.rotation.z > 0.0)
	assert(v._visual.find_children("*", "MeshInstance3D", true, false)[0].layers == 2)
	assert(other._visual.find_children("*", "MeshInstance3D", true, false)[0].layers == 1)
	var ally = npcs.spawn_actor({"type": "ally", "team": "player", "x": base.x, "z": base.z})
	assert(v.board_passenger(ally))
	assert(ally.active_vehicle == v and not ally.rig.visible)
	assert(not v.board_passenger(ally))
	player.exit_vehicle()
	for area in player.rig.find_children("*", "Area3D", true, false):
		assert(area.collision_layer == 8)
	assert(ally.active_vehicle == null and ally.rig.visible and v.passengers.is_empty())
	player.enter_vehicle(v)
	v.take_damage(5.0, v.global_position + Vector3(0, 1, -2), "torso", v.global_position + Vector3(10, 0, 0))
	assert(hud.damage_overlay.has_direction and hud.damage_overlay.strength > 0.0)
	v.take_damage(5000.0, v.global_position + Vector3(0, 1, -2), "torso")
	assert(not v.alive and is_instance_valid(v) and not v.is_queued_for_deletion())
	assert(player.active_vehicle == null and v._visual.visible)
	for kind in ["heli", "plane", "tank"]:
		var aircraft = manager.spawn_vehicle({"style": kind, "x": base.x + 50, "z": base.z})
		hud.update_vehicle(aircraft)
		assert(hud.vehicle_box.visible)
		if kind == "tank":
			assert("TURRET" in hud.vehicle_label.text and "UNLIMITED" in hud.vehicle_label.text)
			aircraft._third_person_cam = false
			hud.update_vehicle(aircraft)
			assert(hud.tank_sight.visible)
		else:
			assert("ALT" in hud.vehicle_label.text and "HDG" in hud.vehicle_label.text)
		if kind == "heli":
			# The Viper is assembled from parts, so the procedural rotor nodes
			# only exist for the fallback body.
			if aircraft._rotor_hub != null:
				assert(aircraft._tail_rotor.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)
				for blade in aircraft._rotor_hub.get_children():
					assert(blade.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)
			else:
				assert(aircraft._part_main_rotor != null and aircraft._part_tail_rotor != null,
					"part-assembled heli must expose both rotors")
	var dead = npcs.spawn_actor({"type": "thug", "x": base.x + 90, "z": base.z})
	dead.take_damage(999.0)
	dead._physics_process(7.0)
	assert(is_instance_valid(dead) and dead.rig.visible and not dead.is_queued_for_deletion())
	var blast = npcs.spawn_actor({"type": "thug", "x": base.x + 120, "z": base.z, "hp": 1000})
	var hp: float = blast.health
	projectiles._detonate(blast.global_position, 5.0, 10.0, null, "player")
	assert(absf(blast.health - (hp - 10.0)) < 0.01)
	var driver = npcs.spawn_actor({"type": "ally", "team": "player", "military": true, "x": base.x + 160, "z": base.z})
	var car = manager.spawn_vehicle({"style": "car", "x": base.x + 160, "z": base.z})
	driver.set_objective(car.global_position + Vector3(0, 0, -100))
	assert(driver.board_vehicle(car, true))
	assert(car.driver == driver)
	car._step_ai_ground(0.1)
	assert(car._speed > 0.0)
	driver.leave_vehicle()
	assert(car.driver == null and driver.rig.visible)
	for sample in [[Vector3(0, 0, -10), -PI * 0.5], [Vector3(10, 0, 0), 0.0], [Vector3(0, 0, 10), PI * 0.5], [Vector3(-10, 0, 0), PI]]:
		hud.show_damage_direction(player.global_position, 0.0, player.global_position + sample[0])
		assert(absf(wrapf(hud.damage_overlay.bearing - float(sample[1]), -PI, PI)) < 0.01)

	var auto_driver = npcs.spawn_actor({"type": "ally", "team": "player", "military": true, "x": base.x + 250, "z": base.z})
	var auto_car = manager.spawn_vehicle({"style": "humvee", "x": base.x + 250, "z": base.z})
	auto_driver.set_objective(auto_car.global_position + Vector3(0, 0, -100))
	manager._boarding_timer = 0.0
	manager._process(0.1)
	assert(auto_car.driver == auto_driver)
	var auto_passenger = npcs.spawn_actor({"type": "ally", "team": "player", "x": base.x + 250, "z": base.z})
	manager._boarding_timer = 0.0
	manager._process(0.1)
	assert(auto_passenger.active_vehicle == auto_car)
	auto_driver.leave_vehicle()
	assert(auto_passenger.active_vehicle == null)
	player.armor = 0.0
	player.health = 100.0
	projectiles._detonate(player.global_position + Vector3(3, 0, 0), 5.0, 10.0, null, "enemy")
	assert(absf(hud.damage_overlay.bearing) < 0.01 and player.health < 100.0)
	var bullet := {"shooter": null, "weapon": player.current_weapon_spec(), "attachments": [], "stopping_power": false, "team": "enemy", "origin": player.global_position + Vector3(10, 0, 0)}
	projectiles._on_bullet_hit(bullet, player, player.global_position + Vector3(0, 1, 0), 2.0)
	assert(absf(hud.damage_overlay.bearing) < 0.01)
	player.armor = 0.0
	player.health = 1.0
	player.take_damage(2.0, player.global_position + Vector3(0, 1, 0))
	var bodies := get_nodes_in_group("player_bodies")
	assert(bodies.size() == 1 and bodies[0].visible)
	print("VEHICLE_HUD_CHECK OK")
	quit()
