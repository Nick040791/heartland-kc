extends CharacterBody3D
const WeaponsData = preload("res://scripts/weapons_data.gd")
const MuzzleFlashFX = preload("res://scripts/muzzle_flash_fx.gd")
const VehicleModel = preload("res://scripts/vehicle_model.gd")
const WRECK_MATERIAL = preload("res://assets/wreck_material.tres")

signal destroyed(vehicle)
## Procedural low-poly land, sea, and air vehicles with 3-axis flight,
## cyclic helicopter control, neutral-steer tank with elevating turret, and 1P/3P cams.

var kind := "car"      # "car", "suv", "police", "humvee", "armored", "tank", "heli", "plane", "boat"
var color_hex := 0x3b4d38
var health := 250.0
var max_health := 250.0
var track_hp := 250.0
var track_max_hp := 250.0
var tracks_damaged := false
var alive := true
var driver: Node = null
var passengers: Array = []
var team := ""

var world_manager: Node = null
var projectiles: Node = null
var audio: Node = null

var _visual: Node3D = null
var _turret: Node3D = null
var _barrel_pivot: Node3D = null
var _muzzle_node: Node3D = null
var _muzzle_flash: Node3D = null
var _rotor_hub: Node3D = null
var _tail_rotor: Node3D = null
var _afterburner_l: MeshInstance3D = null
var _afterburner_r: MeshInstance3D = null
var _lightbar_red: MeshInstance3D = null
var _lightbar_blue: MeshInstance3D = null
var _cam_pivot: Node3D = null
var _cam: Camera3D = null
var _cam_cockpit: Camera3D = null
var _interior: Node3D = null
var _model_node: Node3D = null
var _part_wheels: Array = []      # [{node, front, radius}] for part-assembled vehicles
var _part_tracks: Array = []
var _part_cupola: Node3D = null
var _part_gun: Node3D = null
var _part_main_rotor: Node3D = null
var _part_tail_rotor: Node3D = null
var _wheel_spin := 0.0
var _wheel_steer := 0.0
var _interior_model: Node3D = null
var _steering_wheel: Node3D = null
var _heli_lift := 0.0
var _ai_stuck_time := 0.0
var _wreck_flame: MeshInstance3D
var _wreck_smoke: MeshInstance3D
var _wreck_fx_time := 0.0
var _impact_cooldown := 0.0

var _speed := 0.0
var _plane_throttle := 0.0
var _fire_cd := 0.0
var _alt_fire_cd := 0.0
var _muzzle_timer := 0.0
var _phase := 0.0
var _weapon_idx := 0

var _look_yaw := 0.0
var _look_pitch := 0.0
var _mouse_pitch := 0.0
var _mouse_roll := 0.0
var _mouse_yaw := 0.0
var _cam_idle_t := 0.0
var _third_person_cam := true


func setup(opts: Dictionary) -> void:
	add_to_group("vehicle")
	add_to_group("damageable")
	collision_layer = 2
	collision_mask = 1 | 2 | 4
	rotation_order = EULER_ORDER_YXZ
	floor_snap_length = 0.45
	floor_max_angle = deg_to_rad(45.0)

	kind = String(opts.get("style", opts.get("type", "car")))
	if String(opts.get("type", "")) == "heli":
		kind = "heli"
	elif String(opts.get("type", "")) == "plane":
		kind = "plane"
	elif String(opts.get("type", "")) == "boat":
		kind = "boat"
	color_hex = int(opts.get("color", 0x3b4d38))
	world_manager = opts.get("world_manager", world_manager)
	projectiles = opts.get("projectiles", projectiles)
	audio = opts.get("audio", audio)

	max_health = 1000.0 if kind == "tank" else (500.0 if kind == "armored" else (420.0 if kind == "heli" or kind == "plane" else 250.0))
	health = max_health
	track_max_hp = 250.0
	track_hp = track_max_hp
	tracks_damaged = false

	_visual = Node3D.new()
	_visual.name = "Mesh"
	add_child(_visual)

	var col := CollisionShape3D.new()
	var bsh := BoxShape3D.new()
	bsh.size = _bounds_for_kind()
	col.shape = bsh
	col.position.y = bsh.size.y * 0.5
	add_child(col)

	_cam_pivot = Node3D.new()
	_cam_pivot.name = "CamPivot"
	_cam_pivot.position = Vector3(0, 2.5 if kind == "tank" else 2.2, 0)
	add_child(_cam_pivot)
	_cam = Camera3D.new()
	_cam.far = 2500.0
	_cam.fov = 76.0 if kind == "plane" else 70.0
	var cam_dist := 11.5 if kind == "plane" else (9.5 if kind == "heli" else (7.8 if kind == "tank" else 6.2))
	var cam_h := 2.2 if (kind == "plane" or kind == "heli") else 1.5
	_cam.position = Vector3(0, cam_h, cam_dist)
	_cam.rotation.x = -0.10
	_cam_pivot.add_child(_cam)

	_build_model()
	_build_cockpit_cam()
	_build_interior()
	_look_yaw = rotation.y


## Mounts an aiming turret on an authored mesh: the model already has its own
## turret, so only the rotating muzzle group and flash are added on top.
func _add_mesh_turret(kind_name: String) -> void:
	var t: Dictionary = VehicleModel.TURRET.get(kind_name, {})
	if t.is_empty():
		return
	_turret = Node3D.new()
	_turret.name = "Turret"
	_turret.position = t["pos"]
	_visual.add_child(_turret)
	_barrel_pivot = Node3D.new()
	_barrel_pivot.name = "BarrelPivot"
	_barrel_pivot.position = Vector3.ZERO
	_turret.add_child(_barrel_pivot)
	_attach_muzzle(_barrel_pivot, t["barrel"], 1.6)


## Mounts the aiming pivot on the part-assembled cupola so the existing turret
## and barrel code drives the authored gun, and the muzzle sits at its tip.
func _add_part_turret(parts: Dictionary) -> void:
	if _part_cupola == null:
		return
	_turret = _part_cupola
	_barrel_pivot = Node3D.new()
	_barrel_pivot.name = "BarrelPivot"
	_barrel_pivot.position = Vector3(0.0, 0.10, 0.0)
	_part_cupola.add_child(_barrel_pivot)
	var muzzle: Vector3 = parts.get("muzzle_local", Vector3(0.0, 0.10, -0.55))
	_attach_muzzle(_barrel_pivot, muzzle, 1.1)


func _bounds_for_kind() -> Vector3:
	match kind:
		"tank":
			return VehicleModel.FOOTPRINT["tank"] * Vector3(1.0, 0.8, 1.0) if VehicleModel.has_exterior("tank") else Vector3(3.3, 2.1, 6.4)
		"heli":
			# Follow the authored footprint, or the heli keeps a hitbox sized for
			# the old 6.2 m body and shots pass through the stretched hull.
			return VehicleModel.FOOTPRINT["heli"] * Vector3(1.0, 0.62, 0.72)
		"plane":
			return VehicleModel.FOOTPRINT["plane"] * Vector3(1.0, 0.6, 1.0) if VehicleModel.has_exterior("plane") else Vector3(6.8, 2.0, 7.2)
		"boat":
			return Vector3(2.4, 1.4, 5.6)
		_:
			if VehicleModel.has_exterior(kind):
				return VehicleModel.FOOTPRINT[kind] * Vector3(1.0, 0.8, 1.0)
			return Vector3(2.1, 1.6, 4.4)


func _mat(col_h: int, rough: float = 0.65, metal: float = 0.3, alpha: float = 1.0, emit_h: int = -1) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = WeaponsData.hex(col_h, alpha)
	m.roughness = rough
	m.metallic = metal
	if alpha < 0.99:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	if emit_h >= 0:
		m.emission_enabled = true
		m.emission = WeaponsData.hex(emit_h)
		m.emission_energy_multiplier = 2.2
	return m


func _box(parent: Node3D, sz: Vector3, mat: Material, pos: Vector3, rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = sz
	mi.mesh = b
	mi.material_override = mat
	mi.position = pos
	mi.rotation = Vector3(rx, ry, rz)
	parent.add_child(mi)
	return mi


func _cyl(parent: Node3D, rt: float, rb: float, h: float, segs: int, mat: Material, pos: Vector3, rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = rt
	c.bottom_radius = rb
	c.height = h
	c.radial_segments = segs
	mi.mesh = c
	mi.material_override = mat
	mi.position = pos
	mi.rotation = Vector3(rx, ry, rz)
	parent.add_child(mi)
	return mi


func _attach_muzzle(parent: Node3D, pos: Vector3, scale_mult: float) -> void:
	_muzzle_node = Node3D.new()
	_muzzle_node.name = "Muzzle"
	_muzzle_node.position = pos
	parent.add_child(_muzzle_node)
	_muzzle_flash = MuzzleFlashFX.create_3d_flash(_muzzle_node, Vector3.ZERO, scale_mult, false)


func _build_model() -> void:
	# Prefer the authored mesh; fall back to the procedural body for kinds
	# without art (cars, police, heli, boats).
	if VehicleModel.is_part_vehicle(kind):
		var parts: Dictionary = VehicleModel.build_parts(_visual, kind)
		if not parts.is_empty():
			_model_node = parts["root"]
			_part_wheels = parts["wheels"]
			_part_tracks = parts.get("tracks", [])
			_part_cupola = parts["cupola"]
			_part_gun = parts["gun"]
			_part_main_rotor = parts.get("main_rotor")
			_part_tail_rotor = parts.get("tail_rotor")
			_add_part_turret(parts)
			return
	if VehicleModel.has_exterior(kind):
		var built: Array = VehicleModel.build_exterior(_visual, kind)
		if not built.is_empty():
			_model_node = built[0]
			_add_mesh_turret(kind)
			return
	var paint := _mat(color_hex, 0.62, 0.28)
	var dark := _mat(0x181b20, 0.85, 0.2)
	var steel := _mat(0x464d56, 0.42, 0.7)
	var glass := _mat(0x162b3b, 0.14, 0.82, 0.72)
	var head_l := _mat(0xfff1c9, 0.3, 0.0, 1.0, 0xfff1c9)
	var ab_mat := _mat(0x4fd5ff, 0.2, 0.0, 0.85, 0x55d8ff)

	match kind:
		"tank":
			# Sloped Abrams-style chassis + tracks + roadwheels
			_box(_visual, Vector3(3.15, 0.86, 6.2), paint, Vector3(0, 0.84, 0))
			_box(_visual, Vector3(3.10, 0.44, 1.65), paint, Vector3(0, 0.88, -3.28), 0.46)
			_box(_visual, Vector3(2.95, 0.38, 1.25), dark, Vector3(0, 1.15, 2.35))
			for sx in [-1.54, 1.54]:
				_box(_visual, Vector3(0.64, 0.72, 6.45), dark, Vector3(sx, 0.44, 0))
				_box(_visual, Vector3(0.14, 0.56, 6.50), paint, Vector3(sx + signf(sx) * 0.28, 0.72, 0))
				for wz in [-2.6, -1.55, -0.5, 0.55, 1.6, 2.65]:
					_cyl(_visual, 0.34, 0.34, 0.55, 10, steel, Vector3(sx, 0.36, wz), 0.0, 0.0, PI * 0.5)
			# Rotating turret + bustle
			_turret = Node3D.new()
			_turret.name = "Turret"
			_turret.position = Vector3(0, 1.32, -0.15)
			_visual.add_child(_turret)
			_box(_turret, Vector3(2.68, 0.72, 3.45), paint, Vector3(0, 0.40, 0.20))
			_box(_turret, Vector3(2.35, 0.58, 1.25), paint, Vector3(0, 0.38, -1.65), 0.34)
			_box(_turret, Vector3(2.50, 0.45, 0.95), dark, Vector3(0, 0.52, 2.05))
			_cyl(_turret, 0.42, 0.46, 0.24, 10, steel, Vector3(0.65, 0.86, 0.35))
			# Elevating 120mm main gun + bore evacuator + coax MG
			_barrel_pivot = Node3D.new()
			_barrel_pivot.name = "BarrelPivot"
			_barrel_pivot.position = Vector3(0, 0.44, -1.45)
			_turret.add_child(_barrel_pivot)
			_box(_barrel_pivot, Vector3(0.62, 0.40, 0.55), steel, Vector3(0, 0.0, -0.15))
			_cyl(_barrel_pivot, 0.13, 0.15, 4.4, 10, steel, Vector3(0, 0.0, -2.35), PI * 0.5)
			_cyl(_barrel_pivot, 0.19, 0.19, 0.72, 10, paint, Vector3(0, 0.0, -1.85), PI * 0.5)
			_cyl(_barrel_pivot, 0.035, 0.04, 0.9, 6, dark, Vector3(0.32, 0.02, -0.75), PI * 0.5)
			_attach_muzzle(_barrel_pivot, Vector3(0, 0.0, -4.65), 2.1)
		"heli":
			_box(_visual, Vector3(1.85, 1.38, 4.2), paint, Vector3(0, 1.22, 0))
			_box(_visual, Vector3(1.25, 0.56, 2.6), dark, Vector3(0, 2.08, 0.35))
			_cyl(_visual, 0.0, 1.05, 2.2, 6, glass, Vector3(0, 1.12, -2.9), -PI * 0.5)
			_box(_visual, Vector3(4.6, 0.16, 0.88), paint, Vector3(0, 1.26, -0.2))
			for sx in [-1.9, 1.9]:
				_cyl(_visual, 0.24, 0.24, 1.35, 8, dark, Vector3(sx, 1.02, -0.35), PI * 0.5)
			_cyl(_visual, 0.22, 0.48, 3.9, 8, paint, Vector3(0, 1.22, 3.7), PI * 0.5)
			_box(_visual, Vector3(0.16, 1.55, 0.88), paint, Vector3(0, 1.78, 5.4), -0.22)
			_cyl(_visual, 0.14, 0.18, 0.42, 8, dark, Vector3(0, 2.48, 0))
			_rotor_hub = Node3D.new()
			_rotor_hub.position = Vector3(0, 2.66, 0)
			_visual.add_child(_rotor_hub)
			var blade1 := _box(_rotor_hub, Vector3(9.4, 0.055, 0.28), dark, Vector3.ZERO)
			var blade2 := _box(_rotor_hub, Vector3(0.28, 0.055, 9.4), dark, Vector3.ZERO)
			blade1.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			blade2.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			_tail_rotor = _box(_visual, Vector3(0.08, 1.55, 0.18), dark, Vector3(0.28, 1.85, 5.45))
			_tail_rotor.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			for sx in [-1.05, 1.05]:
				_box(_visual, Vector3(0.12, 0.12, 4.4), dark, Vector3(sx, 0.30, 0.15))
			_cyl(_visual, 0.04, 0.04, 1.1, 6, dark, Vector3(0, 0.55, -2.65), PI * 0.5)
			_attach_muzzle(_visual, Vector3(0, 0.55, -3.25), 1.25)
		"plane":
			# Sleek twin-engine fighter jet with swept wings & afterburners
			_cyl(_visual, 0.44, 0.62, 8.2, 10, paint, Vector3(0, 1.15, 0.2), PI * 0.5)
			_cyl(_visual, 0.0, 0.44, 2.2, 10, dark, Vector3(0, 1.15, -4.9), PI * 0.5)
			# Swept delta wings (port & starboard)
			_box(_visual, Vector3(4.6, 0.12, 1.75), paint, Vector3(-2.35, 1.08, 0.65), 0.0, 0.38, 0.0)
			_box(_visual, Vector3(4.6, 0.12, 1.75), paint, Vector3(2.35, 1.08, 0.65), 0.0, -0.38, 0.0)
			for sx in [-4.35, 4.35]:
				_cyl(_visual, 0.06, 0.06, 2.1, 6, steel, Vector3(sx, 1.06, 1.15), PI * 0.5)
			# Horizontal stabilizers & canted twin vertical tails
			_box(_visual, Vector3(3.8, 0.10, 0.95), paint, Vector3(0, 1.16, 3.65))
			_box(_visual, Vector3(0.12, 1.65, 1.15), paint, Vector3(-0.78, 1.88, 3.55), -0.18, 0.0, 0.24)
			_box(_visual, Vector3(0.12, 1.65, 1.15), paint, Vector3(0.78, 1.88, 3.55), -0.18, 0.0, -0.24)
			# Bubble canopy
			_box(_visual, Vector3(0.76, 0.54, 2.25), glass, Vector3(0, 1.62, -1.45), 0.08)
			# Engine nacelles & glowing afterburner cones
			for sx in [-0.42, 0.42]:
				_cyl(_visual, 0.26, 0.28, 1.0, 8, steel, Vector3(sx, 1.12, 4.2), PI * 0.5)
			_afterburner_l = _cyl(_visual, 0.02, 0.22, 1.4, 8, ab_mat, Vector3(-0.42, 1.12, 5.25), PI * 0.5)
			_afterburner_r = _cyl(_visual, 0.02, 0.22, 1.4, 8, ab_mat, Vector3(0.42, 1.12, 5.25), PI * 0.5)
			_afterburner_l.visible = false
			_afterburner_r.visible = false
			_attach_muzzle(_visual, Vector3(0, 0.95, -5.2), 1.3)
		"boat":
			_box(_visual, Vector3(2.2, 0.85, 5.6), paint, Vector3(0, 0.45, 0))
			_box(_visual, Vector3(1.5, 0.9, 1.8), dark, Vector3(0, 1.25, 0.2))
			_box(_visual, Vector3(1.4, 0.45, 0.1), glass, Vector3(0, 1.35, -0.7))
		_:
			var is_tall := kind == "suv" or kind == "humvee" or kind == "armored"
			_box(_visual, Vector3(2.05, 0.72, 4.3), paint, Vector3(0, 0.65, 0))
			_box(_visual, Vector3(1.82, 0.72 if is_tall else 0.58, 2.2), paint, Vector3(0, 1.28, 0.15))
			_box(_visual, Vector3(1.72, 0.48, 0.12), glass, Vector3(0, 1.28, -0.95), -0.25)
			for hx in [-0.72, 0.72]:
				_box(_visual, Vector3(0.28, 0.16, 0.08), head_l, Vector3(hx, 0.72, -2.16))
			for wx in [-0.95, 0.95]:
				for wz in [-1.35, 1.35]:
					_cyl(_visual, 0.36, 0.36, 0.26, 10, dark, Vector3(wx, 0.36, wz), 0.0, 0.0, PI * 0.5)
			if kind == "police":
				_lightbar_red = _box(_visual, Vector3(0.55, 0.14, 0.24), _mat(0xff3b3b, 0.3, 0.0, 1.0, 0xff3b3b), Vector3(-0.32, 1.72, 0.1))
				_lightbar_blue = _box(_visual, Vector3(0.55, 0.14, 0.24), _mat(0x3b88ff, 0.3, 0.0, 1.0, 0x3b88ff), Vector3(0.32, 1.72, 0.1))
			elif kind == "humvee" or kind == "armored":
				_turret = Node3D.new()
				_turret.position = Vector3(0, 1.66, 0.1)
				_visual.add_child(_turret)
				_cyl(_turret, 0.42, 0.45, 0.25, 10, steel, Vector3.ZERO)
				_barrel_pivot = Node3D.new()
				_barrel_pivot.position = Vector3(0, 0.22, -0.25)
				_turret.add_child(_barrel_pivot)
				_cyl(_barrel_pivot, 0.045, 0.055, 1.4, 8, dark, Vector3(0, 0.0, -0.65), PI * 0.5)
				_attach_muzzle(_barrel_pivot, Vector3(0, 0.0, -1.42), 1.1)


func _build_cockpit_cam() -> void:
	_cam_cockpit = Camera3D.new()
	_cam_cockpit.far = 2500.0
	# Authored cockpits are seated at the model's own eye point, so the camera
	# only needs to sit at the vehicle origin with a kind-appropriate FOV.
	if VehicleModel.has_interior(kind):
		_cam_cockpit.fov = 70.0 if kind == "tank" else (78.0 if kind == "plane" else 76.0)
		_cam_cockpit.position = Vector3.ZERO
		_cam_cockpit.rotation = Vector3.ZERO
		_visual.add_child(_cam_cockpit)
		return
	if kind == "tank" and _barrel_pivot:
		_cam_cockpit.fov = 52.0
		_cam_cockpit.position = Vector3(0.45, 0.38, -0.8)
		_barrel_pivot.add_child(_cam_cockpit)
	elif kind == "plane":
		_cam_cockpit.fov = 80.0
		_cam_cockpit.position = Vector3(0.0, 1.78, -1.45)
		_visual.add_child(_cam_cockpit)
	elif kind == "heli":
		_cam_cockpit.fov = 76.0
		# The heli has no authored interior mesh, so this fallback eye is placed
		# relative to the authored footprint rather than a fixed offset: the old
		# Vector3(0, 1.48, -1.75) was tuned to a 6.2 m body and left the view
		# behind the seats once the hull was scaled up.
		var fp: Vector3 = VehicleModel.FOOTPRINT["heli"]
		_cam_cockpit.position = Vector3(0.0, fp.y * 0.53, -fp.z * 0.20)
		_visual.add_child(_cam_cockpit)
	else:
		_cam_cockpit.fov = 72.0
		_cam_cockpit.position = Vector3(-0.35, 1.38, -0.25)
		_visual.add_child(_cam_cockpit)


func _build_interior() -> void:
	# Exterior hulls are solid boxes. Exclude them from the cockpit camera rather
	# than placing the near plane inside their faces; other cameras still see them.
	_cam_cockpit.cull_mask = _cam_cockpit.cull_mask & ~2
	_cam_cockpit.near = 0.05
	_interior = Node3D.new()
	_interior.name = "CockpitInterior"
	_cam_cockpit.add_child(_interior)
	if VehicleModel.has_interior(kind):
		# Parent under the visibility wrapper so 3P mode can hide the cockpit.
		_interior_model = VehicleModel.build_interior(_interior, kind)
		if _interior_model != null:
			# The authored cockpit has a static wheel; keep a hidden pivot so the
			# steering input still drives a node (and future wheel animation).
			_steering_wheel = Node3D.new()
			_steering_wheel.name = "SteeringWheel"
			_interior.add_child(_steering_wheel)
			_interior.visible = false
			return
	var frame := _mat(0x263039, 0.9, 0.0)
	var panel := _mat(0x192129, 0.9, 0.0)
	var instrument := _mat(0x769a8d, 0.8, 0.0)
	if kind == "tank":
		_box(_interior, Vector3(1.7, 0.08, 0.08), frame, Vector3(0, -0.5, -1.0))
	else:
		_box(_interior, Vector3(1.4, 0.18, 0.45), panel, Vector3(0, -0.43, -0.8))
		for x in [-0.38, -0.15, 0.08, 0.31]:
			_box(_interior, Vector3(0.16, 0.05, 0.12), instrument, Vector3(x, -0.325, -0.78))
		if kind == "heli" or kind == "plane":
			for x in [-0.65, 0.65]:
				_box(_interior, Vector3(0.055, 1.1, 0.06), frame, Vector3(x, 0.05, -1.1), 0.0, 0.0, -x * 0.2)
			_box(_interior, Vector3(1.35, 0.05, 0.06), frame, Vector3(0, 0.57, -1.1))
		else:
			_steering_wheel = Node3D.new()
			_steering_wheel.position = Vector3(0, -0.31, -0.57)
			_interior.add_child(_steering_wheel)
			var ring := MeshInstance3D.new()
			var torus := TorusMesh.new()
			torus.inner_radius = 0.13
			torus.outer_radius = 0.17
			ring.mesh = torus
			ring.material_override = frame
			ring.rotation.x = PI * 0.5
			_steering_wheel.add_child(ring)
			_box(_steering_wheel, Vector3(0.25, 0.025, 0.025), frame, Vector3.ZERO)
	_interior.visible = false


func _sync_cameras() -> void:
	if _cam == null:
		return
	var use_3p := _third_person_cam or _cam_cockpit == null
	if _interior:
		_interior.visible = not use_3p
	_set_exterior_layer(1 if use_3p else 2)
	_cam.current = use_3p
	if _cam_cockpit:
		_cam_cockpit.current = not use_3p


func _set_exterior_layer(layer: int) -> void:
	if _visual == null:
		return
	for mesh in _visual.find_children("*", "MeshInstance3D", true, false):
		if _interior and _interior.is_ancestor_of(mesh):
			continue
		(mesh as MeshInstance3D).layers = layer


func on_driver_entered(p: Node) -> void:
	if not alive or is_instance_valid(driver):
		return
	driver = p
	_ai_stuck_time = 0.0
	team = String(p.get("team") if p.get("team") != null else "player")
	_look_yaw = rotation.y
	_look_pitch = 0.04 if kind == "tank" else -0.06
	_mouse_pitch = 0.0
	_mouse_roll = 0.0
	_mouse_yaw = 0.0
	_third_person_cam = true
	if p.is_in_group("player_group"):
		_sync_cameras()


func on_driver_exited() -> void:
	disembark_passengers()
	driver = null
	if _interior:
		_interior.visible = false
	_set_exterior_layer(1)
	_speed = 0.0
	if kind == "plane":
		_plane_throttle = 0.0
	if _muzzle_flash:
		_muzzle_flash.visible = false
	if _cam:
		_cam.current = false
	if _cam_cockpit:
		_cam_cockpit.current = false
	if audio and audio.has_method("set_engine"):
		audio.set_engine(false)


func passenger_capacity() -> int:
	return 0 if kind == "tank" or kind == "plane" else (3 if kind == "heli" or kind == "humvee" or kind == "armored" else 2)


func board_passenger(actor: Node) -> bool:
	if not alive or not is_instance_valid(driver) or not is_instance_valid(actor) or passengers.size() >= passenger_capacity():
		return false
	if String(actor.get("team")) != team or not actor.has_method("board_vehicle"):
		return false
	if not actor.board_vehicle(self, false):
		return false
	passengers.append(actor)
	return true


func disembark_passengers() -> void:
	var exiting := passengers.duplicate()
	for actor in exiting:
		if is_instance_valid(actor) and actor.has_method("leave_vehicle"):
			actor.leave_vehicle()
	passengers.clear()


func _step_ai_ground(delta: float) -> void:
	if not is_instance_valid(driver) or not driver.has_method("leave_vehicle"):
		return
	var dest: Vector3 = driver.target_pos
	var to_dest := dest - global_position
	to_dest.y = 0.0
	if to_dest.length() < 7.0:
		driver.leave_vehicle()
		return
	var target_yaw := atan2(-to_dest.x, -to_dest.z)
	rotation.y = lerp_angle(rotation.y, target_yaw, minf(1.0, delta * 1.4))
	var heading_error := absf(wrapf(target_yaw - rotation.y, -PI, PI))
	_speed = move_toward(_speed, 10.0 if heading_error < 0.8 else 3.0, 7.0 * delta)
	var forward := -global_transform.basis.z
	velocity.x = forward.x * _speed
	velocity.z = forward.z * _speed
	if not is_on_floor():
		velocity.y -= 18.0 * delta
	var old_pos := global_position
	_move_with_building_impacts()
	_align_to_floor(delta)
	if global_position.distance_to(old_pos) < 0.02:
		_ai_stuck_time += delta
	else:
		_ai_stuck_time = 0.0
	if _ai_stuck_time > 4.0 and is_instance_valid(driver):
		driver.leave_vehicle()


func handle_mouse_look(rel: Vector2, sens: float) -> void:
	_cam_idle_t = 0.0
	if kind == "plane":
		_mouse_roll = clampf(_mouse_roll - rel.x * sens * 2.2, -1.6, 1.6)
		_mouse_pitch = clampf(_mouse_pitch - rel.y * sens * 1.8, -1.4, 1.4)
	elif kind == "heli":
		_mouse_yaw = clampf(_mouse_yaw - rel.x * sens * 2.4, -2.5, 2.5)
		_look_pitch = clampf(_look_pitch - rel.y * sens * 0.8, -0.45, 0.35)
	else:
		_look_yaw -= rel.x * sens
		_look_pitch = clampf(_look_pitch - rel.y * sens, -0.22, 0.45)


func handle_gamepad_look(stick: Vector2, delta: float) -> void:
	if stick == Vector2.ZERO:
		return
	_cam_idle_t = 0.0
	if kind == "plane":
		_mouse_roll = clampf(_mouse_roll - stick.x * 8.5 * delta, -1.6, 1.6)
		_mouse_pitch = clampf(_mouse_pitch - stick.y * 7.5 * delta, -1.4, 1.4)
	elif kind == "heli":
		_mouse_yaw = clampf(_mouse_yaw - stick.x * 12.0 * delta, -2.5, 2.5)
		_look_pitch = clampf(_look_pitch - stick.y * 1.4 * delta, -0.45, 0.35)
	else:
		_look_yaw -= stick.x * 2.2 * delta
		_look_pitch = clampf(_look_pitch - stick.y * 1.5 * delta, -0.22, 0.45)


func _gamepad_triggers() -> Vector2:
	var lt := 0.0
	var rt := 0.0
	for pid in Input.get_connected_joypads():
		lt = maxf(lt, clampf(Input.get_joy_axis(pid, JOY_AXIS_TRIGGER_LEFT), 0.0, 1.0))
		rt = maxf(rt, clampf(Input.get_joy_axis(pid, JOY_AXIS_TRIGGER_RIGHT), 0.0, 1.0))
	return Vector2(lt, rt)


func _any_joy_button(btn: int) -> bool:
	for pid in Input.get_connected_joypads():
		if Input.is_joy_button_pressed(pid, btn):
			return true
	return false


func _gamepad_left_stick() -> Vector2:
	var raw := Vector2.ZERO
	for pid in Input.get_connected_joypads():
		var v := Vector2(Input.get_joy_axis(pid, JOY_AXIS_LEFT_X), Input.get_joy_axis(pid, JOY_AXIS_LEFT_Y))
		if v.length_squared() > raw.length_squared():
			raw = v
	return raw if raw.length() > 0.15 else Vector2.ZERO


func toggle_camera_mode() -> void:
	_third_person_cam = not _third_person_cam
	_sync_cameras()


func has_native_weapons() -> bool:
	return kind == "tank" or kind == "heli" or kind == "plane" or kind == "humvee" or kind == "armored"


func _physics_process(delta: float) -> void:
	_phase += delta
	_impact_cooldown = maxf(0.0, _impact_cooldown - delta)
	if _wreck_fx_time > 0.0:
		_wreck_fx_time = maxf(0.0, _wreck_fx_time - delta)
		_wreck_flame.visible = _wreck_fx_time > 0.0
		_wreck_smoke.visible = _wreck_fx_time > 0.0
		_wreck_flame.scale.y = 0.8 + 0.2 * sin(_phase * 9.0)
		_wreck_smoke.position.y = _bounds_for_kind().y + 0.8 + fmod(_phase * 0.5, 1.0)
	_fire_cd = maxf(0.0, _fire_cd - delta)
	_alt_fire_cd = maxf(0.0, _alt_fire_cd - delta)
	_cam_idle_t += delta

	if _muzzle_timer > 0.0:
		_muzzle_timer = maxf(0.0, _muzzle_timer - delta)
		if _muzzle_flash:
			_muzzle_flash.visible = _muzzle_timer > 0.0

	if alive and kind == "police" and _lightbar_red and _lightbar_blue:
		var blink := fmod(_phase * 6.0, 2.0) < 1.0
		_lightbar_red.visible = blink
		_lightbar_blue.visible = not blink

	if driver != null and is_instance_valid(driver):
		if driver.is_in_group("npc"):
			_step_ai_ground(delta)
		else:
			_step_driven(delta)
	elif kind == "heli" or kind == "plane":
		if not is_on_floor():
			velocity.y = move_toward(velocity.y, -4.0, 9.8 * delta)
			_move_with_building_impacts()
	else:
		if not is_on_floor():
			velocity.y -= 18.0 * delta
		velocity.x = move_toward(velocity.x, 0.0, 8.0 * delta)
		velocity.z = move_toward(velocity.z, 0.0, 8.0 * delta)
		_move_with_building_impacts()
		if kind != "boat":
			_align_to_floor(delta)


func _move_with_building_impacts() -> void:
	var incoming := velocity
	move_and_slide()
	if not alive or _impact_cooldown > 0.0 or incoming.length_squared() < 49.0:
		return
	for i in range(get_slide_collision_count()):
		var hit := get_slide_collision(i)
		var shape = hit.get_collider_shape()
		if not is_instance_valid(shape) or (not shape.has_meta("building_record") and not shape.has_meta("prop_record")):
			continue
		var speed := maxf(0.0, -incoming.dot(hit.get_normal()))
		if speed < 7.0:
			continue
		var body = hit.get_collider()
		if not body is StaticBody3D or not is_instance_valid(body.get_parent()):
			continue
		var chunk: Node = body.get_parent()
		# KC city: collider body -> chunk node -> City root. MP props: collider body -> Destructibles root.
		var city: Node = null
		var p := chunk.get_parent()
		while is_instance_valid(p):
			if p.is_in_group("city_destruction"):
				city = p
				break
			p = p.get_parent()
		if not is_instance_valid(city) or not city.can_process():
			continue
		var mass_factor := 4.0 if kind == "tank" else (2.0 if kind == "heli" or kind == "plane" or kind == "armored" else 1.0)
		var dmg := minf(400.0, (speed - 6.0) * mass_factor * 7.0)
		# Props (bunkers/arena walls) live directly under the destruction root.
		if shape.has_meta("prop_record") and city.has_method("damage_prop_shape"):
			city.damage_prop_shape(body, hit.get_collider_shape_index(), dmg, hit.get_position())
		elif shape.has_meta("building_record") and city.has_method("_damage_building"):
			var rec = shape.get_meta("building_record")
			city._damage_building(rec, dmg, hit.get_position())
			if city.has_method("_notify_building_damage"):
				city._notify_building_damage(rec, dmg, hit.get_position())
		_impact_cooldown = 0.6
		_speed = 0.0
		var self_damage := speed * (8.0 if kind != "tank" else 6.0)
		if (kind == "plane" or kind == "heli") and speed >= 18.0:
			self_damage = max_health * 3.0
		take_damage(self_damage, hit.get_position())
		break


## Spins the authored wheels from ground speed and steers the front axle.
## Wheel meshes are authored with the axle along X, so spin is rotation about X.
## Walks the MultiMesh links around the precomputed track loop by ground speed.
func _scroll_tracks(delta: float) -> void:
	if _part_tracks.is_empty():
		return
	for tr in _part_tracks:
		if tr.get("multimesh") == null:
			continue
		var node: Node3D = tr.get("node")
		# The loop's link positions are in the model holder's authored units, so
		# one world metre of travel is 1/scale authored units, and the band
		# advances one link per authored link-pitch travelled.
		var scale := 1.0
		if node != null:
			scale = maxf(node.global_transform.basis.get_scale().x, 0.001)
		var pitch := float(tr.get("pitch", 0.07))
		var links := _speed * delta / maxf(pitch * scale, 0.0001)
		tr["phase"] = float(tr.get("phase", 0.0)) + links
		# The layout lives with the track builder so the build-time pass and the
		# per-frame pass can never drift apart.
		VehicleModel._layout_track_links(tr)


func _animate_wheels(delta: float, steer: float) -> void:
	if not _part_main_rotor and not _part_tail_rotor and _part_wheels.is_empty():
		return
	_wheel_steer = lerpf(_wheel_steer, steer * 0.42, minf(1.0, delta * 8.0))
	for w in _part_wheels:
		var node: Node3D = w["node"]
		if not is_instance_valid(node):
			continue
		var radius := maxf(float(w["radius"]), 0.05)
		# Authored radius is in hull units; the model holder carries the scale.
		var holder_scale := 1.0
		if _model_node != null and _model_node.scale.x > 0.0001:
			holder_scale = _model_node.scale.x
		var world_radius := radius * holder_scale
		_wheel_spin = fposmod(_wheel_spin + (_speed / maxf(world_radius, 0.01)) * delta, TAU)
		node.rotation.x = _wheel_spin
		node.rotation.y = _wheel_steer if bool(w["front"]) else 0.0


func _align_to_floor(delta: float, pitch_bias: float = 0.0) -> void:
	if _visual == null:
		return
	var target_rx := pitch_bias
	var target_rz := 0.0
	if is_on_floor():
		var fn := get_floor_normal()
		if fn.length_squared() > 0.5:
			var local_n := (transform.basis.inverse() * fn).normalized()
			target_rx = clampf(atan2(local_n.z, local_n.y) + pitch_bias, -0.32, 0.32)
			target_rz = clampf(-atan2(local_n.x, local_n.y), -0.32, 0.32)
	_visual.rotation.x = lerpf(_visual.rotation.x, target_rx, 1.0 - exp(-delta * 8.0))
	_visual.rotation.z = lerpf(_visual.rotation.z, target_rz, 1.0 - exp(-delta * 8.0))


func _step_driven(delta: float) -> void:
	if kind == "heli":
		_step_heli(delta)
	elif kind == "plane":
		_step_plane(delta)
	elif kind == "tank":
		_step_tank(delta)
	else:
		_step_ground(delta)

	if audio and audio.has_method("set_engine"):
		audio.set_engine(true, global_position, 0.85 + absf(_speed) / 28.0)

	if has_native_weapons():
		var trigs := _gamepad_triggers()
		var trigs_idle := trigs.x < 0.15 and trigs.y < 0.15
		var pri := Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT) or _any_joy_button(JOY_BUTTON_RIGHT_SHOULDER) or (trigs_idle and Input.is_action_pressed("fire"))
		var sec := Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT) or _any_joy_button(JOY_BUTTON_LEFT_SHOULDER) or (trigs_idle and Input.is_action_pressed("aim"))
		if pri and _fire_cd <= 0.0:
			_fire_vehicle_weapon(false)
		elif (kind == "tank" or kind == "heli" or kind == "plane") and sec and _alt_fire_cd <= 0.0:
			_fire_vehicle_weapon(true)


func _step_plane(delta: float) -> void:
	var trigs := _gamepad_triggers()
	var lstick := _gamepad_left_stick()
	var kb_th := Input.get_action_strength("move_forward") - Input.get_action_strength("move_back")
	if absf(lstick.y) > 0.15 and not (Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_S)):
		kb_th = 0.0
	var th_in := clampf(kb_th + (trigs.y - trigs.x), -1.0, 1.0)
	if absf(th_in) > 0.05:
		_plane_throttle = clampf(_plane_throttle + th_in * 0.45 * delta, 0.0, 1.0)
	elif th_in < -0.5 and _speed <= 1.0:
		_plane_throttle = 0.0

	var ab := Input.is_action_pressed("sprint") and _plane_throttle > 0.5
	var max_spd := 82.0 if ab else 62.0
	var target_spd := _plane_throttle * max_spd
	var accel := 26.0 if target_spd > _speed else 12.0
	_speed = move_toward(_speed, target_spd, accel * delta)

	if _afterburner_l and _afterburner_r:
		var show_ab := _plane_throttle > 0.35 or _speed > 20.0
		_afterburner_l.visible = show_ab
		_afterburner_r.visible = show_ab
		var ab_s := (1.55 if ab else 0.75 + _plane_throttle * 0.5)
		_afterburner_l.scale = Vector3(1.0, ab_s, 1.0)
		_afterburner_r.scale = Vector3(1.0, ab_s, 1.0)

	var roll_in := (Input.get_action_strength("move_left") - Input.get_action_strength("move_right")) * 2.1 + _mouse_roll
	var stick_pitch := lstick.y if (lstick != Vector2.ZERO and not (Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_S))) else 0.0
	var pitch_in := ((1.0 if Input.is_action_pressed("jump") else 0.0) - (1.0 if Input.is_action_pressed("stance_crouch") else 0.0) + stick_pitch) * 1.45 + _mouse_pitch
	var rudder_l := 0.0 if (_any_joy_button(JOY_BUTTON_LEFT_SHOULDER) and not Input.is_key_pressed(KEY_Q)) else Input.get_action_strength("lean_left")
	var rudder_r := 0.0 if (_any_joy_button(JOY_BUTTON_RIGHT_SHOULDER) and not Input.is_key_pressed(KEY_E)) else Input.get_action_strength("lean_right")
	var rudder_in := (rudder_l - rudder_r) * 1.15
	_mouse_roll = lerpf(_mouse_roll, 0.0, 1.0 - exp(-delta * 6.0))
	_mouse_pitch = lerpf(_mouse_pitch, 0.0, 1.0 - exp(-delta * 6.0))

	var airborne := (not is_on_floor()) or global_position.y > 0.85 or _speed >= 18.0
	if airborne:
		var ctrl_scale := clampf(_speed / 28.0, 0.35, 1.2)
		rotation.z = wrapf(rotation.z + roll_in * ctrl_scale * delta, -PI, PI)
		if absf(Input.get_action_strength("move_left") - Input.get_action_strength("move_right")) < 0.05 and absf(_mouse_roll) < 0.05:
			rotation.z = lerpf(rotation.z, 0.0, 1.0 - exp(-delta * 1.6))
		rotation.x = clampf(rotation.x + pitch_in * ctrl_scale * delta, -1.25, 1.25)
		var bank_turn := sin(rotation.z) * 0.92 * clampf(_speed / 45.0, 0.25, 1.0)
		rotation.y = wrapf(rotation.y + (rudder_in + bank_turn) * delta, -PI, PI)
		if _speed < 14.0 and not is_on_floor():
			rotation.x = lerpf(rotation.x, -0.55, 1.0 - exp(-delta * 1.8))
	else:
		# Runway taxiiing / takeoff roll
		rotation.z = lerpf(rotation.z, 0.0, 1.0 - exp(-delta * 8.0))
		rotation.x = clampf(rotation.x + maxf(0.0, pitch_in) * (0.45 if _speed > 12.0 else 0.0) * delta, 0.0, 0.45)
		var steer_ground := Input.get_action_strength("move_left") - Input.get_action_strength("move_right")
		rotation.y = wrapf(rotation.y + (steer_ground * 1.2 + rudder_in) * delta, -PI, PI)

	var fwd := -transform.basis.z
	if airborne and (rotation.x > 0.02 or not is_on_floor()):
		velocity = fwd * _speed
	else:
		velocity.x = fwd.x * _speed
		velocity.z = fwd.z * _speed
		if not is_on_floor():
			velocity.y -= 12.0 * delta
		else:
			velocity.y = 0.0
	_move_with_building_impacts()

	if _cam_pivot:
		_cam_pivot.rotation.y = lerpf(_cam_pivot.rotation.y, 0.0, 1.0 - exp(-delta * 8.0))
		_cam_pivot.rotation.z = -rotation.z * 0.45
		_cam_pivot.rotation.x = lerpf(_cam_pivot.rotation.x, -0.05, 1.0 - exp(-delta * 8.0))


func _step_heli(delta: float) -> void:
	if _rotor_hub:
		_rotor_hub.rotation.y += delta * 28.0
	if _tail_rotor:
		_tail_rotor.rotation.x += delta * 42.0
	# Authored (part-assembled) rotors spin on the same cadence.
	if _part_main_rotor:
		_part_main_rotor.rotation.y += delta * 28.0
	if _part_tail_rotor:
		_part_tail_rotor.rotation.x += delta * 42.0
	var fwd_in := Input.get_action_strength("move_forward") - Input.get_action_strength("move_back")
	var strafe_in := Input.get_action_strength("move_right") - Input.get_action_strength("move_left")
	var trigs := _gamepad_triggers()
	var lift_kb := (1.0 if Input.is_action_pressed("jump") else 0.0) - (1.0 if Input.is_action_pressed("stance_crouch") else 0.0)
	var lift_in := clampf(lift_kb + (trigs.y - trigs.x), -1.0, 1.0)
	_heli_lift = lift_in
	var yaw_l := 0.0 if (_any_joy_button(JOY_BUTTON_LEFT_SHOULDER) and not Input.is_key_pressed(KEY_Q)) else Input.get_action_strength("lean_left")
	var yaw_r := 0.0 if (_any_joy_button(JOY_BUTTON_RIGHT_SHOULDER) and not Input.is_key_pressed(KEY_E)) else Input.get_action_strength("lean_right")
	var yaw_keys := yaw_l - yaw_r

	rotation.y = wrapf(rotation.y + (_mouse_yaw + yaw_keys * 1.55) * delta, -PI, PI)
	_mouse_yaw = lerpf(_mouse_yaw, 0.0, 1.0 - exp(-delta * 10.0))

	var fwd := Vector3(-transform.basis.z.x, 0.0, -transform.basis.z.z).normalized()
	var right := Vector3(transform.basis.x.x, 0.0, transform.basis.x.z).normalized()
	var target_vx := (fwd.x * fwd_in + right.x * strafe_in * 0.72) * 34.0
	var target_vz := (fwd.z * fwd_in + right.z * strafe_in * 0.72) * 34.0
	velocity.x = lerpf(velocity.x, target_vx, 1.0 - exp(-delta * 4.2))
	velocity.z = lerpf(velocity.z, target_vz, 1.0 - exp(-delta * 4.2))
	velocity.y = lerpf(velocity.y, lift_in * 15.0, 1.0 - exp(-delta * 5.0))
	_speed = Vector2(velocity.x, velocity.z).length()
	_move_with_building_impacts()

	if _visual:
		_visual.rotation.x = lerpf(_visual.rotation.x, -fwd_in * 0.24, 1.0 - exp(-delta * 6.0))
		_visual.rotation.z = lerpf(_visual.rotation.z, -strafe_in * 0.26, 1.0 - exp(-delta * 6.0))
	if _cam_pivot:
		_cam_pivot.rotation.y = 0.0
		_cam_pivot.rotation.x = lerpf(_cam_pivot.rotation.x, _look_pitch, 1.0 - exp(-delta * 10.0))


func _step_tank(delta: float) -> void:
	var trigs := _gamepad_triggers()
	var trigs_active := trigs.x > 0.10 or trigs.y > 0.10
	var kb_th := 0.0 if (trigs_active and not (Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_S))) else (Input.get_action_strength("move_forward") - Input.get_action_strength("move_back"))
	var throttle := clampf(kb_th + (trigs.y - trigs.x), -1.0, 1.0)
	var steer := Input.get_action_strength("move_left") - Input.get_action_strength("move_right")
	var max_spd := 15.5 * (0.40 if tracks_damaged else 1.0)
	if absf(throttle) > 0.05:
		_speed = clampf(_speed + throttle * 20.0 * delta, -max_spd * 0.55, max_spd)
	else:
		_speed = move_toward(_speed, 0.0, 18.0 * delta)

	# Neutral steer at any speed
	rotation.y = wrapf(rotation.y + steer * 1.65 * delta, -PI, PI)
	var fwd := -transform.basis.z
	velocity.x = fwd.x * _speed
	velocity.z = fwd.z * _speed
	if not is_on_floor():
		velocity.y -= 18.0 * delta
	_move_with_building_impacts()

	_align_to_floor(delta, clampf(-throttle * 0.035, -0.05, 0.05))

	# Procedural tracks scroll their links instead of spinning a mesh. This used
	# to live only in _step_heli, so a tank's tracks never moved at all.
	_scroll_tracks(delta)

	if _turret:
		var target_y := wrapf(_look_yaw - rotation.y, -PI, PI)
		var dy := wrapf(target_y - _turret.rotation.y, -PI, PI)
		var step := 1.85 * delta
		_turret.rotation.y = wrapf(_turret.rotation.y + clampf(dy, -step, step), -PI, PI)
	if _barrel_pivot:
		_barrel_pivot.rotation.x = move_toward(_barrel_pivot.rotation.x, clampf(_look_pitch, -0.15, 0.42), 1.4 * delta)
	if _cam_pivot:
		_cam_pivot.rotation.y = wrapf(_look_yaw - rotation.y, -PI, PI)
		_cam_pivot.rotation.x = clampf(_look_pitch, -0.22, 0.45)


func _step_ground(delta: float) -> void:
	var trigs := _gamepad_triggers()
	var trigs_active := trigs.x > 0.10 or trigs.y > 0.10
	var kb_th := 0.0 if (trigs_active and not (Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_S))) else (Input.get_action_strength("move_forward") - Input.get_action_strength("move_back"))
	var throttle := clampf(kb_th + (trigs.y - trigs.x), -1.0, 1.0)
	var steer := Input.get_action_strength("move_left") - Input.get_action_strength("move_right")
	if _steering_wheel:
		_steering_wheel.rotation.z = lerpf(_steering_wheel.rotation.z, steer * 1.1, minf(1.0, delta * 8.0))
	_animate_wheels(delta, steer)
	var braking := Input.is_action_pressed("jump")
	var max_spd := 28.0 * (0.40 if tracks_damaged else 1.0)
	if braking:
		_speed = move_toward(_speed, 0.0, 42.0 * delta)
	elif absf(throttle) > 0.05:
		_speed = clampf(_speed + throttle * 30.0 * delta, -max_spd * 0.48, max_spd)
	else:
		_speed = move_toward(_speed, 0.0, 14.0 * delta)

	if absf(_speed) > 0.35:
		var dir_sign := 1.0 if _speed >= 0.0 else -1.0
		var turn_mult := 1.35 if braking else 1.0
		rotation.y = wrapf(rotation.y + steer * 2.0 * turn_mult * dir_sign * delta, -PI, PI)

	var fwd := -transform.basis.z
	velocity.x = fwd.x * _speed
	velocity.z = fwd.z * _speed
	if kind == "boat":
		global_position.y = maxf(-0.15, global_position.y)
		velocity.y = 0.0
	elif not is_on_floor():
		velocity.y -= 18.0 * delta
	_move_with_building_impacts()
	if kind != "boat":
		_align_to_floor(delta)

	# Auto-center camera yaw behind hull when driving forward without recent mouse input
	if absf(_speed) > 2.5 and _cam_idle_t > 0.65:
		var diff := wrapf(rotation.y - _look_yaw, -PI, PI)
		_look_yaw = wrapf(_look_yaw + clampf(diff, -2.2 * delta, 2.2 * delta), -PI, PI)

	if _turret:
		var target_y := wrapf(_look_yaw - rotation.y, -PI, PI)
		var dy := wrapf(target_y - _turret.rotation.y, -PI, PI)
		_turret.rotation.y = wrapf(_turret.rotation.y + clampf(dy, -4.5 * delta, 4.5 * delta), -PI, PI)
	if _barrel_pivot:
		_barrel_pivot.rotation.x = move_toward(_barrel_pivot.rotation.x, clampf(_look_pitch, -0.25, 0.45), 3.0 * delta)
	if _cam_pivot:
		_cam_pivot.rotation.y = wrapf(_look_yaw - rotation.y, -PI, PI)
		_cam_pivot.rotation.x = clampf(_look_pitch, -0.22, 0.35)


func _fire_vehicle_weapon(alt: bool = false) -> void:
	if projectiles == null:
		return
	var active_cam := _cam if (_third_person_cam or _cam_cockpit == null) else _cam_cockpit
	var origin := _muzzle_node.global_position if _muzzle_node else (global_position + Vector3(0, 2.0, 0) + (-global_transform.basis.z) * 3.0)
	var dir := -active_cam.global_transform.basis.z if active_cam else -global_transform.basis.z
	if kind == "tank" and _barrel_pivot:
		dir = -_barrel_pivot.global_transform.basis.z

	if _muzzle_flash:
		_muzzle_timer = 0.065
		_muzzle_flash.visible = true

	if kind == "tank" and not alt:
		_fire_cd = 1.6
		var spec := {"damage": 280.0, "velocity": 95.0, "blast_radius": 7.5}
		projectiles.spawn_rocket(origin, dir, spec, driver, team)
		if audio and audio.has_method("shoot"):
			audio.shoot("sniper", origin, false)
	elif (kind == "plane" or kind == "heli") and alt:
		_alt_fire_cd = 0.55
		var spec := {"damage": 160.0, "velocity": 110.0, "blast_radius": 5.5}
		projectiles.spawn_rocket(origin, dir, spec, driver, team)
		if audio and audio.has_method("shoot"):
			audio.shoot("rpg", origin, false)
	else:
		if alt:
			_alt_fire_cd = 0.09
		else:
			_fire_cd = 0.075 if kind == "plane" else 0.11
		var spec := WeaponsData.get_weapon(true, 1)
		var vspec := spec.duplicate()
		vspec["damage"] = 36.0
		vspec["building_damage"] = 18.0
		vspec["damage_tiers"] = [[1e9, 36.0]]
		projectiles.spawn_bullet({
			"origin": origin, "dir": dir, "weapon": vspec,
			"shooter": driver, "team": team, "tracer_color": 0xffd08a,
			"exclude": [get_rid()],
		})
		if audio and audio.has_method("shoot"):
			audio.shoot("rifle", origin, false)


func take_damage(amount: float, point: Vector3 = Vector3.ZERO, _zone: String = "torso", source = null) -> bool:
	if not alive:
		return false
	var mult := 1.0
	if (kind == "tank" or kind == "armored") and point != Vector3.ZERO:
		var to_hit := Vector3(point.x - global_position.x, 0.0, point.z - global_position.z)
		if to_hit.length_squared() > 0.01:
			var fwd := -global_transform.basis.z
			fwd.y = 0.0
			var dot := to_hit.normalized().dot(fwd.normalized())
			if dot > 0.45:
				mult = 0.55
			elif dot < -0.45:
				mult = 1.65
		if point.y < global_position.y + 0.85:
			track_hp = maxf(0.0, track_hp - amount * 0.8)
			if track_hp <= 0.0:
				tracks_damaged = true
	if amount > 0.0 and is_instance_valid(driver) and driver.has_signal("damaged_from"):
		driver.damaged_from.emit((global_position if point == Vector3.ZERO else point) if source == null else source)
	health -= amount * mult
	if health <= 0.0:
		health = 0.0
		alive = false
		if is_instance_valid(driver):
			if driver.has_method("exit_vehicle"):
				driver.exit_vehicle()
			elif driver.has_method("leave_vehicle"):
				driver.leave_vehicle()
		disembark_passengers()
		if projectiles and projectiles.has_method("spawn_explosion"):
			projectiles.spawn_explosion(global_position + Vector3(0, 1.0, 0), 1.8)
		_fracture_wreck_parts()
		_spawn_wreck_effects()
		if audio and audio.has_method("crash"):
			audio.crash(global_position)
		_speed = 0.0
		velocity = Vector3.ZERO
		if _afterburner_l:
			_afterburner_l.visible = false
		if _afterburner_r:
			_afterburner_r.visible = false
		destroyed.emit(self)
		return true
	return false


func _fracture_wreck_parts() -> void:
	if not is_instance_valid(_visual):
		return
	# The old model stays allocated but invisible; all wrecks share one material.
	for child in _visual.get_children():
		if child is Node3D:
			child.visible = false
	var wreck := Node3D.new()
	wreck.name = "Wreck"
	_visual.add_child(wreck)
	match kind:
		"tank":
			_box(wreck, Vector3(3.0, 1.0, 5.7), WRECK_MATERIAL, Vector3(0, 0.65, 0), 0.0, 0.0, 0.07)
			_box(wreck, Vector3(2.2, 0.75, 2.4), WRECK_MATERIAL, Vector3(0.65, 1.45, 0.45), 0.15, 0.35, 0.22)
			_box(wreck, Vector3(0.25, 0.25, 3.2), WRECK_MATERIAL, Vector3(1.0, 1.45, -1.6), 0.2, 0.35)
		"heli":
			_box(wreck, Vector3(2.1, 1.8, 3.6), WRECK_MATERIAL, Vector3(0, 1.0, 0), 0.0, 0.0, 0.65)
			_box(wreck, Vector3(0.55, 0.55, 2.5), WRECK_MATERIAL, Vector3(0.8, 0.45, 2.4), 0.15, 0.2, 0.35)
			_box(wreck, Vector3(2.2, 0.18, 0.18), WRECK_MATERIAL, Vector3(0.8, 2.0, 0), 0.0, 0.0, 0.5)
		"plane":
			_box(wreck, Vector3(1.4, 1.1, 5.0), WRECK_MATERIAL, Vector3(0, 0.65, 0), 0.12, 0.0, 0.2)
			_box(wreck, Vector3(3.5, 0.25, 1.7), WRECK_MATERIAL, Vector3(-0.4, 0.55, 0), 0.0, 0.2, 0.18)
			_box(wreck, Vector3(0.2, 1.0, 1.0), WRECK_MATERIAL, Vector3(0, 1.3, 1.8), 0.2)
		_:
			_box(wreck, Vector3(1.9, 0.8, 3.8), WRECK_MATERIAL, Vector3(0, 0.5, 0), 0.08, 0.0, 0.15)
			_box(wreck, Vector3(1.7, 0.85, 1.8), WRECK_MATERIAL, Vector3(0, 1.15, 0.2), 0.12, 0.1, 0.18)
			_box(wreck, Vector3(0.12, 0.7, 1.4), WRECK_MATERIAL, Vector3(1.4, 0.25, 0.3), 0.0, 0.3, 0.8)
	if projectiles and projectiles.has_method("spawn_fracture"):
		projectiles.spawn_fracture(global_position + Vector3.UP, Vector3(0.7, 0.35, 0.8), 3)


func _spawn_wreck_effects() -> void:
	# Two animated low-poly meshes, no lights or unbounded particle emitters.
	_wreck_fx_time = 12.0
	_wreck_flame = _box(self, Vector3(0.35, 0.8, 0.35), _mat(0xe65a19, 1.0, 0.0, 1.0, 0xc84410), Vector3(0, _bounds_for_kind().y, 0))
	_wreck_flame.name = "WreckFlame"
	_wreck_smoke = _box(self, Vector3(0.65, 0.7, 0.65), _mat(0x45413c, 1.0, 0.0), Vector3(0, _bounds_for_kind().y + 0.8, 0))
	_wreck_smoke.name = "WreckSmoke"


func repair(amount: float) -> bool:
	if not alive:
		return false
	if health >= max_health and track_hp >= track_max_hp:
		return false
	health = minf(max_health, health + amount)
	track_hp = minf(track_max_hp, track_hp + amount)
	tracks_damaged = track_hp <= 0.0
	return true
