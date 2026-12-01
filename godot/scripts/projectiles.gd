extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
## Ballistic bullets, RPG-7 rockets, frag grenades, tracers, and explosion FX.
##
## Port of spawnBallisticBullet, launchPlayerRocket, throwGrenade,
## addTracer, addImpactFlash, spawnExplosion (js/game.js:2136-2310, 8358-8880).

var audio: Node = null
var world_manager: Node = null
var campaign: Node = null
var modes_manager: Node = null
var multiplayer_manager: Node = null

var _bullets: Array = []
var _rockets: Array = []
var _grenades: Array = []
var _fx: Array = []


func clear_all() -> void:
	for b in _bullets:
		if is_instance_valid(b.get("mesh")):
			(b["mesh"] as Node).queue_free()
	for r in _rockets:
		if is_instance_valid(r.get("mesh")):
			(r["mesh"] as Node).queue_free()
	for g in _grenades:
		if is_instance_valid(g.get("mesh")):
			(g["mesh"] as Node).queue_free()
	for f in _fx:
		if is_instance_valid(f.get("node")):
			(f["node"] as Node).queue_free()
	_bullets.clear()
	_rockets.clear()
	_grenades.clear()
	_fx.clear()


func spawn_bullet(params: Dictionary) -> void:
	var origin: Vector3 = params["origin"]
	var dir: Vector3 = (params["dir"] as Vector3).normalized()
	var weapon: Dictionary = params["weapon"]
	var attachments: Array = params.get("attachments", [])
	var shooter = params.get("shooter", null)
	var team: String = String(params.get("team", "player"))
	var stopping_power := bool(params.get("stopping_power", false))
	var speed := WeaponsData.get_bullet_velocity(weapon, attachments)
	var max_range := float(weapon.get("range", 180.0)) * WeaponsData.get_range_multiplier(attachments)
	var col_hex := int(params.get("tracer_color", 0xffd08a))

	if shooter is Node and (shooter as Node).is_in_group("player_group") and multiplayer_manager and multiplayer_manager.get("is_active"):
		multiplayer_manager.broadcast_weapon_fire(origin, dir, col_hex)

	# Visual tracer streak.
	var tracer := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(0.03, 0.03, 1.8)
	tracer.mesh = box
	var tmat := StandardMaterial3D.new()
	tmat.albedo_color = WeaponsData.hex(col_hex, 0.85)
	tmat.emission_enabled = true
	tmat.emission = WeaponsData.hex(col_hex)
	tmat.emission_energy_multiplier = 2.0
	tmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	tracer.material_override = tmat
	tracer.position = origin
	tracer.look_at_from_position(origin, origin + dir, Vector3.UP)
	add_child(tracer)

	_bullets.append({
		"pos": origin,
		"vel": dir * speed,
		"weapon": weapon,
		"attachments": attachments,
		"shooter": shooter,
		"team": team,
		"stopping_power": stopping_power,
		"traveled": 0.0,
		"max_range": max_range,
		"penetrated": false,
		"mesh": tracer,
		"exclude": params.get("exclude", []),
	})


func spawn_rocket(origin: Vector3, dir: Vector3, weapon: Dictionary, shooter = null, team: String = "player") -> void:
	var d := dir.normalized()
	var mesh := Node3D.new()
	var mat := StandardMaterial3D.new()
	mat.albedo_color = WeaponsData.hex(0x4b533e)
	var body := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.04
	cyl.bottom_radius = 0.04
	cyl.height = 0.65
	body.mesh = cyl
	body.material_override = mat
	body.rotation.x = PI * 0.5
	mesh.add_child(body)
	var tip := MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 0.07
	cone.height = 0.22
	tip.mesh = cone
	tip.material_override = mat
	tip.rotation.x = -PI * 0.5
	tip.position.z = -0.40
	mesh.add_child(tip)
	mesh.position = origin
	mesh.look_at_from_position(origin, origin + d, Vector3.UP)
	add_child(mesh)

	_rockets.append({
		"pos": origin,
		"vel": d * float(weapon.get("velocity", 58.0)),
		"damage": float(weapon.get("damage", 340.0)),
		"blast_radius": float(weapon.get("blast_radius", 8.5)),
		"shooter": shooter,
		"team": team,
		"life": 4.5,
		"mesh": mesh,
	})


func spawn_grenade(origin: Vector3, dir: Vector3, thrower = null, team: String = "player") -> void:
	var mesh := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.10
	sp.height = 0.20
	sp.radial_segments = 6
	sp.rings = 4
	mesh.mesh = sp
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(0x3a4734)
	mesh.material_override = m
	mesh.position = origin
	add_child(mesh)

	_grenades.append({
		"pos": origin,
		"vel": dir.normalized() * 17.5 + Vector3(0.0, 4.2, 0.0),
		"fuse": 2.6,
		"damage": 165.0,
		"blast_radius": 7.5,
		"shooter": thrower,
		"team": team,
		"mesh": mesh,
	})


func _physics_process(delta: float) -> void:
	_step_bullets(delta)
	_step_rockets(delta)
	_step_grenades(delta)
	_step_fx(delta)


func _step_bullets(dt: float) -> void:
	var space := get_world_3d().direct_space_state
	for i in range(_bullets.size() - 1, -1, -1):
		var b: Dictionary = _bullets[i]
		var prev: Vector3 = b["pos"]
		var vel: Vector3 = b["vel"]
		vel.y -= 9.8 * 0.35 * dt
		var step := vel * dt
		var next := prev + step
		var dist := step.length()

		var query := PhysicsRayQueryParameters3D.create(prev, next)
		query.collide_with_areas = true
		query.collide_with_bodies = true
		query.collision_mask = 1 | 2 | 4 | 8
		query.exclude = b["exclude"]
		var hit := space.intersect_ray(query)

		if not hit.is_empty():
			var hp: Vector3 = hit["position"]
			var collider = hit["collider"]
			var total_dist := float(b["traveled"]) + prev.distance_to(hp)
			# Thin-wall penetration check (up to 0.48m static cover once per bullet)
			if collider is StaticBody3D and not bool(b.get("penetrated", false)):
				var wep: Dictionary = b["weapon"]
				if float(wep.get("penetration", 0.5)) >= 0.45 and step.length_squared() > 0.0001:
					var sdir := step.normalized()
					var exit_pt := hp + sdir * 0.48
					var rev_q := PhysicsRayQueryParameters3D.create(exit_pt, hp + sdir * 0.04)
					rev_q.collision_mask = 1
					rev_q.exclude = b["exclude"]
					var rev_hit := space.intersect_ray(rev_q)
					if not rev_hit.is_empty():
						b["penetrated"] = true
						_spawn_impact(hp, 0xffd08a, 0.35)
						b["pos"] = exit_pt
						b["vel"] = vel * 0.78
						b["traveled"] = float(b["traveled"]) + prev.distance_to(exit_pt)
						var bm: Node3D = b["mesh"]
						if is_instance_valid(bm):
							bm.position = exit_pt
						continue
			_on_bullet_hit(b, collider, hp, total_dist)
			_cleanup_bullet(i)
			continue

		b["pos"] = next
		b["vel"] = vel
		b["traveled"] = float(b["traveled"]) + dist
		var m: Node3D = b["mesh"]
		if is_instance_valid(m):
			m.position = next
			if vel.length_squared() > 0.01:
				m.look_at_from_position(next, next + vel.normalized(), Vector3.UP)

		if float(b["traveled"]) >= float(b["max_range"]):
			_cleanup_bullet(i)


func _on_bullet_hit(b: Dictionary, collider, hit_pos: Vector3, distance: float) -> void:
	var shooter = b["shooter"]
	var weapon: Dictionary = b["weapon"]
	var atts: Array = b["attachments"]
	var stopping := bool(b["stopping_power"])

	if collider is Area3D and collider.has_meta("ew_jammer"):
		var jdmg := WeaponsData.compute_weapon_damage(weapon, distance, "torso", atts, false, stopping)
		var jkilled := false
		if modes_manager and modes_manager.has_method("damage_ew_jammer"):
			jkilled = bool(modes_manager.damage_ew_jammer(jdmg))
		if shooter and is_instance_valid(shooter) and shooter.has_method("on_hit_confirmed"):
			shooter.on_hit_confirmed(jkilled)
		_spawn_impact(hit_pos, 0xff4b3a, 0.55)
		return

	if collider is Area3D and collider.has_meta("remote_peer_id"):
		var peer_id := int(collider.get_meta("remote_peer_id", 0))
		var rpart := String(collider.get_meta("hit_part", "torso"))
		var pdmg := WeaponsData.compute_weapon_damage(weapon, distance, rpart, atts, false, stopping)
		if multiplayer_manager and multiplayer_manager.has_method("send_player_hit") and peer_id > 0:
			multiplayer_manager.send_player_hit(peer_id, pdmg, hit_pos, rpart)
		if shooter and is_instance_valid(shooter) and shooter.has_method("on_hit_confirmed"):
			shooter.on_hit_confirmed(false)
		_spawn_impact(hit_pos, 0xff4b3a, 0.35)
		return

	var target = collider
	var raw_part := "torso"
	if collider is Area3D and collider.has_meta("owner_actor"):
		raw_part = String(collider.get_meta("hit_part", "torso"))
		target = collider.get_meta("owner_actor")

	if target != null and is_instance_valid(target) and target != shooter and target.has_method("take_damage"):
		var tgt_team := String(target.get("team") if target.get("team") != null else "")
		if tgt_team == "" or tgt_team != String(b["team"]):
			var base_y := (target as Node3D).global_position.y if target is Node3D else hit_pos.y - 1.0
			var crouching := bool(target.get("crouching")) if target.get("crouching") != null else false
			var zone := WeaponsData.resolve_hit_zone(raw_part, hit_pos.y, base_y, crouching)
			var dmg := WeaponsData.compute_weapon_damage(weapon, distance, zone, atts, bool(b.get("penetrated", false)), stopping)
			var killed := bool(target.take_damage(dmg, hit_pos, zone))
			if shooter and is_instance_valid(shooter) and shooter.has_method("on_hit_confirmed"):
				shooter.on_hit_confirmed(killed)
			_spawn_impact(hit_pos, 0xff4b3a, 0.35)
			return

	_spawn_impact(hit_pos, 0xffd08a, 0.45)
	if audio and audio.has_method("impact"):
		audio.impact(hit_pos, false)
	var bteam := String(b["team"])
	for n in get_tree().get_nodes_in_group("npc"):
		if is_instance_valid(n) and n is Node3D and n.has_method("suppress"):
			if String(n.get("team")) != bteam and (n as Node3D).global_position.distance_to(hit_pos) <= 5.5:
				n.suppress(hit_pos)


func _cleanup_bullet(idx: int) -> void:
	var m = _bullets[idx].get("mesh")
	if is_instance_valid(m):
		(m as Node).queue_free()
	_bullets.remove_at(idx)


func _step_rockets(dt: float) -> void:
	var space := get_world_3d().direct_space_state
	for i in range(_rockets.size() - 1, -1, -1):
		var r: Dictionary = _rockets[i]
		r["life"] = float(r["life"]) - dt
		if float(r["life"]) <= 0.0:
			_detonate(r["pos"], float(r["blast_radius"]), float(r["damage"]), r["shooter"], String(r["team"]))
			_cleanup_rocket(i)
			continue

		var prev: Vector3 = r["pos"]
		var vel: Vector3 = r["vel"]
		vel.y -= 2.2 * dt
		var next := prev + vel * dt

		# Gunship proximity check (campaign Act I Scene 2).
		if campaign and campaign.has_method("check_gunship_rocket_hit"):
			if campaign.check_gunship_rocket_hit(next):
				_detonate(next, float(r["blast_radius"]), float(r["damage"]), r["shooter"], String(r["team"]))
				_cleanup_rocket(i)
				continue

		var query := PhysicsRayQueryParameters3D.create(prev, next)
		query.collide_with_areas = true
		query.collide_with_bodies = true
		query.collision_mask = 1 | 2 | 4 | 8
		var hit := space.intersect_ray(query)
		if not hit.is_empty():
			_detonate(hit["position"], float(r["blast_radius"]), float(r["damage"]), r["shooter"], String(r["team"]))
			_cleanup_rocket(i)
			continue

		r["pos"] = next
		r["vel"] = vel
		var m: Node3D = r["mesh"]
		if is_instance_valid(m):
			m.position = next
			if vel.length_squared() > 0.01:
				m.look_at_from_position(next, next + vel.normalized(), Vector3.UP)


func _cleanup_rocket(idx: int) -> void:
	var m = _rockets[idx].get("mesh")
	if is_instance_valid(m):
		(m as Node).queue_free()
	_rockets.remove_at(idx)


func _step_grenades(dt: float) -> void:
	var space := get_world_3d().direct_space_state
	for i in range(_grenades.size() - 1, -1, -1):
		var g: Dictionary = _grenades[i]
		g["fuse"] = float(g["fuse"]) - dt
		var prev: Vector3 = g["pos"]
		var vel: Vector3 = g["vel"]
		vel.y -= 16.5 * dt
		var next := prev + vel * dt

		var query := PhysicsRayQueryParameters3D.create(prev, next)
		query.collision_mask = 1
		var hit := space.intersect_ray(query)
		if not hit.is_empty():
			var n: Vector3 = hit["normal"]
			vel = vel.bounce(n) * 0.45
			next = (hit["position"] as Vector3) + n * 0.12
		elif world_manager and world_manager.has_method("get_terrain_height"):
			var gy: float = world_manager.get_terrain_height(next.x, next.z)
			if next.y < gy + 0.12:
				next.y = gy + 0.12
				vel.y = absf(vel.y) * 0.4
				vel.x *= 0.72
				vel.z *= 0.72

		g["pos"] = next
		g["vel"] = vel
		var m: Node3D = g["mesh"]
		if is_instance_valid(m):
			m.position = next
			m.rotation.x += dt * 5.0

		if float(g["fuse"]) <= 0.0:
			_detonate(next, float(g["blast_radius"]), float(g["damage"]), g["shooter"], String(g["team"]))
			if is_instance_valid(m):
				(m as Node).queue_free()
			_grenades.remove_at(i)


func _detonate(at: Vector3, radius: float, damage: float, shooter, team: String) -> void:
	spawn_explosion(at, maxf(1.0, radius / 6.0))
	if modes_manager and modes_manager.has_method("check_ew_jammer_blast"):
		modes_manager.check_ew_jammer_blast(at, radius, damage)
	# Splash damage to all damageable nodes in tree groups "damageable" or "npc" or "vehicle".
	for grp_name in ["npc", "vehicle", "player_group", "damageable"]:
		for n in get_tree().get_nodes_in_group(grp_name):
			if not (n is Node3D) or not is_instance_valid(n):
				continue
			var d := (n as Node3D).global_position.distance_to(at)
			if d > radius:
				continue
			var falloff := 1.0 - (d / radius) * 0.75
			if n.has_method("take_damage"):
				var killed := bool(n.take_damage(damage * falloff, at, "torso"))
				if shooter and is_instance_valid(shooter) and n != shooter and shooter.has_method("on_hit_confirmed"):
					var nt := String(n.get("team") if n.get("team") != null else "")
					if nt == "" or nt != team:
						shooter.on_hit_confirmed(killed)


func _spawn_impact(at: Vector3, col_hex: int, scale: float) -> void:
	var mi := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.12 * scale
	sp.height = 0.24 * scale
	sp.radial_segments = 5
	sp.rings = 3
	mi.mesh = sp
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_hex)
	m.emission_enabled = true
	m.emission = WeaponsData.hex(col_hex)
	m.emission_energy_multiplier = 2.2
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mi.material_override = m
	mi.position = at
	add_child(mi)
	_fx.append({"node": mi, "life": 0.14, "max": 0.14, "grow": 1.8})


func spawn_explosion(at: Vector3, scale: float = 1.0) -> void:
	if audio and audio.has_method("explosion"):
		audio.explosion(at, scale < 0.9)
	var mi := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 1.2 * scale
	sp.height = 2.4 * scale
	sp.radial_segments = 8
	sp.rings = 5
	mi.mesh = sp
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(0xff7b2a, 0.9)
	m.emission_enabled = true
	m.emission = WeaponsData.hex(0xffb13b)
	m.emission_energy_multiplier = 2.6
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mi.material_override = m
	mi.position = at
	add_child(mi)
	_fx.append({"node": mi, "life": 0.45, "max": 0.45, "grow": 3.0})


func _step_fx(dt: float) -> void:
	for i in range(_fx.size() - 1, -1, -1):
		var f: Dictionary = _fx[i]
		f["life"] = float(f["life"]) - dt
		var n: Node3D = f["node"]
		if float(f["life"]) <= 0.0 or not is_instance_valid(n):
			if is_instance_valid(n):
				n.queue_free()
			_fx.remove_at(i)
			continue
		var p := 1.0 - float(f["life"]) / float(f["max"])
		var s := 1.0 + p * float(f["grow"])
		n.scale = Vector3.ONE * s
