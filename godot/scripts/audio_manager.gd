extends Node
## Audio manager.
##
## Port of the browser build's js/audio.js. Godot has no WebAudio graph, so the
## procedural synthesis is replaced with streamed samples from the same CC0 /
## CC-BY asset set (see sounds/LICENSES.md). Each weapon kind maps to the near /
## mid takes the web build used, and the player randomises between them.
##
## Drop the ported .ogg files under res://assets/audio/<kind>/ and they are
## picked up automatically; missing files degrade to silence rather than errors.

const SAMPLE_DIR := "res://assets/audio"

## Mirrors the browser build's manifest (js/audio.js _preloadSamples).
const MANIFEST := {
	"pistol_near": "weapons/pistol/m1911-near.ogg",
	"pistol_mid": "weapons/pistol/m1911-mid.ogg",
	"rifle_near": "weapons/carbine/ar15-near.ogg",
	"rifle_mid": "weapons/carbine/ar15-mid.ogg",
	"shotgun_near": "weapons/shotgun/nova-near.ogg",
	"shotgun_mid": "weapons/shotgun/nova-mid.ogg",
	"sniper_near": "weapons/sniper/mosin-near.ogg",
	"sniper_mid": "weapons/sniper/mosin-mid.ogg",
	"reload_pistol": "weapons/pistol/quick-reload.ogg",
	"reload_rifle": "weapons/carbine/quick-reload.ogg",
}

var samples: Dictionary = {}
var muted := false

@onready var _pool: Array = []


func _ready() -> void:
	for key in MANIFEST.keys():
		var path := "%s/%s" % [SAMPLE_DIR, MANIFEST[key]]
		if ResourceLoader.exists(path):
			var stream = load(path)
			if stream:
				samples[key] = stream
	# A small pool of players keeps overlapping gunfire from cutting itself off.
	for i in range(8):
		var p := AudioStreamPlayer3D.new()
		p.bus = "Master"
		add_child(p)
		_pool.append(p)


## Play a gunshot for a weapon kind ("pistol", "rifle", "shotgun", "sniper").
func shoot(kind: String, at: Vector3 = Vector3.ZERO, suppressed := false) -> void:
	if muted:
		return
	if suppressed:
		# A suppressor drops the crack: play the mid take quietly instead.
		_play("%s_mid" % kind, at, -16.0, randf_range(0.96, 1.04))
		return
	var key := "%s_near" % kind
	if not samples.has(key):
		key = "%s_mid" % kind
	if not samples.has(key):
		return
	_play(key, at, -4.0, randf_range(0.94, 1.06))


## Reload stage 0 = mag out, 1 = mag in, 2 = bolt.
func reload(kind: String = "rifle", stage: int = 0) -> void:
	if muted:
		return
	var key := "reload_%s" % kind
	if not samples.has(key):
		return
	if stage == 0:
		_play(key, Vector3.ZERO, -8.0, 1.0)


func _play(key: String, at: Vector3, volume_db: float, pitch: float) -> void:
	if not samples.has(key):
		return
	for p in _pool:
		if not p.playing:
			p.stream = samples[key]
			p.global_position = at
			p.volume_db = volume_db
			p.pitch_scale = pitch
			p.play()
			return


func set_muted(value: bool) -> void:
	muted = value
	AudioServer.set_bus_mute(AudioServer.get_bus_index("Master"), value)
