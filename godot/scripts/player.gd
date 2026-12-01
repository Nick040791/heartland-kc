extends CharacterBody3D
## First/third-person player controller.
##
## Ported from the browser build's movement + weapon state (js/game.js).
## Keeps the same feel: sprint, crouch, prone, vault, cover lean and a
## holstered-by-default weapon.

signal weapon_changed(name: String)
signal armed_changed(armed: bool)

const WALK_SPEED := 5.2
const SPRINT_SPEED := 9.0
const CROUCH_SPEED := 2.6
const PRONE_SPEED := 1.2
const JUMP_VELOCITY := 5.2
const MOUSE_SENSITIVITY := 0.0022

## Mirrors the web build's arsenal (js/game.js WEAPONS). Slots 0..4 are the
## legacy loadout; the launcher is appended for the campaign finale.
const WEAPONS := [
	{"name": "9MM PISTOL", "mag": 12, "damage": 42.0, "rate": 0.17, "reload": 1.25, "sound": "pistol"},
	{"name": "VECTOR CARBINE", "mag": 24, "damage": 55.0, "rate": 0.095, "reload": 1.6, "sound": "rifle"},
	{"name": "PUMP SHOTGUN", "mag": 8, "damage": 240.0, "rate": 0.82, "reload": 2.2, "sound": "shotgun"},
	{"name": "SNIPER RIFLE", "mag": 5, "damage": 118.0, "rate": 0.85, "reload": 2.6, "sound": "sniper"},
	{"name": "MICRO-UZI SMG", "mag": 32, "damage": 34.0, "rate": 0.068, "reload": 1.45, "sound": "rifle"},
	{"name": "RPG-7 LAUNCHER", "mag": 1, "damage": 340.0, "rate": 1.35, "reload": 2.4, "sound": "rocket"},
]

@export var third_person := false
@export var camera_distance := 2.4

var world: Node3D                      # the KCWorld instance, for terrain height
var health := 100.0
var armor := 50.0
var weapon_index := 0
var ammo: Array = []
var fire_cooldown := 0.0
var reload_timer := 0.0
var reloading := false

## Weapons start stowed: pressing the lower-weapon bind draws or holsters.
var armed := false
var crouching := false
var prone := false
var sprinting := false

var _yaw := 0.0
var _pitch := 0.0
var _gravity := 9.8

@onready var head: Node3D = $Head
@onready var camera: Camera3D = $Head/Camera3D


func _ready() -> void:
	ammo = []
	for w in WEAPONS:
		ammo.append(int(w["mag"]))
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	_set_armed(false, true)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var zoom := 1.0
		_yaw -= event.relative.x * MOUSE_SENSITIVITY * zoom
		_pitch = clampf(_pitch - event.relative.y * MOUSE_SENSITIVITY * zoom, -1.5, 1.5)
		head.rotation.x = _pitch
		rotation.y = _yaw

	if event.is_action_pressed("lower_weapon"):
		_set_armed(not armed)
	elif event.is_action_pressed("reload"):
		_start_reload()
	elif event.is_action_pressed("camera_toggle"):
		third_person = not third_person
	elif event.is_action_pressed("weapon_next"):
		_cycle_weapon(1)
	elif event.is_action_pressed("weapon_prev"):
		_cycle_weapon(-1)
	elif event.is_action_pressed("stance_crouch"):
		crouching = not crouching
		prone = false
	elif event.is_action_pressed("stance_prone"):
		prone = not prone
		crouching = false


func _process(delta: float) -> void:
	fire_cooldown = maxf(0.0, fire_cooldown - delta)
	if reloading:
		reload_timer -= delta
		if reload_timer <= 0.0:
			reloading = false
			ammo[weapon_index] = _magazine_capacity()
	if Input.is_action_pressed("fire") and armed and not reloading and fire_cooldown <= 0.0:
		_fire()


func _physics_process(delta: float) -> void:
	sprinting = Input.is_action_pressed("sprint") and not crouching and not prone and armed
	var speed := WALK_SPEED
	if prone:
		speed = PRONE_SPEED
	elif crouching:
		speed = CROUCH_SPEED
	elif sprinting:
		speed = SPRINT_SPEED

	var input_dir := Vector2(
		Input.get_action_strength("move_right") - Input.get_action_strength("move_left"),
		Input.get_action_strength("move_back") - Input.get_action_strength("move_forward")
	)
	var direction := (transform.basis * Vector3(input_dir.x, 0.0, input_dir.y)).normalized()
	if direction.length() > 0.01:
		velocity.x = direction.x * speed
		velocity.z = direction.z * speed
	else:
		velocity.x = move_toward(velocity.x, 0.0, speed * 8.0 * delta)
		velocity.z = move_toward(velocity.z, 0.0, speed * 8.0 * delta)

	if not is_on_floor():
		velocity.y -= _gravity * delta
	elif Input.is_action_just_pressed("jump") and not prone:
		velocity.y = JUMP_VELOCITY

	move_and_slide()


# ---------------------------------------------------------------- weapons ----
func _set_armed(next: bool, silent := false) -> void:
	armed = next
	if not armed:
		reloading = false
	if not silent:
		armed_changed.emit(armed)


func _magazine_capacity() -> int:
	return int(WEAPONS[weapon_index]["mag"])


func _cycle_weapon(dir: int) -> void:
	weapon_index = wrapi(weapon_index + dir, 0, WEAPONS.size())
	reloading = false
	weapon_changed.emit(String(WEAPONS[weapon_index]["name"]))


func _start_reload() -> void:
	if reloading or not armed:
		return
	if ammo[weapon_index] >= _magazine_capacity():
		return
	reloading = true
	reload_timer = float(WEAPONS[weapon_index]["reload"])


func _fire() -> void:
	if ammo[weapon_index] <= 0:
		_start_reload()
		return
	ammo[weapon_index] -= 1
	fire_cooldown = float(WEAPONS[weapon_index]["rate"])
	var space := get_world_3d().direct_space_state
	var from := camera.global_position
	var to := from + -camera.global_transform.basis.z * 200.0
	var query := PhysicsRayQueryParameters3D.create(from, to)
	query.exclude = [get_rid()]
	var hit := space.intersect_ray(query)
	if hit and hit.get("collider"):
		var target = hit["collider"]
		if target.has_method("take_damage"):
			target.take_damage(float(WEAPONS[weapon_index]["damage"]), hit["position"], "torso")


func take_damage(amount: float, _point := Vector3.ZERO, _zone := "torso") -> void:
	if armor > 0.0:
		var absorbed := minf(armor, amount * 0.75)
		armor -= absorbed
		amount -= absorbed
	health -= amount
	if health <= 0.0:
		die()


func die() -> void:
	var campaign = get_tree().get_first_node_in_group("campaign")
	if campaign and campaign.has_method("on_player_died"):
		campaign.on_player_died()
