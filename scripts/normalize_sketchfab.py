import math
import os
import bmesh
import bpy
import mathutils

DL_DIR = r"C:\Users\Admin\.gemini\antigravity\brain\bc460af7-f7c7-44c5-aaec-d404dbb85b59\browser_sandbox\downloads"
BLEND_BLACK_WIDOW = r"c:\Users\Admin\Desktop\mening-loyihalarim\desk-spider\Black Widow Rigged n' Ready.blend"
OUT_DIR = r"c:\Users\Admin\Desktop\mening-loyihalarim\desk-spider\public\models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def strip_sketchfab_helpers():
    for obj in list(bpy.data.objects):
        n = obj.name.lower()
        if any(k in n for k in ('icosphere', 'cylinder001', '1catalogue', 'camera', 'light')):
            bpy.data.objects.remove(obj, do_unlink=True)


def shrink_images(max_dim=1024):
    for img in bpy.data.images:
        if img.size[0] > max_dim or img.size[1] > max_dim:
            img.scale(max_dim, max_dim)
        try:
            img.pack()
        except Exception:
            pass


def eval_world_bounds(meshes):
    deps = bpy.context.evaluated_depsgraph_get()
    xs, ys, zs = [], [], []
    for o in meshes:
        ev = o.evaluated_get(deps)
        m = ev.to_mesh()
        for v in m.vertices:
            wp = o.matrix_world @ v.co
            xs.append(wp.x)
            ys.append(wp.y)
            zs.append(wp.z)
        ev.to_mesh_clear()
    return (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))


def clear_parent_and_apply(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Remove now-empty Sketchfab root empties
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY' and len(o.children) == 0:
            bpy.data.objects.remove(o, do_unlink=True)


def create_nla_track_from_keyframes(arm, clip_name, bone_keyframes):
    if not arm.animation_data:
        arm.animation_data_create()
    act = bpy.data.actions.new(name=f"{arm.name}__{clip_name}")
    arm.animation_data.action = act
    for bname, frames in bone_keyframes.items():
        pb = arm.pose.bones.get(bname)
        if not pb:
            continue
        pb.rotation_mode = 'QUATERNION'
        for f, loc, rot_q, scl in frames:
            pb.location = loc
            pb.rotation_quaternion = rot_q
            pb.scale = scl
            pb.keyframe_insert(data_path="location", frame=f)
            pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
    track = arm.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 1, act)
    strip.name = clip_name
    arm.animation_data.action = None


def normalize_jumping_spider():
    clear_scene()
    src = os.path.join(DL_DIR, "jumping_spider_habronattus_coecatus.glb")
    if not os.path.exists(src):
        print("SKIP jumping")
        return
    bpy.ops.import_scene.gltf(filepath=src)
    strip_sketchfab_helpers()
    shrink_images(max_dim=1024)

    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    clear_parent_and_apply(meshes)

    body_objs = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.name == 'body' for m in o.data.materials)]
    eye_objs = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.name == 'eyes' for m in o.data.materials)]
    hair_objs = [o for o in bpy.data.objects if o.type == 'MESH' and o not in body_objs and o not in eye_objs]

    def join_decimate(objs, name, ratio):
        if not objs:
            return None
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        merged = bpy.context.active_object
        merged.name = name
        if ratio < 0.999:
            mod = merged.modifiers.new("Dec", 'DECIMATE')
            mod.ratio = ratio
            bpy.ops.object.modifier_apply(modifier="Dec")
        bpy.ops.object.shade_smooth()
        return merged

    body_mesh = join_decimate(body_objs, "HabBody", 0.08)   # ~30k smooth tris
    hair_mesh = join_decimate(hair_objs, "HabHair", 0.015)  # ~8k sparse fur silhouette
    eye_mesh = join_decimate(eye_objs, "HabEyes", 1.0)      # full glossy eyes

    parts = [p for p in (body_mesh, hair_mesh, eye_mesh) if p is not None]
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    spider = bpy.context.active_object
    spider.name = "JumpingSpiderScan"

    # Canonical unit span ~4.0 units, center XY around 0, feet at Z = 0, facing -Y
    xs = [v.co.x for v in spider.data.vertices]
    ys = [v.co.y for v in spider.data.vertices]
    zs = [v.co.z for v in spider.data.vertices]
    span = max(max(xs) - min(xs), max(ys) - min(ys), 1e-4)
    sc = 4.0 / span
    cx, cy = 0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys))
    min_z = min(zs)
    for v in spider.data.vertices:
        v.co.x = (v.co.x - cx) * sc
        v.co.y = (v.co.y - cy) * sc
        v.co.z = (v.co.z - min_z) * sc
    spider.data.update()

    eye_mat = bpy.data.materials.get('eyes')
    if eye_mat and eye_mat.use_nodes:
        bsdf = next((n for n in eye_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            bsdf.inputs['Roughness'].default_value = 0.02
            if 'Coat Weight' in bsdf.inputs:
                bsdf.inputs['Coat Weight'].default_value = 1.0

    # Place 8-leg radial armature directly onto scanned spider coordinates (-Y forward)
    vs = [v.co for v in spider.data.vertices]
    cy_body = -0.35
    max_z_b = max(v.z for v in vs)
    body_z = max_z_b * 0.48

    arm_data = bpy.data.armatures.new("JumpingRig")
    arm_obj = bpy.data.objects.new("JumpingArmature", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')

    eb = arm_data.edit_bones
    root_b = eb.new("Root")
    root_b.head = (0, cy_body, 0)
    root_b.tail = (0, cy_body - 0.25, 0)

    thorax_b = eb.new("Thorax")
    thorax_b.head = (0, cy_body, body_z)
    thorax_b.tail = (0, cy_body - 0.55, body_z + 0.06)
    thorax_b.parent = root_b

    abd_b = eb.new("Abdomen")
    abd_b.head = (0, cy_body + 0.40, body_z + 0.04)
    abd_b.tail = (0, cy_body + 1.40, body_z + 0.14)
    abd_b.parent = thorax_b

    palp_l = eb.new("Palp_L")
    palp_l.head = (0.18, -0.82, body_z - 0.04)
    palp_l.tail = (0.28, -1.12, body_z - 0.22)
    palp_l.parent = thorax_b

    palp_r = eb.new("Palp_R")
    palp_r.head = (-0.18, -0.82, body_z - 0.04)
    palp_r.tail = (-0.28, -1.12, body_z - 0.22)
    palp_r.parent = thorax_b

    leg_defs = [
        ("L1", +1, (22, 60)),
        ("L2", +1, (60, 98)),
        ("L3", +1, (98, 134)),
        ("L4", +1, (134, 170)),
        ("R1", -1, (22, 60)),
        ("R2", -1, (60, 98)),
        ("R3", -1, (98, 134)),
        ("R4", -1, (134, 170)),
    ]

    leg_chains = {}
    for label, side_sign, (deg_a, deg_b) in leg_defs:
        pts = []
        for co in vs:
            if co.x * side_sign <= 0.18:
                continue
            r = math.hypot(co.x, co.y - cy_body)
            if r < 0.70:
                continue
            ang_deg = math.degrees(math.atan2(abs(co.x), -(co.y - cy_body)))
            if deg_a <= ang_deg < deg_b:
                pts.append((r, co))
        if len(pts) < 10:
            mid_ang = math.radians(0.5 * (deg_a + deg_b))
            hip_p = mathutils.Vector((side_sign * math.sin(mid_ang) * 0.45, cy_body - math.cos(mid_ang) * 0.45, body_z))
            knee_p = mathutils.Vector((side_sign * math.sin(mid_ang) * 1.15, cy_body - math.cos(mid_ang) * 1.15, body_z + 0.30))
            tip_p = mathutils.Vector((side_sign * math.sin(mid_ang) * 1.75, cy_body - math.cos(mid_ang) * 1.75, 0.04))
        else:
            pts.sort(key=lambda item: item[0])
            n = len(pts)
            hip_p = sum([p[1] for p in pts[:max(1, n // 6)]], mathutils.Vector((0, 0, 0))) / max(1, n // 6)
            knee_sl = pts[n // 3 : 2 * n // 3]
            knee_p = sum([p[1] for p in knee_sl], mathutils.Vector((0, 0, 0))) / len(knee_sl)
            tip_sl = pts[-max(1, n // 6):]
            tip_p = sum([p[1] for p in tip_sl], mathutils.Vector((0, 0, 0))) / len(tip_sl)

        b1 = eb.new(f"Femur_{label}")
        b1.head = hip_p
        b1.tail = knee_p
        b1.parent = thorax_b

        b2 = eb.new(f"Tibia_{label}")
        b2.head = knee_p
        b2.tail = tip_p
        b2.parent = b1
        leg_chains[label] = (hip_p, knee_p, tip_p)

    bpy.ops.object.mode_set(mode='OBJECT')

    spider.parent = arm_obj
    mod = spider.modifiers.new("Arm", 'ARMATURE')
    mod.object = arm_obj
    vgroups = {b.name: spider.vertex_groups.new(name=b.name) for b in arm_data.bones}

    def dist_to_seg(p, a, b):
        ab = b - a
        l2 = ab.length_squared
        if l2 < 1e-6:
            return (p - a).length
        t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
        return (p - (a + ab * t)).length

    for vi, v in enumerate(spider.data.vertices):
        co = v.co
        r = math.hypot(co.x, co.y - cy_body)
        if co.y > cy_body + 0.45 and abs(co.x) < 0.68:
            w_abd = max(0.25, min(1.0, (co.y - (cy_body + 0.45)) / 0.35))
            vgroups["Abdomen"].add([vi], w_abd, 'REPLACE')
            if w_abd < 0.99:
                vgroups["Thorax"].add([vi], 1.0 - w_abd, 'REPLACE')
            continue

        if co.y < -0.88 and 0.16 < abs(co.x) < 0.52 and r < 0.88:
            pname = "Palp_L" if co.x > 0 else "Palp_R"
            vgroups[pname].add([vi], 0.85, 'REPLACE')
            vgroups["Thorax"].add([vi], 0.15, 'REPLACE')
            continue

        if r < 0.58:
            vgroups["Thorax"].add([vi], 1.0, 'REPLACE')
            continue

        side_lbl = "L" if co.x >= 0 else "R"
        best_lbl, best_d, best_is_femur = None, 999.0, True
        for i in range(1, 5):
            lbl = f"{side_lbl}{i}"
            hp, kp, tp = leg_chains[lbl]
            df = dist_to_seg(co, hp, kp)
            dt = dist_to_seg(co, kp, tp)
            dmin = min(df, dt)
            if dmin < best_d:
                best_d, best_lbl, best_is_femur = dmin, lbl, (df <= dt)

        if best_lbl:
            blend_body = max(0.0, min(1.0, (0.74 - r) / 0.16))
            if blend_body > 0.05:
                vgroups["Thorax"].add([vi], blend_body, 'REPLACE')
            bname = f"Femur_{best_lbl}" if best_is_femur else f"Tibia_{best_lbl}"
            vgroups[bname].add([vi], 1.0 - blend_body, 'REPLACE')
        else:
            vgroups["Thorax"].add([vi], 1.0, 'REPLACE')

    def q_euler(rx=0.0, ry=0.0, rz=0.0):
        return mathutils.Euler((rx, ry, rz), 'XYZ').to_quaternion()

    def build_pose_clip(clip_name, frame_end, eval_fn):
        kf = {b.name: [] for b in arm_obj.pose.bones}
        for f in range(1, frame_end + 1):
            t = (f - 1) / max(1, frame_end - 1)
            poses = eval_fn(t)
            for b in arm_obj.pose.bones:
                loc, rot_q = poses.get(b.name, (mathutils.Vector((0, 0, 0)), mathutils.Quaternion()))
                kf[b.name].append((f, loc, rot_q, mathutils.Vector((1, 1, 1))))
        create_nla_track_from_keyframes(arm_obj, clip_name, kf)

    group_a = ("L1", "R2", "L3", "R4")
    group_b = ("R1", "L2", "R3", "L4")

    def pose_idle(t):
        s = math.sin(t * math.pi * 2.0)
        return {
            "Thorax": (mathutils.Vector((0, 0, s * 0.02)), q_euler(s * 0.04, 0, s * 0.05)),
            "Abdomen": (mathutils.Vector((0, 0, 0)), q_euler(s * 0.04, 0, 0)),
            "Palp_L": (mathutils.Vector((0, 0, 0)), q_euler(math.sin(t * math.pi * 6.0) * 0.14, 0, 0)),
            "Palp_R": (mathutils.Vector((0, 0, 0)), q_euler(-math.sin(t * math.pi * 6.0) * 0.14, 0, 0)),
        }

    def pose_walk(t):
        d = {}
        swing_a = math.sin(t * math.pi * 2.0)
        lift_a = max(0.0, math.cos(t * math.pi * 2.0))
        swing_b = -swing_a
        lift_b = max(0.0, -math.cos(t * math.pi * 2.0))
        for lbl in group_a:
            sgn = 1.0 if lbl.startswith("L") else -1.0
            d[f"Femur_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(lift_a * 0.22, 0, sgn * swing_a * 0.16))
            d[f"Tibia_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(-lift_a * 0.16, 0, 0))
        for lbl in group_b:
            sgn = 1.0 if lbl.startswith("L") else -1.0
            d[f"Femur_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(lift_b * 0.22, 0, sgn * swing_b * 0.16))
            d[f"Tibia_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(-lift_b * 0.16, 0, 0))
        d["Thorax"] = (mathutils.Vector((0, 0, math.sin(t * math.pi * 4.0) * 0.03)), q_euler(0, 0, swing_a * 0.04))
        d["Abdomen"] = (mathutils.Vector((0, 0, 0)), q_euler(0, 0, -swing_a * 0.07))
        return d

    def pose_pounce(t):
        d = {}
        if t < 0.3:
            c = t / 0.3
            d["Root"] = (mathutils.Vector((0, 0, -0.15 * c)), mathutils.Quaternion())
            d["Thorax"] = (mathutils.Vector((0, 0, 0)), q_euler(-0.20 * c, 0, 0))
        elif t < 0.78:
            arc = math.sin(((t - 0.3) / 0.48) * math.pi)
            d["Root"] = (mathutils.Vector((0, 0, 0.36 * arc)), mathutils.Quaternion())
            d["Thorax"] = (mathutils.Vector((0, 0, 0)), q_euler(0.16 * arc, 0, 0))
            for lbl in ("L1", "R1"):
                d[f"Femur_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(-0.55 * arc, 0, 0))
        return d

    def pose_groom(t):
        rub = math.sin(t * math.pi * 6.0)
        return {
            "Femur_L1": (mathutils.Vector((0, 0, 0)), q_euler(-0.52, 0.12, -0.32 + rub * 0.16)),
            "Tibia_L1": (mathutils.Vector((0, 0, 0)), q_euler(0.58, 0, rub * 0.16)),
            "Femur_R1": (mathutils.Vector((0, 0, 0)), q_euler(-0.52, -0.12, 0.32 - rub * 0.16)),
            "Tibia_R1": (mathutils.Vector((0, 0, 0)), q_euler(0.58, 0, -rub * 0.16)),
            "Palp_L": (mathutils.Vector((0, 0, 0)), q_euler(0.20 + rub * 0.18, 0, 0)),
            "Palp_R": (mathutils.Vector((0, 0, 0)), q_euler(0.20 - rub * 0.18, 0, 0)),
        }

    def pose_happy_dance(t):
        wave = math.sin(t * math.pi * 4.0)
        sway = math.sin(t * math.pi * 2.0) * 0.16
        return {
            "Root": (mathutils.Vector((sway * 0.18, 0, abs(wave) * 0.06)), q_euler(0, sway, sway * 0.4)),
            "Thorax": (mathutils.Vector((0, 0, 0)), q_euler(-0.16, 0, sway)),
            "Abdomen": (mathutils.Vector((0, 0, 0)), q_euler(0.12, 0, -sway * 1.2)),
            "Femur_L1": (mathutils.Vector((0, 0, 0)), q_euler(-0.88 - wave * 0.25, 0, -0.14)),
            "Tibia_L1": (mathutils.Vector((0, 0, 0)), q_euler(-0.40 + wave * 0.22, 0, 0)),
            "Femur_R1": (mathutils.Vector((0, 0, 0)), q_euler(-0.88 + wave * 0.25, 0, 0.14)),
            "Tibia_R1": (mathutils.Vector((0, 0, 0)), q_euler(-0.40 - wave * 0.22, 0, 0)),
            "Palp_L": (mathutils.Vector((0, 0, 0)), q_euler(0.25 + wave * 0.18, 0, 0)),
            "Palp_R": (mathutils.Vector((0, 0, 0)), q_euler(0.25 - wave * 0.18, 0, 0)),
        }

    def pose_curl_sleep(t):
        breath = math.sin(t * math.pi * 2.0) * 0.02
        d = {
            "Root": (mathutils.Vector((0, 0, -0.16 + breath)), mathutils.Quaternion()),
            "Abdomen": (mathutils.Vector((0, 0, 0)), q_euler(-0.10 + breath, 0, 0)),
        }
        for lbl in group_a + group_b:
            sgn = 1.0 if lbl.startswith("L") else -1.0
            d[f"Femur_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(0.40, 0, sgn * 0.10))
            d[f"Tibia_{lbl}"] = (mathutils.Vector((0, 0, 0)), q_euler(0.85, 0, 0))
        return d

    build_pose_clip("Idle", 49, pose_idle)
    build_pose_clip("Walk", 25, pose_walk)
    build_pose_clip("Pounce", 21, pose_pounce)
    build_pose_clip("Groom", 33, pose_groom)
    build_pose_clip("HappyDance", 37, pose_happy_dance)
    build_pose_clip("CurlSleep", 41, pose_curl_sleep)

    out_path = os.path.join(OUT_DIR, "jumping.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_yup=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    print(f"EXPORTED SKETCHFAB JUMPING SPIDER: {out_path} ({os.path.getsize(out_path)} bytes)")


def normalize_wolf_spider():
    clear_scene()
    src = os.path.join(DL_DIR, "wolf_spider_rigged_-_rabidosa_rabida.glb")
    if not os.path.exists(src):
        return
    bpy.ops.import_scene.gltf(filepath=src)
    strip_sketchfab_helpers()
    shrink_images(max_dim=1024)

    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    # Measure evaluated world bounds of the deformed wolf mesh
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    min_x, max_x, min_y, max_y, min_z, max_z = eval_world_bounds(meshes)
    span = max(max_x - min_x, max_y - min_y, 1e-4)
    sc = 4.2 / span
    cx, cy = 0.5 * (min_x + max_x), 0.5 * (min_y + max_y)

    # Sketchfab Wolf spider faces +Y -> wrap top-level root inside WolfOrient rotating Z = PI & scaling uniformly to ~4.2 units!
    root_top = arm
    while root_top.parent is not None:
        root_top = root_top.parent

    orient = bpy.data.objects.new("WolfOrient", None)
    bpy.context.scene.collection.objects.link(orient)
    root_top.parent = orient
    # Since orient rotates Z=PI first then scales, shift after or put offset wrapper
    orient.rotation_euler = (0, 0, math.pi)
    orient.scale = (sc, sc, sc)
    # After rotating Z=PI around origin and scaling sc: world point (cx, cy, min_z) -> (-cx*sc, -cy*sc, min_z*sc)
    orient.location = (cx * sc, cy * sc, -min_z * sc)

    if not arm.animation_data:
        arm.animation_data_create()
    for t in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(t)
    arm.animation_data.action = None

    def dup_nla(src_act, clip_name, min_len=None):
        new_act = src_act.copy()
        new_act.name = f"Wolf__{clip_name}"
        track = arm.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, new_act)
        strip.name = clip_name
        if min_len and strip.frame_end < min_len:
            strip.frame_end = min_len

    walk_act = bpy.data.actions.get("Wolf Spider Armature|Spider walking")
    run_act = bpy.data.actions.get("Wolf Spider Armature|Spider running") or walk_act

    if walk_act:
        dup_nla(walk_act, "Walk")
    if run_act:
        dup_nla(run_act, "Pounce")

    # Note: ArmatureAction in the Sketchfab file is upside-down (-Z); always derive upright Idle & poses from walk_act frame 1!
    if walk_act:
        arm.animation_data.action = walk_act
        bpy.context.scene.frame_set(1)
        bpy.context.view_layer.update()
        base_rots = {pb.name: pb.rotation_quaternion.copy() for pb in arm.pose.bones}
        base_locs = {pb.name: pb.location.copy() for pb in arm.pose.bones}
        arm.animation_data.action = None

        def add_overlay_clip(clip_name, frame_end, fn):
            act = bpy.data.actions.new(name=f"Wolf__{clip_name}")
            arm.animation_data.action = act
            l1 = "LegSegmentA.L.001_013"
            r1 = "LegSegmentA.R.001_039"
            l1b = "LegSegmentB.L.001_014"
            r1b = "LegSegmentB.R.001_040"
            for f in range(1, frame_end + 1):
                t = (f - 1) / max(1, frame_end - 1)
                fn(f, t, l1, r1, l1b, r1b)
            track = arm.animation_data.nla_tracks.new()
            track.name = clip_name
            strip = track.strips.new(clip_name, 1, act)
            strip.name = clip_name
            arm.animation_data.action = None

        def k_rot(bname, frame, euler_delta):
            pb = arm.pose.bones.get(bname)
            if not pb:
                return
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = base_rots[bname] @ mathutils.Euler(euler_delta, 'XYZ').to_quaternion()
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)

        def k_loc(bname, frame, delta_v):
            pb = arm.pose.bones.get(bname)
            if not pb:
                return
            pb.location = base_locs[bname] + mathutils.Vector(delta_v)
            pb.keyframe_insert(data_path="location", frame=frame)

        def anim_idle(f, t, l1, r1, l1b, r1b):
            b = math.sin(t * math.pi * 2.0) * 0.025
            k_loc("Root_010", f, (0, 0, b))
            for pb in arm.pose.bones:
                if "LegSegment" in pb.name or "Ground" in pb.name:
                    k_rot(pb.name, f, (0, 0, 0))

        def anim_groom(f, t, l1, r1, l1b, r1b):
            rub = math.sin(t * math.pi * 6.0)
            k_rot(l1, f, (0.42, rub * 0.2, 0.22))
            k_rot(r1, f, (0.42, -rub * 0.2, -0.22))
            k_rot(l1b, f, (0.50, 0, rub * 0.22))
            k_rot(r1b, f, (0.50, 0, -rub * 0.22))

        def anim_happy(f, t, l1, r1, l1b, r1b):
            w = math.sin(t * math.pi * 4.0)
            k_loc("Root_010", f, (math.sin(t * math.pi * 2.0) * 0.08, 0, abs(w) * 0.08))
            k_rot(l1, f, (-0.70 - w * 0.28, 0, 0.18))
            k_rot(r1, f, (-0.70 + w * 0.28, 0, -0.18))
            k_rot(l1b, f, (-0.30 + w * 0.18, 0, 0))
            k_rot(r1b, f, (-0.30 - w * 0.18, 0, 0))

        def anim_curl(f, t, l1, r1, l1b, r1b):
            k_loc("Root_010", f, (0, 0, -0.16))
            for pb in arm.pose.bones:
                if "LegSegmentB" in pb.name or "LegSegmentD" in pb.name:
                    k_rot(pb.name, f, (0.50, 0, 0))

        add_overlay_clip("Idle", 49, anim_idle)
        add_overlay_clip("Groom", 33, anim_groom)
        add_overlay_clip("HappyDance", 37, anim_happy)
        add_overlay_clip("CurlSleep", 41, anim_curl)

        # Leave upright frame 1 pose baked onto pose bones at export
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.location = base_locs[pb.name]
            pb.rotation_quaternion = base_rots[pb.name]

    out_path = os.path.join(OUT_DIR, "wolf.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_yup=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    print(f"EXPORTED SKETCHFAB WOLF SPIDER: {out_path} ({os.path.getsize(out_path)} bytes)")


def add_clips_black_widow():
    if not os.path.exists(BLEND_BLACK_WIDOW):
        return
    bpy.ops.wm.open_mainfile(filepath=BLEND_BLACK_WIDOW)
    scene = bpy.context.scene

    def ensure_principled(mat_name, base_col, roughness=0.2, metallic=0.0, coat=0.9, coat_rough=0.1, image=None):
        mat = bpy.data.materials.get(mat_name)
        if not mat:
            return
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        bsdf.inputs['Base Color'].default_value = (*base_col, 1.0)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metallic
        if 'Coat Weight' in bsdf.inputs:
            bsdf.inputs['Coat Weight'].default_value = coat
            bsdf.inputs['Coat Roughness'].default_value = coat_rough
        if image is not None:
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = image
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    hourglass_img = bpy.data.images.get('hourglass.jpg')
    ensure_principled('chitin', (0.015, 0.014, 0.017), roughness=0.18, metallic=0.04, coat=0.92, coat_rough=0.09)
    ensure_principled('chitin abdomen', (0.012, 0.012, 0.014), roughness=0.14, metallic=0.02, coat=0.98, coat_rough=0.06, image=hourglass_img)
    ensure_principled('eyes', (0.005, 0.005, 0.008), roughness=0.02, metallic=0.1, coat=1.0, coat_rough=0.01)
    ensure_principled('fang tip', (0.022, 0.015, 0.015), roughness=0.1, metallic=0.18, coat=0.9, coat_rough=0.05)

    for obj in list(bpy.data.objects):
        if obj.type == 'MESH':
            while obj.particle_systems:
                bpy.context.view_layer.objects.active = obj
                bpy.ops.object.particle_system_remove()
            if len(obj.data.materials) > 1:
                primary = obj.data.materials[0]
                obj.data.materials.clear()
                obj.data.materials.append(primary)
            for mod in list(obj.modifiers):
                if mod.type in ('SUBSURF', 'MULTIRES'):
                    if hasattr(mod, 'levels'):
                        mod.levels = 1
                    if hasattr(mod, 'render_levels'):
                        mod.render_levels = 1
                    bpy.context.view_layer.objects.active = obj
                    try:
                        bpy.ops.object.modifier_apply(modifier=mod.name)
                    except Exception:
                        pass

    handle_names = [
        'foreleg_handle_L', 'foreleg_2_handle_L', 'midleg_handle_L', 'hindleg_handle_L',
        'foreleg_handle_R', 'foreleg_2_handle_R', 'midleg_handle_R', 'hindleg_handle_R',
        'pedipalp_handle_L', 'pedipalp_handle_R.', 'thorax handle', 'abdomen hnadle',
    ]
    rest_locs = {hn: bpy.data.objects[hn].location.copy() for hn in handle_names if hn in bpy.data.objects}

    def clear_handle_keys():
        for hn, loc in rest_locs.items():
            o = bpy.data.objects[hn]
            o.animation_data_clear()
            o.location = loc.copy()

    def key_handle(name, frame, dx=0.0, dy=0.0, dz=0.0):
        o = bpy.data.objects.get(name)
        if not o or name not in rest_locs:
            return
        base = rest_locs[name]
        o.location = (base.x + dx, base.y + dy, base.z + dz)
        o.keyframe_insert(data_path="location", frame=frame)

    group_a = ['foreleg_handle_L', 'foreleg_2_handle_R', 'midleg_handle_L', 'hindleg_handle_R']
    group_b = ['foreleg_handle_R', 'foreleg_2_handle_L', 'midleg_handle_R', 'hindleg_handle_L']
    armatures = [o for o in bpy.data.objects if o.type == 'ARMATURE']
    for arm in armatures:
        arm.animation_data_clear()

    sampled_clips = {}

    def sample_clip(clip_name, frame_end, setup_fn):
        clear_handle_keys()
        setup_fn()
        scene.frame_start = 1
        scene.frame_end = frame_end
        clip_data = {arm.name: {pb.name: [] for pb in arm.pose.bones} for arm in armatures}
        for f in range(1, frame_end + 1):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            depsgraph = bpy.context.evaluated_depsgraph_get()
            for arm in armatures:
                eval_arm = arm.evaluated_get(depsgraph)
                for pb in eval_arm.pose.bones:
                    local_m = eval_arm.convert_space(pose_bone=pb, matrix=pb.matrix, from_space='POSE', to_space='LOCAL')
                    loc, rot_q, scl = local_m.decompose()
                    clip_data[arm.name][pb.name].append((f, loc.copy(), rot_q.copy(), scl.copy()))
        sampled_clips[clip_name] = (frame_end, clip_data)

    def anim_walk():
        stride, lift = 0.72, 0.58
        for f in range(1, 26):
            t = (f - 1) / 24.0
            u = t * 2.0 if t <= 0.5 else (t - 0.5) * 2.0
            dy_a = ((0.5 - u) if t <= 0.5 else (-0.5 + u)) * stride * 2.0
            dz_a = math.sin(u * math.pi) * lift if t <= 0.5 else 0.0
            dy_b = ((-0.5 + u) if t <= 0.5 else (0.5 - u)) * stride * 2.0
            dz_b = 0.0 if t <= 0.5 else math.sin(u * math.pi) * lift
            for h in group_a:
                key_handle(h, f, 0.0, dy_a, dz_a)
            for h in group_b:
                key_handle(h, f, 0.0, dy_b, dz_b)
            bob = math.sin(t * math.pi * 4.0) * 0.055
            sway = math.sin(t * math.pi * 2.0) * 0.08
            key_handle('thorax handle', f, sway * 0.25, 0.0, bob)
            key_handle('abdomen hnadle', f, -sway, 0.0, bob * 1.4)
            key_handle('pedipalp_handle_L', f, 0.0, -0.08 * math.sin(t * math.pi * 2.0), 0.06 * math.cos(t * math.pi * 2.0))
            key_handle('pedipalp_handle_R.', f, 0.0, 0.08 * math.sin(t * math.pi * 2.0), -0.06 * math.cos(t * math.pi * 2.0))

    def anim_idle():
        for f in range(1, 49):
            t = (f - 1) / 48.0
            for h in group_a + group_b:
                key_handle(h, f, 0.0, 0.0, 0.0)
            breath = math.sin(t * math.pi * 2.0) * 0.065
            key_handle('thorax handle', f, 0.0, 0.0, breath * 0.45)
            key_handle('abdomen hnadle', f, 0.0, 0.0, breath * 1.35)
            key_handle('pedipalp_handle_L', f, 0.0, 0.0, math.sin(t * math.pi * 6.0) * 0.07)
            key_handle('pedipalp_handle_R.', f, 0.0, 0.0, -math.sin(t * math.pi * 6.0) * 0.07)

    def anim_pounce():
        for f in range(1, 22):
            t = (f - 1) / 20.0
            if t < 0.3:
                u = t / 0.3
                key_handle('thorax handle', f, 0.0, 0.25 * u, -0.26 * u)
                key_handle('abdomen hnadle', f, 0.0, 0.25 * u, -0.18 * u)
                for h in group_a + group_b:
                    key_handle(h, f, 0.0, 0.0, 0.0)
            elif t < 0.75:
                arc = math.sin(((t - 0.3) / 0.45) * math.pi)
                key_handle('thorax handle', f, 0.0, -0.3 * arc, 0.45 * arc)
                key_handle('abdomen hnadle', f, 0.0, -0.3 * arc, 0.5 * arc)
                for h in group_a + group_b:
                    key_handle(h, f, 0.0, -0.35 * arc, 0.48 * arc)
            else:
                u = (t - 0.75) / 0.25
                key_handle('thorax handle', f, 0.0, 0.0, -0.15 * (1 - u))
                key_handle('abdomen hnadle', f, 0.0, 0.0, -0.1 * (1 - u))
                for h in group_a + group_b:
                    key_handle(h, f, 0.0, 0.0, 0.0)

    def anim_groom():
        for f in range(1, 34):
            t = (f - 1) / 32.0
            for h in group_b + ['foreleg_2_handle_L', 'midleg_handle_L', 'hindleg_handle_L']:
                if h != 'foreleg_handle_R':
                    key_handle(h, f, 0.0, 0.0, 0.0)
            rub = math.sin(t * math.pi * 6.0)
            key_handle('foreleg_handle_L', f, -0.65, 1.35 + rub * 0.25, 0.65 + abs(rub) * 0.2)
            key_handle('foreleg_handle_R', f, 0.65, 1.35 - rub * 0.25, 0.65 + abs(rub) * 0.2)
            key_handle('pedipalp_handle_L', f, -0.05, 0.06 * rub, 0.14 + 0.05 * rub)
            key_handle('pedipalp_handle_R.', f, 0.05, -0.06 * rub, 0.14 - 0.05 * rub)
            key_handle('thorax handle', f, 0.0, 0.0, 0.05)
            key_handle('abdomen hnadle', f, 0.0, 0.0, math.sin(t * math.pi * 2.0) * 0.05)

    def anim_happy_dance():
        for f in range(1, 38):
            t = (f - 1) / 36.0
            w = math.sin(t * math.pi * 4.0)
            sway = math.sin(t * math.pi * 2.0) * 0.18
            for h in group_a + group_b:
                if 'foreleg_handle' not in h:
                    key_handle(h, f, 0.0, 0.0, 0.0)
            key_handle('foreleg_handle_L', f, -0.45, 1.2, 1.35 + w * 0.45)
            key_handle('foreleg_handle_R', f, 0.45, 1.2, 1.35 - w * 0.45)
            key_handle('thorax handle', f, sway, 0.0, 0.08 + abs(w) * 0.06)
            key_handle('abdomen hnadle', f, -sway * 1.4, 0.0, 0.10)
            key_handle('pedipalp_handle_L', f, 0.0, 0.0, 0.12 + w * 0.08)
            key_handle('pedipalp_handle_R.', f, 0.0, 0.0, 0.12 - w * 0.08)

    def anim_curl_sleep():
        for f in range(1, 42):
            t = (f - 1) / 40.0
            breath = math.sin(t * math.pi * 2.0) * 0.025
            key_handle('thorax handle', f, 0.0, 0.0, -0.26 + breath)
            key_handle('abdomen hnadle', f, 0.0, -0.25, -0.22 + breath)
            for hn in rest_locs:
                if 'leg' in hn:
                    base = rest_locs[hn]
                    key_handle(hn, f, -base.x * 0.35, -(base.y - 0.45) * 0.35, -0.02)

    sample_clip('Walk', 25, anim_walk)
    sample_clip('Idle', 49, anim_idle)
    sample_clip('Pounce', 21, anim_pounce)
    sample_clip('Groom', 33, anim_groom)
    sample_clip('HappyDance', 37, anim_happy_dance)
    sample_clip('CurlSleep', 41, anim_curl_sleep)

    for arm in armatures:
        for pb in arm.pose.bones:
            for c in list(pb.constraints):
                pb.constraints.remove(c)
            pb.rotation_mode = 'QUATERNION'
        arm.animation_data_clear()
        arm.animation_data_create()
        for clip_name, (_, clip_data) in sampled_clips.items():
            act = bpy.data.actions.new(name=f"{arm.name}__{clip_name}")
            arm.animation_data.action = act
            for pb_name, frames in clip_data[arm.name].items():
                pb = arm.pose.bones[pb_name]
                for f, loc, rot_q, scl in frames:
                    pb.location = loc
                    pb.rotation_quaternion = rot_q
                    pb.scale = scl
                    pb.keyframe_insert(data_path="location", frame=f)
                    pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
            track = arm.animation_data.nla_tracks.new()
            track.name = clip_name
            strip = track.strips.new(clip_name, 1, act)
            strip.name = clip_name
            arm.animation_data.action = None

    idle_data = sampled_clips['Idle'][1]
    for arm in armatures:
        for pb_name, frames in idle_data[arm.name].items():
            _, loc, rot_q, scl = frames[0]
            pb = arm.pose.bones[pb_name]
            pb.location = loc
            pb.rotation_quaternion = rot_q
            pb.scale = scl

    main_arm = bpy.data.objects.get('Armature')
    if main_arm:
        mw = main_arm.matrix_world.copy()
        main_arm.parent = None
        main_arm.matrix_world = mw

    to_delete = [o for o in bpy.data.objects if 'handle' in o.name.lower() or 'hnadle' in o.name.lower() or o.name in ('Circle', 'Plane', 'Text', 'Camera.001')]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in to_delete:
        obj.select_set(True)
    bpy.ops.object.delete()

    # Scale Black Widow uniformly to ~4.2 units so preview sheet & engine scale matches
    bw_meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    min_x, max_x, min_y, max_y, min_z, _ = eval_world_bounds(bw_meshes)
    span = max(max_x - min_x, max_y - min_y, 1e-4)
    sc = 4.2 / span
    if main_arm:
        main_arm.scale = (main_arm.scale.x * sc, main_arm.scale.y * sc, main_arm.scale.z * sc)
        main_arm.location.z -= min_z * sc

    out_path = os.path.join(OUT_DIR, "black_widow.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_yup=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    print(f"EXPORTED BLACK WIDOW (6 CLIPS): {out_path} ({os.path.getsize(out_path)} bytes)")


def normalize_insects():
    # 1. Housefly -> insect_fruit_fly.glb (apply parent transforms cleanly, split wings via bmesh without stretched edges)
    src_fly = os.path.join(DL_DIR, "housefly.glb")
    if os.path.exists(src_fly):
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=src_fly)
        strip_sketchfab_helpers()
        shrink_images(max_dim=512)
        fly_objs = [o for o in bpy.data.objects if o.type == 'MESH']
        clear_parent_and_apply(fly_objs)

        min_x, max_x, min_y, max_y, min_z, max_z = eval_world_bounds(fly_objs)
        cx, cy, cz = 0.5 * (min_x + max_x), 0.5 * (min_y + max_y), 0.5 * (min_z + max_z)
        sc = 2.0 / max(max_x - min_x, max_y - min_y, 1e-4)

        for o in fly_objs:
            for v in o.data.vertices:
                # Transform centered coords, then rotate +90 deg Z so -Y head points +X forward!
                nx = -(v.co.y - cy) * sc
                ny = (v.co.x - cx) * sc
                nz = (v.co.z - cz) * sc
                v.co = mathutils.Vector((-ny, nx, nz)) if False else mathutils.Vector((-(v.co.y - cy) * sc, (v.co.x - cx) * sc, (v.co.z - cz) * sc))
                # Wait: R_z(+PI/2)(dx, dy) = (-dy, dx). Head had dy < 0 -> -dy > 0 (+X forward!!). Left was dx < 0? Wait in RHS: -(-dx)=... wait R_z(+PI/2) puts -Y -> +X and +X -> +Y!
            o.data.update()

        wing_obj = bpy.data.objects.get('Object008_MultiMat_0d_0')
        if wing_obj:
            bpy.ops.object.select_all(action='DESELECT')
            wing_obj.select_set(True)
            bpy.context.view_layer.objects.active = wing_obj
            bpy.ops.object.duplicate()
            wing_r = bpy.context.active_object
            wing_r.name = "Wing_R"
            wing_l = wing_obj
            wing_l.name = "Wing_L"

            for obj, keep_pos in ((wing_l, True), (wing_r, False)):
                bm = bmesh.new()
                bm.from_mesh(obj.data)
                to_del = [v for v in bm.verts if (keep_pos and v.co.y < -0.01) or (not keep_pos and v.co.y > 0.01)]
                bmesh.ops.delete(bm, geom=to_del, context='VERTS')
                bm.to_mesh(obj.data)
                bm.free()
                obj.data.update()

                piv = bpy.data.objects.new(obj.name + "_Pivot", None)
                piv.location = (0.12, 0.08 if keep_pos else -0.08, 0.25)
                bpy.context.scene.collection.objects.link(piv)
                for v in obj.data.vertices:
                    v.co -= piv.location
                obj.parent = piv

                bpy.context.scene.frame_start = 1
                bpy.context.scene.frame_end = 13
                ys = 1.0 if keep_pos else -1.0
                for f in range(1, 14):
                    t = (f - 1) / 12.0
                    flap = math.sin(t * math.pi * 2.0) * 0.62
                    piv.rotation_euler = (ys * flap, 0.08 * math.cos(t * math.pi * 2.0), 0.0)
                    piv.keyframe_insert(data_path="rotation_euler", frame=f)

        out_fly = os.path.join(OUT_DIR, "insect_fruit_fly.glb")
        bpy.ops.export_scene.gltf(filepath=out_fly, export_format='GLB', export_animations=True, export_yup=True, export_materials='EXPORT')
        print(f"EXPORTED SKETCHFAB FLY: {out_fly} ({os.path.getsize(out_fly)} bytes)")

    # 2. Giant Peacock Moth -> insect_moth.glb (+Y forward -> rotate -PI/2 around Z so +X forward, unit span 2.4)
    src_moth = os.path.join(DL_DIR, "giant_peacock_moth.glb")
    if os.path.exists(src_moth):
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=src_moth)
        strip_sketchfab_helpers()
        shrink_images(max_dim=768)
        arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
        meshes = [o for o in bpy.data.objects if o.type == 'MESH']
        min_x, max_x, min_y, max_y, min_z, max_z = eval_world_bounds(meshes)
        sc = 2.4 / max(max_x - min_x, max_y - min_y, 1e-4)
        if arm:
            root_top = arm
            while root_top.parent is not None:
                root_top = root_top.parent
            piv = bpy.data.objects.new("MothOrient", None)
            bpy.context.scene.collection.objects.link(piv)
            piv.rotation_euler = (0, 0, -math.pi * 0.5)
            piv.scale = (sc, sc, sc)
            root_top.parent = piv
        out_moth = os.path.join(OUT_DIR, "insect_moth.glb")
        bpy.ops.export_scene.gltf(filepath=out_moth, export_format='GLB', export_animations=True, export_yup=True, export_materials='EXPORT')
        print(f"EXPORTED SKETCHFAB MOTH: {out_moth} ({os.path.getsize(out_moth)} bytes)")

    # 3. Firefly -> insect_firefly.glb (flatten horizontal + orient +X forward + scale 2.0)
    src_ff = os.path.join(DL_DIR, "firefly.glb")
    if os.path.exists(src_ff):
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=src_ff)
        strip_sketchfab_helpers()
        shrink_images(max_dim=512)
        glow_mat = bpy.data.materials.get('glow')
        if glow_mat and glow_mat.use_nodes:
            bsdf = next((n for n in glow_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf and 'Emission Color' in bsdf.inputs:
                bsdf.inputs['Emission Color'].default_value = (0.75, 1.0, 0.25, 1.0)
                bsdf.inputs['Emission Strength'].default_value = 3.5

        arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
        meshes = [o for o in bpy.data.objects if o.type == 'MESH']
        min_x, max_x, min_y, max_y, min_z, max_z = eval_world_bounds(meshes)
        cx, cy, cz = 0.5 * (min_x + max_x), 0.5 * (min_y + max_y), 0.5 * (min_z + max_z)
        sc = 2.0 / max(max_x - min_x, max_y - min_y, max_z - min_z, 1e-4)

        if arm:
            root_top = arm
            while root_top.parent is not None:
                root_top = root_top.parent
            # Firefly raw orientation: -Y = head, +Y = abdomen/lantern, +-X = wings, +Z = up.
            # Rotate +PI/2 around Z only so -Y head points +X forward cleanly on horizontal plane!
            piv = bpy.data.objects.new("FireflyOrient", None)
            bpy.context.scene.collection.objects.link(piv)
            piv.rotation_euler = (0.0, 0.0, math.pi * 0.5)
            piv.scale = (sc, sc, sc)
            root_top.parent = piv
            # Center horizontally
            root_top.location = (root_top.location.x - cx, root_top.location.y - cy, root_top.location.z - cz)

        out_ff = os.path.join(OUT_DIR, "insect_firefly.glb")
        bpy.ops.export_scene.gltf(filepath=out_ff, export_format='GLB', export_animations=True, export_yup=True, export_materials='EXPORT')
        print(f"EXPORTED SKETCHFAB FIREFLY: {out_ff} ({os.path.getsize(out_ff)} bytes)")


if __name__ == '__main__':
    normalize_jumping_spider()
    normalize_wolf_spider()
    add_clips_black_widow()
    normalize_insects()
