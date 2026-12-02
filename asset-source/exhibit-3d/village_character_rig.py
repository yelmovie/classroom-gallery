"""Blender authoring rig and in-place actions for the standing village figures."""
from math import atan2, degrees, radians

import bpy
from bpy_extras.anim_utils import action_get_channelbag_for_slot
from mathutils import Euler, Matrix, Quaternion, Vector


FPS = 24
BASE_BONES = {
    "root": ((0,0,0),(0,0,.22),None),
    "pelvis": ((0,0,.505),(0,0,.655),"root"),
    "spine": ((0,0,.655),(0,-.005,1.09),"pelvis"),
    "head": ((0,-.005,1.075),(0,-.009,1.398),"spine"),
    "jaw": ((0,-.069,1.222),(0,-.152,1.171),"head"),
}
ACTS = ("idle","walk","sit","cheer","talk","jump","place")


def fraction(a,b,value):
    return min(1.0,max(0.0,(value-a)/(b-a)))


def weights(binding,point):
    x,_,z=point
    if binding.startswith("leg_"):
        side=binding[-1]
        thigh=fraction(.249,.388,z)
        return (("shin_"+side,1-thigh),("thigh_"+side,thigh))
    if binding=="robe" and z<.47:
        thigh=fraction(.465,.180,z)*.80
        right=fraction(-.10,.10,x)
        return (("pelvis",1-thigh),("thigh_l",thigh*(1-right)),("thigh_r",thigh*right))
    if binding in ("torso","robe"):
        upper=fraction(.571,.759,z)
        return (("pelvis",1-upper),("spine",upper))
    return ((binding,1),)


def joint_rotation(bone,values):
    rest=bone.matrix_local.to_quaternion()
    rotation=Euler(tuple(radians(value) for value in values),"XYZ").to_quaternion()
    return rest.inverted()@rotation@rest


def apply_pose(rig,index,depth,angles,offsets=None):
    pelvis=rig.pose.bones[f"pelvis_{index:02}"]
    basis=pelvis.bone.matrix_local.to_3x3().inverted()
    pelvis.location=basis@Vector((0,0,depth*rig["model_scale"]))
    for name,values in angles.items():
        bone=rig.pose.bones[f"{name}_{index:02}"]
        bone.rotation_quaternion=joint_rotation(bone.bone,values)
    for name,values in (offsets or {}).items():
        bone=rig.pose.bones[f"{name}_{index:02}"]
        bind_axes=bone.bone.matrix_local.to_3x3().inverted()
        bone.location=bind_axes@(Vector(values)*rig["model_scale"])


def contact_depth(rig,index,angles,soles):
    # Compose FK from the rest matrices so the lowest boot meets the ground.
    transformed={}
    def evaluated(bone):
        if bone.name not in transformed:
            name=bone.name[:-3]
            rest=bone.matrix_local
            rotation=joint_rotation(bone,angles.get(name,(0,0,0))).to_matrix().to_4x4()
            parent=(evaluated(bone.parent)@bone.parent.matrix_local.inverted() if bone.parent else Matrix.Identity(4))
            transformed[bone.name]=parent@rest@rotation
        return transformed[bone.name]
    height=float("inf")
    for side,verts in soles.items():
        bone=rig.data.bones[f"foot_{side}_{index:02}"]
        deformation=evaluated(bone)@bone.matrix_local.inverted()
        height=min(height,min((deformation@vert).z for vert in verts))
    return -height/rig["model_scale"]


def idle():
    return [
        (0,0,{"spine":(0,0,0),"head":(0,0,0)}),
        (15,.012,{"spine":(1.8,-.9,1.4),"head":(-1.1,1.1,-1.5)}),
        (32,.001,{"spine":(-.4,.3,0),"head":(0,.6,1.8)}),
        (48,.008,{"spine":(-1.2,.8,-1.2),"head":(1.2,-.8,-.7)}),
        (64,0,{"spine":(0,0,0),"head":(0,0,0)}),
    ]


def walk(carry_side):
    # Current stride is in place; the web renderer supplies horizontal movement.
    keys=[(-24,25,12,9,-4,-9,.012),(-15,18,13,23,-8,-15,.006),
          (-4,8,10,32,-9,-16,.021),(9,-13,10,20,-8,-12,.027)]
    poses=[]
    for i in range(9):
        pair=keys[i%4]
        left,right,lk,rk,lf,rf,bob=pair
        if 4<=i<8:
            left,right,lk,rk,lf,rf=right,left,rk,lk,rf,lf
        sway=left/24
        frames={
            "spine":(3.2,0,sway*3.8), "head":(-1.8,1.4*sway,-2.5*sway),
            "thigh_l":(left,0,-1.2),"thigh_r":(right,0,1.2),
            "shin_l":(lk,0,0),"shin_r":(rk,0,0),
            "foot_l":(lf,0,0),"foot_r":(rf,0,0),
        }
        for side,angle in (("l",right),("r",left)):
            holding=side==carry_side
            frames["upper_arm_"+side]=(angle*(.30 if holding else .72),0,0)
            frames["forearm_"+side]=(-3.5 if holding else -7-abs(angle)*.13,0,0)
            if holding:
                frames["hand_"+side]=(-angle*.095,0,0)
        poses.append((i*3,bob,frames))
    return poses


def sit(carry_side,prop):
    angles={
        "spine":(13,0,0),"head":(-9,0,3),
        "thigh_l":(-85,-3,-8),"thigh_r":(-85,3,8),
        "shin_l":(9,0,1),"shin_r":(9,0,-1),
        "foot_l":(26,0,-4),"foot_r":(25,0,4),
        "upper_arm_l":(-16,10,0),"upper_arm_r":(-17,-9,0),
        "forearm_l":(-29,-3,10),"forearm_r":(-28,3,-10),
    }
    angles["forearm_"+carry_side]=(-11,0,0)
    if prop=="broom":
        # The seated broom is held diagonally with the fibers above the floor.
        angles["hand_"+carry_side]=(82,0,0)
    amounts=((0,0),(5,.12),(14,.74),(20,1),(25,1))
    return [(time,-.361*p,{bone:tuple(value*p for value in vector) for bone,vector in angles.items()})
            for time,p in amounts]


def cheer(carry_side,limbs):
    lift={}
    def tilt_from_vertical(bone):
        start,end,_=limbs[bone]
        return degrees(atan2(end[0]-start[0],end[2]-start[2]))
    for side,sign in (("l",-1),("r",1)):
        holding=side==carry_side
        # Aim both arm segments above the shoulders while leaving an open V.
        upper=sign*(42 if holding else 23)-tilt_from_vertical("upper_arm_"+side)
        lower=sign*(39 if holding else 17)-tilt_from_vertical("forearm_"+side)
        # Keep the held object upright and outside the head during the lift.
        wrist=-lower+sign*6 if holding else sign*5
        lift[side]=(upper,lower-upper,wrist)
    poses=[]
    for time,amount,bob,rock in [(0,0,0,0),(4,-.07,-.042,-3),(10,1,.046,2),
                                  (15,.94,.018,-2),(20,1,.035,2),(25,.67,.011,1),(32,0,0,0)]:
        angles={"spine":(-2.0*amount,rock*.21,rock*.30),
                "head":(-5.0*amount,-rock*.31,rock*.38),
                "thigh_l":(-6.0*amount,0,-2.0*amount),"thigh_r":(-5.0*amount,0,2.0*amount),
                "shin_l":(7.5*amount,0,0),"shin_r":(7.5*amount,0,0)}
        offsets={"head":(0,0,-.096*amount)}
        for side,(upper,forearm,wrist) in lift.items():
            holding=side==carry_side
            sign=-1 if side=="l" else 1
            shoulders=(.011,-.072,.135) if holding else (-.016,-.010,.105)
            offsets["upper_arm_"+side]=(sign*shoulders[0]*amount,shoulders[1]*amount,shoulders[2]*amount)
            angles["upper_arm_"+side]=(0,upper*amount,0)
            angles["forearm_"+side]=(0,forearm*amount,0)
            angles["hand_"+side]=(0,wrist*amount,0)
        poses.append((time,bob,angles,offsets))
    return poses


def talk(carry_side):
    free="r" if carry_side=="l" else "l"
    sign=1 if free=="r" else -1
    return [
        (time,bob,{"head":(nod,roll*.38,roll),"jaw":(jaw,0,0),
                   "spine":(2*hand,1.1*hand,2.8*hand),
                   "upper_arm_"+free:(-8*hand,-sign*25*hand,sign*8*hand),
                   "forearm_"+free:(-32*hand,-sign*16.0*hand,sign*6*hand),
                   "hand_"+free:(-4*hand,-8*hand,0)})
        for time,nod,jaw,roll,hand,bob in [
            (0,0,0,0,.10,0),(3,2,10,1,.24,.005),(6,-2,3,-1,.42,.007),
            (9,1,15,-2,.70,.008),(13,4,1,1,.86,.004),(16,-3,11,3,.62,.002),
            (20,2,2,-1,.57,.005),(23,-1,13,-2,.34,.007),(27,2,4,0,.19,.003),
            (30,0,0,0,.10,0)
        ]
    ]


def jump(carry_side):
    # Lift is measured from the boots so the landings stay level with the path.
    poses=[]
    for frame,lift,bend,swing,tuck in (
        (0,0,0,0,0),(3,0,.35,-.14,0),(6,0,1,-.36,0),
        (8,.13,.09,.84,.08),(10,.34,0,1,.42),(13,.55,0,.93,.88),
        (15,.61,0,.75,1),(17,.57,0,.55,.87),(20,.39,0,.35,.52),
        (23,.12,.10,.14,.09),(25,0,.84,-.21,0),(28,0,.31,-.14,0),(32,0,0,0,0),
    ):
        angles={
            "spine":(19*bend+6*tuck,0,-3*tuck), "head":(-12*bend-7*tuck,0,3*tuck),
            "thigh_l":(-42*bend-38*tuck,0,-3*tuck),"thigh_r":(-39*bend-27*tuck,0,4*tuck),
            "shin_l":(62*bend+43*tuck,0,0),"shin_r":(58*bend+35*tuck,0,0),
            "foot_l":(-20*bend+7*tuck,0,0),"foot_r":(-19*bend+9*tuck,0,0),
        }
        for side,sign in (("l",-1),("r",1)):
            holding=side==carry_side
            angles["upper_arm_"+side]=((-31 if holding else -72)*swing,sign*6*tuck,0)
            angles["forearm_"+side]=((-13 if holding else -26)*tuck,0,0)
            angles["hand_"+side]=(18*swing if holding else -8*tuck,0,0)
        poses.append((frame,lift,angles))
    return poses


def place(carry_side,prop):
    free="r" if carry_side=="l" else "l"
    sign=1 if free=="r" else -1
    poses=[]
    for frame,bend,reach,release in (
        (0,0,0,0),(4,.13,.13,0),(9,.60,.59,0),(15,1,1,0),
        (18,1,1,1),(22,.83,.70,1),(28,.40,.28,.35),(35,0,0,0),
    ):
        angles={
            "spine":(59*bend,-sign*5*reach,sign*6*reach), "head":(5*bend,sign*5*reach,0),
            "thigh_l":(-80*bend,0,-5*bend),"thigh_r":(-77*bend,0,5*bend),
            "shin_l":(106*bend,0,0),"shin_r":(103*bend,0,0),
            "foot_l":(-26*bend,0,0),"foot_r":(-26*bend,0,0),
            "upper_arm_"+free:(-66*reach,-sign*6*reach,sign*5*reach),
            "forearm_"+free:(-14*reach+12*release,sign*6*reach,0),
            "hand_"+free:(-22*reach+34*release,0,0),
            "upper_arm_"+carry_side:(13*bend,sign*9*bend,0),
            "forearm_"+carry_side:(-13*bend,0,0),
            "hand_"+carry_side:((69 if prop=="broom" else -28)*bend,0,0),
        }
        poses.append((frame,0,angles))
    return poses


def poses(action,carry,prop,limbs):
    if action=="idle":
        return idle()
    if action=="sit":
        return sit(carry,prop)
    if action=="cheer":
        return cheer(carry,limbs)
    if action=="place":
        return place(carry,prop)
    return {"walk":walk,"talk":talk,"jump":jump}[action](carry)


def build_actions(rig,index,carry,prop,soles,limbs):
    data=rig.animation_data_create()
    for motion in ACTS:
        name=f"character_{index:02}_{motion}"
        action=bpy.data.actions.new(name)
        data.action=action
        frames=poses(motion,carry,prop,limbs)
        keyed={joint for _,_,angles,*_ in frames for joint in angles}
        for frame,depth,angles,*translations in frames:
            offsets=translations[0] if translations else {}
            rotations={joint:angles.get(joint,(0,0,0)) for joint in keyed}
            if motion in ("walk","sit"):
                depth=contact_depth(rig,index,rotations,soles)
            elif motion in ("jump","place"):
                depth+=contact_depth(rig,index,rotations,soles)
            apply_pose(rig,index,depth,rotations,offsets)
            for joint in keyed:
                bone=rig.pose.bones[f"{joint}_{index:02}"]
                bone.keyframe_insert(data_path="rotation_quaternion",frame=frame,group=bone.name)
            for joint in offsets:
                bone=rig.pose.bones[f"{joint}_{index:02}"]
                bone.keyframe_insert(data_path="location",frame=frame,group=bone.name)
            rig.pose.bones[f"pelvis_{index:02}"].keyframe_insert(data_path="location",frame=frame,
                                                               group="Pelvis rise")
        slot=data.action_slot
        for fcurve in action_get_channelbag_for_slot(action,slot).fcurves:
            # Pose and breakdown frames are authored with ease; glTF keeps these sparse keys.
            for point in fcurve.keyframe_points:
                point.interpolation="LINEAR"
        track=data.nla_tracks.new()
        track.name=name
        strip=track.strips.new(name,0,action)
        strip.action_slot=slot
        track.mute=True
        data.action=None
    for bone in rig.pose.bones:
        bone.rotation_quaternion=Quaternion()
        bone.location=(0,0,0)


def build_rig(index,skin,sculpture,scale,z_min,carry,prop):
    collection=bpy.context.scene.collection
    root=bpy.data.objects.new(f"character_{index:02}",None)
    root.empty_display_type="PLAIN_AXES"
    root.empty_display_size=.15
    collection.objects.link(root)
    root["rig_index"]=index
    root["carry_side"]=carry

    armature=bpy.data.armatures.new(f"Rig skeleton {index:02}")
    rig=bpy.data.objects.new(f"rig_{index:02}",armature)
    rig["model_scale"]=scale
    collection.objects.link(rig)
    rig.parent=root
    rig.show_in_front=True
    armature.display_type="OCTAHEDRAL"

    bpy.context.view_layer.objects.active=rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    raw={**BASE_BONES,**sculpture.limbs}
    def coordinate(point):
        x,y,z=point
        return (scale*x,scale*y,scale*(z-z_min))
    for name,(head,tail,parent) in raw.items():
        bone=armature.edit_bones.new(f"{name}_{index:02}")
        bone.head=coordinate(head)
        bone.tail=coordinate(tail)
        if parent:
            bone.parent=armature.edit_bones[f"{parent}_{index:02}"]
    bpy.ops.object.mode_set(mode="OBJECT")
    groups={name:skin.vertex_groups.new(name=f"{name}_{index:02}") for name in raw}
    for vert,(binding,position) in enumerate(zip(sculpture.weights,sculpture.verts)):
        for bone,weight in weights(binding,position):
            if weight>.000001:
                groups[bone].add([vert],weight,"REPLACE")
    skin.parent=rig
    modifier=skin.modifiers.new("Paper figure skeleton","ARMATURE")
    modifier.object=rig
    modifier.use_vertex_groups=True
    for bone in rig.pose.bones:
        bone.rotation_mode="QUATERNION"
    soles={side:[Vector(coordinate(point)) for binding,point in zip(sculpture.weights,sculpture.verts)
                 if binding=="foot_"+side] for side in ("l","r")}
    build_actions(rig,index,carry,prop,soles,sculpture.limbs)
    rig.select_set(False)
    return root


def show_action(root,action):
    rig=next(child for child in root.children if child.type=="ARMATURE")
    frame={"idle":15,"walk":0,"sit":25,"cheer":10,"talk":16,"jump":15,"place":18}[action]
    track=rig.animation_data.nla_tracks[f"{root.name}_{action}"]
    strip=track.strips[0]
    strip.use_animated_time=True
    strip.strip_time=frame
    track.mute=False
