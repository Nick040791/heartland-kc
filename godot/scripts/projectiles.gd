extends Node3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const MuzzleFlashFX = preload("res://scripts/muzzle_flash_fx.gd")
const DebrisPool = preload("res://scripts/debris_pool.gd")
## Ballistic bullets, RPG-7 rockets, frag grenades, tracers, and explosion FX.
##
## Port of spawnBallisticBullet, launchPlayerRocket, throwGrenade,
## addTracer, addImpactFlash, spawnExplosion (js/game.js:2136-2310, 8358-8880).
## spawn_explosion is the layered PS1 low-poly blast: faceted fireball shells,
## dark smoke plumes, a ground shockwave ring, an additive flash quad, ember
## and smoke particle bursts, a brief flash light, and distance-scaled
## camera shake on the player (js/game.js:2242-2273).

var audio: Node = null
var world_manager: Node = null
var campaign: Node = null
var modes_manager: Node = null
var multiplayer_manager: Node = null

var _bullets: Array = []
var _rockets: Array = []
# Includes impacts, explosion layers, and rocket puffs.
const MAX_LIVE_FX := 192
const MAX_EXPLOSION_LIGHTS := 4
const MAX_ROCKET_TRAIL_PUFFS := 48
const FX_TRAIL_SKIP_AT := 144
const FX_SMOKE_SKIP_AT := 176
const FX_MAX_DISTANCE := 180.0
const ROCKET_TRAIL_INTERVAL := 0.035
const ROCKET_TRAIL_LIFE := 1.1
var _grenades: Array = []
var _fx: Array = []
var _fx_root: Node3D = null
var _debris_pool: Node3D = null

func spawn_fracture(at: Vector3, size: Vector3, count: int = 4) -> void:
	if not is_instance_valid(_debris_pool):
		_debris_pool = DebrisPool.new()
		_debris_pool.name = "VehicleDebrisPool"
		add_child(_debris_pool)
	_debris_pool.burst(at, size, count, true)

const FIREBALL_COLORS := [0xfff2a6, 0xff8a24, 0xd9381e]

# Approximate resistance per metre; untagged static cover retains legacy behavior.
const SURFACES := {
	"legacy": [1.0, 0xffd08a], "wood": [1.0, 0xba8852],
	"sheet_metal": [2.4, 0xd5d9de], "drywall": [0.65, 0xddd4bd],
	"glass": [0.3, 0x98d9ea], "foliage": [0.25, 0x6a9c52],
	"sandbags": [1.7, 0xc3ac78], "concrete": [0.0, 0xaaa9a1],
	"brick": [0.0, 0xa6644b], "steel": [0.0, 0xd0d5dd],
}
const MAX_COVER_DEPTH := 0.48


func _surface_type(collider: Object) -> String:
	var name := String(collider.get_meta("surface_type", "legacy"))
	return name if SURFACES.has(name) else "concrete"


func _cover_impact(at: Vector3, surface: String) -> void:
	_spawn_impact(at, int(SURFACES[surface][1]), 0.35)
	if audio and audio.has_method("impact"):
		audio.impact(at, surface == "glass")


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
	while not _fx.is_empty():
		_remove_fx(_fx.size() - 1)
	_bullets.clear()
	_rockets.clear()
	_grenades.clear()
	_fx.clear()
	if is_instance_valid(_debris_pool):
		_debris_pool.clear_pool()
	if is_instance_valid(_fx_root):
		remove_child(_fx_root)
		_fx_root.queue_free()
		_fx_root = null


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
		"origin": origin,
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
	var flame := MeshInstance3D.new()
	var flame_mesh := CylinderMesh.new()
	flame_mesh.top_radius = 0.05
	flame_mesh.bottom_radius = 0.0
	flame_mesh.height = 0.5
	flame_mesh.radial_segments = 6
	flame.mesh = flame_mesh
	var flame_mat := StandardMaterial3D.new()
	flame_mat.albedo_color = WeaponsData.hex(0xffa02a, 0.9)
	flame_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	flame_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	flame.material_override = flame_mat
	flame.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	flame.rotation.x = -PI * 0.5
	flame.position.z = 0.55
	mesh.add_child(flame)
	mesh.position = origin
	mesh.look_at_from_position(origin, origin + d, Vector3.UP)
	add_child(mesh)

	_rockets.append({
		"trail_t": 0.0,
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
			# One layer per bullet. Reverse trace identifies the actual exit of the
			# same shape; never jump an arbitrary distance past nearby targets.
			if collider is StaticBody3D and not bool(b.get("penetrated", false)) and step.length_squared() > 0.0001:
				var surface := _surface_type(collider)
				var resistance := float(SURFACES[surface][0])
				var wep: Dictionary = b["weapon"]
				var power := float(wep.get("penetration", 0.5))
				if (b["attachments"] as Array).has("fmj"):
					power = minf(0.95, power + 0.25)
				if resistance > 0.0 and power >= 0.45:
					var sdir := step.normalized()
					var probe := hp + sdir * (MAX_COVER_DEPTH + 0.02)
					var rev_q := PhysicsRayQueryParameters3D.create(probe, hp + sdir * 0.001)
					rev_q.collision_mask = 1
					rev_q.exclude = b["exclude"]
					var rev_hit := space.intersect_ray(rev_q)
					if not rev_hit.is_empty() and rev_hit["collider"] == collider and int(rev_hit["shape"]) == int(hit["shape"]):
						var exit_pos: Vector3 = rev_hit["position"]
						var thickness := hp.distance_to(exit_pos)
						var cost := thickness * resistance
						if thickness <= MAX_COVER_DEPTH and cost < power:
							var retained := clampf(1.0 - 0.55 * cost / power, 0.35, 0.95)
							_cover_impact(hp, surface)
							b["penetrated"] = true
							b["cover_retained"] = retained
							b["pos"] = exit_pos + sdir * 0.002
							b["vel"] = vel * retained
							b["traveled"] = float(b["traveled"]) + prev.distance_to(b["pos"])
							var bm: Node3D = b["mesh"]
							if is_instance_valid(bm):
								bm.position = b["pos"]
							continue
			if collider is StaticBody3D and float((b["weapon"] as Dictionary).get("building_damage", 0.0)) > 0.0:
				for city in get_tree().get_nodes_in_group("city_destruction"):
					if not city.can_process():
						continue
					# KC city: collider -> BuildingBody -> chunk -> City root.
					# MP props: collider -> PropColliders -> Destructibles root.
					var parent: Node = collider.get_parent()
					var owner: Node = parent.get_parent() if is_instance_valid(parent) else null
					var dest_root: Node = city.chunk_root
					var matches := (owner == dest_root) or (parent == dest_root) or (owner != null and owner.get_parent() == dest_root)
					if matches:
						var si: int = hit.get("shape", -1)
						if city.has_method("damage_prop_shape") and parent == dest_root:
							city.damage_prop_shape(collider, si, float(b["weapon"]["building_damage"]), hp)
						elif city.has_method("damage_building_shape") and owner != null and owner.get_parent() == dest_root:
							city.damage_building_shape(collider, si, float(b["weapon"]["building_damage"]), hp)
						elif city.has_method("damage_prop_shape"):
							city.damage_prop_shape(collider, si, float(b["weapon"]["building_damage"]), hp)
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
		var pdmg := WeaponsData.compute_weapon_damage(weapon, distance, rpart, atts, bool(b.get("penetrated", false)), stopping) * float(b.get("cover_retained", 1.0))
		if multiplayer_manager and multiplayer_manager.has_method("send_player_hit") and peer_id > 0:
			multiplayer_manager.send_player_hit(peer_id, pdmg, hit_pos, rpart, b["origin"])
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
			var dmg := WeaponsData.compute_weapon_damage(weapon, distance, zone, atts, bool(b.get("penetrated", false)), stopping) * float(b.get("cover_retained", 1.0))
			var killed := false
			if target.is_in_group("player_group") or target.is_in_group("vehicle"):
				killed = bool(target.take_damage(dmg, hit_pos, zone, b["origin"]))
			else:
				killed = bool(target.take_damage(dmg, hit_pos, zone))
			if shooter and is_instance_valid(shooter) and shooter.has_method("on_hit_confirmed"):
				shooter.on_hit_confirmed(killed)
			_spawn_impact(hit_pos, 0xff4b3a, 0.35)
			return

	if collider is StaticBody3D:
		_cover_impact(hit_pos, _surface_type(collider))
	else:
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
		r["trail_t"] = float(r["trail_t"]) - dt
		if float(r["trail_t"]) <= 0.0 and vel.length_squared() > 0.01:
			r["trail_t"] = ROCKET_TRAIL_INTERVAL
			var puff := _spawn_smoke_puff(next - vel.normalized() * 0.5, randf_range(0.16, 0.26), false, true)
			if not puff.is_empty():
				puff["life"] = ROCKET_TRAIL_LIFE
				puff["max"] = ROCKET_TRAIL_LIFE
				puff["vel"] = Vector3(randf_range(-0.15, 0.15), randf_range(0.2, 0.5), randf_range(-0.15, 0.15))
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
	# Broadcast the blast so remote peers collapse the same buildings/props.
	if multiplayer_manager and multiplayer_manager.get("is_active") and shooter is Node and (shooter as Node).is_in_group("player_group"):
		multiplayer_manager.broadcast_blast(at, radius, damage)
	for city in get_tree().get_nodes_in_group("city_destruction"):
		if city.can_process():
			city.damage_buildings_blast(at, radius, damage)
	if modes_manager and modes_manager.has_method("check_ew_jammer_blast"):
		modes_manager.check_ew_jammer_blast(at, radius, damage)
	# Splash damage to all damageable nodes in tree groups "damageable" or "npc" or "vehicle".
	var affected := {}
	for grp_name in ["vehicle", "npc", "player_group", "damageable"]:
		for n in get_tree().get_nodes_in_group(grp_name):
			if not (n is Node3D) or not is_instance_valid(n):
				continue
			if affected.has(n.get_instance_id()):
				continue
			affected[n.get_instance_id()] = true
			if n.get("active_vehicle") != null:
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
	if not _make_fx_room(2):
		return
	_ensure_fx_root()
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
	_fx_root.add_child(mi)
	_fx.append({"priority": 2, "node": mi, "life": 0.14, "max": 0.14, "grow": 1.8})


func spawn_explosion(at: Vector3, scale: float = 1.0) -> void:
	if audio and audio.has_method("explosion"):
		audio.explosion(at, scale < 0.9)
	# Distance-scaled camera shake on the local player.
	for p in get_tree().get_nodes_in_group("player_group"):
		if p is Node3D and p.has_method("add_blast_shake"):
			var d := Vector2((p as Node3D).global_position.x - at.x, (p as Node3D).global_position.z - at.z).length()
			if d < 48.0:
				var k := clampf(1.0 - d / 48.0, 0.12, 1.0)
				p.add_blast_shake(0.55 * k * scale)

	# Gameplay damage in _detonate is independent of visual culling.
	if not _fx_near_view(at):
		return
	var center := Vector3(at.x, maxf(0.3, at.y), at.z)
	_ensure_fx_root()

	# Inner hot core & outer faceted fireball (dodecahedron shells).
	for i in range(3):
		if not _make_fx_room(3):
			break
		var mi := MeshInstance3D.new()
		var geo := SphereMesh.new() if i == 0 else _dodeca_mesh()
		if i == 0:
			geo.radius = (0.55 + i * 0.35) * scale
			geo.height = (1.1 + i * 0.7) * scale
			geo.radial_segments = 6
			geo.rings = 4
		else:
			mi.scale = Vector3.ONE * (0.55 + i * 0.35) * scale
		var m := StandardMaterial3D.new()
		m.albedo_color = WeaponsData.hex(FIREBALL_COLORS[i], 0.92 - i * 0.14)
		m.emission_enabled = true
		m.emission = WeaponsData.hex(FIREBALL_COLORS[i])
		m.emission_energy_multiplier = 2.4
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mi.material_override = m
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.position = Vector3(
			at.x + randf_range(-0.4, 0.4) * scale,
			center.y + randf_range(0.0, 0.5) * scale,
			at.z + randf_range(-0.4, 0.4) * scale)
		_fx_root.add_child(mi)
		_fx.append({
			"priority": 3, "kind": "fireball", "node": mi, "mat": m,
			"life": (0.42 + i * 0.14) * scale, "max": (0.42 + i * 0.14) * scale,
			"grow": (1.6 + i * 0.7) * scale, "base_scale": (0.55 + i * 0.35) * scale})

	# Billowing dark smoke plumes.
	for i in range(6):
		_spawn_smoke_puff(Vector3(
			at.x + randf_range(-1.2, 1.2) * scale,
			center.y + randf_range(0.2, 1.0) * scale,
			at.z + randf_range(-1.2, 1.2) * scale), randf_range(0.55, 0.95) * scale, true)

	# Ground shockwave ring.
	_spawn_shockwave(at, scale)
	# Hot additive flash quad facing up/outward.
	_spawn_flash(center, scale)
	# Ember and dark debris particle bursts.
	_spawn_particles(at, center.y, 0xff9e38, 22, 9.5 * scale, 0.75, 14.0)
	_spawn_particles(at, center.y + 0.3, 0x2b2826, 14, 6.2 * scale, 0.95, 6.0)

	# A light is optional; do not exceed the concurrent light budget.
	if _count_fx_kind("light") < MAX_EXPLOSION_LIGHTS and _make_fx_room(3):
		var light := OmniLight3D.new()
		light.name = "ExplosionFlashLight"
		light.light_color = WeaponsData.hex(0xffb84d)
		light.light_energy = 30.0 * scale
		light.omni_range = 14.0 * scale
		light.omni_attenuation = 1.6
		light.position = center + Vector3(0.0, 1.2, 0.0)
		light.shadow_enabled = false
		_fx_root.add_child(light)
		_fx.append({"priority": 3, "kind": "light", "node": light, "life": 0.22, "max": 0.22, "grow": 0.0})


func _fx_near_view(at: Vector3) -> bool:
	var cam := get_viewport().get_camera_3d()
	if is_instance_valid(cam):
		return cam.global_position.distance_squared_to(at) <= FX_MAX_DISTANCE * FX_MAX_DISTANCE
	for player in get_tree().get_nodes_in_group("player_group"):
		if player is Node3D and is_instance_valid(player):
			return player.global_position.distance_squared_to(at) <= FX_MAX_DISTANCE * FX_MAX_DISTANCE
	return true # No viewer: retain effects in standalone worlds.


func _count_fx_kind(kind: String) -> int:
	var count := 0
	for item in _fx:
		if String(item.get("kind", "")) == kind:
			count += 1
	return count


func _remove_fx(index: int) -> void:
	var node = _fx[index].get("node")
	_fx.remove_at(index)
	if is_instance_valid(node):
		# Detach now so repeated spawns in one frame cannot pile up children.
		if node.get_parent() != null:
			node.get_parent().remove_child(node)
		node.queue_free()


func _make_fx_room(priority: int) -> bool:
	if _fx.size() < MAX_LIVE_FX:
		return true
	var victim := -1
	var lowest := priority
	for i in range(_fx.size()):
		var candidate := int(_fx[i].get("priority", 2))
		if candidate < lowest:
			lowest = candidate
			victim = i
	# Salient blast layers may replace the oldest equally important layer.
	if victim < 0 and priority == 3:
		victim = 0
	if victim < 0:
		return false
	_remove_fx(victim)
	return true


func _ensure_fx_root() -> void:
	if not is_instance_valid(_fx_root):
		_fx_root = Node3D.new()
		_fx_root.name = "ExplosionFX"
		add_child(_fx_root)


func _dodeca_mesh() -> Mesh:
	# Lowest-detail icosphere approximates the faceted PS1 dodeca shells.
	var sp := SphereMesh.new()
	sp.radius = 1.0
	sp.height = 2.0
	sp.radial_segments = 5
	sp.rings = 3
	return sp


func _spawn_smoke_puff(pos: Vector3, s: float, dark: bool, trail: bool = false) -> Dictionary:
	if trail:
		if _fx.size() >= FX_TRAIL_SKIP_AT or _count_fx_kind("trail") >= MAX_ROCKET_TRAIL_PUFFS or not _fx_near_view(pos):
			return {}
	elif _fx.size() >= FX_SMOKE_SKIP_AT:
		return {}
	var priority := 0 if trail else 1
	if not _make_fx_room(priority):
		return {}
	_ensure_fx_root()
	var mi := MeshInstance3D.new()
	var geo := _dodeca_mesh()
	mi.mesh = geo
	mi.scale = Vector3.ONE * s
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(0x262426 if dark else 0xc6c2bc, 0.52 if dark else 0.34)
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = pos
	_fx_root.add_child(mi)
	var puff := {
		"priority": priority, "kind": "trail" if trail else "smoke", "node": mi, "mat": m,
		"life": 1.15 if dark else 0.55, "max": 1.15 if dark else 0.55, "grow": 2.1,
		"base_scale": s,
		"vel": Vector3(randf_range(-0.35, 0.35), randf_range(1.4, 2.6) if dark else randf_range(0.55, 1.1), randf_range(-0.35, 0.35)),
		"base_opacity": 0.52 if dark else 0.34}
	_fx.append(puff)
	return puff


func _spawn_shockwave(at: Vector3, scale: float) -> void:
	if not _make_fx_room(3):
		return
	var mi := MeshInstance3D.new()
	var ring := CylinderMesh.new()
	ring.top_radius = 0.8
	ring.bottom_radius = 1.0
	ring.height = 0.06
	ring.radial_segments = 24
	mi.mesh = ring
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(0xff7b33, 0.55)
	m.emission_enabled = true
	m.emission = WeaponsData.hex(0xff5b3a)
	m.emission_energy_multiplier = 1.8
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	m.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var gy := _ground_y(at)
	mi.position = Vector3(at.x, gy + 0.12, at.z)
	mi.scale = Vector3.ONE * 0.4 * 4.2 * scale
	_fx_root.add_child(mi)
	_fx.append({
		"priority": 3, "kind": "shockwave", "node": mi, "mat": m,
		"life": 0.5, "max": 0.5, "grow": 1.5, "grow_scale": 4.2 * scale, "base_scale": 0.4 * 4.2 * scale})


func _spawn_flash(center: Vector3, scale: float) -> void:
	if not _make_fx_room(3):
		return
	var mi := MeshInstance3D.new()
	var q := QuadMesh.new()
	var s := 3.2 * scale
	q.size = Vector2(s, s)
	mi.mesh = q
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = MuzzleFlashFX.get_starburst_texture()
	mat.albedo_color = WeaponsData.hex(0xffb84d, 0.9)
	mat.emission_enabled = true
	mat.emission_texture = MuzzleFlashFX.get_starburst_texture()
	mat.emission = WeaponsData.hex(0xffb84d)
	mat.emission_energy_multiplier = 2.8
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = center
	_fx_root.add_child(mi)
	_fx.append({
		"priority": 3, "kind": "flash", "node": mi, "mat": mat,
		"life": 0.2, "max": 0.2, "grow": 0.8, "base_scale": s, "billboard": true})


func _spawn_particles(at: Vector3, y: float, col_hex: int, count: int, speed: float, life: float, gravity: float) -> void:
	var base_col := WeaponsData.hex(col_hex)
	for i in range(count):
		if not _make_fx_room(2):
			break
		var mi := MeshInstance3D.new()
		var box := BoxMesh.new()
		var s := randf_range(0.05, 0.11)
		box.size = Vector3(s, s, s)
		mi.mesh = box
		var m := StandardMaterial3D.new()
		var tint := randf_range(0.78, 1.22)
		m.albedo_color = Color(clampf(base_col.r * tint, 0.0, 1.0), clampf(base_col.g * tint, 0.0, 1.0), clampf(base_col.b * tint, 0.0, 1.0), 0.95)
		m.emission_enabled = true
		m.emission = m.albedo_color
		m.emission_energy_multiplier = 1.6
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mi.material_override = m
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var theta := randf_range(0.0, TAU)
		var phi := acos(randf_range(-1.0, 1.0))
		var spd := speed * randf_range(0.25, 1.0)
		mi.position = Vector3(at.x + randf_range(-0.12, 0.12), y + randf_range(-0.12, 0.12), at.z + randf_range(-0.12, 0.12))
		_fx_root.add_child(mi)
		_fx.append({
			"priority": 2, "kind": "particle", "node": mi, "mat": m,
			"life": life * randf_range(0.55, 1.25), "max": life * randf_range(0.55, 1.25), "grow": 0.0,
			"vel": Vector3(sin(phi) * cos(theta) * spd, absf(cos(phi)) * spd * randf_range(0.7, 1.35), sin(phi) * sin(theta) * spd),
			"gravity": gravity,
			"spin": Vector3(randf_range(-9.0, 9.0), randf_range(-9.0, 9.0), randf_range(-9.0, 9.0))})


func _ground_y(at: Vector3) -> float:
	if world_manager and world_manager.has_method("get_terrain_height"):
		return float(world_manager.get_terrain_height(at.x, at.z))
	return 0.0


func _step_fx(dt: float) -> void:
	for i in range(_fx.size() - 1, -1, -1):
		var f: Dictionary = _fx[i]
		f["life"] = float(f["life"]) - dt
		var n: Node3D = f["node"]
		if float(f["life"]) <= 0.0 or not is_instance_valid(n):
			_remove_fx(i)
			continue
		var kind: String = String(f.get("kind", "grow"))
		var p := 1.0 - float(f["life"]) / maxf(0.0001, float(f["max"]))
		match kind:
			"fireball":
				var s := 0.4 + pow(p, 0.45) * float(f["grow"])
				n.scale = Vector3.ONE * s
				n.rotate_y(dt * 3.5)
				n.rotate_x(dt * 2.2)
				(f["mat"] as BaseMaterial3D).albedo_color.a = (1.0 - p) * 0.92
			"smoke", "trail":
				n.position += (f["vel"] as Vector3) * dt
				var ss := float(f["base_scale"]) * (1.0 + p * float(f["grow"]))
				n.scale = Vector3.ONE * ss
				n.rotate_y(dt * 1.4)
				(f["mat"] as BaseMaterial3D).albedo_color.a = (1.0 - p) * float(f["base_opacity"])
			"shockwave":
				var ws := (0.4 + p * 1.5) * float(f["grow_scale"])
				n.scale = Vector3(ws, 1.0, ws)
				(f["mat"] as BaseMaterial3D).albedo_color.a = (1.0 - p) * 0.55
			"flash":
				var fs := float(f.get("base_scale", 1.0)) * (1.0 + p * float(f["grow"]))
				if f.get("billboard", false) and is_instance_valid(get_viewport()):
					var cam := get_viewport().get_camera_3d()
					if cam != null:
						n.look_at(cam.global_position, Vector3.UP)
				n.scale = Vector3(fs, fs, fs)
				(f["mat"] as BaseMaterial3D).albedo_color.a = (1.0 - p) * 0.9
			"particle":
				var vel: Vector3 = f["vel"]
				vel.y -= float(f["gravity"]) * dt
				f["vel"] = vel
				n.position += vel * dt
				n.rotate_x((f["spin"] as Vector3).x * dt)
				n.rotate_y((f["spin"] as Vector3).y * dt)
				n.rotate_z((f["spin"] as Vector3).z * dt)
				var fy := _ground_y(n.position) + 0.04
				if n.position.y < fy:
					n.position.y = fy
					vel.y = absf(vel.y) * 0.22
					vel.x *= 0.72
					vel.z *= 0.72
					f["vel"] = vel
				(f["mat"] as BaseMaterial3D).albedo_color.a = (1.0 - p) * 0.95
			"light":
				var lm := f["node"] as OmniLight3D
				lm.light_energy = 30.0 * (1.0 - p)
			_:
				var s := 1.0 + p * float(f["grow"])
				n.scale = Vector3.ONE * s
