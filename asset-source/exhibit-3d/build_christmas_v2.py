"""Build the Christmas village with a walkable snow path, plaza and window lane.

The 2026 flat diorama is preserved in build_christmas.py and christmas-v1.blend.
This builder reuses its geometry primitives and exports the second model separately.
Use Blender --background and append -- --preview for overview and walk previews.
"""
from math import cos, pi, sin
from pathlib import Path
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_christmas as paper


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "asset-source" / "exhibit-3d" / "christmas-v2.blend"
EXPORT = ROOT / "public" / "exhibit-3d" / "assets" / "christmas-v2.glb"
OVERVIEW = ((14.6,-31.7,24.0),(0,.5,2.63))
VIEWS = {
    "snow_path": ((-7.1,-3.70), -.08, "cliff", "ice"),
    "tree": ((0,.15), .0, "fir_dark", "fir_light"),
    "window": ((3.05,7.55), 72*pi/180, "wood", "oak"),
}
WALK = [
    ((-9.1,-8.80,2.15),(-6.20,-4.90,1.40)),
    ((-7.6,-6.80,2.22),(-6.1,-3.7,1.72)),
    ((-4.9,-6.10,2.18),(-.65,-.95,2.58)),
    ((-2.0,-4.40,2.22),(0,1.65,3.12)),
    ((.60,-2.70,2.36),(-.02,2.90,3.56)),
    ((4.30,-1.90,2.19),(7.15,3.65,1.93)),
    ((6.30,.75,2.22),(6.88,6.47,1.94)),
    ((6.70,4.25,2.30),(5.43,9.72,2.27)),
    ((6.85,7.65,2.35),(2.85,7.26,1.91)),
]


def palette():
    colors = {
        "peat":("2c3f49",0), "slate":("456877",0), "cliff":("567a88",0),
        "ice":("93b8c2",0), "rim":("c7e0e2",0), "snow":("e0e9e3",0),
        "path":("80a6b4",0), "fir_shadow":("1f5150",0), "fir_dark":("285d58",0),
        "fir":("39776c",0), "fir_light":("538f78",0), "cranberry":("bb5c68",.04),
        "oak":("8d6d62",0), "wood":("644d4e",0), "roof":("563e48",0),
        "plaster":("aa8770",0), "brass":("c89355",.16), "star":("dcb168",.29),
        "lantern":("f6c986",.60), "blue_house":("5c8290",0),
        "sage_house":("7e9283",0), "red_house":("a66263",0),
    }
    return {name: paper.material(name, *values) for name, values in colors.items()}


def make_terrain(collection, m):
    outline = [
        (-10.70,-9.15),(-9.61,-9.85),(-8.36,-9.67),(-7.15,-9.25),
        (-6.18,-8.64),(-4.78,-8.44),(-3.94,-7.78),(-2.44,-7.75),
        (-1.11,-7.12),(.72,-7.27),(2.10,-6.79),(3.81,-6.96),(5.57,-6.38),
        (6.27,-5.54),(7.94,-5.46),(8.84,-4.78),(10.03,-4.35),(10.45,-3.28),
        (10.93,-2.11),(11.04,-.63),(11.38,.68),(11.07,2.25),(11.18,3.83),
        (11.04,5.35),(11.38,6.75),(11.31,8.27),(11.10,9.70),(9.94,11.03),
        (8.31,11.54),(6.80,11.56),(5.28,12.0),(3.54,11.72),(1.89,11.80),
        (.28,11.31),(-1.35,11.05),(-2.10,10.38),(-3.28,10.53),(-4.6,9.73),
        (-5.46,8.60),(-6.58,8.13),(-7.01,6.65),(-7.83,5.78),(-8.20,4.28),
        (-9.19,3.51),(-9.66,2.17),(-10.32,1.02),(-10.43,-.45),(-10.95,-1.93),
        (-11.12,-3.70),(-11.15,-5.28),(-11.63,-6.92),(-11.28,-8.14),
    ]
    levels = [(-.88,.954,.970,0,0),(-.62,.985,.98,0,0),(-.43,.981,1.001,0,0),
              (-.34,1.00,1.007,0,0),(-.12,1.018,1.016,0,0),
              (.021,1.012,1.01,0,0),(.15,.985,.985,0,0)]
    paper.terrace(collection,"village_layered_cardstock",outline,levels,
          [m["peat"],m["cliff"],m["slate"],m["cliff"],m["ice"],m["rim"],m["snow"]])

    waypoints=[(-9.55,-9.35), *(eye[:2] for eye, _ in WALK), (6.60,9.14), (6.29,10.88)]
    main=paper.catmull(waypoints,divisions=6)
    for name,width,side,z,mat in [
        ("cut_edge",1.21,0,.157,"cliff"),("blue_ice",1.10,0,.174,"path"),
        ("left_light",.104,-.56,.182,"ice"),("right_light",.078,.58,.182,"rim"),
    ]:
        paper.ribbon(collection,f"main_path_{name}",main,width,m[mat],z,side)

    plaza = paper.catmull([(-2.2,-4.5),(-.63,-3.21),(2.45,-2.65),
                             (3.45,-1.55),(3.65,.39),(3.82,2.2)], divisions=5)
    paper.ribbon(collection,"plaza_inner_snow_track",plaza,.61,m["rim"],.157)
    corner = paper.catmull([(7.00,3.09),(7.58,3.68),(8.62,4.16),(9.70,4.2)],divisions=6)
    paper.ribbon(collection,"street_side_warm_lane",corner,.49,m["ice"],.156)

    banks = [
        (-10.60,-7.80,.53,.72),(-10.10,-5.35,.64,.51),(-8.83,-8.41,.64,.36),
        (-7.52,-7.70,.95,.51),(-6.08,-7.03,.35,.27),(-3.82,-6.50,.76,.36),
        (-2.91,-5.75,.48,.37),(-.78,-6.47,1.01,.42),(1.80,-5.80,.83,.37),
        (3.79,-5.2,.58,.33),(5.45,-4.6,.65,.39),(6.70,-3.62,.68,.31),
        (8.71,-3.51,.70,.48),(9.98,-1.79,.57,.66),(8.72,.61,.57,.47),
        (9.45,5.12,.70,.66),(9.08,8.45,.72,.57),(7.81,9.45,.69,.34),
        (5.17,10.96,.83,.41),(2.98,11.11,.72,.56),(-2.33,9.07,.51,.62),
        (-4.04,8.18,.76,.35),(-5.7,6.89,.71,.35),(-7.2,6.77,.62,.49),
        (-9.19,1.92,.59,.45),(-10.22,-1.60,.43,.40),(-10.54,-3.88,.35,.53),
    ]
    for i,(x,y,sx,sy) in enumerate(banks):
        h=.073 + (i%3)*.027
        yaw=paper.RNG.uniform(-.49,.51)
        paper.disc(collection,f"frost_bank_{i:02}",(x,y,.16),(sx,sy,h),m["rim"],yaw)
        paper.disc(collection,f"frost_bank_flake_{i:02}",(x+.020,y+.047,.17+h),
                   (.76*sx,.68*sy,.029),m["snow"],yaw)

    for i,(x,y) in enumerate([(-10.55,-8.67),(-7.97,-8.37),(-5.91,-7.93),(-3.89,-7.27),
                               (-1.71,-6.87),(.87,-6.54),(3.82,-6.28),(7.05,-4.84),(8.85,-3.38),
                               (10.22,-2.16),(10.33,1.41),(10.48,5.79),(10.38,7.12),(8.55,10.7),
                               (-2.91,9.5),(-7.27,5.04),(-10.19,.45)]):
        for j in range(2+i%2):
            r=paper.RNG.uniform(.13,.28)
            dx,dy=paper.RNG.uniform(-.34,.34),paper.RNG.uniform(-.16,.16)
            paper.disc(collection,f"rock_{i:02}_{j}",(x+dx,y+dy,.183),(r,r*.79,.093),m["ice"],paper.RNG.random())
            paper.disc(collection,f"rock_cap_{i:02}_{j}",(x+dx,y+dy+.01,.276),(r*.76,r*.53,.031),m["snow"],paper.RNG.random())


def transformed(center, angle, x, y, z):
    return (center[0]+x*cos(angle)-y*sin(angle),
            center[1]+x*sin(angle)+y*cos(angle), z)


def make_seats(stations, anchors, m):
    paper.marker(anchors,"view_overview_eye",OVERVIEW[0])
    paper.marker(anchors,"view_overview_target",OVERVIEW[1])
    for name,(center,angle,base,lip) in VIEWS.items():
        def loc(x,y,z):
            return transformed(center, angle, x, y, z)
        paper.marker(anchors,f"view_{name}_eye",loc(.45,-10.7,4.3))
        paper.marker(anchors,f"view_{name}_target",loc(.16,.05,1.64))
        paper.box(stations,f"{name}_gallery_back_riser",loc(0,.83,.278),(5.55,.66,.26),m[base],.22,angle)
        paper.box(stations,f"{name}_gallery_riser_fold",loc(0,.81,.417),(5.59,.69,.053),m[lip],.24,angle)
        for row,(y,z,dx) in enumerate([(-1.60,1.08,-.07),(.55,2.32,.15)]):
            for i in range(5):
                x=(i-2)*1.15+dx
                label=f"{name}_{row*5+i+1:02}"
                slot=paper.marker(anchors,"slot_"+label,loc(x,y,z))
                slot.rotation_euler.z=angle
                base_z=.426 if row else .16
                support_z=z-.35
                post_y=y+.09
                paper.box(stations,f"{label}_support_block",loc(x,post_y,base_z+.081),(.80,.46,.162),m[base],.072,angle)
                paper.box(stations,f"{label}_fold",loc(x,post_y-.008,base_z+.169),(.83,.48,.045),m[lip],.061,angle)
                paper.rod(stations,f"{label}_stem",loc(x,post_y,base_z+.19),loc(x,post_y,support_z),.033,m[base],6)
                paper.box(stations,f"{label}_ledge",loc(x,post_y-.03,support_z),(.51,.16,.056),m[lip],.028,angle)
                paper.jewel(stations,f"{label}_pin",loc(x,post_y-.121,support_z-.058),.027,m["brass"])
    for i,(eye,target) in enumerate(WALK):
        paper.marker(anchors,f"walk_{i:02}_eye",eye)
        paper.marker(anchors,f"walk_{i:02}_target",target)


def cottage(label, x, y, yaw, size, m, color):
    house=paper.group(label)
    accents={**m,"plaster":m[color]}
    paper.make_cottage(house,accents)
    transform=(Matrix.Translation(Vector((x,y,0))) @ Matrix.Rotation(yaw,4,"Z") @
               Matrix.Diagonal(Vector((*size,1))) @ Matrix.Translation(Vector((-6.98,-2.70,0))))
    for obj in house.objects:
        obj.data.transform(transform)


def fence_line(group, name, points, m, height=.70):
    for i,(x,y) in enumerate(points):
        paper.box(group,f"{name}_{i:02}_post",(x,y,.15+height*.5),(.13,.13,height),m["wood"],.025)
        paper.box(group,f"{name}_{i:02}_snow",(x,y,.17+height),(.18,.18,.065),m["rim"],.025)
    for i,((x,y),(nx,ny)) in enumerate(zip(points,points[1:])):
        for tier in (.36,.66):
            z=.15+height*tier
            paper.rod(group,f"{name}_{i:02}_slat_{int(tier*100)}",(x,y,z),(nx,ny,z),.032,m["oak"],4)


def scenes(m):
    terrain=paper.group("01 | Layered winter island")
    make_terrain(terrain,m)
    greenery=paper.group("02 | Snow folds and evergreen")
    paper.fir(greenery,"plaza_fir",-.05,3.03,1,m,True)
    for i,(x,y,scale) in enumerate([
        (-10.48,-4.05,.37),(-10.0,-1.04,.49),(-8.3,-.31,.31),(-6.25,.61,.41),
        (-5.23,2.95,.54),(-3.28,4.92,.40),(-2.12,5.89,.47),(.74,4.74,.30),
        (10.25,4.82,.42),(9.94,7.28,.38),(10.43,8.62,.41),
        (5.42,11.15,.48),(4.15,11.21,.32),(-.57,10.57,.44),(-4.79,6.71,.33),
    ]):
        paper.fir(greenery,f"snowy_grove_{i:02}",x,y,scale,m,False)

    cottage("05a | Corner blue cottage", 8.59,-.53,-.64,(.78,.87,.85),m,"blue_house")
    cottage("05b | East lane sage cottage", 9.87,1.93,-1.28,(.79,.80,.76),m,"sage_house")
    cottage("05c | West lane amber cottage", .18,7.63,1.25,(1,.99,1.02),m,"plaster")
    cottage("05d | West lane ginger cottage", 1.66,10.11,1.92,(.73,.78,.84),m,"red_house")
    cottage("05e | Far lane blue cottage", 8.70,10.48,-.64,(.72,.76,.80),m,"blue_house")

    details=paper.group("06 | Lampposts, fences and snow berries")
    for i,(x,y,height) in enumerate([
        (-10.16,-8.29,1.52),(-10.03,-7.21,1.42),(-9.91,-4.33,1.33),
        (-5.06,-2.13,1.37),(-3.66,-3.69,1.40),(2.75,-1.11,1.45),
        (4.92,-2.96,1.43),(7.70,-.20,1.40),(7.68,2.96,1.48),
        (7.83,5.71,1.39),(8.03,8.74,1.38),(5.40,9.67,1.32),
    ]):
        paper.make_lantern(details,f"path_lantern_{i:02}",(x,y),height,m)
    fence_line(details,"snowlane_left",[(-10.26,-6.59),(-10.47,-5.36),(-10.55,-4.24)],m)
    fence_line(details,"plaza_left",[(-4.67,-.18),(-4.16,.45),(-3.73,1.10)],m,.61)
    fence_line(details,"corner_left",[(3.9,1.58),(4.5,2.15),(4.94,2.77)],m,.64)
    fence_line(details,"outer_lane",[(8.65,4.72),(8.66,5.72),(8.84,6.69),(8.87,7.65),(8.98,8.53)],m,.64)
    fence_line(details,"far_lane",[(5.02,10.47),(5.75,10.84),(6.60,10.92)],m,.58)
    for i,(x,y,size) in enumerate([(-10.7,-8.9,.64),(-7.71,-8.35,.64),(-5.66,-7.0,.51),
            (-2.97,-6.12,.51),(1.8,-5.5,.62),(5.48,-4.01,.59),(7.73,-3.65,.61),
            (9.37,3.89,.58),(9.52,7.05,.56),(8.86,9.19,.57),(-3.38,6.92,.54),(-6.83,6.36,.50)]):
        paper.make_berries(details,f"frost_berries_{i:02}",x,y,m,paper.RNG.random()*6,size)

    for i,(x,y,side,yaw) in enumerate([(-2.68,-.43,.46,.2),(-2.48,.23,.36,-.23),
            (-2.96,.50,.45,.20),(2.89,1.85,.47,-.11),(2.56,2.20,.39,.14),
            (3.22,2.38,.33,-.21)]):
        paper.box(details,f"plaza_gift_{i}",(x,y,.15+side*.45),(side,side*.84,side*.90),
                  [m["cranberry"],m["fir_light"],m["roof"]][i%3],.040,yaw)
        paper.box(details,f"plaza_gift_lid_{i}",(x,y,.15+side*.95),
                  (side*1.05,side*.89,.043),m["brass"],.030,yaw)


def set_camera(scene, eye, target, fov):
    scene.camera.location=eye
    scene.camera.rotation_euler=(Vector(target)-scene.camera.location).to_track_quat("-Z","Y").to_euler()
    scene.camera.data.angle_y=fov*pi/180


def build():
    paper.reset()
    paper.RNG=random.Random(12001)
    paper.EXPORT=EXPORT
    paper.MARKERS.clear()
    materials=palette()
    scenes(materials)
    make_seats(paper.group("07 | Three artwork stations"),paper.group("08 | GLB camera and artwork markers"),materials)
    bpy.context.view_layer.update()
    scene=paper.preview_setup()
    set_camera(scene,*OVERVIEW,34)
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE),compress=True)
    paper.export_material_batches("07 | Three artwork stations")

    if "--preview" in sys.argv:
        for name,positions,fov in [("overview",OVERVIEW,34),("entrance",WALK[0],52),("plaza",WALK[4],52),("lane",WALK[7],52)]:
            set_camera(scene,*positions,fov)
            scene.render.filepath=str(ROOT/".work"/f"christmas-v2-{name}.png")
            bpy.ops.render.render(write_still=True)
    print("VILLAGE_BUILD_DONE",EXPORT)


if __name__ == "__main__":
    build()
