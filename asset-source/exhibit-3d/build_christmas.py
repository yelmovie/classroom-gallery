"""Build the classroom Christmas diorama from editable Blender geometry.

Run in Blender background mode. Add -- --preview to render the overview in .work.
The source keeps individual parts. The GLB batches the static meshes by material
and exports each artwork anchor and camera marker as a named empty.
"""
from collections import defaultdict
from math import cos, pi, sin
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "asset-source" / "exhibit-3d" / "christmas-v1.blend"
EXPORT = ROOT / "public" / "exhibit-3d" / "assets" / "christmas-v1.glb"
RNG = random.Random(9826)
MARKERS = []
WORLD = None


def reset():
    global WORLD
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    WORLD = bpy.context.scene.collection


def group(name):
    collection = bpy.data.collections.new(name)
    WORLD.children.link(collection)
    return collection


def linear(color):
    values = [int(color[index:index + 2], 16) / 255 for index in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in values)


def material(name, color, glow=0):
    rgba = (*linear(color), 1)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    node = mat.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value = rgba
    node.inputs["Roughness"].default_value = 0.88
    node.inputs["Specular IOR Level"].default_value = 0.23
    if glow:
        node.inputs["Emission Color"].default_value = rgba
        node.inputs["Emission Strength"].default_value = glow
    return mat


def mesh(collection, name, vertices, faces, mats, face_indices=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    collection.objects.link(obj)
    for mat in mats:
        data.materials.append(mat)
    if face_indices is not None:
        for face, index in zip(data.polygons, face_indices):
            face.material_index = index
    return obj


def profile_ccw(points):
    pairs = zip(points, points[1:] + points[:1])
    return points if sum(x * v - y * u for (x, y), (u, v) in pairs) > 0 else points[::-1]


def terrace(collection, name, points, levels, mats):
    points = profile_ccw(list(points))
    count = len(points)
    verts = [(x * width + dx, y * depth + dy, z)
             for z, width, depth, dx, dy in levels for x, y in points]
    faces = [tuple(reversed(range(count)))]
    indices = [0]
    for level in range(len(levels) - 1):
        start = level * count
        for index in range(count):
            a, b = start + index, start + (index + 1) % count
            faces.append((a, b, b + count, a + count))
            indices.append(level)
    faces.append(tuple(range(len(verts) - count, len(verts))))
    indices.append(len(mats) - 1)
    return mesh(collection, name, verts, faces, mats, indices)


def prism(collection, name, profile, front, back, mat):
    profile = profile_ccw(list(profile))
    count = len(profile)
    verts = [(x, y, z) for y in (front, back) for x, z in profile]
    faces = [tuple(range(count)), tuple(reversed(range(count, count * 2)))]
    faces.extend((i, i + count, (i + 1) % count + count, (i + 1) % count) for i in range(count))
    return mesh(collection, name, verts, faces, [mat])


def box(collection, name, pos, size, mat, cut=0, yaw=0):
    x, y, z = pos
    hx, hy, hz = (a / 2 for a in size)
    c = min(cut, hx, hy)
    if c:
        points = [(-hx+c,-hy),(hx-c,-hy),(hx,-hy+c),(hx,hy-c),
                  (hx-c,hy),(-hx+c,hy),(-hx,hy-c),(-hx,-hy+c)]
    else:
        points = [(-hx,-hy),(hx,-hy),(hx,hy),(-hx,hy)]
    points = [(a * cos(yaw) - b * sin(yaw) + x, a * sin(yaw) + b * cos(yaw) + y) for a, b in points]
    return terrace(collection, name, points, [(z-hz,1,1,0,0),(z+hz,1,1,0,0)], [mat, mat])


def disc(collection, name, pos, scale, mat, angle=0, count=12):
    x, y, z = pos
    sx, sy, sz = scale
    points = []
    for index in range(count):
        theta = index * 2 * pi / count
        dx, dy = sx * cos(theta), sy * sin(theta)
        points.append((dx * cos(angle) - dy * sin(angle), dx * sin(angle) + dy * cos(angle)))
    levels = [(z - sz, .78, .78, x, y), (z - sz*.36, 1, 1, x, y), (z + sz, .74, .74, x, y)]
    return terrace(collection, name, points, levels, [mat]*3)


def rod(collection, name, p1, p2, radius, mat, sides=7):
    start, end = Vector(p1), Vector(p2)
    axis = (end - start).normalized()
    u = axis.cross(Vector((0,0,1) if abs(axis.z) < .9 else (0,1,0))).normalized()
    v = axis.cross(u)
    ring = [radius * (u * cos(i*2*pi/sides) + v * sin(i*2*pi/sides)) for i in range(sides)]
    verts = [tuple(end_point + point) for end_point in (start, end) for point in ring]
    faces = [tuple(reversed(range(sides))), tuple(range(sides, sides*2))]
    faces += [(i, (i+1)%sides, (i+1)%sides+sides, i+sides) for i in range(sides)]
    return mesh(collection, name, verts, faces, [mat])


def jewel(collection, name, pos, radius, mat):
    x, y, z = pos
    vertices = [(x,y,z+radius),(x+radius,y,z),(x,y+radius,z),
                (x-radius,y,z),(x,y-radius,z),(x,y,z-radius)]
    return mesh(collection, name, vertices,
                [(0,1,2),(0,2,3),(0,3,4),(0,4,1),(5,2,1),(5,3,2),(5,4,3),(5,1,4)], [mat])


def catmull(points, divisions=5):
    controls = [points[0], *points, points[-1]]
    result = []
    for i in range(1, len(points)):
        a, b, c, d = [Vector(p) for p in controls[i-1:i+3]]
        for step in range(divisions):
            t = step / divisions
            result.append(.5*((2*b) + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (-a+3*b-3*c+d)*t*t*t))
    return result + [Vector(points[-1])]


def ribbon(collection, name, samples, width, mat, z, side=0):
    points = [[], []]
    for i, p in enumerate(samples):
        dx, dy = (samples[min(i+1,len(samples)-1)] - samples[max(i-1,0)]).normalized()
        w = width * (1.0 - 0.43 * i / (len(samples) - 1))
        for edge, direction in enumerate((-1, 1)):
            margin = w * direction + side
            points[edge].append((p.x - dy * margin, p.y + dx * margin))
    boundary = [*points[0], *points[1][::-1]]
    return terrace(collection, name, boundary, [(z-.009,1,1,0,0),(z,1,1,0,0)], [mat,mat])


def marker(collection, name, pos):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = .16
    obj.location = pos
    collection.objects.link(obj)
    MARKERS.append(obj)
    return obj


def make_terrain(collection, m):
    outline = [(-10.05,-2.62),(-9.34,-3.21),(-8.28,-3.50),(-6.62,-3.40),(-5.35,-3.85),
               (-4.06,-3.56),(-2.5,-3.79),(-1.27,-3.55),(.46,-3.88),(2.03,-3.65),
               (3.02,-3.29),(4.26,-3.51),(5.87,-3.30),(7.23,-3.58),(8.80,-3.24),
               (9.90,-2.70),(10.22,-1.72),(9.89,-.43),(10.05,1.0),(9.74,2.37),
               (9.05,3.37),(7.74,3.82),(5.93,3.66),(4.44,3.99),(2.14,4.24),
               (.53,4.06),(-1.7,4.31),(-3.6,4.03),(-5.27,3.84),(-6.71,4.12),
               (-8.27,3.69),(-9.45,3.23),(-10.04,2.25),(-9.95,.97),(-10.26,-.35),(-9.89,-1.54)]
    levels = [(-1.0,.93,.90,0,.04),(-.68,.994,.96,0,.02),(-.45,.985,.99,0,0),
              (-.36,1.007,1.01,0,0),(-.10,1.018,1.025,0,0),(.025,1.016,1.02,0,0),
              (.15,.98,.96,0,0)]
    terrace(collection, "island_cut_paper_layers", outline, levels,
            [m["peat"],m["cliff"],m["slate"],m["cliff"],m["ice"],m["rim"],m["snow"]])

    path = catmull([(-8.55,-3.29),(-8.69,-2.70),(-8.15,-2.02),(-7.03,-1.40),(-5.40,-.94),
                    (-4.85,-.22),(-5.13,.68),(-5.93,1.45),(-6.36,2.28),(-6.10,3.00),(-5.68,3.68)])
    ribbon(collection, "blue_path_cut_edge", path, .69, m["cliff"], .157)
    ribbon(collection, "blue_path_snow", path, .625, m["path"], .167)
    ribbon(collection, "blue_path_icy_light", path, .108, m["ice"], .176, -.19)

    for i, (x,y,sx,sy) in enumerate([(-9.35,-1.55,.39,.41),(-6.75,-2.92,.78,.26),
        (-5.65,-3.17,.43,.25),(-3.32,-2.93,.75,.40),(-1.48,-3.10,.80,.36),
        (2.15,-3.01,.85,.42),(3.39,-2.81,.51,.46),(5.59,-2.68,.94,.41),
        (7.89,-2.84,.76,.37),(9.19,-1.96,.64,.28),(-9.35,1.36,.55,.39),
        (-8.10,3.10,.70,.37),(3.75,2.83,.62,.55),(8.84,1.54,.57,.39)]):
        t = .09 + .07 * (i % 3)
        disc(collection, f"snow_drift_{i:02}", (x, y, .16), (sx,sy,t), m["rim"], RNG.uniform(-.4,.4))
        disc(collection, f"snow_drift_cap_{i:02}", (x+.025, y+.044, .194+t), (.81*sx,.72*sy,.035), m["snow"], RNG.uniform(-.2,.2))

    for i, (x,y) in enumerate([(-9.23,-2.47),(-7.57,-3.05),(-5.54,-2.71),(-4.55,-3.08),
        (-2.7,-3.08),(.35,-2.94),(1.9,-3.04),(3.72,-2.57),(5.95,-2.61),(8.44,-2.47),(9.09,-1.42)]):
        for j in range(2+i%2):
            size = RNG.uniform(.12,.25)
            dx,dy = RNG.uniform(-.3,.3),RNG.uniform(-.16,.16)
            disc(collection,f"frost_stone_{i:02}_{j}",(x+dx,y+dy,.18),(size,size*.78,.10),m["ice"],RNG.random())
            disc(collection,f"frost_stone_cap_{i:02}_{j}",(x+dx,y+dy+.01,.28),(size*.75,size*.52,.037),m["snow"],RNG.random())


def fir(collection, name, x, y, size, m, decorated):
    zbase = .14
    rod(collection, f"{name}_trunk", (x,y,zbase),(x+.08*size,y,zbase+1.79*size), .205*size,m["wood"])
    sprays = [
        (2.31,.99,2.35,.11), (2.05,1.72,3.08,.29), (1.68,2.46,3.79,.02),
        (1.35,3.15,4.39,.26), (.99,3.80,5.02,.07), (.62,4.46,5.72,.36),
    ]
    for tier,(radius,lower,upper,offset) in enumerate(sprays):
        branches = 10 if decorated else 7
        n = branches * 3
        bottom = []
        peaks = []
        for index in range(n):
            theta = 2*pi*index/n+offset
            extension = (.88,1.0,.67)[index % 3] * RNG.uniform(.91,1.11)
            r = radius * extension * size
            drop = (.11,.0,.22)[index % 3] * size
            px, py = x+r*cos(theta), y+r*.73*sin(theta)
            pz = zbase+lower*size+drop+RNG.uniform(-.075,.085)*size
            bottom.append((px,py,pz-.09*size))
            peaks.append((px,py,pz))
        top = (x + (.085 if tier%2==0 else -.055)*size, y + .04*size, zbase+upper*size)
        verts = [*bottom,*peaks,top]
        faces = [tuple(reversed(range(n)))]
        idx = [0]
        for i in range(n):
            j = (i + 1) % n
            faces.append((i,j,j+n,i+n))
            idx.append(0)
            faces.append((i+n,j+n,n*2))
            idx.append(1+(i+tier)%3)
        mesh(collection,f"{name}_cut_bough_{tier+1}",verts,faces,
             [m["fir_shadow"],m["fir_dark"],m["fir"],m["fir_light"]],idx)

        for i in range(n):
            p=Vector(peaks[i]); q=Vector(peaks[(i+1)%n])
            if (i+tier*2)%10 not in (0,1,3,7) or (not decorated and i%2):
                continue
            t=Vector(top)
            a=p.lerp(t,RNG.uniform(.20,.38))+Vector((0,0,.026*size))
            b=p.lerp(q,.46).lerp(t,RNG.uniform(.19,.31))+Vector((0,0,.035*size))
            d=p.lerp(q,.94).lerp(t,RNG.uniform(.29,.46))+Vector((0,0,.030*size))
            e=p.lerp(q,.87).lerp(t,RNG.uniform(.54,.65))+Vector((0,0,.041*size))
            f=p.lerp(q,.07).lerp(t,RNG.uniform(.49,.58))+Vector((0,0,.038*size))
            mesh(collection,f"{name}_snow_cut_{tier+1}_{i:02}",[a,b,d,e,f],[(0,1,2,3,4)],
                 [m["rim" if (i+tier)%3==0 else "snow"]])

    if not decorated:
        return
    for strand,(r,z) in enumerate([(1.86,2.30),(1.46,3.16),(1.07,3.96),(.74,4.69)]):
        points = []
        for i in range(15):
            t = .08 + i / 14 * (pi-.16)
            p = (x + r*cos(t), y - (.67*r*sin(t)) - .11, z+.32*cos(t)+.14*(i%2))
            points.append(p)
            hue = "lantern" if i%4 != 1 else "cranberry"
            jewel(collection,f"{name}_strand_{strand}_bead_{i:02}",p,
                  (.047,.069,.052,.042)[i%4],m[hue])
        for i,(a,b) in enumerate(zip(points,points[1:])):
            rod(collection,f"{name}_strand_{strand}_tie_{i:02}",a,b,.014,m["brass"],5)

    profile = []
    for i in range(10):
        angle = pi/2+i*pi/5
        radius = .38 if i%2==0 else .155
        profile.append((x+radius*cos(angle),zbase+5.78+radius*sin(angle)))
    prism(collection,f"{name}_paper_star",profile,y-.12,y+.055,m["star"])
    core = [(x+(px-x)*.56,zbase+5.78+(pz-zbase-5.78)*.56) for px,pz in profile]
    prism(collection,f"{name}_paper_star_core",core,y-.139,y-.120,m["lantern"])


def make_cottage(collection, m):
    x,y = 6.98,2.70
    floor = .17
    base_y,back_y = y-1.02,y+.95
    disc(collection,"cottage_snow_pad",(x,y,.18),(1.80,1.18,.11),m["rim"],.035)
    box(collection,"cottage_cut_platform",(x,y,.33),(3.0,2.0,.24),m["wood"],.09)
    prism(collection,"cottage_main_walls",[(x-1.37,floor+.22),(x+1.35,floor+.22),
          (x+1.35,2.14),(x+.03,3.06),(x-1.37,2.13)],base_y,back_y,m["oak"])
    prism(collection,"cottage_front_inlay",[(x-1.27,.45),(x+1.28,.45),(x+1.28,2.11),
          (x+.03,2.98),(x-1.27,2.10)],base_y-.024,base_y-.018,m["plaster"])

    prism(collection,"cottage_roof_edges",[(x-1.64,2.13),(x+.03,3.31),(x+1.65,2.15),
          (x+1.57,2.01),(x+.03,3.14),(x-1.56,2.02)],base_y-.23,back_y+.15,m["roof"])
    prism(collection,"cottage_snowy_roof",[(x-1.62,2.17),(x+.03,3.38),(x+1.62,2.19),
          (x+1.48,2.12),(x+.03,3.28),(x-1.45,2.10)],base_y-.25,back_y+.13,m["rim"])
    for j in range(6):
        dy = base_y-.21+j*.33
        rod(collection,f"roof_winter_fold_l_{j}",(x-1.42,dy,2.29),(x+.03,dy+.011,3.361),.018,m["snow"],5)
        rod(collection,f"roof_winter_fold_r_{j}",(x+.03,dy+.011,3.361),(x+1.42,dy,2.29),.018,m["snow"],5)
    box(collection,"cottage_chimney",(x+.72,y+.43,3.13),(.34,.37,.93),m["roof"],.045)
    box(collection,"chimney_snow_lid",(x+.72,y+.43,3.625),(.44,.45,.115),m["rim"],.057)

    for dx in (-.87,.87):
        for yy in (base_y-.061,):
            box(collection,"window_outer_frame",(x+dx,yy,1.54),(.66,.086,.71),m["wood"],.025)
            box(collection,"window_lit_paper",(x+dx,yy-.051,1.55),(.53,.027,.57),m["lantern"],.018)
            box(collection,"window_rail_h",(x+dx,yy-.08,1.55),(.58,.035,.046),m["wood"],.004)
            box(collection,"window_rail_v",(x+dx,yy-.08,1.55),(.045,.035,.62),m["wood"],.004)
            box(collection,"window_powder_sill",(x+dx,yy-.093,1.205),(.77,.18,.113),m["rim"],.033)

    for j in range(6):
        z = .55+j*.246
        for dx in (-1.18,1.18):
            box(collection,"outer_clapboard_line",(x+dx,base_y-.04,z),(.175,.04,.023),m["oak"])
        if j in (0,1,2,5):
            for dx in (-.85,.85):
                box(collection,"front_clapboard_line",(x+dx,base_y-.04,z),(.46,.04,.019),m["oak"])

    door = [(x-.31,.43),(x+.31,.43),(x+.31,1.46),(x+.25,1.58),(x+.10,1.67),
            (x-.09,1.67),(x-.23,1.60),(x-.31,1.48)]
    prism(collection,"cottage_door",(door),base_y-.087,base_y-.026,m["wood"])
    prism(collection,"cottage_door_inner",[(x+(a-x)*.78,.43+(b-.43)*.91) for a,b in door],
          base_y-.097,base_y-.085,m["roof"])
    jewel(collection,"cottage_door_latch",(x+.16,base_y-.127,.96),.043,m["brass"])
    porthole = [(x+.26*cos(i*2*pi/12),2.56+.26*sin(i*2*pi/12)) for i in range(12)]
    prism(collection,"attic_window_frame",porthole,base_y-.080,base_y-.027,m["wood"])
    prism(collection,"attic_window_lit",[(x+(a-x)*.73,2.56+(b-2.56)*.73) for a,b in porthole],
          base_y-.096,base_y-.078,m["lantern"])
    rod(collection,"attic_window_divider",(x,base_y-.104,2.41),(x,base_y-.104,2.71),.02,m["wood"],5)

    for i in range(9):
        dx = (i-4)*.292
        z = 2.02 + abs(i-4)*.045
        jewel(collection,f"cottage_festoon_{i}",(x+dx,base_y-.086,z),.055,m["star" if i%2==0 else "cranberry"])


def make_lantern(collection, name, pos, height, m):
    x,y = pos
    box(collection,f"{name}_foot",(x,y,.24),(.36,.36,.22),m["slate"],.075)
    rod(collection,f"{name}_mast",(x,y,.31),(x,y,height),.052,m["roof"])
    z=height+.16
    box(collection,f"{name}_core",(x,y,z),(.24,.24,.31),m["lantern"],.047)
    box(collection,f"{name}_brow",(x,y,z+.17),(.32,.32,.068),m["wood"],.07)
    box(collection,f"{name}_base",(x,y,z-.17),(.31,.31,.062),m["wood"],.07)
    disc(collection,f"{name}_snow_hat",(x,y,z+.216),(.17,.17,.041),m["snow"],count=8)
    for dx in (-.12,.12):
        for dy in (-.12,.12):
            rod(collection,f"{name}_frame",(x+dx,y+dy,z-.16),(x+dx,y+dy,z+.16),.019,m["wood"],5)


def make_berries(collection, name, x, y, m, angle, size):
    start = (x,y,.16)
    for k in range(4):
        theta = angle+k*1.56
        radius = size*(.30+(k%2)*.13)
        top = (x+radius*cos(theta),y+radius*sin(theta),.23+size*(.63-(k%3)*.08))
        rod(collection,f"{name}_{k}_stem",start,top,.019,m["wood"],5)
        for j in range(3):
            t = (j+3)*.16
            point = Vector(start).lerp(Vector(top),t)
            point += Vector((.07*cos(theta+j*2),.06*sin(theta+j*2),.032*(j%2)))
            jewel(collection,f"{name}_{k}_berry_{j}",point,.053*size/.56,m["cranberry"])


def make_slots(collection, marker_group, m):
    setups = {
        "tree": (0,"fir_dark","fir_light"),
        "snow_path": (-6.2,"cliff","ice"),
        "window": (6.2,"wood","oak"),
    }
    marker(marker_group,"view_overview_eye",(.2,-26.0,12.6))
    marker(marker_group,"view_overview_target",(0,0,3.15))
    for zone,(c,base,lip) in setups.items():
        marker(marker_group,f"view_{zone}_eye",(c+.45,-10.7,4.3))
        marker(marker_group,f"view_{zone}_target",(c+.16,.05,1.64))
        box(collection,f"{zone}_gallery_back_plinth",(c,.88,.28),(5.53,.60,.28),m[base],.20)
        box(collection,f"{zone}_gallery_back_cut_edge",(c,.84,.427),(5.56,.65,.058),m[lip],.23)
        for row,(y,z,stagger) in enumerate([(-1.60,1.08,-.07),(.55,2.32,.15)]):
            for i in range(5):
                x = c+1.15*(i-2)+stagger
                name=f"{zone}_{row*5+i+1:02}"
                marker(marker_group,f"slot_{name}",(x,y,z))
                base_z = .435 if row else .16
                post_y = y+.09
                support_z = z-.35
                box(collection,f"{name}_pedestal",(x,post_y,base_z+.081),(.80,.46,.162),m[base],.072)
                box(collection,f"{name}_paper_edge",(x,post_y-.008,base_z+.169),(.83,.48,.045),m[lip],.061)
                rod(collection,f"{name}_gallery_post",(x,post_y,base_z+.19),
                    (x,post_y,support_z),.031 if row else .036,m[base],6)
                box(collection,f"{name}_gallery_ledge",(x,post_y-.03,support_z),(.51,.16,.056),m[lip],.028)
                jewel(collection,f"{name}_gallery_pin",(x,post_y-.121,support_z-.058),.027,m["brass"])


def export_material_batches(display_collection=None):
    batches = defaultdict(lambda: {"verts": [], "faces": [], "offsets": {}})
    original = [obj for obj in bpy.context.scene.objects if obj.type=="MESH"]
    assembled = group("GLB export batches")
    for obj in original:
        prefix = "display" if display_collection in {col.name for col in obj.users_collection} else "mat"
        for poly in obj.data.polygons:
            mat=obj.data.materials[poly.material_index]
            batch=batches[(prefix,mat)]
            offsets=batch["offsets"].setdefault(obj.name,{})
            face=[]
            for index in poly.vertices:
                if index not in offsets:
                    offsets[index]=len(batch["verts"])
                    batch["verts"].append(obj.matrix_world @ obj.data.vertices[index].co)
                face.append(offsets[index])
            batch["faces"].append(face)
    exported = [mesh(assembled,f"{prefix}_{mat.name}",data["verts"],data["faces"],[mat])
                for (prefix,mat),data in batches.items()]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [*MARKERS,*exported]:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(EXPORT),export_format="GLB",use_selection=True,
                             export_yup=True,export_cameras=False,export_lights=False)
    for obj in exported:
        bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.collections.remove(assembled)


def preview_setup():
    scene=bpy.context.scene
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=12
    scene.cycles.use_denoising=True
    scene.render.image_settings.file_format="PNG"
    scene.render.film_transparent=True
    scene.render.resolution_x=1120
    scene.render.resolution_y=630
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="AgX"

    stage_lighting=group("Preview lighting and camera")
    world=bpy.data.worlds.new("Blue winter ambient")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs["Color"].default_value=(.25,.39,.50,1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value=.62
    scene.world=world
    for name,pos,energy,color,size in [
        ("Cold softbox",(-8,-9,14),2400,(.74,.88,1.0),9.5),
        ("Amber bounce",(8,-3,8),960,(1.0,.72,.46),7.0),
        ("Blue rim",(1,7,10),1700,(.62,.82,1.0),7.0),
    ]:
        light=bpy.data.lights.new(name,"AREA")
        light.energy=energy
        light.color=color
        light.shape="DISK"
        light.size=size
        obj=bpy.data.objects.new(name,light)
        stage_lighting.objects.link(obj)
        obj.location=pos
        obj.rotation_euler=(Vector((0,0,1.2))-obj.location).to_track_quat("-Z","Y").to_euler()
    data=bpy.data.cameras.new("Overview 34° vertical")
    data.sensor_fit="VERTICAL"
    data.angle_y=34*pi/180
    camera=bpy.data.objects.new(data.name,data)
    stage_lighting.objects.link(camera)
    camera.location=(.2,-26,12.6)
    target=Vector((0,0,3.15))
    camera.rotation_euler=(target-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.camera=camera

    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                area.spaces.active.region_3d.view_perspective="CAMERA"
                area.spaces.active.shading.color_type="MATERIAL"
    return scene


def build():
    reset()
    m={name:material(name,hex_color,glow) for name,hex_color,glow in [
        ("peat","2c3f49",0),("slate","456877",0),("cliff","567a88",0),
        ("ice","93b8c2",0),("rim","c7e0e2",0),("snow","e0e9e3",0),
        ("path","86aebb",0),("fir_shadow","1f5150",0),("fir_dark","285d58",0),
        ("fir","39776c",0),("fir_light","538f78",0),("cranberry","bb5c68",.04),
        ("oak","8d6d62",0),("wood","644d4e",0),("roof","563e48",0),
        ("plaster","aa8770",0),("brass","c89355",.16),("star","dcb168",.29),
        ("lantern","f6c986",.60),
    ]}
    terrain=group("01 | Cut paper terrain")
    make_terrain(terrain,m)
    greens=group("02 | Folded evergreen")
    fir(greens,"main_fir",0,2.53,1.0,m,True)
    for i,(x,y,size) in enumerate([(-9.46,2.21,.49),(-8.45,2.86,.44),(-7.47,3.48,.35),
          (-3.71,3.23,.51),(-2.78,3.59,.29),(2.85,3.36,.46),(3.71,3.52,.35),
          (9.52,2.68,.48),(8.92,3.27,.37),(-9.47,-.4,.23),(9.45,.0,.25)]):
        fir(greens,f"grove_fir_{i+1:02}",x,y,size,m,False)

    town=group("03 | Window and lamplights")
    make_cottage(town,m)
    for i,(x,y,height) in enumerate([(-9.04,-.87,1.23),(-4.21,1.60,1.55),
                                   (3.74,-.25,1.24),(9.03,-.56,1.21)]):
        make_lantern(town,f"lantern_{i+1:02}",(x,y),height,m)
    for i,(x,y,s) in enumerate([(-9,-2.64,.70),(-5.08,-2.91,.53),(-2.7,-3.2,.5),
        (2.95,-3.01,.55),(7.89,-2.96,.60),(9.16,-2.05,.66),(-8.94,1.08,.56)]):
        make_berries(town,f"winter_berries_{i+1}",x,y,m,RNG.random()*6,s)

    stands=group("04 | Paper artwork stands")
    markers=group("05 | Runtime camera and slot empties")
    make_slots(stands,markers,m)
    bpy.context.view_layer.update()
    scene=preview_setup()

    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)
    export_material_batches()
    if "--preview" in sys.argv:
        preview=ROOT/".work"/"christmas-overview-preview.png"
        scene.render.filepath=str(preview)
        bpy.ops.render.render(write_still=True)
    print("EXHIBIT_BUILD_DONE",EXPORT)


if __name__ == "__main__":
    build()
