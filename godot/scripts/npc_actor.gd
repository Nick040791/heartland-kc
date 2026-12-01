extends CharacterBody3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const CharacterRig = preload("res://scripts/character_rig.gd")
## Articulated NPC actor (allies, militia, infiltrators, cops, thugs, pedestrians).
##
## Uses CharacterRig with 2-bone IK so armed NPCs visibly carry and aim their
## weapon in both hands. Supports fireteam roles, LOS checks, cover/flank
## movement, burst firing through ProjectileManager, hitzone damage, and death.

signal died(actor)

var actor_type := "thug"     # "ally", "thug", "cop", "ped"
var team := "enemy"          # "player", "enemy", "neutral"
var military := false
var militia := false
var role := "assault"
var callsign := ""

var health := 100.0
var max_health := 100.0
var alive := true
var crouching := false
var armed := true
var weapon_slot := CharacterRig.SLOT_RIFLE
var fire_rate := 0.22
var burst_left := 0
var fire_timer := 0.6
var ai_state := "patrol"     # "patrol", "combat", "hold", "flee"
var insertion := false
var is_hvt := false
var is_boss := false
var carrying_flag := ""
var doctrine := "coalition"
var damage_mult := 1.0
var speed_mult := 1.0
var spread_offset := 0.0
var engage_range := 100.0
var suppression_timer := 0.0
var cover_seek_pos := Vector3.ZERO
var active_vehicle: Node = null
var vehicle_driver := false
var has_vehicle_objective := false
var _vehicle_retry := 0.0
var target_pos := Vector3.ZERO
var home_pos := Vector3.ZERO

const DOCTRINES := {
	"coalition": {"hp": 1.0, "speed": 1.0, "dmg": 1.0, "spread": 0.0, "range": 100.0},
	"dprk": {"hp": 0.90, "speed": 1.12, "dmg": 0.95, "spread": 0.015, "range": 85.0},
	"russia": {"hp": 1.15, "speed": 0.96, "dmg": 1.12, "spread": -0.005, "range": 105.0},
	"pla": {"hp": 1.05, "speed": 1.04, "dmg": 1.08, "spread": -0.010, "range": 115.0},
}

var rig: CharacterRig = null
var projectiles: Node = null
var audio: Node = null
var world_manager: Node = null
var _tag_label: Label3D = null
var _walk_phase := 0.0
var _retarget_timer := 0.0
var _death_timer := 0.0
var _scare_timer := 0.0
var melee_timer := 0.0
var _melee_cooldown := 0.0
var _melee_target: Node3D = null
var _melee_struck := false


func setup(opts: Dictionary) -> void:
	add_to_group("npc")
	add_to_group("damageable")
	collision_layer = 4
	collision_mask = 1 | 2
	floor_snap_length = 0.35
	floor_max_angle = deg_to_rad(48.0)

	actor_type = String(opts.get("type", "thug"))
	team = String(opts.get("team", "player" if actor_type == "ally" else ("neutral" if actor_type == "ped" else "enemy")))
	military = bool(opts.get("military", actor_type == "ally"))
	militia = bool(opts.get("militia", false))
	if militia:
		military = false
	role = String(opts.get("role", "assault"))
	callsign = String(opts.get("callsign", ""))
	doctrine = String(opts.get("doctrine", "coalition"))
	var doc_cfg: Dictionary = DOCTRINES.get(doctrine, DOCTRINES["coalition"])
	speed_mult = float(doc_cfg["speed"])
	damage_mult = float(doc_cfg["dmg"])
	spread_offset = float(doc_cfg["spread"])
	engage_range = float(doc_cfg["range"])
	var base_hp := float(opts.get("hp", 60.0 if actor_type == "ped" else 100.0))
	max_health = base_hp * (float(doc_cfg["hp"]) if actor_type != "ped" else 1.0)
	health = max_health
	cover_seek_pos = global_position
	projectiles = opts.get("projectiles", projectiles)
	audio = opts.get("audio", audio)
	world_manager = opts.get("world_manager", world_manager)
	home_pos = global_position
	target_pos = home_pos

	if actor_type == "ped":
		armed = false
		weapon_slot = CharacterRig.SLOT_PISTOL
	elif actor_type == "cop" or (actor_type == "thug" and not military):
		armed = true
		weapon_slot = CharacterRig.SLOT_PISTOL
		fire_rate = 0.45
	else:
		armed = true
		weapon_slot = int(opts.get("weaponSlot", CharacterRig.SLOT_RIFLE))
		fire_rate = 0.16

	# Collision capsule
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.34
	cap.height = 1.72
	col.shape = cap
	col.position.y = 0.88
	add_child(col)

	# Articulated CharacterRig with weapon in hands
	rig = CharacterRig.new()
	rig.name = "Rig"
	add_child(rig)
	var rig_opts: Dictionary = opts.duplicate(true)
	rig_opts["military"] = military
	rig_opts["militia"] = militia
	rig_opts["owner"] = self
	rig_opts["drawn"] = armed
	rig_opts["weaponIndex"] = weapon_slot
	rig_opts["grenades"] = int(opts.get("grenades", 1 if military or militia else 0))
	if actor_type == "cop":
		rig_opts["outfit"] = "field_jacket"
		rig_opts["shirtColor"] = 0x243b5a
		rig_opts["hairStyle"] = "cap"
	elif actor_type == "thug" and not military:
		rig_opts["outfit"] = "hoodie"
		rig_opts["shirtColor"] = 0x1f2128
	if opts.has("militaryPattern"):
		rig_opts["militaryPattern"] = opts["militaryPattern"]
	rig.build(rig_opts)
	rig.set_weapon(weapon_slot, armed)
	rig.set_pose({"dt": 0.016, "hasWeapon": armed, "weaponLowered": not armed, "weaponIndex": weapon_slot})

	# Floating IFF / callsign tag
	if callsign != "" or actor_type == "ally" or (actor_type == "thug" and military):
		_tag_label = Label3D.new()
		_tag_label.text = callsign if callsign != "" else ("ALLY" if team == "player" else "KPASOF")
		_tag_label.modulate = WeaponsData.hex(0x5bc4ff if team == "player" else 0xff5b5b)
		_tag_label.font_size = 36
		_tag_label.pixel_size = 0.012
		_tag_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		_tag_label.position = Vector3(0.0, 2.25, 0.0)
		add_child(_tag_label)


func scare(away_from: Vector3) -> void:
	if actor_type != "ped" or not alive:
		return
	ai_state = "flee"
	_scare_timer = 7.0
	var away := (global_position - away_from)
	away.y = 0.0
	if away.length_squared() < 0.01:
		away = Vector3(randf_range(-1, 1), 0, randf_range(-1, 1))
	target_pos = global_position + away.normalized() * 34.0


func suppress(from_pos: Vector3) -> void:
	if not alive or actor_type == "ped":
		return
	suppression_timer = maxf(suppression_timer, 2.2)
	crouching = true
	var away := global_position - from_pos
	away.y = 0.0
	if away.length_squared() < 0.01:
		away = Vector3(1.0, 0.0, 0.0)
	else:
		away = away.normalized()
	var side := Vector3(-away.z, 0.0, away.x) * (1.0 if int(get_instance_id()) % 2 == 0 else -1.0)
	cover_seek_pos = global_position + (away * 3.5 + side * 4.5)


func _physics_process(delta: float) -> void:
	_vehicle_retry = maxf(0.0, _vehicle_retry - delta)
	if is_instance_valid(active_vehicle):
		global_position = (active_vehicle as Node3D).global_position
		return
	elif active_vehicle != null:
		leave_vehicle()
	if not alive:
		_death_timer += delta
		if rig:
			rig.rotation.x = lerpf(rig.rotation.x, -PI * 0.48, minf(1.0, delta * 8.0))
			rig.position.y = 0.08
		return

	if insertion or ai_state == "hold":
		if rig:
			rig.set_pose({"dt": delta, "hasWeapon": armed, "weaponLowered": false, "weaponIndex": weapon_slot})
		return

	fire_timer = maxf(0.0, fire_timer - delta)
	_melee_cooldown = maxf(0.0, _melee_cooldown - delta)
	if melee_timer > 0.0:
		melee_timer = maxf(0.0, melee_timer - delta)
		if not _melee_struck and melee_timer <= 0.38:
			_melee_struck = true
			if is_instance_valid(_melee_target) and _has_los(_melee_target, 1 | 2):
				var result := WeaponsData.apply_melee(self, _melee_target, global_position + Vector3(0, 1.1, 0))
				if audio and audio.has_method("melee"):
					audio.melee(bool(result["hit"]))
	_retarget_timer -= delta
	if suppression_timer > 0.0:
		suppression_timer = maxf(0.0, suppression_timer - delta)
	var wounded_retreat := alive and actor_type != "ped" and health < max_health * 0.45
	crouching = (suppression_timer > 0.0) or wounded_retreat
	if _scare_timer > 0.0:
		_scare_timer -= delta
		if _scare_timer <= 0.0 and ai_state == "flee":
			ai_state = "patrol"

	var enemy := _find_nearest_enemy() if armed else null
	var move_dir := Vector3.ZERO
	var move_speed := 0.0
	var aiming_now := false

	if actor_type == "ped":
		if ai_state == "flee":
			move_speed = 6.2
		else:
			move_speed = 2.0
			if global_position.distance_to(target_pos) < 2.0 or _retarget_timer <= 0.0:
				_retarget_timer = randf_range(4.0, 9.0)
				target_pos = home_pos + Vector3(randf_range(-24.0, 24.0), 0.0, randf_range(-24.0, 24.0))
		var d := target_pos - global_position
		d.y = 0.0
		if d.length() > 1.2:
			move_dir = d.normalized()
	elif melee_timer > 0.0 or (enemy != null and global_position.distance_to(enemy.global_position) <= WeaponsData.MELEE_RANGE and _has_los(enemy, 1 | 2)):
		if enemy != null and is_instance_valid(enemy):
			var to_melee := enemy.global_position - global_position
			rotation.y = atan2(-to_melee.x, -to_melee.z)
			if melee_timer <= 0.0 and _melee_cooldown <= 0.0:
				melee_timer = 0.6
				_melee_cooldown = 1.1
				_melee_target = enemy
				_melee_struck = false
	elif suppression_timer > 0.0 and global_position.distance_to(cover_seek_pos) > 1.5:
		var cd := cover_seek_pos - global_position
		cd.y = 0.0
		if cd.length() > 0.5:
			move_dir = cd.normalized()
			move_speed = 3.2 * speed_mult
		if enemy != null and is_instance_valid(enemy):
			var to_e0 := enemy.global_position - global_position
			rotation.y = lerp_angle(rotation.y, atan2(-to_e0.x, -to_e0.z), minf(1.0, delta * 10.0))
			aiming_now = _has_los(enemy) and Vector2(to_e0.x, to_e0.z).length() < engage_range
			if aiming_now and fire_timer <= 0.0:
				_shoot_at(enemy)
	elif enemy != null and is_instance_valid(enemy):
		var to_e := enemy.global_position - global_position
		var dist := Vector2(to_e.x, to_e.z).length()
		var face_yaw := atan2(-to_e.x, -to_e.z)
		rotation.y = lerp_angle(rotation.y, face_yaw, minf(1.0, delta * 10.0))

		var has_los := _has_los(enemy)
		if dist > 26.0 or not has_los:
			move_dir = Vector3(to_e.x, 0.0, to_e.z).normalized()
			move_speed = 4.6 * speed_mult
		elif dist < 9.0:
			move_dir = -Vector3(to_e.x, 0.0, to_e.z).normalized()
			move_speed = 3.0 * speed_mult
		else:
			# Strafe slightly during firefight
			var side := Vector3(-to_e.z, 0.0, to_e.x).normalized()
			move_dir = side * (1.0 if int(get_instance_id()) % 2 == 0 else -1.0)
			move_speed = 2.2 * speed_mult

		aiming_now = has_los and dist < engage_range
		if aiming_now and fire_timer <= 0.0:
			_shoot_at(enemy)
	else:
		# Patrol / advance toward home or tactical objective.
		var to_t := target_pos - global_position
		to_t.y = 0.0
		if to_t.length() > 2.0:
			move_dir = to_t.normalized()
			move_speed = 3.8 * speed_mult
		elif _retarget_timer <= 0.0:
			_retarget_timer = randf_range(3.0, 7.0)
			target_pos = home_pos + Vector3(randf_range(-14.0, 14.0), 0.0, randf_range(-14.0, 14.0))

	if move_dir.length_squared() > 0.01:
		velocity.x = move_dir.x * move_speed
		velocity.z = move_dir.z * move_speed
		if not aiming_now:
			var move_yaw := atan2(-move_dir.x, -move_dir.z)
			rotation.y = lerp_angle(rotation.y, move_yaw, minf(1.0, delta * 8.0))
		_walk_phase += delta * move_speed * 1.65
	else:
		velocity.x = move_toward(velocity.x, 0.0, 18.0 * delta)
		velocity.z = move_toward(velocity.z, 0.0, 18.0 * delta)

	if not is_on_floor():
		velocity.y -= 16.0 * delta
	move_and_slide()

	# Keep snapped to terrain if floor collision lags at spawn
	if world_manager and world_manager.has_method("get_terrain_height"):
		var gy: float = world_manager.get_terrain_height(global_position.x, global_position.z)
		if global_position.y < gy - 0.1:
			global_position.y = gy
		# Snap the rig root to the ground plane so boots never sink below it.
		if rig and actor_type != "ped":
			rig.global_position.y = global_position.y

	if rig:
		rig.set_pose({
			"dt": delta,
			"walkPhase": _walk_phase,
			"speedRatio": Vector2(velocity.x, velocity.z).length() / 4.6,
			"crouching": 1.0 if crouching else 0.0,
			"aiming": 1.0 if aiming_now else 0.0,
			"firing": fire_timer > fire_rate * 0.4,
			"weaponIndex": weapon_slot,
			"hasWeapon": armed,
			"weaponLowered": not armed,
			"onGround": is_on_floor(),
			"knifeDrawn": melee_timer > 0.0,
			"meleeProgress": 1.0 - melee_timer / 0.6 if melee_timer > 0.0 else 0.0,
			"meleeSwing": sin((1.0 - melee_timer / 0.6) * PI) if melee_timer > 0.0 else 0.0,
		})


func _find_nearest_enemy() -> Node3D:
	var best: Node3D = null
	var best_d := 110.0
	if team == "enemy":
		for p in get_tree().get_nodes_in_group("player_group"):
			if p is Node3D and is_instance_valid(p) and p.get("health") != null and float(p.get("health")) > 0.0 and not is_instance_valid(p.get("active_vehicle")):
				var d := global_position.distance_to((p as Node3D).global_position)
				if d < best_d:
					best_d = d
					best = p as Node3D
	for n in get_tree().get_nodes_in_group("npc"):
		if not is_instance_valid(n) or n.get_script() != get_script() or not bool(n.get("alive")) or n.active_vehicle != null:
			continue
		if String(n.get("team")) == "neutral" or String(n.get("team")) == team:
			continue
		var d := global_position.distance_to((n as Node3D).global_position)
		if d < best_d:
			best_d = d
			best = n as Node3D
	return best


func _has_los(target: Node3D, collision_mask_value: int = 1) -> bool:
	var space := get_world_3d().direct_space_state
	var from := global_position + Vector3(0.0, 1.45, 0.0)
	var tgt_h := 1.25
	if target.has_method("get_hit_heights"):
		var hh: Dictionary = target.get_hit_heights()
		tgt_h = float(hh.get("head", 1.25))
	var to := target.global_position + Vector3(0.0, tgt_h, 0.0)
	var q := PhysicsRayQueryParameters3D.create(from, to)
	q.collision_mask = collision_mask_value
	var excluded: Array[RID] = [get_rid()]
	if target is CollisionObject3D:
		excluded.append(target.get_rid())
	q.exclude = excluded
	var hit := space.intersect_ray(q)
	return hit.is_empty()


func _shoot_at(target: Node3D) -> void:
	if burst_left <= 0:
		burst_left = randi_range(2, 4)
	burst_left -= 1
	fire_timer = fire_rate if burst_left > 0 else randf_range(0.75, 1.45)

	var origin := rig.muzzle_position() if rig else (global_position + Vector3(0, 1.35, 0))
	var aim_h := 1.15
	var spread := maxf(0.015, (0.055 if team == "enemy" else 0.04) + spread_offset)
	if suppression_timer > 0.0:
		spread += 0.03
		fire_timer *= 1.4
	if target.has_method("get_hit_heights"):
		var hh: Dictionary = target.get_hit_heights()
		aim_h = float(hh.get("body", 1.15))
		if aim_h <= 0.68:
			spread += 0.055
		elif aim_h <= 0.90:
			spread += 0.025
	var aim_pt := target.global_position + Vector3(0.0, aim_h, 0.0)
	var dir := (aim_pt - origin).normalized()
	dir = (dir + Vector3(randf_range(-spread, spread), randf_range(-spread * 0.6, spread * 0.6), randf_range(-spread, spread))).normalized()

	var spec := WeaponsData.get_weapon_for_rig_slot(military, weapon_slot)
	var npc_spec := spec.duplicate()
	npc_spec["damage"] = (14.0 if team == "enemy" else 22.0) * damage_mult
	npc_spec["damage_tiers"] = [[1e9, float(npc_spec["damage"])]]

	if rig:
		rig.kick(0.75)
		rig.trigger_muzzle_flash()
	if audio and audio.has_method("shoot"):
		audio.shoot(String(spec.get("sound", "rifle")), origin, false)
	if String(spec.get("kind", "bullet")) == "rocket" and projectiles and projectiles.has_method("spawn_rocket"):
		projectiles.spawn_rocket(origin, dir, npc_spec, self, team)
	elif projectiles and projectiles.has_method("spawn_bullet"):
		projectiles.spawn_bullet({
			"origin": origin,
			"dir": dir,
			"weapon": npc_spec,
			"shooter": self,
			"team": team,
			"tracer_color": 0xff6b5a if team == "enemy" else 0x8ad0ff,
			"exclude": [get_rid()],
		})


func take_damage(amount: float, point: Vector3 = Vector3.ZERO, _zone: String = "torso") -> bool:
	if not alive:
		return false
	health -= amount
	if health <= 0.0:
		health = 0.0
		alive = false
		if active_vehicle != null:
			leave_vehicle()
		collision_layer = 0
		collision_mask = 0
		if rig:
			for area in rig.find_children("*", "Area3D", true, false):
				(area as Area3D).collision_layer = 0
		if _tag_label:
			_tag_label.visible = false
		died.emit(self)
		return true
	suppress(point if point != Vector3.ZERO else global_position)
	return false


func set_tag_override(txt: String, col: Color) -> void:
	if _tag_label == null:
		_tag_label = Label3D.new()
		_tag_label.font_size = 36
		_tag_label.pixel_size = 0.012
		_tag_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		_tag_label.position = Vector3(0.0, 2.25, 0.0)
		add_child(_tag_label)
	_tag_label.text = txt
	_tag_label.modulate = col
	_tag_label.visible = alive


func set_objective(pos: Vector3) -> void:
	has_vehicle_objective = true
	target_pos = pos
	home_pos = pos


func board_vehicle(vehicle: Node, as_driver: bool) -> bool:
	if not alive or active_vehicle != null or insertion or ai_state == "hold" or not is_instance_valid(vehicle):
		return false
	if as_driver and is_instance_valid(vehicle.driver):
		return false
	active_vehicle = vehicle
	vehicle_driver = as_driver
	velocity = Vector3.ZERO
	collision_layer = 0
	collision_mask = 0
	if rig:
		rig.visible = false
		for area in rig.find_children("*", "Area3D", true, false):
			(area as Area3D).collision_layer = 0
	if _tag_label:
		_tag_label.visible = false
	if as_driver:
		vehicle.on_driver_entered(self)
	return true


func leave_vehicle() -> void:
	var vehicle := active_vehicle
	active_vehicle = null
	if is_instance_valid(vehicle):
		var seat: int = vehicle.passengers.find(self)
		vehicle.passengers.erase(self)
		if vehicle_driver and vehicle.driver == self:
			vehicle.on_driver_exited()
		var side := 3.2 if seat < 0 or seat % 2 == 1 else -3.2
		var back := 0.0 if seat < 0 else float(seat / 2 + 1) * 2.4
		global_position = vehicle.global_position + vehicle.global_transform.basis.x * side + vehicle.global_transform.basis.z * back + Vector3(0, 0.4, 0)
	vehicle_driver = false
	_vehicle_retry = 12.0
	collision_layer = 4 if alive else 0
	collision_mask = 1 | 2 if alive else 0
	if rig:
		rig.visible = true
		for area in rig.find_children("*", "Area3D", true, false):
			(area as Area3D).collision_layer = 8 if alive else 0
	if _tag_label:
		_tag_label.visible = alive
