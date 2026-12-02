extends Node3D

const MODEL_PATH := "res://assets/chars/Nicholas_Beighley.glb"
const REQUIRED_BONES := [
	"Hips", "Spine02", "Head", "LeftArm", "LeftForeArm", "RightArm",
	"RightForeArm", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg",
]

var skeleton: Skeleton3D
var _rig: Node3D
var _bones := {}
var _rest: Array[Transform3D] = []
var _aligned: Dictionary = {}
var _shoulders: Array[Vector3] = []
var _leg_centers: Array[Vector3] = []


func setup(rig: Node3D) -> bool:
	_rig = rig
	var scene := load(MODEL_PATH) as PackedScene
	if scene == null:
		push_error("Cannot load character model: " + MODEL_PATH)
		return false
	var instance := scene.instantiate()
	var model := instance as Node3D
	if model == null:
		push_error("Character model root is not a Node3D: " + MODEL_PATH)
		instance.free()
		return false
	# The export faces +Z; the gameplay rig faces -Z.
	model.rotation.y = PI
	add_child(model)
	var skeletons := model.find_children("*", "Skeleton3D", true, false)
	if skeletons.size() != 1:
		push_error("Character model must contain exactly one skeleton: " + MODEL_PATH)
		return false
	skeleton = skeletons[0] as Skeleton3D
	for node in model.find_children("*", "MeshInstance3D", true, false):
		# The imported mesh is skinned in centimetres under a 0.01-scale armature.
		(node as MeshInstance3D).custom_aabb = AABB(Vector3(-150, -40, -150), Vector3(300, 260, 300))
	for bone_name in REQUIRED_BONES:
		var index := skeleton.find_bone(bone_name)
		if index < 0:
			push_error("Character model is missing bone: " + bone_name)
			return false
		_bones[bone_name] = index
	for i in range(skeleton.get_bone_count()):
		_rest.append(skeleton.get_bone_rest(i))
	var model_to_rig := rig.global_transform.basis.orthonormalized().inverse() * skeleton.global_transform.basis.orthonormalized()
	for bone_name in ["LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg"]:
		var rest_basis := model_to_rig * skeleton.get_bone_global_rest(_bones[bone_name]).basis.orthonormalized()
		# Procedural limb pivots point down, unlike the model's rest-pose bones.
		var correction: Quaternion = rig._quat_from_to(rest_basis.y, Vector3.DOWN)
		_aligned[bone_name] = Basis(correction) * rest_basis
	return true


func update_pose() -> void:
	var rig_basis := _rig.global_transform.basis.orthonormalized()
	var to_model := skeleton.global_transform.basis.orthonormalized().inverse() * rig_basis
	var model_to_rig := to_model.inverse()
	var sources := {
		"Hips": _rig.lower_body,
		"Spine02": _rig.chest,
		"Head": _rig.head_pivot,
		"LeftArm": _rig.left_arm,
		"LeftForeArm": _rig.left_forearm,
		"RightArm": _rig.right_arm,
		"RightForeArm": _rig.right_forearm,
		"LeftUpLeg": _rig.left_leg,
		"LeftLeg": _rig.left_knee,
		"RightUpLeg": _rig.right_leg,
		"RightLeg": _rig.right_knee,
	}
	var poses: Array[Transform3D] = []
	for i in range(skeleton.get_bone_count()):
		var parent := skeleton.get_bone_parent(i)
		var current: Transform3D = _rest[i] if parent < 0 else poses[parent] * _rest[i]
		var bone_name := String(skeleton.get_bone_name(i))
		if sources.has(bone_name):
			var source: Node3D = sources[bone_name]
			var source_basis := rig_basis.inverse() * source.global_transform.basis.orthonormalized()
			var reference: Basis = _aligned.get(bone_name, model_to_rig * skeleton.get_bone_global_rest(i).basis.orthonormalized())
			current.basis = to_model * source_basis * reference
			if bone_name == "Hips":
				var stance_drop: float = maxf(_rig.crouch_blend * (1.0 - _rig.prone_blend) * 0.09, _rig.prone_blend * 0.16)
				var offset := Vector3(0.0, _rig.lower_body.position.y - 0.75 - stance_drop, 0.0)
				current.origin += skeleton.global_transform.basis.inverse() * (rig_basis * offset)
			skeleton.set_bone_global_pose_override(i, current, 1.0, true)
		elif bone_name == "LeftHand" or bone_name == "RightHand":
			if _rig.weapon_anchor.visible:
				var weapon_basis: Basis = skeleton.global_transform.basis.orthonormalized().inverse() * _rig.weapon_anchor.global_transform.basis.orthonormalized()
				var direction: Vector3 = weapon_basis * Vector3(0.0, -0.25, -1.0).normalized()
				current.basis = Basis(_rig._quat_from_to(current.basis.y, direction)) * current.basis
			skeleton.set_bone_global_pose_override(i, current, 1.0, true)
		poses.append(current)
	_shoulders = [
		skeleton.to_global(poses[_bones["LeftArm"]].origin),
		skeleton.to_global(poses[_bones["RightArm"]].origin),
	]
	_leg_centers = [
		skeleton.to_global((poses[_bones["LeftUpLeg"]].origin + poses[_bones["LeftLeg"]].origin) * 0.5),
		skeleton.to_global((poses[_bones["RightUpLeg"]].origin + poses[_bones["RightLeg"]].origin) * 0.5),
	]


func align_upper_body() -> void:
	var model_center := (_shoulders[0] + _shoulders[1]) * 0.5
	var rig_center: Vector3 = (_rig.left_arm.global_position + _rig.right_arm.global_position) * 0.5
	_rig.upper_body.global_position += model_center - rig_center
	if is_instance_valid(_rig.left_leg_hitbox):
		_rig.left_leg_hitbox.global_position = _leg_centers[0]
	if is_instance_valid(_rig.right_leg_hitbox):
		_rig.right_leg_hitbox.global_position = _leg_centers[1]
