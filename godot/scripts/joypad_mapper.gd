extends Node
## Fixes unknown or swapped Linux XInput/Xbox controller SDL mappings at runtime.
##
## On Linux evdev (xpad / xone / xpadneo), raw axes are:
##   0=LX, 1=LY, 2=LT(ABS_Z), 3=RX(ABS_RX), 4=RY(ABS_RY), 5=RT(ABS_RZ).
## Unknown or outdated-DB controllers fall back to unmapped axes where Linux
## treats axis 2 (Left Trigger) as Right Stick X and axis 3/4 as RY/LT.

var axis_mode := "auto"  # "auto", "xpad", "alt"
var _remapped: Dictionary = {}


static func build_mapping(guid: String, jname: String, mode: String, platform: String = "Linux") -> String:
	var safe_name := jname.replace(",", " ").strip_edges()
	if safe_name.is_empty():
		safe_name = "XInput Controller"
	if mode == "alt":
		return "%s,%s,a:b0,b:b1,x:b3,y:b4,back:b10,guide:b12,start:b11,leftstick:b13,rightstick:b14,leftshoulder:b6,rightshoulder:b7,dpup:h0.1,dpdown:h0.4,dpleft:h0.8,dpright:h0.2,leftx:a0,lefty:a1,rightx:a2,righty:a3,righttrigger:a4,lefttrigger:a5,platform:%s," % [guid, safe_name, platform]
	return "%s,%s,a:b0,b:b1,x:b2,y:b3,back:b6,guide:b8,start:b7,leftstick:b9,rightstick:b10,leftshoulder:b4,rightshoulder:b5,dpup:h0.1,dpdown:h0.4,dpleft:h0.8,dpright:h0.2,leftx:a0,lefty:a1,lefttrigger:a2,rightx:a3,righty:a4,righttrigger:a5,platform:%s," % [guid, safe_name, platform]


func _ready() -> void:
	if not Input.joy_connection_changed.is_connected(_on_joy_changed):
		Input.joy_connection_changed.connect(_on_joy_changed)
	apply_all(axis_mode)


func set_mode(mode: String) -> void:
	axis_mode = mode if mode in ["auto", "xpad", "alt"] else "auto"
	_remapped.clear()
	apply_all(axis_mode)


func apply_all(mode: String = axis_mode) -> void:
	for pid in Input.get_connected_joypads():
		apply_for_device(pid, mode)


func _on_joy_changed(device: int, connected: bool) -> void:
	if connected:
		_remapped.erase(device)
		apply_for_device(device, axis_mode)
	else:
		_remapped.erase(device)


func _platform_tag() -> String:
	var n := OS.get_name()
	if n == "Windows":
		return "Windows"
	if n == "macOS":
		return "Mac OS X"
	return "Linux"


func apply_for_device(pid: int, mode: String = axis_mode, force: bool = false) -> void:
	var guid := Input.get_joy_guid(pid)
	var jname := Input.get_joy_name(pid)
	var known := Input.is_joy_known(pid)
	var should_map := force or mode == "xpad" or mode == "alt" or (mode == "auto" and OS.get_name() == "Linux" and not known)
	if not should_map or guid.is_empty():
		print("[pad] device=%d name=%s guid=%s known=%s mode=%s" % [pid, jname, guid, str(known), mode])
		return
	var target_mode := "alt" if mode == "alt" else "xpad"
	var m := build_mapping(guid, jname, target_mode, _platform_tag())
	Input.add_joy_mapping(m, true)
	_remapped[pid] = true
	print("[pad] device=%d name=%s guid=%s known=%s mode=%s remapped=%s" % [pid, jname, guid, str(known), mode, target_mode])


func _process(_delta: float) -> void:
	if axis_mode != "auto" or OS.get_name() != "Linux":
		return
	for pid in Input.get_connected_joypads():
		if _remapped.has(pid):
			continue
		var rx := Input.get_joy_axis(pid, JOY_AXIS_RIGHT_X)
		var lt := Input.get_joy_axis(pid, JOY_AXIS_TRIGGER_LEFT)
		if absf(rx) > 0.85 or lt < -0.5:
			apply_for_device(pid, "auto", true)
