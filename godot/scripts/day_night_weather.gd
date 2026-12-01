extends Node
## Day/Night cycle, weather (Clear/Overcast/Rain/Fog), and NVG/Thermal vision.
##
## Port of updateDayNightCycle, updateWeather, toggleVisionMode (js/game.js:1621-2130).

const TIME_PRESETS := [
	{"name": "DAWN", "minutes": 6 * 60},
	{"name": "MORNING", "minutes": 8 * 60 + 30},
	{"name": "NOON", "minutes": 12 * 60 + 30},
	{"name": "GOLDEN", "minutes": 17 * 60 + 30},
	{"name": "DUSK", "minutes": 19 * 60 + 30},
	{"name": "NIGHT", "minutes": 23 * 60},
]

const WEATHERS := ["CLEAR", "OVERCAST", "RAIN", "FOG"]

var sun: DirectionalLight3D = null
var world_env: WorldEnvironment = null
var audio: Node = null

var time_minutes := 8.0 * 60.0 + 10.0
var day_cycle_speed := 0.0   # 0 = static preset; >0 advances minutes/sec
var weather := "CLEAR"
var vision_mode := "normal"  # "normal", "nvg", "thermal"

var _weather_idx := 0
var _time_idx := 1
var _rain_particles: GPUParticles3D = null
var _vision_layer: CanvasLayer = null
var _vision_rect: ColorRect = null


func setup(p_sun: DirectionalLight3D, p_env: WorldEnvironment, p_audio: Node) -> void:
	sun = p_sun
	world_env = p_env
	audio = p_audio
	_build_vision_overlay()
	_build_rain()
	_apply_lighting()


func _build_vision_overlay() -> void:
	_vision_layer = CanvasLayer.new()
	_vision_layer.layer = 5
	add_child(_vision_layer)
	_vision_rect = ColorRect.new()
	_vision_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	_vision_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_vision_rect.visible = false
	_vision_layer.add_child(_vision_rect)


func _build_rain() -> void:
	_rain_particles = GPUParticles3D.new()
	_rain_particles.name = "RainParticles"
	_rain_particles.amount = 600
	_rain_particles.lifetime = 0.9
	_rain_particles.emitting = false
	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = Vector3(24.0, 2.0, 24.0)
	pmat.direction = Vector3(0.08, -1.0, 0.04)
	pmat.spread = 3.0
	pmat.initial_velocity_min = 22.0
	pmat.initial_velocity_max = 26.0
	_rain_particles.process_material = pmat
	var streak := BoxMesh.new()
	streak.size = Vector3(0.025, 0.65, 0.025)
	var smat := StandardMaterial3D.new()
	smat.albedo_color = Color(0.75, 0.85, 0.98, 0.45)
	smat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	streak.material = smat
	_rain_particles.draw_pass_1 = streak
	add_child(_rain_particles)


func apply_world_settings(cfg: Dictionary) -> void:
	if cfg.has("startTimeMinutes"):
		time_minutes = float(cfg["startTimeMinutes"])
	if cfg.has("weatherMode"):
		set_weather(String(cfg["weatherMode"]))
	_apply_lighting()


func set_weather(w: String) -> void:
	var upper := w.to_upper()
	if not WEATHERS.has(upper):
		upper = "CLEAR"
	weather = upper
	_weather_idx = WEATHERS.find(upper)
	if _rain_particles:
		_rain_particles.emitting = (weather == "RAIN")
	if audio and audio.has_method("set_rain"):
		audio.set_rain(weather == "RAIN")
	_apply_lighting()


func cycle_weather() -> String:
	_weather_idx = (_weather_idx + 1) % WEATHERS.size()
	set_weather(WEATHERS[_weather_idx])
	return weather


func cycle_time_of_day() -> String:
	_time_idx = (_time_idx + 1) % TIME_PRESETS.size()
	var preset: Dictionary = TIME_PRESETS[_time_idx]
	time_minutes = float(preset["minutes"])
	_apply_lighting()
	return String(preset["name"])


func toggle_vision_mode(mode: String) -> String:
	if vision_mode == mode:
		vision_mode = "normal"
	else:
		vision_mode = mode
	if _vision_rect:
		if vision_mode == "nvg":
			_vision_rect.visible = true
			_vision_rect.color = Color(0.08, 0.65, 0.25, 0.26)
		elif vision_mode == "thermal":
			_vision_rect.visible = true
			_vision_rect.color = Color(0.10, 0.28, 0.55, 0.30)
		else:
			_vision_rect.visible = false
	_apply_lighting()
	return vision_mode


func follow_position(pos: Vector3) -> void:
	if _rain_particles and _rain_particles.emitting:
		_rain_particles.global_position = pos + Vector3(0.0, 14.0, 0.0)


func _process(delta: float) -> void:
	if day_cycle_speed > 0.0:
		time_minutes = fmod(time_minutes + delta * day_cycle_speed, 1440.0)
		_apply_lighting()


func get_clock_text() -> String:
	var m := int(fmod(time_minutes, 1440.0))
	var hh := m / 60
	var mm := m % 60
	var tod := "NIGHT"
	if hh >= 5 and hh < 8:
		tod = "DAWN"
	elif hh >= 8 and hh < 16:
		tod = "DAY"
	elif hh >= 16 and hh < 20:
		tod = "DUSK"
	return "%02d:%02d · %s · %s" % [hh, mm, tod, weather]


func _apply_lighting() -> void:
	var h := fmod(time_minutes / 60.0, 24.0)
	var sun_ang := ((h - 6.0) / 12.0) * PI
	var elev := sin(sun_ang)
	var day_f := clampf(elev * 1.4 + 0.15, 0.0, 1.0)

	if sun:
		sun.rotation.x = -clampf(elev, 0.12, 1.25)
		sun.light_energy = lerpf(0.18, 1.15, day_f) * (0.65 if weather == "OVERCAST" or weather == "RAIN" else 1.0)
		sun.light_color = Color(1.0, 0.72, 0.48).lerp(Color(1.0, 0.98, 0.92), clampf(elev * 1.8, 0.0, 1.0))

	if world_env and world_env.environment:
		var env := world_env.environment
		env.ambient_light_energy = lerpf(0.35, 0.95, day_f) + (0.65 if vision_mode != "normal" else 0.0)
		var night_col := Color(0.14, 0.18, 0.28)
		var day_col := Color(0.62, 0.70, 0.86)
		env.ambient_light_color = night_col.lerp(day_col, day_f)
		if weather == "FOG" or weather == "RAIN":
			env.fog_enabled = true
			env.fog_density = 0.008 if weather == "FOG" else 0.003
			env.fog_light_color = Color(0.45, 0.50, 0.58)
		else:
			env.fog_enabled = false
