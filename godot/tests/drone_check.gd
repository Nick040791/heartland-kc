extends SceneTree

class Target extends StaticBody3D:
	var actor_type := "ped"
	var team := "enemy"
	var alive := true
	var active_vehicle = null
	var health := 200.0
	func _ready() -> void:
		add_to_group("npc")
		add_to_group("damageable")
		collision_layer = 4
		var shape := CollisionShape3D.new()
		var sphere := SphereShape3D.new()
		sphere.radius = 0.6
		shape.shape = sphere
		add_child(shape)
	func take_damage(amount: float, _point: Vector3, _zone: String) -> bool:
		health -= amount
		return health <= 0.0

func _init() -> void:
	var loadout_path := "user://loadouts.json"
	var had_loadout := FileAccess.file_exists(loadout_path)
	var original := FileAccess.get_file_as_string(loadout_path) if had_loadout else ""
	var main = load("res://scenes/main.tscn").instantiate()
	root.add_child(main)
	for i in range(5):
		await physics_frame
	var player = main.get_node("Player")
	player.cinematic_active = false
	player.set_special_weapon("rpg")
	var menu = main.get_node("MenuUI")
	menu._cycle_special_weapon()
	assert(player.slot_loadouts[2]["weapon"] == "drone" and "DRONE" in menu.buttons["special_weapon"].text)
	player.select_weapon(0)
	assert(player.rig.weapon_models[9].visible and player.rig.weapon_models[9].get_parent() == player.rig.chest)
	player.select_weapon(2)
	assert(player.current_weapon_spec()["id"] == "drone")
	assert(player.rig.weapon_models[9].get_parent() == player.rig.chest, "selected drone remains on the back")
	assert(player.deploy_drone())
	var craft = player.drone
	assert(craft.camera.current and player.ammo[2] == 0 and player.rig.visible)
	player.armor = 0.0
	var body_health: float = player.health
	player.take_damage(5.0)
	assert(player.health < body_health and player.drone == craft)
	player.global_position = Vector3(0, 100, 2)
	craft.global_position = Vector3(0, 100, 0)
	craft.rotation = Vector3.ZERO
	var before: Vector3 = craft.global_position
	var battery: float = craft.battery
	craft.flight_step(0.1, Vector2(0, -1), 0.5)
	assert(craft.global_position.distance_to(before) > 0.1 and craft.battery < battery)
	var target := Target.new()
	main.add_child(target)
	target.global_position = craft.global_position + Vector3(0, 0, -4)
	var wall := StaticBody3D.new()
	wall.collision_layer = 1
	var wall_shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(3, 3, 0.4)
	wall_shape.shape = box
	wall.add_child(wall_shape)
	main.add_child(wall)
	wall.global_position = craft.global_position + Vector3(0, 0, -2)
	await physics_frame
	player.tag_drone_target()
	assert(not player.tagged_enemies.has(target), "wall must block tags")
	for i in range(20):
		craft.flight_step(0.016, Vector2(0, -1), 0.0)
		await physics_frame
	assert(craft.global_position.z > wall.global_position.z, "drone must not pass through wall")
	wall.queue_free()
	await physics_frame
	player.tag_drone_target()
	assert(player.tagged_enemies.has(target))
	player.tagged_enemies[target] = player._elapsed - 1.0
	player._process(0.3)
	assert(not player.tagged_enemies.has(target))
	player.tag_drone_target()
	assert(player.tagged_enemies.has(target))
	var hud = main.get_node("HUD")
	hud.update_drone(player, 1.0)
	assert("BAT" in hud.vehicle_label.text and "TAGGED 1" in hud.vehicle_label.text)
	player.end_drone(true)
	assert(player.drone == null and player.camera.current and target.health < 200.0)
	assert(not player.rig.weapon_models[9].visible, "consumed drone must not reappear")
	hud.update_vehicle(null)
	hud.update_drone(player, 1.0)
	assert("TAGGED ENEMIES: 1" in hud.vehicle_label.text)
	player.set_special_weapon("drone")
	assert(player.deploy_drone())
	player.drone.battery = 0.01
	player.drone._physics_process(0.1)
	assert(player.drone == null and player.camera.current)
	player.set_special_weapon("drone")
	assert(player.deploy_drone())
	player.end_drone(false)
	assert(player.drone == null and player.camera.current)
	player.set_special_weapon("drone")
	assert(player.deploy_drone())
	var cinematic_camera := Camera3D.new()
	main.add_child(cinematic_camera)
	player.cinematic_active = true
	cinematic_camera.current = true
	player._process(0.01)
	assert(player.drone == null and cinematic_camera.current, "cinematic interruption must keep its camera")
	player.cinematic_active = false
	player.camera.current = true
	player.set_special_weapon("rpg")
	assert(player.current_weapon_spec()["kind"] == "rocket")
	player.set_special_weapon("drone")
	assert(player.save_loadout())
	player.set_special_weapon("rpg")
	assert(player.load_loadout() and player.current_weapon_spec()["id"] == "drone")
	player.unlock_rpg()
	assert(player.current_weapon_spec()["kind"] == "rocket", "RPG special slot must replace the drone")
	if had_loadout:
		var restore := FileAccess.open(loadout_path, FileAccess.WRITE)
		restore.store_string(original)
		restore.close()
	elif FileAccess.file_exists(loadout_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(loadout_path))
	print("DRONE_CHECK equip, flight, battery, tag, blast and return OK")
	main.queue_free()
	await process_frame
	quit()
