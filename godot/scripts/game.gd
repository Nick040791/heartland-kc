extends Node3D
## Entry point for the Godot port.
##
## Builds the real Downtown KC map, spawns the player on solid ground, wires
## the campaign to the HUD/audio and starts Act I. Mirrors the browser build's
## `boot()` + `init()` in js/game.js.

var world: Node3D
var player: CharacterBody3D
var campaign: Node
var hud: CanvasLayer
var audio: Node


func _ready() -> void:
	world = $KCWorld
	player = $Player
	campaign = $Campaign
	hud = $HUD
	audio = $AudioManager

	world.build()
	player.world = world
	campaign.world = world
	campaign.player = player

	# Camera / HUD / campaign wiring.
	campaign.objective_changed.connect(hud.show_objective)
	campaign.subtitle.connect(hud.show_subtitle)
	campaign.banner.connect(_on_banner)
	player.armed_changed.connect(_on_armed_changed)
	player.weapon_changed.connect(_on_weapon_changed)

	_place_player()
	_sync_ammo_hud()

	# Start the story, then settle the body onto whatever ground the scene moved
	# it to. Placement must come last: the campaign repositions the player.
	campaign.start_act1()
	await get_tree().physics_frame
	_snap_player_to_ground()
	await get_tree().physics_frame
	await get_tree().physics_frame
	_snap_player_to_ground()


## Put the character body on the terrain surface at its current X/Z.
func _snap_player_to_ground() -> void:
	if world == null or player == null:
		return
	var p: Vector3 = player.global_position
	p.y = world.get_terrain_height(p.x, p.z) + 1.2
	player.global_position = p
	player.velocity = Vector3.ZERO


func _place_player() -> void:
	var spawn := Vector3(0, 0, -400)            # Power & Light core
	if world.landmarks.has("Power & Light"):
		var a: Dictionary = world.landmarks["Power & Light"]
		spawn = Vector3(float(a["x"]) + 8.0, 0.0, float(a["z"]) + 22.0)
	# The character body is centred on its capsule, so stand it fully clear.
	spawn.y = world.get_terrain_height(spawn.x, spawn.z) + 2.0
	player.global_position = spawn


func _process(_delta: float) -> void:
	if world == null or player == null:
		return
	world.update_streaming(player.global_position.x, player.global_position.z)
	hud.update_vitals(player.health, player.armor)
	_sync_ammo_hud()


func _sync_ammo_hud() -> void:
	var w: Dictionary = player.WEAPONS[player.weapon_index]
	hud.update_ammo(String(w["name"]), int(player.ammo[player.weapon_index]), int(w["mag"]), player.armed)


func _on_banner(title: String, sub: String) -> void:
	if hud.has_method("show_subtitle"):
		hud.show_subtitle("", "%s — %s" % [title, sub], 3.0)


func _on_armed_changed(armed: bool) -> void:
	_sync_ammo_hud()
	if audio:
		audio.reload("rifle", 0) if armed else null


func _on_weapon_changed(_name: String) -> void:
	_sync_ammo_hud()
