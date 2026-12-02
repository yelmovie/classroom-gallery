"""Editable geometry and export helpers for the three seasonal villages."""
from math import cos, pi, radians, sin
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Vector

import build_christmas as shared
from build_christmas import box, catmull, disc, group, jewel, material, marker, mesh, prism, rod, terrace

ROOT = Path(__file__).resolve().parents[2]
GROUND = .16
ZONES = {"snow_path": (-7.35, -4.15), "tree": (2.15, -1.20), "window": (6.05, 7.72)}
OVERVIEW = ((1.6, -28.4, 21.8), (.2, 1.15, 1.7))
WALK_TARGETS = [(-6.8,-3.9,1.45),(-6.7,-3.25,1.70),(.8,-.78,1.95),
                (3.15,.26,2.05),(3.52,.80,2.17),(5.3,5.9,1.86),
                (6.2,8.1,1.86),(6.0,8.4,1.95),(6.1,8.5,1.86)]
OUTLINE = [(-10.15,-8.60),(-8.31,-9.16),(-5.83,-9.94),(-3.42,-9.31),(-1.28,-9.58),
           (1.40,-9.68),(3.65,-9.12),(6.95,-8.83),(9.22,-8.14),(10.72,-6.62),
           (11.05,-4.18),(10.67,-2.27),(11.19,.04),(11.47,2.71),(11.06,5.29),
           (11.38,7.60),(10.43,10.32),(8.98,11.43),(6.85,11.65),(4.56,11.27),
           (1.93,11.55),(-.18,11.05),(-2.92,11.42),(-5.01,10.75),(-7.42,10.91),
           (-9.62,9.74),(-10.57,7.65),(-11.08,5.15),(-10.76,2.86),(-11.04,.03),
           (-10.45,-2.48),(-11.03,-4.35),(-10.54,-6.25)]


def road_surface(collection, name, points, width, height, mat, offset=0):
    verts = []
    for i, point in enumerate(points):
        axis = (points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)]).normalized()
        perp = Vector((-axis.y, axis.x))
        for edge in [-width + offset, width + offset]:
            p = point + perp * edge
            verts.append((p.x,p.y,height))
    faces = [(i,i+2,i+3,i+1) for i in range(0,len(verts)-2,2)]
    return mesh(collection,name,verts,faces,[mat])


def landscape(collection, m, walk, seed, road_style):
    terrace(collection, "Scalloped island section", OUTLINE,
            [(-.86,.91,.91,0,.14),(-.6,.97,.96,0,.09),(-.39,.99,.99,0,0),(-.16,1.018,1.02,0,0),
             (.012,1.022,1.02,0,0),(.079,1.01,1.01,0,0),(GROUND,.988,.981,0,0)],
            [m["earth"],m["earth"],m["bank"],m["edge"],m["bank"],m["edge"],m["ground"]])
    road_controls = [(-6.8,-9.4),*walk,(6.09,6.91)]
    samples = catmull(road_controls, divisions=8)
    road_surface(collection,"Cut edge of the walking road",samples,1.00,.169,m["edge"])
    road_surface(collection,"Walking road",samples,.87,.178,m["road"])
    if road_style == "stone":
        for lane, offset in enumerate((-.55,-.16,.23,.59)):
            for i, point in enumerate(samples[4+lane*2::5]):
                z = .186
                box(collection,f"Stone paving {lane}-{i}",(point.x+offset,point.y,z),
                    (.27,.21,.013),m["road_light"] if i%4==0 else m["road"],.052,.18*((i+lane)%3))
    elif road_style == "grain":
        road_surface(collection,"Quiet golden path edge",samples,.043,.187,m["road_light"],-.69)
        road_surface(collection,"Quiet golden path edge opposite",samples,.031,.188,m["road_light"],.68)
    else:
        for i, point in enumerate(samples[5::6]):
            disc(collection,f"Letter garden paving {i}",(point.x,point.y,.190),(.33,.16,.009),
                 m["road_light"],.19*(i%3),6)

    rng = Random(seed)
    for i in range(45):
        x, y = rng.uniform(-10.1,10.1), rng.uniform(-7.8,10.4)
        if min((p.x-x)**2+(p.y-y)**2 for p in samples) < 1.40**2:
            continue
        if any(abs(x-cx)<2.86 and abs(y-cy)<1.88 for cx,cy in ZONES.values()):
            continue
        radius = rng.uniform(.10,.38)
        disc(collection,f"Paper terrain fleck {i:02}",(x,y,GROUND+.012),(radius,radius*.42,.015),
             m["fleck"],rng.random()*pi,7)


def stage(collection, anchors, m, walk, web_targets, overview):
    marker(anchors,"view_overview_eye",overview[0])
    marker(anchors,"view_overview_target",overview[1])
    for zone, (cx,cy) in ZONES.items():
        marker(anchors,f"view_{zone}_eye",(cx-.08,cy-10.25,4.72))
        marker(anchors,f"view_{zone}_target",(cx,cy+.12,1.73))
        terrace(collection,f"{zone} demonstration pad",
                [(cx-2.87,cy-1.48),(cx+2.84,cy-1.48),(cx+2.93,cy-1.23),
                 (cx+2.93,cy+1.51),(cx+2.72,cy+1.68),(cx-2.72,cy+1.68),(cx-2.93,cy+1.49),(cx-2.93,cy-1.22)],
                [(GROUND,1,1,0,0),(GROUND+.045,1,1,0,0)],[m["edge"],m["pad"]])
        for row, (dy, h, shift) in enumerate([(-.91,1.03,-.08),(.91,2.41,.11)]):
            for i in range(5):
                x,y = cx+1.125*(i-2)+shift,cy+dy
                name = f"{zone}_{row*5+i+1:02}"
                marker(anchors,f"slot_{name}",(x,y,h))
                foot = GROUND+.047
                box(collection,f"Stand {name}",(x,y+.106,foot+.055),(.73,.51,.11),m["gallery"],.073)
                box(collection,f"Stand trim {name}",(x,y+.10,foot+.122),(.74,.49,.034),m["trim"],.055)
                rod(collection,f"Stand shaft {name}",(x,y+.12,foot+.14),(x,y+.12,h-.41),.030,m["gallery"],6)
                box(collection,f"Card ledge {name}",(x,y+.055,h-.415),(.64,.17,.054),m["trim"],.018)
    for i, ((x,y),target) in enumerate(zip(walk,web_targets)):
        marker(anchors,f"walk_{i:02}_eye",(x,y,1.95 if i < 8 else 2.78))
        marker(anchors,f"walk_{i:02}_target",target)


def ellipse_front(collection,name,pos,width,height,depth,mat,count=24):
    x,y,z = pos
    profile = [(x+width*cos(i*2*pi/count),z+height*sin(i*2*pi/count)) for i in range(count)]
    return prism(collection,name,profile,y-depth/2,y+depth/2,mat)


def lighting(collection, overview):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Storybook ambient")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value=(.32,.37,.45,1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value=.62
    for name, position, energy, color, size in [
        ("Warm artwork light",(-10,-8,15),2600,(1.0,.88,.73),10),
        ("Clear fill",(9,-2,12),1600,(.77,.89,1.0),8),
        ("Soft rear cutout",(1,11,10),1800,(.90,.85,1.0),7),
    ]:
        light = bpy.data.lights.new(name,"AREA")
        light.energy, light.color, light.shape, light.size = energy,color,"DISK",size
        obj = bpy.data.objects.new(name,light)
        collection.objects.link(obj)
        obj.location=position
        obj.rotation_euler=(Vector((0,1.0,1.25))-obj.location).to_track_quat("-Z","Y").to_euler()
    data = bpy.data.cameras.new("Overview 34°")
    data.sensor_fit = 'VERTICAL'
    data.angle_y = radians(34)
    camera = bpy.data.objects.new(data.name,data)
    collection.objects.link(camera)
    camera.location = overview[0]
    camera.rotation_euler=(Vector(overview[1])-camera.location).to_track_quat("-Z","Y").to_euler()
    scene.camera = camera
    scene.render.engine = "CYCLES"
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 920
    scene.render.resolution_y = 518
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_perspective = "CAMERA"
                space.shading.color_type = "MATERIAL"
    return scene


def build(theme, palette, road, design, seed, road_style, targets=WALK_TARGETS, overview=OVERVIEW):
    shared.reset()
    shared.MARKERS.clear()
    mats = {name:material(f"{theme}_{name}",value if isinstance(value,str) else value[0],
                          0 if isinstance(value,str) else value[1]) for name,value in palette.items()}
    landscape(group("01 | Island and walk"),mats,road,seed,road_style)
    stage(group("02 | Paper galleries"),group("03 | Viewer and artwork empties"),mats,road,targets,overview)
    design(mats)
    scene = lighting(group("90 | Blender preview only"),overview)
    bpy.context.view_layer.update()
    bpy.context.scene.render.image_settings.file_format="PNG"
    shared.SOURCE = ROOT / "asset-source" / "exhibit-3d" / f"{theme}-v1.blend"
    shared.EXPORT = ROOT / "public" / "exhibit-3d" / "assets" / f"{theme}-v1.glb"
    bpy.ops.wm.save_as_mainfile(filepath=str(shared.SOURCE),compress=True)
    shared.export_material_batches("02 | Paper galleries")
    if "--preview" in sys.argv:
        scene.render.filepath = str(ROOT / ".work" / "village-blender" / f"{theme}-overview.png")
        bpy.ops.render.render(write_still=True)
    print("VILLAGE_BUILD_DONE",theme,shared.EXPORT)
