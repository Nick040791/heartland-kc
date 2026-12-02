extends Node3D

const CharacterModel = preload("res://scripts/character_model.gd")
const ARM_BONES := ["LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"]

var skeleton: Skeleton3D
var _bones := {}


func setup() -> bool:
	var scene := load(CharacterModel.MODEL_PATH) as PackedScene
	if scene == null:
		push_error("Cannot load first-person character arms")
		return false
	var instance := scene.instantiate()
	var model := instance as Node3D
	if model == null:
		push_error("First-person character model has an invalid root")
		instance.free()
		return false
	model.rotation.y = PI
	add_child(model)
	var skeletons := model.find_children("*", "Skeleton3D", true, false)
	var meshes := model.find_children("*", "MeshInstance3D", true, false)
	if skeletons.size() != 1 or meshes.size() != 1:
		push_error("First-person character model requires one skeleton and one mesh")
		return false
	skeleton = skeletons[0] as Skeleton3D
	var mesh_instance := meshes[0] as MeshInstance3D
	for bone_name in ARM_BONES:
		var index := skeleton.find_bone(bone_name)
		if index < 0:
			push_error("First-person character model is missing bone: " + bone_name)
			return false
		_bones[bone_name] = index
	var arm_mesh := _get_arm_mesh(mesh_instance)
	if arm_mesh == null:
		return false
	mesh_instance.mesh = arm_mesh
	mesh_instance.custom_aabb = AABB(Vector3(-150, -100, -150), Vector3(300, 300, 300))
	mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	scale = Vector3.ONE * 2.0
	return true


func _get_arm_mesh(instance: MeshInstance3D) -> ArrayMesh:
	var cache := get_tree().root
	if cache.has_meta("character_viewmodel_arm_mesh"):
		return cache.get_meta("character_viewmodel_arm_mesh") as ArrayMesh
	var source := instance.mesh
	if source == null or source.get_surface_count() != 1 or instance.skin == null:
		push_error("First-person character requires one skinned mesh surface")
		return null
	var binds := {}
	for i in range(instance.skin.get_bind_count()):
		if String(instance.skin.get_bind_name(i)) in ARM_BONES:
			binds[i] = true
	if binds.size() != ARM_BONES.size():
		push_error("First-person character skin is missing arm binds")
		return null
	var arrays := source.surface_get_arrays(0)
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var bone_indices: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	if bone_indices.size() != vertices.size() * 4 or weights.size() != bone_indices.size() or indices.is_empty():
		push_error("First-person character skin has unsupported vertex weights")
		return null
	var arm_vertices := PackedByteArray()
	arm_vertices.resize(vertices.size())
	for v in range(vertices.size()):
		var weight := 0.0
		for i in range(4):
			var j := v * 4 + i
			if binds.has(bone_indices[j]):
				weight += weights[j]
		arm_vertices[v] = 1 if weight >= 0.5 else 0
		if arm_vertices[v]:
			for i in range(4):
				var j := v * 4 + i
				weights[j] = weights[j] / weight if binds.has(bone_indices[j]) else 0.0
	var arm_indices := PackedInt32Array()
	for i in range(0, indices.size(), 3):
		if arm_vertices[indices[i]] and arm_vertices[indices[i + 1]] and arm_vertices[indices[i + 2]]:
			arm_indices.append(indices[i])
			arm_indices.append(indices[i + 1])
			arm_indices.append(indices[i + 2])
	if arm_indices.is_empty():
		push_error("First-person character has no arm triangles")
		return null
	arrays[Mesh.ARRAY_INDEX] = arm_indices
	arrays[Mesh.ARRAY_WEIGHTS] = weights
	var result := ArrayMesh.new()
	result.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	result.surface_set_material(0, source.surface_get_material(0))
	cache.set_meta("character_viewmodel_arm_mesh", result)
	return result


func pose(right_wrist: Vector3, left_wrist: Vector3) -> void:
	var parent := get_parent() as Node3D
	if parent == null or not is_inside_tree():
		return
	var to_model := skeleton.global_transform.basis.orthonormalized().inverse() * parent.global_transform.basis.orthonormalized()
	for side in ["Left", "Right"]:
		var wrist := left_wrist if side == "Left" else right_wrist
		var side_sign := -1.0 if side == "Left" else 1.0
		var length_scale := scale.x / 2.0
		var elbow := wrist + Vector3(side_sign * 0.15, -0.28, 0.38) * length_scale
		var shoulder := elbow + Vector3(side_sign * 0.12, -0.25, 0.25) * length_scale
		var upper: int = _bones[side + "Arm"]
		var forearm: int = _bones[side + "ForeArm"]
		var hand: int = _bones[side + "Hand"]
		var rest := skeleton.get_bone_global_rest(forearm)
		var direction := to_model * (wrist - elbow).normalized()
		var correction := Quaternion(rest.basis.y.normalized(), direction)
		var upper_rest := skeleton.get_bone_global_rest(upper)
		var upper_direction := to_model * (elbow - shoulder).normalized()
		var upper_rotation := Quaternion(upper_rest.basis.y.normalized(), upper_direction)
		var upper_basis := Basis(upper_rotation) * upper_rest.basis.orthonormalized()
		var upper_origin := skeleton.to_local(parent.to_global(shoulder))
		skeleton.set_bone_global_pose_override(upper, Transform3D(upper_basis, upper_origin), 1.0, true)
		for bone in [forearm, hand]:
			var basis := Basis(correction) * skeleton.get_bone_global_rest(bone).basis.orthonormalized()
			var pos := elbow if bone == forearm else wrist
			var origin := skeleton.to_local(parent.to_global(pos))
			skeleton.set_bone_global_pose_override(bone, Transform3D(basis, origin), 1.0, true)
