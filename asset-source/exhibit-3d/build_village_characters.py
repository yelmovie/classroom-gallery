"""Build the four thirty-resident GLB packs and editable Blender lineups.

Blender -b --factory-startup --python build_village_characters.py -- christmas --preview
Pass any one theme or "all". Published meshes share one color-attribute material.
"""
from math import cos, pi, sin
from pathlib import Path
import json
import struct
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_christmas import linear, material, profile_ccw
from village_character_rig import ACTS, FPS, build_rig, show_action


ROOT = Path(__file__).resolve().parents[2]
SKINS = ("b87c59","e0ac7d","8e614d","ce9373","edbd8c","a56e56")
HAIR = ("52372f","313744","745040","564354","373437")
INK = "282632"
PAPER = "f7dfab"
SKY = "b8d8dd"
GOLD = "eab864"

THEMES = {
    "christmas": {
        "title": "WINTER VILLAGE", "stage": "254750",
        "coats": ("b64655","b97142","36756b","3d6484","438a70","846292"),
        "accent": ("80c4aa","f4bf73","ecc772","f5cc82","e77163","bddeee"),
        "props": ("gift","bread","lantern","bell","fir","staff"),
        "roles": ("Gift courier","Winter baker","Lamp keeper","Winter musician","Tree decorator","Snow guide"),
        "hats": ("Point cap","Pom knit","Earmuffs","Winter hood","Round brim"),
    },
    "halloween": {
        "title": "FABLE MOUNTAIN", "stage": "3b314d",
        "coats": ("894963","5c6588","735294","434a77","a46155","667667"),
        "accent": ("ed9862","9ecaa5","e4a668","c9afd8","e9b374","e9cb8c"),
        "props": ("pumpkin","potion","broom","spellbook","mushroom","moonmap"),
        "roles": ("Pumpkin keeper","Forest mixer","Broom maker","Book keeper","Mushroom tender","Moon guide"),
        "hats": ("Point hat","Moon hood","Bat ears","Tall hat","Mushroom cap"),
    },
    "chuseok": {
        "title": "HARVEST HOMES", "stage": "5c493d",
        "coats": ("987953","ae7666","577981","83647d","76805b","986b59"),
        "accent": ("e8bb67","efba9c","f0ce97","d9adb8","e0c26f","b9b4a1"),
        "props": ("basket","songpyeon","lantern","drum","rice","tea"),
        "roles": ("Harvest carrier","Songpyeon maker","Hanok lamp keeper","Harvest musician","Sheaf carrier","Tea host"),
        "hats": ("Linen scarf","Straw brim","Hair knot","Headband","Wide dark brim"),
    },
    "hangeul": {
        "title": "HALL OF LETTERS", "stage": "3b5350",
        "coats": ("456f88","626d85","856052","768d72","98666b","6d7664"),
        "accent": ("c2b487","dfc79c","ddb38a","d6c1a2","debba1","e3bc77"),
        "props": ("draft","brush","woodblock","paper","bookstack","openbook"),
        "roles": ("Hall scholar","Brush maker","Woodblock carver","Paper maker","Book giver","Courtyard reader"),
        "hats": ("Headscarf","Topknot","Black square cap","Wrapped hood","Broad dark brim"),
    },
}


def swatch(hex_color, amount=1):
    channels=[int(hex_color[i:i+2],16) for i in (0,2,4)]
    return "".join(f"{max(0,min(255,round(channel*amount))):02x}" for channel in channels)


class Sculpture:
    def __init__(self):
        self.verts=[]
        self.faces=[]
        self.colors=[]
        self.smooth=set()
        self.binding="pelvis"
        self.weights=[]
        self.limbs={}

    def add(self,verts,faces,color,smooth=False):
        start=len(self.verts)
        self.verts.extend(verts)
        if smooth:
            self.smooth.update(range(len(self.faces),len(self.faces)+len(faces)))
        self.faces.extend(tuple(index+start for index in face) for face in faces)
        self.colors.extend([color]*len(verts))
        self.weights.extend([self.binding]*len(verts))

    def lathe(self,x,y,levels,color,n=8,smooth=False):
        verts=[]
        for level in levels:
            z,rx,ry,*offset=level
            dx,dy=offset if offset else (0,0)
            verts.extend((x+dx+rx*cos(i*2*pi/n),y+dy+ry*sin(i*2*pi/n),z) for i in range(n))
        faces=[tuple(reversed(range(n)))]
        for row in range(len(levels)-1):
            for i in range(n):
                a=row*n+i
                b=row*n+(i+1)%n
                faces.append((a,b,b+n,a+n))
        faces.append(tuple(range(len(verts)-n,len(verts))))
        self.add(verts,faces,color,smooth)

    def box(self,x,y,z,w,d,h,color,yaw=0):
        points=[(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]
        verts=[(x+a*cos(yaw)-b*sin(yaw),y+a*sin(yaw)+b*cos(yaw),z+s*h/2)
               for s in (-1,1) for a,b in points]
        self.add(verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],color)

    def ball(self,x,y,z,rx,ry,rz,color,n=8,smooth=True):
        self.lathe(x,y,[(z-rz,rx*.34,ry*.34),(z-rz*.57,rx*.81,ry*.81),
                        (z,rx,ry),(z+rz*.59,rx*.81,ry*.81),(z+rz,rx*.34,ry*.34)],color,n,smooth)

    def rod(self,a,b,r1,r2,color,n=6):
        p,q=Vector(a),Vector(b)
        axis=(q-p).normalized()
        binormal=axis.cross(Vector((0,0,1) if abs(axis.z)<.93 else (0,1,0))).normalized()
        normal=axis.cross(binormal)
        verts=[tuple(center+radius*(binormal*cos(i*2*pi/n)+normal*sin(i*2*pi/n)))
               for center,radius in ((p,r1),(q,r2)) for i in range(n)]
        faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]
        faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
        self.add(verts,faces,color)

    def prism(self,coords,y,depth,color):
        points=profile_ccw(list(coords))
        n=len(points)
        verts=[(x,y+d,z) for d in (-depth/2,depth/2) for x,z in points]
        faces=[tuple(range(n)),tuple(reversed(range(n,2*n)))]
        faces.extend((i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n))
        self.add(verts,faces,color)

    def stamp(self,x,y,z,rx,ry,color,n=4):
        verts=[(x,y,z+ry),(x+rx,y,z),(x,y+rx*.75,z),(x-rx,y,z),(x,y-rx*.75,z),(x,y,z-ry)]
        self.add(verts,[(0,1,2),(0,2,3),(0,3,4),(0,4,1),(5,2,1),(5,3,2),(5,4,3),(5,1,4)],color)

    def star(self,x,y,z,r,color,n=5):
        coords=[]
        for i in range(n*2):
            a=pi/2+i*pi/n
            q=r if i%2==0 else r*.45
            coords.append((x+q*cos(a),z+q*sin(a)))
        self.prism(coords,y,.025,color)

    def crescent(self,x,y,z,r,color):
        outer=[(x+r*cos(a*pi/180),z+r*sin(a*pi/180)) for a in range(64,310,25)]
        inner=[(x+r*.3+r*.73*cos(a*pi/180),z+r*.02+r*.81*sin(a*pi/180)) for a in range(300,62,-28)]
        self.prism(outer+inner,y,.019,color)


def face(s,theme,style,group,hair,skin):
    s.lathe(0,0,[(1.036,.065,.054),(1.118,.091,.076)],skin,7,True)
    width=(.153,.161,.148,.170,.155)[style]+.004*(group%2)
    s.lathe(0,-.006,[(1.099,width*.48,.080),(1.141,width*.79,.111),(1.211,width,.137),
                    (1.307,width*.97,.132),(1.369,width*.72,.105)],skin,9,True)
    s.lathe(0,.027,[(1.304,width*.99,.110),(1.372,width*.995,.110),(1.413,width*.69,.087)],hair,9,True)
    for side in (-1,1):
        s.ball(side*.150,-.004,1.216,.032,.029,.043,skin,6)
        y=-.135 if side==-1 else -.136
        s.ball(side*.061,y,1.258,.013,.009,.018,INK,5)
        brow=swatch(hair,1.1)
        s.rod((side*.083,y+.004,1.289),(side*.040,y+.004,1.296+style*.002),.010,.008,brow,4)
        s.ball(side*.098,-.123,1.220,.018,.007,.009,swatch(skin,.86),5)
    s.ball(0,-.141,1.230,.020,.022,.018,swatch(skin,1.045),6)
    s.binding="jaw"
    s.rod((-.033,-.133,1.181),(0,-.140,1.173),.006,.006,swatch(skin,.57),4)
    s.rod((0,-.140,1.173),(.037,-.130,1.189+.002*(style%3)),.006,.005,swatch(skin,.57),4)
    if style in (0,4) and group in (1,3,5):
        s.lathe(0,-.030,[(1.092,.062,.067),(1.127,.101,.112),(1.155,.102,.108)],swatch(hair,1.18),8,True)
    s.binding="head"


def cover(s,theme,style,coat,accent,hair,role):
    top=1.375
    if theme=="christmas":
        if style==0:
            s.lathe(0,0,[(top,.186,.150),(top+.13,.146,.111,.03,.02),
                         (top+.275,.035,.034,.133,.0)],coat,8)
            s.lathe(0,0,[(top-.017,.189,.153),(top+.038,.190,.158)],PAPER,9)
            s.ball(.144,-.004,top+.286,.062,.060,.058,PAPER,7)
        elif style==1:
            s.lathe(0,0,[(top-.03,.182,.152),(top+.066,.170,.145),(top+.147,.109,.106)],coat,9,True)
            s.lathe(0,0,[(top-.035,.187,.156),(top+.018,.187,.156)],accent,9)
            s.ball(0,.006,top+.172,.058,.057,.058,accent,7)
        elif style==2:
            s.lathe(0,.015,[(top-.013,.168,.139),(top+.05,.159,.130),(top+.079,.100,.100)],coat,9)
            for direction in (-1,1):
                s.ball(direction*.164,-.015,1.254,.069,.067,.090,accent,7)
                s.rod((direction*.176,.004,1.303),(direction*.102,.004,1.444),.022,.022,coat)
        elif style==3:
            s.ball(0,.055,1.29,.195,.153,.242,coat,8)
            for side in (-1,1):
                s.rod((side*.161,-.064,1.159),(side*.177,-.093,1.314),.034,.027,accent,6)
            s.lathe(0,.046,[(1.381,.186,.118),(1.470,.182,.110),(1.511,.086,.069)],coat,8)
        else:
            s.lathe(0,0,[(top-.033,.240,.186),(top+.006,.238,.184)],swatch(coat,.72),9)
            s.lathe(0,0,[(top,.165,.131),(top+.052,.163,.127),(top+.151,.116,.105)],coat,9)
            s.lathe(0,0,[(top+.007,.169,.135),(top+.036,.169,.135)],accent,9)
        return

    if theme=="halloween":
        if style==0:
            s.lathe(0,.0,[(top-.024,.246,.196),(top+.016,.241,.194)],swatch(coat,.62),9)
            s.lathe(0,.0,[(top,.151,.138),(top+.139,.115,.089,.055,.003),
                          (top+.288,.016,.020,.119,.012)],swatch(coat,.81),8)
            s.lathe(0,0,[(top+.028,.155,.141),(top+.062,.148,.130)],accent,8)
        elif style==1:
            s.ball(0,.047,1.289,.205,.171,.249,coat,8)
            s.lathe(0,.045,[(1.377,.169,.110),(1.460,.150,.106),(1.562,.054,.051,-.099,.018)],coat,7)
            s.crescent(-.114,-.139,1.404,.057,accent)
        elif style==2:
            s.lathe(0,0,[(top-.020,.174,.139),(top+.058,.147,.130),(top+.089,.103,.099)],swatch(coat,.72),8)
            for q in (-1,1):
                s.prism([(q*.082,1.405),(q*.206,1.410),(q*.184,1.609),(q*.147,1.52)],.022,.056,swatch(coat,.65))
                s.prism([(q*.142,1.428),(q*.182,1.438),(q*.175,1.550)],-.010,.016,accent)
        elif style==3:
            s.lathe(0,0,[(top-.025,.223,.173),(top+.014,.220,.169)],INK,9)
            s.lathe(0,0,[(top,.143,.127),(top+.037,.146,.131),(top+.226,.153,.136)],swatch(coat,.48),8)
            s.lathe(0,0,[(top+.027,.152,.134),(top+.061,.152,.134)],accent,9)
            s.stamp(.047,-.136,top+.049,.039,.034,GOLD)
        else:
            s.lathe(0,0,[(top-.04,.213,.170),(top+.033,.240,.177),(top+.118,.204,.147),
                         (top+.181,.129,.098)],"b65e68",10)
            for x,y,z in [(-.107,-.131,1.445),(.078,-.149,1.444),(.028,-.085,1.524)]:
                s.ball(x,y,z,.044,.022,.026,PAPER,6)
        return

    dark="373b44" if theme=="hangeul" else "524542"
    if style==0:
        s.lathe(0,.015,[(top-.044,.177,.143),(top+.051,.162,.127),(top+.083,.104,.110)],accent,9)
        s.prism([(.103,1.389),(.217,1.269),(.166,1.206),(.109,1.291)],.040,.047,accent)
    elif style==1 and theme=="chuseok":
        s.lathe(0,0,[(top-.049,.245,.198),(top-.023,.248,.199),
                     (top+.124,.119,.097),(top+.132,.043,.048)],"ca9d55",10)
        s.lathe(0,0,[(top-.049,.251,.200),(top-.036,.250,.200)],"f0ca82",10)
    elif style==1:
        s.ball(0,.037,top+.031,.108,.093,.070,hair,7)
        s.ball(.009,.046,top+.129,.059,.059,.073,hair,7)
        s.rod((-.074,.04,top+.096),(.071,.04,top+.127),.015,.013,accent,6)
    elif style==2 and theme=="chuseok":
        s.ball(.09,.085,1.382,.122,.095,.104,hair,7)
        s.rod((.039,.038,1.410),(.219,.035,1.423),.011,.009,accent,5)
    elif style==2:
        s.lathe(0,.021,[(top-.031,.174,.147),(top+.008,.175,.148)],dark,8)
        s.box(0,.028,top+.086,.235,.220,.168,dark)
        s.box(0,.026,top+.173,.264,.230,.040,swatch(dark,1.1))
    elif style==3:
        s.lathe(0,.013,[(1.318,.178,.140),(1.364,.177,.139)],accent,9)
        s.ball(0,.049,top+.090,.056,.060,.071,hair,8)
        if theme=="hangeul":
            for side in (-1,1):
                s.rod((side*.160,-.031,1.340),(side*.164,.034,1.141),.032,.021,accent,6)
        s.prism([(-.148,1.342),(-.204,1.310),(-.218,1.198),(-.178,1.250)],.019,.042,accent)
    else:
        s.lathe(0,.008,[(top-.022,.237,.194),(top+.007,.236,.192)],dark,10)
        s.lathe(0,.011,[(top,.112,.104),(top+.116,.091,.091),(top+.146,.070,.067)],dark,8)
        s.lathe(0,.010,[(top+.007,.123,.109),(top+.033,.116,.105)],swatch(accent,.65),8)
        if role==0 and theme=="hangeul":
            s.rod((-.183,.025,top+.049),(-.104,.025,top+.096),.017,.026,dark,5)
            s.rod((.183,.025,top+.049),(.104,.025,top+.096),.017,.026,dark,5)


def clothing(s,theme,style,group,coat,accent,skin):
    broad=(.179,.207,.174,.211,.190)[style]+.012*(group%2)
    lean=(0,.020,-.026,.020,-.008)[style]
    step=(-.018,.049,-.056,.010,.041)[style]
    split=theme in ("christmas","halloween") or style in (1,3)
    leg="59464f" if theme in ("christmas","halloween") else "ad987d"
    shoe=swatch(coat,.49)
    for sign in (-1,1):
        x=sign*(.091+style*.006)
        y=sign*step
        suffix="l" if sign<0 else "r"
        hip=(sign*.094,.006,.505)
        knee=(x*.983,y*.51,.319)
        ankle=(x,y,.135)
        toe=(x,y-.115,.065)
        s.limbs["thigh_"+suffix]=(hip,knee,"pelvis")
        s.limbs["shin_"+suffix]=(knee,ankle,"thigh_"+suffix)
        s.limbs["foot_"+suffix]=(ankle,toe,"shin_"+suffix)
        s.binding="foot_"+suffix
        s.lathe(x,y-.047,[(.005,.075,.113),(.065,.085,.128),(.155,.078,.094)],shoe,7)
        s.binding="leg_"+suffix
        s.lathe(x,y,[(.122,.062,.060),(.255,.067,.064,0,-y*.33),
                      (.319,.069,.068,knee[0]-x,knee[1]-y),
                      (.382,.073,.069,(hip[0]-x)*.7,(hip[1]-y)*.68),
                      (.505,.078,.075,hip[0]-x,hip[1]-y)],leg,7)

    hem=broad*(.93 if split else 1.34)
    lower=.439 if split else .175
    s.binding="torso" if split else "robe"
    s.lathe(lean,.006,[(lower,hem,.157),(max(lower+.07,.523),broad,.141),
                        (.751,broad*.92,.143),(.929,broad*.90,.125),(1.043,.093,.078)],coat,9)
    edge="f3dfbc" if theme=="christmas" else swatch(coat,.70)
    s.lathe(lean,.006,[(lower-.012,hem*1.015,.163),(lower+.036,hem*1.015,.165)],edge,8)
    s.lathe(lean,.006,[(.62,broad*1.003,.145),(.653,broad*1.009,.145)],accent,8)

    if theme=="christmas":
        s.lathe(0,.001,[(.960,.108,.106),(1.035,.121,.107),(1.089,.109,.106)],accent,9)
        x=-.080 if style%2 else .065
        s.prism([(x-.034,.995),(x+.039,.995),(x+.046,.708),(x-.019,.689)],-.139,.032,accent)
        for i in range(3):
            s.stamp(lean+.017,-.145,.714+i*.057,.012,.014,GOLD)
    elif theme=="halloween":
        s.prism([(-.115,1.023),(-.244,.907),(-.298,lower+.03),(-.169,lower-.018),
                 (.005,lower+.059),(.153,lower-.036),(.274,lower+.056),(.218,.912),(.097,1.028)],
                .132,.035,swatch(coat,.69))
        s.prism([(-.178,.942),(-.024,.772),(.031,.772),(.203,.945),(.084,1.009),(-.066,1.008)],
                -.110,.045,swatch(coat,.80))
        s.star(.013,-.149,.880,.046,accent)
    else:
        for sign in (-1,1):
            s.rod((sign*.093,-.103,1.013),(sign*.011-.014,-.139,.840),.019,.016,PAPER,5)
        s.rod((-.015,-.142,.854),(.010,-.158,.735),.019,.013,accent,5)
        s.rod((-.015,-.141,.850),(.096,-.154,.807),.017,.013,accent,5)
        if group%2==0:
            s.prism([(-.112,.645),(.094,.644),(.072,lower+.045),(-.087,lower+.067)],
                    -.151,.026,swatch(coat,1.13))
    side=1 if (style+group)%2==0 else -1
    carry_z=(.736,.825,.674,.789,.718)[style]
    carry_x=side*(.365+(.018 if style%2 else 0))
    for sign in (-1,1):
        holding=sign==side
        suffix="l" if sign<0 else "r"
        shoulder=(sign*(broad*.78)+lean,.008,.941)
        elbow=(sign*(broad+.060),-.062 if holding else .015,.762)
        grip=(carry_x,-.154,carry_z) if holding else (sign*(broad+.074),-.059,.538+style*.033)
        hand_tip=(grip[0],grip[1]-.091,grip[2]-.018)
        s.limbs["upper_arm_"+suffix]=(shoulder,elbow,"spine")
        s.limbs["forearm_"+suffix]=(elbow,grip,"upper_arm_"+suffix)
        s.limbs["hand_"+suffix]=(grip,hand_tip,"forearm_"+suffix)
        s.binding="upper_arm_"+suffix
        s.rod(shoulder,elbow,.081,.065,coat,7)
        s.binding="forearm_"+suffix
        s.rod(elbow,grip,.063,.050,coat,7)
        base=Vector(grip).lerp(Vector(elbow),.22)
        s.rod(base,grip,.061,.054,accent,7)
        s.binding="hand_"+suffix
        s.ball(*grip,.055,.048,.058,accent if theme=="christmas" else skin,7)
    s.binding="hand_r" if side>0 else "hand_l"
    return carry_x,-.236,carry_z


def book_mark(s,x,y,z,kind,accent,scale):
    w,d,h=.36*scale,.235*scale,.066*scale
    if kind in ("bookstack","paper"):
        for j in range(3 if kind=="bookstack" else 4):
            height=z+(j-1)*h*.74
            s.box(x+j*.009,y,height,w,d,h*.81,PAPER if kind=="paper" else ("55788c","a36966","698575")[j%3],j*.07)
            s.box(x+j*.009,y-.014,height+.009,w*.932,d*.946,h*.44,PAPER,j*.07)
        return
    if kind in ("draft","openbook","moonmap"):
        s.box(x,y,z,w+.02,d,.054*scale,accent)
        for side in (-1,1):
            s.box(x+side*w*.23,y-.012,z+.032,w*.47,d*.92,.018*scale,PAPER)
            for i in range(3):
                s.box(x+side*w*.23,y-.063+i*.025,z+.044,w*.33,.011,.006,"796757")
        if kind=="moonmap":
            s.crescent(x+w*.32,y-.116,z+.066,.072*scale,GOLD)
        return
    s.box(x,y,z,w,d,h*1.54,("574358" if kind=="spellbook" else "493c3c"))
    s.box(x,y-.075,z,w*.92,.020,h*.87,PAPER)
    s.box(x,y-.124,z-.010,w*1.03,.028,h*1.74,accent)
    if kind=="spellbook":
        s.crescent(x,y-.141,z,.053*scale,GOLD)
    else:
        for i in range(4):
            s.box(x-.105+i*.065,y-.145,z+.005,.012,.011,.077,accent)
            s.box(x-.088+i*.065,y-.145,z+.033,.042,.011,.011,accent)


def prop(s,theme,kind,style,grip,accent):
    x,y,z=grip
    scale=(.89,1.04,.95,1.10,1.0)[style]
    q=1 if x>0 else -1
    if kind in ("draft","openbook","bookstack","paper","woodblock","spellbook","moonmap"):
        book_mark(s,x+q*.02,y-.026,z,kind,accent,scale)
        if kind=="moonmap":
            s.rod((x+q*.149,y,z-.285),(x+q*.158,y,z+.26),.014,.014,"ae785c",6)
            s.crescent(x+q*.159,y-.017,z+.274,.075,accent)
    elif kind=="gift":
        w=.29*scale
        h=(.235,.270,.195,.285,.220)[style]
        s.box(x+q*.035,y,z-h*.14,w,w*.79,h,("bf5768","769b84","ae5e6c","5e88a3","9e706e")[style],.15*(-1)**style)
        s.box(x+q*.037,y-.117,z-h*.14,.053,.022,h*1.03,PAPER)
        s.box(x+q*.037,y-.118,z-h*.12,w*1.06,.024,.048,PAPER)
        s.ball(x+q*.082,y,z+h*.40,.071,.035,.029,accent,6)
        s.ball(x-q*.013,y,z+h*.40,.073,.035,.031,accent,6)
    elif kind=="bread":
        for i in range(1+(style%2)):
            px=x+(i-.3)*.104
            s.ball(px,y,z,.093*scale,.089*scale,(.160-.038*i)*scale,"d49652",7)
            for j in range(3):
                s.rod((px-.049,y-.075,z-.049+j*.056),(px+.044,y-.079,z-.028+j*.056),.010,.009,PAPER,4)
    elif kind=="lantern":
        rr=(.097,.118,.105,.113,.083)[style]
        cap="435356" if theme=="chuseok" else "734a49"
        s.lathe(x,y,[(z-.17,rr*.74,rr*.74),(z-.114,rr,rr),(z+.075,rr,rr),
                     (z+.138,rr*.82,rr*.82)],"ffd291",6 if style%2 else 8)
        for direction in (-1,1):
            s.lathe(x,y,[(z+direction*.155,rr*1.19,rr*1.14),(z+direction*.155+.024,rr*1.20,rr*1.15)],cap,8)
        for i in range(4):
            radians=pi*.25+i*pi*.5
            dx,dy=rr*cos(radians),rr*sin(radians)
            s.rod((x+dx,y+dy,z-.144),(x+dx,y+dy,z+.156),.010,.010,accent,5)
        s.rod((x,y,z+.157),(x,y,z+.222),.022,.022,cap,5)
    elif kind=="bell":
        r=.116*scale
        s.lathe(x,y,[(z-.119,r*1.18,r*1.12),(z-.072,r,r),(z+.087,r*.55,r*.54),
                     (z+.115,r*.28,r*.30)],("cf9255" if style%2 else GOLD),8)
        s.lathe(x,y,[(z-.126,r*1.20,r*1.15),(z-.108,r*1.20,r*1.15)],PAPER,8)
        s.rod((x,y,z+.109),(x,y,z+.181),.029,.023,"9c654e",6)
        s.stamp(x,y,z-.132,r*.32,r*.40,"9c654e")
    elif kind=="fir":
        s.rod((x,y,z-.147),(x,y,z+.03),.029,.026,"9e6254",6)
        for i in range(3):
            bottom=z-.092+i*.084
            radius=(.137-.034*i)*scale
            s.lathe(x,y,[(bottom,radius,radius*.86),(bottom+.153,radius*.14,radius*.13)],
                    ("35695d","478776","5f9c80")[i],7)
            s.stamp(x+(i%2)*.034,y-radius*.83,bottom+.025,.027,.031,("e78571" if i%2 else GOLD))
        s.star(x,y-.023,z+.242,.046,accent)
    elif kind in ("staff","broom","brush"):
        long=kind!="brush"
        reach=.54*scale if long else .20*scale
        top=(x-q*.076,y,z+reach)
        bottom=(x+q*.097,y+.025,z-reach)
        s.rod(bottom,top,.018 if long else .028,.016,"936856",7)
        if kind=="staff":
            s.lathe(top[0],y,[(top[2]-.049,.041,.036),(top[2]+.015,.041,.036)],accent,7)
            s.prism([(top[0]-.065,top[2]+.004),(top[0]+.12,top[2]+.004),(top[0]+.173,top[2]+.068),
                     (top[0]+.119,top[2]+.123),(top[0]-.065,top[2]+.123)],y-.013,.035,"b9d6d5")
        elif kind=="broom":
            s.lathe(bottom[0],bottom[1],[(bottom[2]-.091,.097,.087),(bottom[2]+.04,.054,.048),
                    (bottom[2]+.118,.030,.032)],"d5ac65",7)
            s.lathe(bottom[0],bottom[1],[(bottom[2]+.016,.066,.063),(bottom[2]+.040,.064,.060)],accent,7)
        else:
            s.rod(top,(top[0]-q*.035,y-.006,top[2]+.121),.042,.003,"3b3743",8)
            s.lathe(top[0],y,[(top[2]-.041,.032,.030),(top[2]-.019,.035,.034)],accent,7)
    elif kind=="pumpkin":
        r=.145*scale
        s.lathe(x,y,[(z-r,.07,.068),(z-r*.65,r*.92,r*.87),(z+r*.50,r,r),
                     (z+r,.068,.065)],"cc7849",10,True)
        for i in range(5):
            a=2*pi*i/5
            s.ball(x+r*.69*cos(a),y+r*.64*sin(a),z,r*.42,r*.43,r*.91,"e88946",7)
        s.rod((x,y,z+r*.91),(x+.029,y+.021,z+r+.055),.031,.021,"64785b",6)
        for side in (-1,1):
            verts=[(x+side*.023,z+.019),(x+side*.071,z+.018),(x+side*.049,z+.064)]
            s.prism(verts,y-r*.91,.014,"69424b")
        s.rod((x-.047,y-r*.96,z-.032),(x+.045,y-r*.96,z-.034),.012,.011,"69424b",4)
    elif kind=="potion":
        r=.092*scale
        s.lathe(x,y,[(z-.14,r*.71,r*.66),(z-.077,r,r),(z+.031,r,r),
                     (z+.119,r*.37,r*.44),(z+.16,r*.37,r*.44)],("8ab2a3","826697","b47c9a","76a3b1","a5a96f")[style],8)
        s.lathe(x,y,[(z+.129,r*.54,r*.56),(z+.189,r*.53,r*.55)],PAPER,7)
        s.star(x,y-r,z-.045,r*.49,GOLD)
    elif kind=="mushroom":
        s.rod((x,y,z-.15),(x+.019,y,z+.125),.042,.027,"e8cb90",8)
        for i in range(1+style%2):
            px=x+i*.135-.020
            pz=z+.096-i*.075
            r=(.14-.025*i)*scale
            s.lathe(px,y,[(pz-.038,r*.84,r*.75),(pz,r,r*.86),(pz+.085,r*.73,r*.63),
                          (pz+.117,r*.47,r*.42)],("c46069","ab6596","bb8655")[style%3],8)
            for j in (-1,0,1):
                s.ball(px+j*r*.52,y-r*.64,pz+.047+abs(j)*.016,r*.22,r*.12,r*.13,PAPER,5)
    elif kind in ("basket","songpyeon"):
        r=.145*scale
        s.lathe(x,y,[(z-.124,r*.69,r*.63),(z-.075,r*.88,r*.78),(z+.01,r,r*.82)],"ba885b",9)
        s.lathe(x,y,[(z-.004,r*1.06,r*.89),(z+.027,r*1.06,r*.89)],"e0ba7a",9)
        colors=("c5875c","e2b965","b59169") if kind=="basket" else ("efcfa7","b3c49d","d6a1a6")
        for i in range(5):
            a=i*2*pi/5
            s.ball(x+r*.52*cos(a),y+r*.44*sin(a),z+.039,r*.37,r*.29,r*.34,
                   colors[(i+style)%3],6)
        if kind=="basket":
            s.rod((x-r,y,z+.004),(x-r*.65,y,z+.177),.016,.018,"c79563",5)
            s.rod((x-r*.65,y,z+.177),(x+r*.65,y,z+.177),.018,.018,"c79563",5)
            s.rod((x+r*.65,y,z+.177),(x+r,y,z+.004),.018,.016,"c79563",5)
    elif kind=="drum":
        r=.112*scale
        s.lathe(x,y,[(z-.155,r,r),(z-.081,r*.84,r*.83),(z-.004,r*.55,r*.57),
                     (z+.085,r*.83,r*.84),(z+.147,r,r)],"9c6451",9)
        for a in range(6):
            t=a*pi/3
            dx,dy=r*cos(t),r*sin(t)
            s.rod((x+dx,y+dy,z-.143),(x-dy,y+dx,z+.133),.009,.009,accent,5)
        for d0 in (-.166,.146):
            s.lathe(x,y,[(z+d0,r*1.08,r*1.08),(z+d0+.024,r*1.08,r*1.08)],PAPER,8)
    elif kind=="rice":
        for i in range(7):
            sx=x+(i-3)*.039
            t=z+.195+.034*(i%3)
            s.rod((x+(i-3)*.018,y,z-.158),(sx,y+(i%2)*.027,t),.013,.007,"bf9853",5)
            for j in range(3):
                s.stamp(sx+(j-1)*.019,y+(i%2)*.027,t+.024*j,.023,.034,GOLD)
        s.lathe(x,y,[(z-.014,.061,.060),(z+.027,.064,.054)],accent,7)
    elif kind=="tea":
        color=("769682","839e9b","d1a17c","9a7477","afaa8c")[style]
        s.ball(x,y,z,.124*scale,.104*scale,.097*scale,color,8)
        s.lathe(x,y,[(z+.073,.078,.068),(z+.103,.070,.064)],color,8)
        s.ball(x,y,z+.114,.031,.031,.025,accent,6)
        s.rod((x+q*.091,y-.009,z+.012),(x+q*.187,y-.012,z+.074),.042,.023,color,7)
        s.rod((x-q*.093,y,z+.047),(x-q*.167,y,z+.097),.017,.018,color,6)
        s.rod((x-q*.167,y,z+.097),(x-q*.126,y,z-.049),.018,.017,color,6)


def paint_mesh(name, sculpture, shared_material, height):
    z_min=min(v[2] for v in sculpture.verts)
    z_max=max(v[2] for v in sculpture.verts)
    scale=height/(z_max-z_min)
    verts=[(x*scale,y*scale,(z-z_min)*scale) for x,y,z in sculpture.verts]
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],sculpture.faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth=polygon.index in sculpture.smooth
    colors=mesh.color_attributes.new(name="Color",type="BYTE_COLOR",domain="POINT")
    for i, hex_color in enumerate(sculpture.colors):
        colors.data[i].color_srgb=tuple(int(hex_color[j:j+2],16)/255 for j in (0,2,4))+(1.0,)
    mesh.color_attributes.active_color=colors
    mesh.materials.append(shared_material)
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj, scale, z_min


def build_character(theme,index,shared_material,settings):
    group,style=divmod(index,5)
    s=Sculpture()
    coat=swatch(settings["coats"][group],(.93,1.09,.86,1.04,1)[style])
    accent=swatch(settings["accent"][group],(1.03,.94,1.05,1,.91)[style])
    hair=HAIR[(group+style*2)%len(HAIR)]
    skin=SKINS[(group*3+style)%len(SKINS)]
    if theme=="halloween" and style in (1,3):
        skin=("ac96a5","ac96a5","98ae89","b09eac","c19678","99a9a4")[group]
    grip=clothing(s,theme,style,group,coat,accent,skin)
    prop_binding=s.binding
    s.binding="head"
    face(s,theme,style,group,hair,skin)
    cover(s,theme,style,coat,accent,hair,group)
    s.binding=prop_binding
    kind=settings["props"][group]
    prop(s,theme,kind,style,grip,accent)
    obj, scale, z_min=paint_mesh(f"skin_{index:02}",s,shared_material,(1.45,1.54,1.39,1.49,1.57)[style]+.01*(group%3))
    obj=build_rig(index,obj,s,scale,z_min,prop_binding[-1],kind)
    obj["role"]=settings["roles"][group]
    obj["style"]=settings["hats"][style]
    return obj


def label(name,text,position,size,face_material):
    data=bpy.data.curves.new(name,"FONT")
    data.body=text
    data.size=size
    data.align_x="CENTER"
    data.materials.append(face_material)
    obj=bpy.data.objects.new(name,data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location=position
    obj.rotation_euler=(pi/2,0,0)


def plate(meshes,settings):
    scene=bpy.context.scene
    base=material("Matte lineup base",settings["stage"])
    ink=material("Warm catalog lettering","f2dfa9",.38)
    detail=material("Numbering in muted jade","aacec1",.16)

    for i,obj in enumerate(meshes):
        row,col=divmod(i,6)
        x=(col-2.5)*1.90
        y=0
        z=(4-row)*2.24
        obj.location=(x,y,z)
        pad=Sculpture()
        pad.lathe(x,.017,[(z-.163,.72,.33),(z-.141,.77,.36),(z-.006,.77,.36)],settings["stage"],8)
        platform=bpy.data.meshes.new(f"Catalog riser {i+1:02}")
        platform.from_pydata(pad.verts,[],pad.faces)
        platform.materials.append(base)
        ped=bpy.data.objects.new(platform.name,platform)
        bpy.context.scene.collection.objects.link(ped)
        label(f"Catalog role {i+1:02}",f"{i+1:02} / {obj['role']}",(x,-.63,z-.322),.115,ink)
        label(f"Catalog hat {i+1:02}",obj["style"],(x,-.63,z-.469),.085,detail)

    label("Catalog heading",settings["title"],(0,-.62,11.05),.39,ink)
    label("Catalog subtitle","Original paper figures   /   thirty village residents",(0,-.62,10.745),.159,detail)

    world=bpy.data.worlds.new("Catalog navy paper background")
    world.use_nodes=True
    world.node_tree.nodes["Background"].inputs["Color"].default_value=(*linear("172b34"),1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value=.79
    scene.world=world
    for name,position,energy,color,size in [
        ("Catalog soft key",(-6,-8,14),2800,(1.0,.90,.75),10),
        ("Catalog broad fill",(8,-6,8),2000,(.69,.83,1),9),
        ("Catalog top rim",(0,5,12),1750,(1,.85,.60),9),
    ]:
        light=bpy.data.lights.new(name,"AREA")
        light.energy,light.color,light.shape,light.size=energy,color,"DISK",size
        obj=bpy.data.objects.new(name,light)
        scene.collection.objects.link(obj)
        obj.location=position
        obj.rotation_euler=(Vector((0,0,4.90))-obj.location).to_track_quat("-Z","Y").to_euler()
    camera=bpy.data.cameras.new("Lineup straight-on 6 by 5")
    camera.type="ORTHO"
    camera.ortho_scale=12.15
    obj=bpy.data.objects.new(camera.name,camera)
    scene.collection.objects.link(obj)
    obj.location=(0,-20,5.60)
    obj.rotation_euler=(Vector((0,0,5.31))-obj.location).to_track_quat("-Z","Y").to_euler()
    scene.camera=obj
    scene.render.engine="CYCLES"
    scene.cycles.device="CPU"
    scene.cycles.samples=7
    scene.cycles.use_denoising=True
    scene.render.resolution_x=1510
    scene.render.resolution_y=1530
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="AgX"
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                space=area.spaces.active
                space.region_3d.view_perspective="CAMERA"
                space.shading.color_type="VERTEX"
                space.overlay.show_overlays=False
    return scene


def pose_preview(scene,figures,settings):
    representatives=[figures[i] for i in (0,6,12,18,24,4,14)]
    visible=set(representatives)
    for figure in representatives:
        visible.update(figure.children_recursive)
    for obj in scene.objects:
        if obj.type in ("MESH","FONT","ARMATURE","EMPTY"):
            obj.hide_render=obj not in visible
    caption=material("Pose preview caption","f5ddb4",.40)
    label("Pose preview title",settings["title"]+"  /  MOTION",(0,-.68,1.99),.241,caption)
    for i,(figure,action) in enumerate(zip(representatives,ACTS)):
        x=(i-3)*1.58
        figure.location=(x,0,0)
        figure.rotation_euler.z=(-.20,-.63,-.60,.22,-.19,-.35,-.68)[i]
        show_action(figure,action)
        label("Pose "+action,action.capitalize(),(x,-.684,-.28),.147,caption)
    for obj in scene.objects:
        if obj.type=="LIGHT":
            obj.location.z-=5
            obj.rotation_euler=(Vector((0,0,1.0))-obj.location).to_track_quat("-Z","Y").to_euler()
    scene.camera.location=(0,-17,2.4)
    scene.camera.rotation_euler=(Vector((0,0,.889))-scene.camera.location).to_track_quat("-Z","Y").to_euler()
    scene.camera.data.ortho_scale=11.7
    scene.render.resolution_x=1536
    scene.render.resolution_y=518
    scene.render.filepath=str(ROOT/".work"/"gameplay"/"art"/f"{settings['title'].lower().replace(' ','-')}-poses.png")
    bpy.context.view_layer.update()
    bpy.ops.render.render(write_still=True)


def compact_character_glb(path):
    """Use core normalized-byte glTF attributes for color and skin weights."""
    raw=path.read_bytes()
    json_bytes,kind=struct.unpack_from("<I4s",raw,12)
    assert kind==b"JSON"
    description=json.loads(raw[20:20+json_bytes])
    bin_start=20+json_bytes
    bin_bytes,kind=struct.unpack_from("<I4s",raw,bin_start)
    assert kind==b"BIN\x00" and len(description["buffers"])==1
    packed=raw[bin_start+8:bin_start+8+bin_bytes]
    views=description["bufferViews"]
    accessors=description["accessors"]
    converted={}
    for mesh in description["meshes"]:
        for primitive in mesh["primitives"]:
            attributes=primitive["attributes"]
            for attribute,old_type in (("COLOR_0",5123),("WEIGHTS_0",5126)):
                accessor=accessors[attributes[attribute]]
                view_id=accessor["bufferView"]
                if view_id in converted:
                    continue
                view=views[view_id]
                assert accessor["componentType"]==old_type and accessor["type"]=="VEC4"
                assert not accessor.get("byteOffset",0) and "byteStride" not in view
                start=view.get("byteOffset",0)
                values=packed[start:start+view["byteLength"]]
                if attribute=="COLOR_0":
                    result=bytes(round(value/257) for (value,) in struct.iter_unpack("<H",values))
                else:
                    weight_bytes=bytearray()
                    for row in struct.iter_unpack("<4f",values):
                        rounded=[round(weight*255) for weight in row]
                        dominant=max(range(4),key=lambda i:row[i])
                        rounded[dominant]+=255-sum(rounded)
                        weight_bytes.extend(rounded)
                    result=bytes(weight_bytes)
                assert len(result)==accessor["count"]*4
                converted[view_id]=result
                accessor["componentType"]=5121
                accessor["normalized"]=True

    bin_result=bytearray()
    for index,view in enumerate(views):
        start=view.get("byteOffset",0)
        payload=converted.get(index,packed[start:start+view["byteLength"]])
        bin_result.extend(b"\x00"*(-len(bin_result)%4))
        view["byteOffset"]=len(bin_result)
        view["byteLength"]=len(payload)
        bin_result.extend(payload)
    bin_result.extend(b"\x00"*(-len(bin_result)%4))
    description["buffers"][0]["byteLength"]=len(bin_result)
    text=json.dumps(description,ensure_ascii=False,separators=(",",":")).encode("utf-8")
    text+=b" "*(-len(text)%4)
    length=28+len(text)+len(bin_result)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,length)+struct.pack("<I4s",len(text),b"JSON")+text+
                     struct.pack("<I4s",len(bin_result),b"BIN\x00")+bin_result)


def build(theme,preview):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.context.scene.render.fps=FPS
    settings=THEMES[theme]
    shared=bpy.data.materials.new("Shared paper pigment")
    shared.use_nodes=True
    nodes=shared.node_tree.nodes
    pigment=nodes.new("ShaderNodeVertexColor")
    pigment.layer_name="Color"
    shader=nodes.get("Principled BSDF")
    shared.node_tree.links.new(pigment.outputs["Color"],shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value=.87
    shader.inputs["Specular IOR Level"].default_value=.23
    figures=[build_character(theme,i,shared,settings) for i in range(30)]
    bpy.ops.object.select_all(action="DESELECT")
    for figure in figures:
        figure.select_set(True)
        for descendant in figure.children_recursive:
            descendant.select_set(True)
    bpy.context.view_layer.update()
    export=ROOT/"public"/"exhibit-3d"/"characters"/f"{theme}-v1.glb"
    # Three's flat shading keeps the paper facets without a separate normal buffer.
    staging=ROOT/".work"/"gameplay"/"art"/f"{theme}-v1.glb"
    staging.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(staging),export_format="GLB",use_selection=True,export_normals=False,
                             export_vertex_color="ACTIVE",export_all_vertex_colors=False,export_extras=True,
                             export_animations=True,export_animation_mode="ACTIONS",export_force_sampling=False,
                             export_optimize_animation_size=True,export_optimize_animation_keep_anim_armature=False,
                             export_anim_slide_to_zero=True)
    compact_character_glb(staging)
    staging.replace(export)
    print("CHARACTER_PACK_EXPORTED",theme,export.stat().st_size,flush=True)
    scene=plate(figures,settings)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"asset-source"/"exhibit-3d"/f"{theme}-characters.blend"),compress=True)
    if preview:
        scene.render.image_settings.file_format="PNG"
        scene.render.filepath=str(ROOT/".work"/"character-previews"/f"{theme}-lineup.png")
        bpy.ops.render.render(write_still=True)
        pose_preview(scene,figures,settings)


if __name__=="__main__":
    options=sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else ["all"]
    selected=next((option for option in options if not option.startswith("--")),"all")
    for theme in THEMES if selected=="all" else [selected]:
        build(theme,"--preview" in options)
