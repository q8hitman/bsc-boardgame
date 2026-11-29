"""The survival show's contestant: a cartoon duck in the club's style (big round head, long bill, big oval eyes, a
slim body) wearing the show tracksuit, with the club characters' hair and accessories as separate pieces.

Built from smooth primitives (no sculpt), rigged Roblox-R15 style: every body part is a rigid piece weighted 100% to
one bone, so it never tears and animates cleanly in three.js. Exports public/assets/show/duck.glb with the
animations (Idle, Run, Push, Grab, Stun, Jump, Fall, Win).

  blender -b --factory-startup --python-exit-code 1 -P tools/blender/show_duck.py -- --out public/assets/show/duck.glb [--blend x.blend] [--review dir]

Blender 5.2. Front is -Y, up is +Z (glTF export turns that into +Z front, +Y up for three.js).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


OUT = arg("--out", "public/assets/show/duck.glb")
BLEND = arg("--blend")
REVIEW = arg("--review")

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

MATS = {}


def mat(name, rgb):
    """flat colour materials; three.js replaces them by name with its own cel-shaded ones"""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        bsdf.inputs["Roughness"].default_value = 0.6
    MATS[name] = m
    return m


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


M_SKIN = mat("skin", srgb("#ffd23f"))
M_BILL = mat("bill", srgb("#ff8a1e"))
M_EYE = mat("eye", srgb("#ffffff"))
M_PUPIL = mat("pupil", srgb("#1b1440"))
M_SUIT = mat("suit", srgb("#169e86"))
M_TRIM = mat("trim", srgb("#ffffff"))
M_SHOE = mat("shoe", srgb("#f4f4f4"))
M_SOLE = mat("sole", srgb("#1b1440"))
M_HAIR = mat("hair", srgb("#ffe7a0"))
M_ACC = mat("acc", srgb("#e8202f"))
M_ACC2 = mat("acc2", srgb("#7a4cd6"))


def new_obj(name, bm, material, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def sphere(name, material, r=1.0, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), seg=28, rings=18):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), Vector(scale)), verts=bm.verts)
    return new_obj(name, bm, material)


def tube(name, material, p0, p1, r0, r1, seg=18, caps=True):
    """a tapered rounded limb from p0 to p1 (capsule-ish: hemispherical caps)"""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    length = d.length
    bm = bmesh.new()
    rings = 10
    # profile: cap at the bottom, the straight part, cap at the top
    prof = []
    for i in range(rings + 1):
        a = -math.pi / 2 + (math.pi / 2) * i / rings
        prof.append((r0 * math.cos(a), r0 * math.sin(a)))
    for i in range(1, 6):
        t = i / 6
        prof.append((r0 + (r1 - r0) * t, length * t))
    for i in range(rings + 1):
        a = (math.pi / 2) * i / rings
        prof.append((r1 * math.cos(a), length + r1 * math.sin(a)))
    rows = []
    for (rr, zz) in prof:
        row = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            row.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), zz)))
        rows.append(row)
    for i in range(len(rows) - 1):
        for j in range(seg):
            a, b = rows[i][j], rows[i][(j + 1) % seg]
            c, e = rows[i + 1][(j + 1) % seg], rows[i + 1][j]
            if len({a, b, c, e}) == 4:
                try:
                    bm.faces.new((a, b, c, e))
                except ValueError:
                    pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation(p0) @ rot.to_matrix().to_4x4(), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material)


def torus(name, material, R, r, loc, rot=(0, 0, 0), scale=(1, 1, 1), seg=32, sides=10):
    bm = bmesh.new()
    verts = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ring = []
        for j in range(sides):
            b = 2 * math.pi * j / sides
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            z = r * math.sin(b)
            ring.append(bm.verts.new((x, y, z)))
        verts.append(ring)
    for i in range(seg):
        for j in range(sides):
            bm.faces.new((verts[i][j], verts[(i + 1) % seg][j], verts[(i + 1) % seg][(j + 1) % sides], verts[i][(j + 1) % sides]))
    bmesh.ops.transform(bm, matrix=Matrix.LocRotScale(Vector(loc), Euler(rot).to_quaternion(), Vector(scale)), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material)


def lathe(name, material, prof, loc=(0, 0, 0), seg=28, scale=(1, 1, 1)):
    """revolve (radius, z) points round Z"""
    bm = bmesh.new()
    rows = []
    for (rr, zz) in prof:
        rows.append([bm.verts.new((rr * math.cos(2 * math.pi * j / seg), rr * math.sin(2 * math.pi * j / seg), zz)) for j in range(seg)])
    for i in range(len(rows) - 1):
        for j in range(seg):
            bm.faces.new((rows[i][j], rows[i][(j + 1) % seg], rows[i + 1][(j + 1) % seg], rows[i + 1][j]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.transform(bm, matrix=Matrix.LocRotScale(Vector(loc), Euler((0, 0, 0)).to_quaternion(), Vector(scale)), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material)


def keep_where(ob, test):
    """delete the vertices for which test(co) is False (to cut caps out of spheres)"""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not test(v.co)], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()


def tuck_where(ob, test, centre, k=0.82):
    """pull the vertices where test(co) is False inside the head (towards centre, to k of the head radius): the
    faces then cross the skin, so the edge of the hair is a smooth line on the head instead of a jagged cut"""
    c = Vector(centre)
    for v in ob.data.vertices:
        if not test(v.co):
            d = v.co - c
            v.co = c + d.normalized() * (HEAD_R * k)


def solidify(ob, t):
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness = t
    m.offset = 1


def join(name, objs):
    for o in bpy.context.view_layer.objects.selected:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.convert(target="MESH")
        bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


# ---------------------------------------------------------------- proportions (metres)
# from the user's reference sheet: a cartoon duck with a round head on a short neck, a wide flat bill with a smile,
# big eyes under confident brows, feather tufts; an open tracksuit jacket over a white tee, white stripes down the
# arms and legs, yellow four-fingered hands, a little tail, white sneakers
HEAD_Z = 1.39
HEAD_R = 0.345
SHOULDER = (0.285, 0.0, 1.0)
HIP = (0.11, 0.0, 0.6)
rad = math.radians

parts = {}  # bone name -> list of objects (rigid)


def add(bone, ob):
    parts.setdefault(bone, []).append(ob)
    return ob


# ---- head: round, the lower face fuller (cheeks), on a short neck
add("head", sphere("head_ball", M_SKIN, HEAD_R, (0, 0, HEAD_Z), (1.0, 0.95, 1.0), seg=36, rings=24))
for sd in (-1, 1):
    add("head", sphere(f"cheek_{sd}", M_SKIN, 1, (sd * 0.13, -0.12, HEAD_Z - 0.12), (0.18, 0.19, 0.155), seg=24, rings=16))
    # feather tufts behind the cheeks
    for k in range(2):
        add("head", sphere(f"cheekfeather_{sd}_{k}", M_SKIN, 1, (sd * (0.3 + 0.03 * k), 0.08 + 0.05 * k, HEAD_Z - 0.15 - 0.05 * k), (0.035, 0.03, 0.08), rot=(rad(-30), 0, sd * rad(-55 - 15 * k)), seg=10, rings=8))
add("head", tube("neck", M_SKIN, (0, 0, 1.04), (0, 0, 1.14), 0.1, 0.1, seg=16))
# the bill: wide and flat with rounded ends, the lower beak under it so the mouth line smiles, two nostrils
add("head", sphere("bill_top", M_BILL, 1, (0, -0.35, HEAD_Z - 0.12), (0.25, 0.22, 0.075), rot=(rad(-6), 0, 0), seg=30, rings=14))
add("head", sphere("bill_low", M_BILL, 1, (0, -0.31, HEAD_Z - 0.185), (0.2, 0.17, 0.05), rot=(rad(10), 0, 0), seg=26, rings=12))
for sd in (-1, 1):
    add("head", sphere(f"nostril_{sd}", M_PUPIL, 1, (sd * 0.05, -0.5, HEAD_Z - 0.085), (0.018, 0.012, 0.009), seg=8, rings=6))
    # smile corners (darker orange dimples)
    add("head", sphere(f"smile_{sd}", M_SOLE, 1, (sd * 0.22, -0.29, HEAD_Z - 0.155), (0.022, 0.02, 0.013), seg=8, rings=6))
# big eyes, the pupils looking straight on, a shine; dark brows angled down to the middle (a confident look)
for sd in (-1, 1):
    add("head", sphere(f"eye_{sd}", M_EYE, 1, (sd * 0.115, -0.28, HEAD_Z + 0.055), (0.095, 0.06, 0.12), rot=(0, 0, sd * rad(-10)), seg=24, rings=16))
    add("head", sphere(f"pupil_{sd}", M_PUPIL, 1, (sd * 0.108, -0.333, HEAD_Z + 0.045), (0.05, 0.022, 0.066), rot=(0, 0, sd * rad(-10)), seg=18, rings=12))
    add("head", sphere(f"shine_{sd}", M_EYE, 1, (sd * 0.092, -0.352, HEAD_Z + 0.075), (0.015, 0.009, 0.019), seg=10, rings=8))
    add("head", tube(f"brow_{sd}", M_PUPIL, (sd * 0.05, -0.3, HEAD_Z + 0.195), (sd * 0.19, -0.255, HEAD_Z + 0.205), 0.017, 0.013, seg=8))

# ---- body: an open jacket (teal) over a white tee, a stand-up collar, a pocket, the hem; the trousers' top
add("chest", lathe("jacket", M_SUIT, [(0.0, 0.0), (0.24, 0.0), (0.275, 0.04), (0.29, 0.18), (0.295, 0.3), (0.27, 0.38), (0.17, 0.43), (0.0, 0.44)], loc=(0, 0, 0.6), scale=(1, 0.8, 1)))
add("chest", sphere("tee", M_TRIM, 1, (0, -0.228, 0.84), (0.11, 0.022, 0.19), seg=20, rings=14))
for sd in (-1, 1):
    # the open jacket's front edges framing the tee
    add("chest", tube(f"lapel_{sd}", M_SUIT, (sd * 0.12, -0.215, 0.63), (sd * 0.105, -0.19, 1.0), 0.03, 0.028, seg=10))
add("chest", torus("collar", M_SUIT, 0.13, 0.042, (0, 0.02, 1.03), scale=(1.05, 0.92, 1)))
add("chest", torus("tee_neck", M_TRIM, 0.1, 0.018, (0, 0.0, 1.02), scale=(1.0, 0.9, 1)))
add("chest", sphere("pocket", M_SUIT, 1, (0.18, -0.215, 0.92), (0.06, 0.014, 0.045), seg=12, rings=8))
add("chest", torus("hem", M_SUIT, 0.243, 0.03, (0, 0, 0.62), scale=(1, 0.8, 1)))
add("hips", lathe("trousers_top", M_SUIT, [(0.0, 0.0), (0.2, 0.0), (0.245, 0.05), (0.26, 0.14), (0.0, 0.14)], loc=(0, 0, 0.5), scale=(1, 0.8, 1)))
# a little duck tail poking out at the back
add("hips", sphere("tail", M_SKIN, 1, (0, 0.25, 0.6), (0.07, 0.11, 0.05), rot=(rad(-35), 0, 0), seg=14, rings=10))

# ---- arms: sleeves with a white stripe down the outside, a cuff, a four-fingered yellow hand
for sd, s in ((-1, "R"), (1, "L")):
    sx = sd * SHOULDER[0]
    up0, up1 = (sx, 0, 1.03), (sx + sd * 0.07, 0.0, 0.8)
    lo1 = (sx + sd * 0.1, -0.02, 0.6)
    add(f"upper_arm.{s}", tube(f"sleeve_up_{s}", M_SUIT, up0, up1, 0.085, 0.074))
    add(f"upper_arm.{s}", tube(f"stripe_up_{s}", M_TRIM, (up0[0] + sd * 0.078, 0, 0.98), (up1[0] + sd * 0.068, 0, 0.8), 0.016, 0.016, seg=8))
    add(f"lower_arm.{s}", tube(f"sleeve_low_{s}", M_SUIT, up1, lo1, 0.073, 0.066))
    add(f"lower_arm.{s}", tube(f"stripe_low_{s}", M_TRIM, (up1[0] + sd * 0.068, 0, 0.8), (lo1[0] + sd * 0.062, -0.02, 0.62), 0.015, 0.015, seg=8))
    add(f"lower_arm.{s}", torus(f"cuff_{s}", M_SUIT, 0.062, 0.02, lo1, rot=(0, sd * rad(-8), 0)))
    hx, hz = lo1[0] + sd * 0.01, 0.54
    add(f"lower_arm.{s}", sphere(f"palm_{s}", M_SKIN, 1, (hx, -0.025, hz), (0.058, 0.042, 0.06), seg=16, rings=12))
    for k, dx in enumerate((-0.03, 0.0, 0.03)):
        add(f"lower_arm.{s}", tube(f"finger_{s}_{k}", M_SKIN, (hx + dx, -0.025, hz - 0.03), (hx + dx * 1.3, -0.035, hz - 0.1), 0.016, 0.014, seg=8))
    add(f"lower_arm.{s}", tube(f"thumb_{s}", M_SKIN, (hx - sd * 0.02, -0.05, hz), (hx - sd * 0.035, -0.08, hz - 0.05), 0.017, 0.015, seg=8))

# ---- legs: straight trousers with a white stripe down the outside, cuffs, chunky white sneakers
M_SOLE2 = mat("sole2", srgb("#d6d6e0"))
for sd, s in ((-1, "R"), (1, "L")):
    hx = sd * HIP[0]
    add(f"thigh.{s}", tube(f"thigh_{s}", M_SUIT, (hx, 0, 0.58), (hx, 0, 0.33), 0.095, 0.088))
    add(f"thigh.{s}", tube(f"stripe_th_{s}", M_TRIM, (hx + sd * 0.09, 0, 0.56), (hx + sd * 0.084, 0, 0.34), 0.016, 0.016, seg=8))
    add(f"shin.{s}", tube(f"shin_{s}", M_SUIT, (hx, 0, 0.33), (hx, 0, 0.13), 0.087, 0.084))
    add(f"shin.{s}", tube(f"stripe_sh_{s}", M_TRIM, (hx + sd * 0.083, 0, 0.33), (hx + sd * 0.08, 0, 0.15), 0.016, 0.016, seg=8))
    add(f"shin.{s}", torus(f"ankle_{s}", M_SUIT, 0.08, 0.022, (hx, 0, 0.13)))
    add(f"shin.{s}", sphere(f"shoe_{s}", M_SHOE, 1, (hx, -0.05, 0.07), (0.092, 0.165, 0.07), seg=22, rings=12))
    add(f"shin.{s}", sphere(f"sole_{s}", M_SOLE2, 1, (hx, -0.05, 0.028), (0.096, 0.17, 0.03), seg=22, rings=8))

# ---------------------------------------------------------------- hair and accessories (one set per look, all on the head bone)
HAIR = {}


def hair(look, ob):
    HAIR.setdefault(look, []).append(ob)
    return ob


def hair_cap(look, back=0.02, up=0.03, k=1.06, low=0.0, fringe=True):
    """the hair over the top and back of the head: a slightly bigger sphere cut along a smooth hairline that rises
    towards the face (high on the forehead, down to the nape at the back), with a soft fringe of locks in front"""
    cz = HEAD_Z + up
    ob = sphere(f"hair_{look}_cap", M_HAIR, HEAD_R * k, (0, back, cz), (1.0, 0.98, 1.0), seg=40, rings=28)
    # hairline height (above the centre) as a function of how far forward the point is (y < 0 = the face side)
    tuck_where(ob, lambda co: (co.z - cz) > 0.1 + 0.42 * max(0.0, -(co.y - back)) - 0.28 * max(0.0, co.y - back) - low, (0, back, cz))
    hair(look, ob)
    if fringe:
        # a few soft locks over the forehead
        for i, (x, rz) in enumerate(((-0.13, 0.5), (-0.045, 0.15), (0.045, -0.15), (0.13, -0.5))):
            hair(look, sphere(f"hair_{look}_lock_{i}", M_HAIR, 1, (x, -0.235, HEAD_Z + 0.255), (0.07, 0.035, 0.085), rot=(math.radians(40), rz, 0), seg=16, rings=10))
    return ob


def bow(look, material, loc, s=1.0):
    for sd in (-1, 1):
        hair(look, sphere(f"hair_{look}_bow_{sd}", material, 1, (loc[0] + sd * 0.1 * s, loc[1], loc[2]), (0.1 * s, 0.045 * s, 0.075 * s), rot=(0, sd * math.radians(-20), 0), seg=16, rings=10))
    hair(look, sphere(f"hair_{look}_knot", material, 0.04 * s, loc, seg=12, rings=8))


# ponytail (فايزة): cap, a ponytail swinging back, a scrunchie, sunglasses up on the head
hair_cap("pony")
# the ponytail: a full lock that springs up and back from high on the head, then curls down (overlapping blobs
# along a curve, fattest near the band)
for i in range(7):
    t = i / 6
    y = 0.3 + 0.2 * math.sin(t * math.pi * 0.75)
    z = HEAD_Z + 0.24 + 0.05 * math.sin(t * math.pi) - 0.42 * t * t
    r = 0.105 - 0.055 * t
    hair("pony", sphere(f"hair_pony_lock_{i}", M_HAIR, 1, (0, y, z), (r * 1.15, r, r * 1.25), rot=(math.radians(-30 * t), 0, 0), seg=18, rings=12))
hair("pony", torus("hair_pony_band", M_ACC, 0.07, 0.026, (0, 0.29, HEAD_Z + 0.25), rot=(math.radians(75), 0, 0)))
for sd in (-1, 1):
    hair("pony", torus(f"hair_pony_glass_{sd}", M_ACC2, 0.05, 0.012, (sd * 0.07, -0.13, HEAD_Z + 0.3), rot=(math.radians(-55), 0, 0)))

# long hair with a big bow (تيما red, روان pink)
hair_cap("long", back=0.03, k=1.08, low=0.2)
hair("long", sphere("hair_long_back", M_HAIR, 1, (0, 0.16, HEAD_Z - 0.2), (0.33, 0.18, 0.3), seg=24, rings=16))
for sd in (-1, 1):
    hair("long", sphere(f"hair_long_side_{sd}", M_HAIR, 1, (sd * 0.27, 0.02, HEAD_Z - 0.12), (0.09, 0.14, 0.26), seg=18, rings=12))
bow("long", M_ACC, (0, 0.02, HEAD_Z + 0.36), 1.25)

# cap (علي): a backwards baseball cap
cap = hair("cap", sphere("hair_cap_crown", M_ACC, HEAD_R * 1.08, (0, 0.03, HEAD_Z + 0.04), (1, 1, 0.95), seg=56, rings=40))
tuck_where(cap, lambda co: co.z > HEAD_Z + 0.2 - 0.5 * max(0.0, co.y + 0.05), (0, 0.03, HEAD_Z + 0.04))
hair("cap", sphere("hair_cap_brim", M_ACC, 1, (0, 0.4, HEAD_Z + 0.02), (0.22, 0.2, 0.022), rot=(math.radians(-18), 0, 0), seg=24, rings=8))
hair("cap", sphere("hair_cap_button", M_ACC, 0.028, (0, 0.03, HEAD_Z + 0.4), seg=10, rings=6))
for i, (x, rz) in enumerate(((-0.05, 0.45), (0.0, 0.0), (0.05, -0.45))):
    hair("cap", sphere(f"hair_cap_tuft_{i}", M_HAIR, 1, (x, -0.24, HEAD_Z + 0.26), (0.045, 0.035, 0.1), rot=(rad(-35), rz, 0), seg=12, rings=10))

# short tuft (أحمد): a little crest of feathers
for i, (x, rz) in enumerate(((-0.06, 0.4), (0.0, 0.0), (0.06, -0.4))):
    hair("tuft", sphere(f"hair_tuft_{i}", M_HAIR, 1, (x, 0.02, HEAD_Z + 0.36), (0.04, 0.04, 0.11), rot=(math.radians(-15), rz, 0), seg=12, rings=10))

# big curly hair with a bow (حوراء)
for i in range(14):
    a = 2 * math.pi * i / 14
    hair("curly", sphere(f"hair_curly_{i}", M_HAIR, 0.13, (math.cos(a) * 0.3, 0.06 + math.sin(a) * 0.12 + 0.1, HEAD_Z + 0.05 + math.sin(a * 2) * 0.12), seg=16, rings=10))
for i in range(6):
    a = 2 * math.pi * i / 6
    hair("curly", sphere(f"hair_curly_top_{i}", M_HAIR, 0.12, (math.cos(a) * 0.16, 0.05 + math.sin(a) * 0.1, HEAD_Z + 0.28), seg=16, rings=10))
bow("curly", M_ACC, (0.12, -0.05, HEAD_Z + 0.37), 1.0)

# a hijab (for the characters who wear one): a smooth hood round the head and down to the shoulders
hood = hair("hijab", sphere("hair_hijab_hood", M_ACC, HEAD_R * 1.09, (0, 0.02, HEAD_Z + 0.01), (1.0, 1.0, 1.04), seg=36, rings=24))
tuck_where(hood, lambda co: not (co.y < -0.1 and co.z < HEAD_Z + 0.24 and co.z > HEAD_Z - 0.28), (0, 0.02, HEAD_Z + 0.01))
hair("hijab", lathe("hair_hijab_drape", M_ACC, [(0.12, 0.0), (0.2, -0.02), (0.29, -0.14), (0.3, -0.2)], loc=(0, 0.0, HEAD_Z - 0.2), scale=(1, 0.85, 1)))

# ---------------------------------------------------------------- join each bone's pieces into one mesh
body_objs = {}
for bone, objs in parts.items():
    body_objs[bone] = join(f"body_{bone.replace('.', '_')}", objs)
hair_objs = {}
for look, objs in HAIR.items():
    hair_objs[look] = join(f"hair_{look}", objs)

# ---------------------------------------------------------------- the rig: R15-style bones, each part rigid
arm_data = bpy.data.armatures.new("rig")
rig = bpy.data.objects.new("rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
B = {}


def bone(name, head_pt, tail_pt, parent=None):
    b = arm_data.edit_bones.new(name)
    b.head = head_pt
    b.tail = tail_pt
    if parent:
        b.parent = B[parent]
    B[name] = b
    return b


bone("root", (0, 0, 0), (0, 0.3, 0))
bone("hips", (0, 0, 0.56), (0, 0, 0.66), "root")
bone("chest", (0, 0, 0.66), (0, 0, 1.08), "hips")
bone("head", (0, 0, 1.08), (0, 0, 1.6), "chest")
for sd, s in ((-1, "R"), (1, "L")):
    sx = sd * SHOULDER[0]
    bone(f"upper_arm.{s}", (sx, 0, 1.03), (sx + sd * 0.07, 0, 0.8), "chest")
    bone(f"lower_arm.{s}", (sx + sd * 0.07, 0, 0.8), (sx + sd * 0.11, -0.03, 0.5), f"upper_arm.{s}")
    hx = sd * HIP[0]
    bone(f"thigh.{s}", (hx, 0, 0.58), (hx, 0, 0.33), "hips")
    bone(f"shin.{s}", (hx, 0, 0.33), (hx, 0, 0.06), f"thigh.{s}")
bpy.ops.object.mode_set(mode="OBJECT")


def skin_to(ob, bone_name):
    vg = ob.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    ob.parent = rig
    mod = ob.modifiers.new("rig", "ARMATURE")
    mod.object = rig


def bake_colours(ob):
    """material colours -> a per-corner colour attribute (linear), so the body can share one material"""
    me = ob.data
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    cols = [tuple(m.diffuse_color) if m else (1, 1, 1, 1) for m in me.materials]
    for poly in me.polygons:
        c = cols[poly.material_index] if poly.material_index < len(cols) else (1, 1, 1, 1)
        for li in poly.loop_indices:
            attr.data[li].color = c
    me.color_attributes.active_color = attr


for bn, ob in body_objs.items():
    vg = ob.vertex_groups.new(name=bn)
    vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    bake_colours(ob)
body = join("body", list(body_objs.values()))
body.data.materials.clear()
body.data.materials.append(mat("body", (1, 1, 1)))
body.parent = rig
mod = body.modifiers.new("rig", "ARMATURE")
mod.object = rig
for look, ob in hair_objs.items():
    skin_to(ob, "head")
body_objs = {"body": body}

# ---------------------------------------------------------------- animations (pose-bone rotations, euler)
for pb in rig.pose.bones:
    pb.rotation_mode = "XYZ"


def act(name, length, keys, loop=True):
    """keys: {frame: {bone: (rx, ry, rz) degrees or ('loc', x, y, z)}}"""
    a = bpy.data.actions.new(name)
    a.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = a
    for pb in rig.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    for f in sorted(keys):
        for bn, v in keys[f].items():
            pb = rig.pose.bones[bn]
            if v[0] == "loc":
                pb.location = v[1:]
                pb.keyframe_insert("location", frame=f)
            else:
                pb.rotation_euler = tuple(math.radians(x) for x in v)
                pb.keyframe_insert("rotation_euler", frame=f)
    a.frame_range = (1, length)
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, a)
    strip.name = name
    rig.animation_data.action = None
    return a


Z = (0, 0, 0)
# Idle: breathing, arms hang loose
act("Idle", 60, {
    1: {"chest": (0, 0, 0), "head": (0, 0, 0), "upper_arm.L": (0, 0, 6), "upper_arm.R": (0, 0, -6), "hips": ("loc", 0, 0, 0)},
    31: {"chest": (3, 0, 0), "head": (-3, 0, 2), "upper_arm.L": (0, 0, 9), "upper_arm.R": (0, 0, -9), "hips": ("loc", 0, 0, -0.01)},
    60: {"chest": (0, 0, 0), "head": (0, 0, 0), "upper_arm.L": (0, 0, 6), "upper_arm.R": (0, 0, -6), "hips": ("loc", 0, 0, 0)},
})
# Run: 16-frame cycle, leaning forward, arms pumping, a bounce
run = {}
for f, ph in ((1, 0), (5, 1), (9, 2), (13, 3), (17, 0)):
    sgn = 1 if ph in (0, 1) else -1
    mid = ph in (1, 3)
    run[f] = {
        "hips": ("loc", 0, 0, 0.05 if mid else 0.0),
        "chest": (12, 0, -6 * sgn),
        "head": (-8, 0, 4 * sgn),
        "thigh.L": (-45 * sgn if not mid else 0, 0, 0),
        "thigh.R": (45 * sgn if not mid else 0, 0, 0),
        "shin.L": (55 if (mid and ph == 1) or (not mid and sgn < 0) else 10, 0, 0),
        "shin.R": (55 if (mid and ph == 3) or (not mid and sgn > 0) else 10, 0, 0),
        "upper_arm.L": (50 * sgn if not mid else 0, 0, 10),
        "upper_arm.R": (-50 * sgn if not mid else 0, 0, -10),
        "lower_arm.L": (-50, 0, 0),
        "lower_arm.R": (-50, 0, 0),
    }
act("Run", 17, run)
# Push: a two-handed shove (wind up, thrust, hold, back)
act("Push", 12, {
    1: {"chest": (0, 0, 0), "upper_arm.L": (0, 0, 6), "upper_arm.R": (0, 0, -6), "lower_arm.L": Z, "lower_arm.R": Z},
    3: {"chest": (-10, 0, 0), "upper_arm.L": (-60, 0, 20), "upper_arm.R": (-60, 0, -20), "lower_arm.L": (-90, 0, 0), "lower_arm.R": (-90, 0, 0)},
    6: {"chest": (22, 0, 0), "upper_arm.L": (-95, 0, 8), "upper_arm.R": (-95, 0, -8), "lower_arm.L": (0, 0, 0), "lower_arm.R": (0, 0, 0)},
    9: {"chest": (18, 0, 0), "upper_arm.L": (-90, 0, 8), "upper_arm.R": (-90, 0, -8), "lower_arm.L": (0, 0, 0), "lower_arm.R": (0, 0, 0)},
    12: {"chest": (0, 0, 0), "upper_arm.L": (0, 0, 6), "upper_arm.R": (0, 0, -6), "lower_arm.L": Z, "lower_arm.R": Z},
}, loop=False)
# Grab: arms out holding on, leaning back, a struggle
act("Grab", 20, {
    1: {"chest": (-8, 0, 4), "upper_arm.L": (-80, 0, 25), "upper_arm.R": (-80, 0, -25), "lower_arm.L": (-25, 0, 0), "lower_arm.R": (-25, 0, 0)},
    11: {"chest": (-12, 0, -4), "upper_arm.L": (-85, 0, 30), "upper_arm.R": (-75, 0, -20), "lower_arm.L": (-30, 0, 0), "lower_arm.R": (-20, 0, 0)},
    20: {"chest": (-8, 0, 4), "upper_arm.L": (-80, 0, 25), "upper_arm.R": (-80, 0, -25), "lower_arm.L": (-25, 0, 0), "lower_arm.R": (-25, 0, 0)},
})
# Stun: knocked about, arms flailing
act("Stun", 12, {
    1: {"chest": (-15, 0, 12), "head": (0, 0, -15), "upper_arm.L": (30, 0, 120), "upper_arm.R": (-30, 0, -100)},
    7: {"chest": (-12, 0, -12), "head": (0, 0, 15), "upper_arm.L": (-30, 0, 100), "upper_arm.R": (30, 0, -120)},
    12: {"chest": (-15, 0, 12), "head": (0, 0, -15), "upper_arm.L": (30, 0, 120), "upper_arm.R": (-30, 0, -100)},
})
# Jump: tucked legs, arms up
act("Jump", 10, {
    1: {"thigh.L": (-40, 0, 0), "thigh.R": (-20, 0, 0), "shin.L": (70, 0, 0), "shin.R": (50, 0, 0), "upper_arm.L": (-20, 0, 70), "upper_arm.R": (-20, 0, -70)},
    10: {"thigh.L": (-40, 0, 0), "thigh.R": (-20, 0, 0), "shin.L": (70, 0, 0), "shin.R": (50, 0, 0), "upper_arm.L": (-20, 0, 70), "upper_arm.R": (-20, 0, -70)},
})
# Fall: knocked flat on the back (for the moment it's caught)
act("Fall", 10, {
    1: {"root": (0, 0, 0), "upper_arm.L": (0, 0, 6), "upper_arm.R": (0, 0, -6)},
    10: {"root": (-80, 0, 0), "upper_arm.L": (0, 0, 80), "upper_arm.R": (0, 0, -80), "thigh.L": (-30, 0, 10), "thigh.R": (-10, 0, -10)},
}, loop=False)
# Win: jumping with both arms up
act("Win", 20, {
    1: {"hips": ("loc", 0, 0, 0), "upper_arm.L": (0, 0, 160), "upper_arm.R": (0, 0, -160), "head": (-10, 0, 0)},
    10: {"hips": ("loc", 0, 0, 0.18), "upper_arm.L": (0, 0, 175), "upper_arm.R": (0, 0, -175), "head": (-15, 0, 0), "thigh.L": (-30, 0, 0), "thigh.R": (-30, 0, 0), "shin.L": (60, 0, 0), "shin.R": (60, 0, 0)},
    20: {"hips": ("loc", 0, 0, 0), "upper_arm.L": (0, 0, 160), "upper_arm.R": (0, 0, -160), "head": (-10, 0, 0)},
})
for pb in rig.pose.bones:
    pb.rotation_euler = (0, 0, 0)
    pb.location = (0, 0, 0)

# ---------------------------------------------------------------- review and export
if REVIEW:
    sys.path.append(os.path.expanduser("~/.claude/skills/blender-expert/scripts"))
    import bx_review
    # a review with one look on (the ponytail)
    for look, ob in hair_objs.items():
        ob.hide_render = look != "pony"
        ob.hide_viewport = look != "pony"
    vis = [body, hair_objs["pony"]]
    print("REVIEW", bx_review.review(vis, os.path.abspath(REVIEW), views=("front", "right", "threequarter", "back"), modes=("silhouette", "matcap")))
    for ob in hair_objs.values():
        ob.hide_render = ob.hide_viewport = False

if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))

os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=os.path.abspath(OUT),
    export_format="GLB",
    export_apply=True,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_skins=True,
    export_yup=True,
    export_materials="EXPORT",
    export_vertex_color="ACTIVE",
)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in list(body_objs.values()) + list(hair_objs.values()))
print("RESULT", {"out": OUT, "size": os.path.getsize(os.path.abspath(OUT)), "tris_all_parts": tris, "looks": list(hair_objs)})
