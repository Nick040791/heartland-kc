extends Node
## Keyframed cutscene camera with animated letterbox bars.
##
## Port of playCinematicShot / stopCinematic / updateCinematic (js/game.js:14245-14330).

var player: Node = null
var camera: Camera3D = null
var active := false

var _layer: CanvasLayer = null
var _top_bar: ColorRect = null
var _bot_bar: ColorRect = null
var _bar := 0.0
var _target := 0.0
var _shot: Dictionary = {}
var _time := 0.0
var _duration := 3.0
var _on_done: Callable = Callable()


func _ready() -> void:
	camera = Camera3D.new()
	camera.name = "CinematicCam"
	camera.fov = 62.0
	add_child(camera)

	_layer = CanvasLayer.new()
	_layer.layer = 15
	add_child(_layer)

	_top_bar = ColorRect.new()
	_top_bar.color = Color(0.02, 0.02, 0.03, 1.0)
	_top_bar.set_anchors_preset(Control.PRESET_TOP_WIDE)
	_top_bar.size.y = 0.0
	_top_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_layer.add_child(_top_bar)

	_bot_bar = ColorRect.new()
	_bot_bar.color = Color(0.02, 0.02, 0.03, 1.0)
	_bot_bar.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	_bot_bar.size.y = 0.0
	_bot_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_layer.add_child(_bot_bar)


func play_shot(shot: Dictionary) -> void:
	active = true
	_shot = shot
	_time = 0.0
	_duration = maxf(0.2, float(shot.get("duration", 3.0)))
	_target = 1.0
	_on_done = shot.get("on_done", Callable())
	if player:
		player.set("cinematic_active", true)
	if camera and DisplayServer.get_name() != "headless":
		camera.current = true
	elif camera:
		camera.current = true


func stop() -> void:
	active = false
	_shot = {}
	_target = 0.0
	_on_done = Callable()
	if player:
		player.set("cinematic_active", false)
		var pcam := player.get_node_or_null("Head/Camera3D") as Camera3D
		if pcam:
			pcam.current = true


func _unhandled_input(event: InputEvent) -> void:
	if active and (event.is_action_pressed("jump") or event.is_action_pressed("pause")):
		stop()


func _process(delta: float) -> void:
	_bar = lerpf(_bar, _target, 1.0 - exp(-delta * 8.0))
	var vp_h := get_viewport().get_visible_rect().size.y if get_viewport() else 720.0
	var bar_h := vp_h * 0.12 * _bar
	if _top_bar:
		_top_bar.size.y = bar_h
	if _bot_bar:
		_bot_bar.position.y = vp_h - bar_h
		_bot_bar.size.y = bar_h

	if not active or _shot.is_empty():
		return

	_time += delta
	var t := clampf(_time / _duration, 0.0, 1.0)
	var e := t * t * (3.0 - 2.0 * t)
	var from_p: Vector3 = _shot["from"]
	var to_p: Vector3 = _shot["to"]
	var from_look: Vector3 = _shot["from_look"]
	var to_look: Vector3 = _shot["to_look"]
	var pos := from_p.lerp(to_p, e)
	var look := from_look.lerp(to_look, e)
	if pos.distance_to(look) > 0.05:
		camera.look_at_from_position(pos, look, Vector3.UP)

	if t >= 1.0:
		var done := _on_done
		_on_done = Callable()
		active = false
		_shot = {}
		if done.is_valid():
			done.call()
		else:
			stop()
