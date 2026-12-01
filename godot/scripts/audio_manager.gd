extends Node
## Audio manager.
##
## Port of js/audio.js. Uses the CC0 / CC-BY weapon and SFX samples under
## res://assets/audio/. Missing files degrade silently so headless runs never fail.

const SAMPLE_DIR := "res://assets/audio"

const MANIFEST := {
	"pistol_near": "weapons/pistol/m1911-near.ogg",
	"pistol_mid": "weapons/pistol/m1911-mid.ogg",
	"rifle_near": "weapons/carbine/ar15-near.ogg",
	"rifle_mid": "weapons/carbine/ar15-mid.ogg",
	"shotgun_near": "weapons/shotgun/nova-near.ogg",
	"shotgun_mid": "weapons/shotgun/nova-mid.ogg",
	"sniper_near": "weapons/sniper/mosin-near.ogg",
	"sniper_mid": "weapons/sniper/mosin-mid.ogg",
	"rocket_near": "sfx/explode.wav",
	"reload_pistol": "weapons/pistol/quick-reload.ogg",
	"reload_rifle": "weapons/carbine/quick-reload.ogg",
	"reload_full": "sfx/gunreload1.wav",
	"explode": "sfx/explode.wav",
	"explode_mini": "sfx/explodemini.wav",
	"crash": "sfx/qubodup-crash.ogg",
	"footstep_0": "sfx/footstep_01.ogg",
	"footstep_1": "sfx/footstep_07.ogg",
	"footstep_2": "sfx/footstep_13.ogg",
	"footstep_3": "sfx/footstep_20.ogg",
	"metal_hit": "sfx/bfh1_metal_hit_02.ogg",
	"glass_hit": "sfx/bfh1_glass_breaking_02.ogg",
	"shotgun_cock": "sfx/shotguncock.wav",
	"rain": "sfx/loop_rain.ogg",
	"engine": "sfx/engine_loop_0.wav",
}

var samples: Dictionary = {}
var muted := false

var _pool: Array = []
var _rain_player: AudioStreamPlayer
var _engine_player: AudioStreamPlayer3D


func _ready() -> void:
	for key in MANIFEST.keys():
		var path := "%s/%s" % [SAMPLE_DIR, MANIFEST[key]]
		if FileAccess.file_exists(path):
			var stream = load(path)
			if stream:
				samples[key] = stream
	for _i in range(16):
		var p := AudioStreamPlayer3D.new()
		p.bus = "Master"
		p.max_distance = 160.0
		add_child(p)
		_pool.append(p)

	_rain_player = AudioStreamPlayer.new()
	_rain_player.bus = "Master"
	_rain_player.volume_db = -14.0
	add_child(_rain_player)

	_engine_player = AudioStreamPlayer3D.new()
	_engine_player.bus = "Master"
	_engine_player.volume_db = -10.0
	add_child(_engine_player)


func shoot(kind: String, at: Vector3 = Vector3.ZERO, suppressed: bool = false) -> void:
	if muted:
		return
	if suppressed:
		_play("%s_mid" % kind, at, -16.0, randf_range(0.96, 1.04))
		return
	var key := "%s_near" % kind
	if not samples.has(key):
		key = "%s_mid" % kind
	if not samples.has(key):
		return
	_play(key, at, -4.0, randf_range(0.94, 1.06))


func reload(kind: String = "rifle", stage: int = 0) -> void:
	if muted or stage != 0:
		return
	var key := "reload_%s" % kind
	if not samples.has(key):
		key = "reload_full"
	if samples.has(key):
		_play(key, Vector3.ZERO, -8.0, 1.0)


func explosion(at: Vector3 = Vector3.ZERO, small: bool = false) -> void:
	if muted:
		return
	_play("explode_mini" if small else "explode", at, 0.0, randf_range(0.92, 1.08))


func footstep(at: Vector3 = Vector3.ZERO) -> void:
	if muted:
		return
	var key := "footstep_%d" % (randi() % 4)
	_play(key, at, -16.0, randf_range(0.92, 1.08))


func melee(hit: bool = false) -> void:
	if muted:
		return
	if hit:
		_play("metal_hit", Vector3.ZERO, -8.0, 0.85)


func impact(at: Vector3, glass: bool = false) -> void:
	if muted:
		return
	_play("glass_hit" if glass else "metal_hit", at, -10.0, randf_range(0.9, 1.15))


func crash(at: Vector3) -> void:
	if muted:
		return
	_play("crash", at, -4.0, randf_range(0.9, 1.1))


func set_rain(active: bool) -> void:
	if not _rain_player:
		return
	if active and not muted and samples.has("rain"):
		if _rain_player.stream != samples["rain"]:
			_rain_player.stream = samples["rain"]
		if not _rain_player.playing:
			_rain_player.play()
	else:
		_rain_player.stop()


func set_engine(active: bool, at: Vector3 = Vector3.ZERO, pitch: float = 1.0) -> void:
	if not _engine_player:
		return
	if active and not muted and samples.has("engine"):
		if _engine_player.stream != samples["engine"]:
			_engine_player.stream = samples["engine"]
		_engine_player.global_position = at
		_engine_player.pitch_scale = clampf(pitch, 0.6, 2.2)
		if not _engine_player.playing:
			_engine_player.play()
	else:
		_engine_player.stop()


func _play(key: String, at: Vector3, volume_db: float, pitch: float) -> void:
	if not samples.has(key):
		return
	for p in _pool:
		var ap := p as AudioStreamPlayer3D
		if not ap.playing:
			ap.stream = samples[key]
			ap.global_position = at
			ap.volume_db = volume_db
			ap.pitch_scale = pitch
			ap.play()
			return


func set_muted(value: bool) -> void:
	muted = value
	AudioServer.set_bus_mute(AudioServer.get_bus_index("Master"), value)
	if muted:
		set_rain(false)
		set_engine(false)
