"""Build a ginkgo gate, royal study and shared Hangul reading court."""
from math import cos, pi, radians, sin
from pathlib import Path
from random import Random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_village_common import GROUND, ROOT, box, build, disc, group, mesh, rod

PALETTE = {
    "earth":"2c4445","bank":"476258","edge":"557768","ground":"68877a","road":"90a18b",
    "road_light":"bfd0a5","fleck":"82907d","pad":"5d8172","gallery":"365e59","trim":"dbb36b",
    "wood":"714f45","wood_light":"966954","leaf":"d9ac58","leaf_light":"edc36c",
    "leaf_deep":"b1854d","leaf_soft":"b89a58","jade":"619884","jade_deep":"426e67","paper":"ecd1a0",
    "ink":"2a554f","brass":("e1b968",.07),"glow":("ffd599",.45),"stone":"89a091",
    "tile":"3b5254","tile_edge":"52696b","pillar":"9a6556","dusk_paper":"c3a98b",
    "page":"f0dcb2","inkstone":"463f40","skin":"cb9474","black_linen":"38353e",
    "plum_cloth":"905e70","blue_cloth":"56788c","light_cloth":"c9b6a0",
}
ROAD = [(-5.93,-8.39),(-4.38,-6.79),(-3.47,-4.87),(-3.13,-2.35),(-2.20,-.40),
        (-.65,1.55),(1.56,3.34),(3.54,4.59),(5.61,5.89)]


def fan_leaf(col,name,pos,size,yaw,tilt,mat,fold):
    x,y,z=pos
    points=[(0,0),(-.57,.43),(-.79,.71),(-.57,.90),(-.33,1.02),(-.07,1.00),
            (0,.84),(.10,1.00),(.38,1.02),(.61,.88),(.79,.69),(.57,.42)]
    vertices=[]
    for j,(a,b) in enumerate([(0,.48),*points]):
        step=(.12 if j==0 else .033*cos(j*1.45))*size
        u,v=a*cos(tilt)-b*sin(tilt),a*sin(tilt)+b*cos(tilt)
        vertices.append((x+size*u*cos(yaw)-step*sin(yaw),
                         y+size*u*sin(yaw)+step*cos(yaw),z+size*v))
    faces=[]
    indexes=[]
    for j in range(len(points)):
        a,b=j+1,(j+1)%len(points)+1
        faces.append((0,a,b))
        indexes.append(int(j%3==0))
    return mesh(col,name,vertices,faces,[mat,fold],indexes)


def ginkgo(col,name,x,y,s,m,seed):
    random=Random(seed)
    z=GROUND
    trunk=[(x,y,z),(x+.15*s,y,z+1.08*s),(x+.19*s,y+.03*s,z+2.29*s),
           (x-.11*s,y+.1*s,z+3.32*s)]
    for k in range(3):
        rod(col,name+" crooked trunk",trunk[k],trunk[k+1],(.20-k*.054)*s,m["wood"])
    for k,(dx,dy,h,spread) in enumerate([(-1.19,.11,3.22,.69),(.90,.06,3.46,.75),
             (-.67,-.34,3.73,.66),(.57,-.41,3.98,.79),(-.97,.45,4.1,.58),
             (.80,.75,4.22,.61),(.05,.12,4.71,.68),(1.22,.23,3.48,.53),(-1.13,-.14,3.0,.46)]):
        a=trunk[1+k%3]
        end=(x+dx*s,y+dy*s,z+h*s)
        b=((a[0]+end[0])*.51,(a[1]+end[1])*.50,(a[2]+end[2])*.54)
        rod(col,name+" open crown branch",a,b,.064*s,m["wood"],6)
        rod(col,name+" tapered crown twig",b,end,.037*s,m["wood_light"],5)
        for i in range(7):
            angle=2*pi*(i+.19*k)/7
            radius=s*spread*(.32+.43*random.random())
            px=end[0]+radius*cos(angle)
            py=end[1]+.61*radius*sin(angle)
            pz=end[2]+.45*radius*sin(angle)-.27*s
            leaf=m["leaf_light"] if i%5==0 else m["leaf_soft"] if (k+i)%4==0 else m["leaf"]
            fan_leaf(col,name+" crown fan",(px,py,pz),s*random.uniform(.52,.82),
                     random.uniform(-.55,.55),random.uniform(-.67,.74),leaf,m["leaf_deep"])


def glyph_block(col,name,x,y,z,letter,s,mat):
    def solid(label,dx,dz,w,h):
        return box(col,name+" "+label,(x+dx*s,y,z+dz*s),(w*s,.22*s,h*s),mat,.038*s)
    if letter=="ㄱ":
        solid("upper crossbar",0,.40,1.05,.19)
        solid("right downstroke",.427,-.085,.19,.79)
    elif letter=="ㄴ":
        solid("left downstroke",-.427,.085,.19,.79)
        solid("lower crossbar",0,-.40,1.05,.19)
    else:
        solid("short top bar",0,.45,.42,.13)
        solid("crossbar",0,.219,.94,.15)
        radius=.28*s
        for i in range(20):
            a,b=2*pi*i/20,2*pi*(i+1)/20
            rod(col,name+" low loop",(x+radius*cos(a),y,z-.25*s+radius*sin(a)),
                (x+radius*cos(b),y,z-.25*s+radius*sin(b)),.077*s,mat,6)


TARGETS = [
    (-3.29,-2.96,2.08),(-3.25,-2.49,2.03),(-2.05,1.90,2.00),
    (-1.75,2.80,1.90),(-1.54,3.42,1.75),(-1.77,3.55,1.65),
    (6.00,8.42,1.96),(6.34,9.93,1.84),(6.48,9.30,1.90),
]


def tiled_roof(col, name, x, y, rim_z, width, depth, rise, m):
    xs = [-1 + i/6 for i in range(13)]
    ys = [-1,-.76,-.48,-.23,0,.23,.48,.76,1]

    def position(u,v):
        fold = .15*abs(u)**4*(.44+.56*abs(v))
        pitch = rise*(1-abs(v))**1.26
        return (x+u*width*.5,y+v*depth*.5,rim_z+pitch+fold)

    verts=[position(u,v) for u in xs for v in ys]
    cols=len(ys)
    faces=[(i*cols+j,(i+1)*cols+j,(i+1)*cols+j+1,i*cols+j+1)
           for i in range(len(xs)-1) for j in range(cols-1)]
    mesh(col,name+" cut blue roof",verts,faces,[m["tile"]])
    for i, u in enumerate(xs):
        for a,b in zip(ys,ys[1:]):
            e1,e2=position(u,a),position(u,b)
            rod(col,name+" roof seam",e1,e2,.023,m["tile_edge"],5)
    for edge in (-1,1):
        for a,b in zip(xs,xs[1:]):
            rod(col,name+" dark curved eave",position(a,edge),position(b,edge),.047,m["inkstone"],6)
            rod(col,name+" thin jade drip",position(a,edge*.996),position(b,edge*.996),.022,m["jade_deep"],5)
    for a,b in zip(xs,xs[1:]):
        p1,p2=position(a,0),position(b,0)
        rod(col,name+" capped roof ridge",p1,p2,.048,m["tile_edge"],7)


def gate(col, m):
    x,y=-3.13,-2.57
    for side in (-1,1):
        px=x+side*1.25
        dla=.04*side
        box(col,"Moon gate stone foot",(px,y+dla,GROUND+.15),(.44,.51,.30),m["stone"],.071)
        box(col,"Moon gate main post",(px,y+dla,GROUND+1.67),(.23,.23,2.90),m["pillar"],.028)
        box(col,"Moon gate jade bracket",(px,y+dla,GROUND+3.055),(.42,.50,.17),m["jade_deep"],.044)
        box(col,"Moon gate ochre joint",(px,y+dla,GROUND+3.178),(.32,.40,.095),m["trim"],.028)
        box(col,"Entrance lantern",(px+side*.38,y-.12,GROUND+.64),(.17,.21,.34),m["glow"],.035)
        box(col,"Entrance lantern foot",(px+side*.38,y-.12,GROUND+.36),(.25,.26,.28),m["wood"],.044)
    box(col,"Moon gate frame",(x,y,GROUND+3.22),(3.03,.28,.22),m["wood"],.05)
    box(col,"Moon gate jade beam",(x,y,GROUND+3.35),(3.28,.48,.11),m["jade_deep"],.052)
    tiled_roof(col,"Moon gate",x,y,GROUND+3.43,3.48,1.53,.71,m)


def open_hall(col,name,x,y,w,d,wall_height,m):
    floor=GROUND+.27
    box(col,name+" rounded granite base",(x,y,GROUND+.106),(w+.28,d+.27,.212),m["stone"],.10)
    box(col,name+" timber floor",(x,y,floor),(w+.10,d+.07,.11),m["wood_light"],.06)
    for i in range(9):
        px=x+(i-4)*w/9
        box(col,name+" lengthwise floor joint",(px,y,floor+.058),(.009,d*.985,.005),m["wood"])
    for front in (-1,1):
        py=y+front*(d*.43)
        for i in range(4):
            px=x+(i-1.5)*w*.305
            box(col,name+" faced column shoe",(px,py,GROUND+.32),(.235,.23,.206),m["stone"],.041)
            box(col,name+" ochre lacquer post",(px,py,floor+wall_height*.5),(.145,.151,wall_height),m["pillar"],.022)
            box(col,name+" blue bracket",(px,py,floor+wall_height-.032),(.31,.34,.12),m["jade_deep"],.031)
        box(col,name+" beam",(x,py,floor+wall_height+.045),(w+.24,.19,.161),m["wood"],.038)
        box(col,name+" jade beam fold",(x,py,floor+wall_height+.10),(w+.28,.20,.065),m["jade"],.03)

    box(col,name+" timber head plate",(x,y,floor+wall_height+.147),(w+.30,d+.21,.09),m["inkstone"],.03)
    tiled_roof(col,name,x,y,floor+wall_height+.21,w+.63,d+.64,.76,m)
    for i in range(3):
        px=x+(i-1)*w*.305
        py=y+d*.404
        box(col,name+" warm paper panel",(px,py,floor+wall_height*.49),
            (w*.285,.032,wall_height*.80),m["dusk_paper"],.018)
        for k in range(5):
            lx=px+(k-2)*w*.053
            box(col,name+" back lattice upright",(lx,py-.028,floor+wall_height*.48),
                (.023,.028,wall_height*.808),m["wood"],.004)
        for k in range(3):
            lz=floor+wall_height*(.255+.23*k)
            box(col,name+" back lattice crosspiece",(px,py-.028,lz),(w*.282,.028,.024),m["wood"],.004)
    for i in range(5):
        px=x+(i-2)*w*.19
        box(col,name+" underside beam end",(px,y-d*.502,floor+wall_height+.067),
            (.126,.19,.079),m["trim"],.014)
    box(col,name+" book exchange step",(x,y-d*.5-.10,GROUND+.043),(w*.50,.35,.086),m["stone"],.055)
    return floor+.055


def reading_table(col,name,x,y,z,w,d,m):
    floor=z
    for i,dx in enumerate((-.34,.34)):
        for dy in (-.29,.29):
            box(col,name+" foot",(x+w*dx,y+d*dy,floor+.13),(.089,.080,.26),m["wood"],.015)
    box(col,name+" warm walnut table",(x,y,floor+.27),(w,d,.080),m["wood_light"],.030)
    return floor+.311


def open_book(col,name,x,y,z,scale,m):
    w=.49*scale
    d=.34*scale
    box(col,name+" indigo cover",(x,y,z+.016*scale),(w+.06*scale,d+.045*scale,.042*scale),
        m["blue_cloth"],.020*scale)
    for sign in (-1,1):
        a=x+sign*w*.490
        b=x+sign*.011*scale
        ya,yb=y-d*.49,y+d*.49
        verts=[(a,ya,z+.051*scale),(b,ya,z+.076*scale),(b,yb,z+.077*scale),(a,yb,z+.060*scale)]
        face=(0,1,2,3) if sign<0 else (3,2,1,0)
        mesh(col,name+" paper leaf",verts,[face],[m["page"]])
        for j in range(3):
            lx=b+sign*(j+.6)*w*.103
            lz=z+(.075-.007*j)*scale
            rod(col,name+" short printed line",(lx,y-.098*scale,lz),(lx,y+.100*scale,lz+.004*scale),
                .005*scale,m["ink"],4)
    rod(col,name+" bound spine",(x,y-d*.52,z+.078*scale),(x,y+d*.52,z+.080*scale),
        .010*scale,m["dusk_paper"],5)


def books(col,name,x,y,z,w,d,m,num=3):
    for i in range(num):
        yaw=(-.07,.10,-.13,.03)[i%4]
        cover=m[("blue_cloth","plum_cloth","jade_deep","dusk_paper")[i%4]]
        base=z+i*.074
        offset=.023*(i%3)
        box(col,name+" front cover",(x+offset,y,base+.012),(w,d,.025),cover,.018,yaw)
        box(col,name+" page edges",(x+offset,y,base+.036),(w-.033,d-.032,.030),m["page"],.010,yaw)
        box(col,name+" back cover",(x+offset,y,base+.061),(w,d,.022),cover,.015,yaw)


def woodblock(col,name,x,y,z,m):
    box(col,name+" cutting block",(x,y,z+.029),(.61,.36,.058),m["inkstone"],.023,.035)
    for i in range(4):
        a=x+(i-1.5)*.117
        box(col,name+" relief vertical",(a,y+.012,z+.066),(.009,.225,.012),m["wood_light"])
        box(col,name+" relief corner",(a+.026,y+(.085 if i%2 else -.081),z+.066),
            (.061,.010,.012),m["wood_light"])


def brush(col,name,x,y,z,m,angle=.45):
    start=(x-.135*cos(angle),y-.135*sin(angle),z+.021)
    grip=(x+.102*cos(angle),y+.102*sin(angle),z+.021)
    tip=(x+.185*cos(angle),y+.185*sin(angle),z+.018)
    rod(col,name+" lacquer handle",start,grip,.011,m["wood"],5)
    rod(col,name+" bristle tip",grip,tip,.016,m["inkstone"],6)


def person(col,name,x,y,z,scale,wardrobe,headwear,m,yaw=0):
    def pos(a,b,c):
        return (x+scale*(a*cos(yaw)-b*sin(yaw)),y+scale*(a*sin(yaw)+b*cos(yaw)),z+c*scale)
    def body(label,a,b,c,width,depth,height,mat):
        return disc(col,name+" "+label,pos(a,b,c),(width*scale,depth*scale,height*scale),m[mat],yaw,10)
    body("folded skirt",0,.013,.180,.301,.226,.168,wardrobe)
    body("seated jacket",0,.026,.353,.216,.152,.181,wardrobe)
    body("head",0,-.027,.640,.121,.112,.138,"skin")
    body("hair",0,-.004,.733,.125,.116,.059,"black_linen")
    for a in (-.046,.046):
        body("dark eye",a,-.129,.653,.016,.008,.014,"inkstone")
    for a in (-1,1):
        rod(col,name+" white sleeve lining",pos(a*.100,-.113,.482),pos(a*.016,-.126,.386),
            .017*scale,m["page"],5)
        rod(col,name+" wrapped sleeve",pos(a*.158,-.025,.379),pos(a*.209,-.229,.313),
            .071*scale,m[wardrobe],8)
        body("reader hand",a*.181,-.259,.311,.052,.048,.044,"skin")
    if headwear=="scholar":
        body("wide ink-black brim",0,-.004,.786,.222,.181,.026,"black_linen")
        body("raised scholar cap",0,.016,.860,.099,.091,.079,"black_linen")
    elif headwear=="knot":
        body("tied hair knot",0,.002,.803,.046,.046,.049,"black_linen")


def design(m):
    garden=group("10 | Ginkgo avenue and chapter gate")
    for i,(x,y,s) in enumerate([
        (-9.36,-2.18,1.03),(-10.12,-.98,.68),(-8.85,.78,.67),(-5.39,3.15,1.06),
        (9.90,6.83,.76),(9.92,9.67,.78),(2.71,10.15,.72),(-1.9,7.73,.74),
    ]):
        ginkgo(garden,f"Ginkgo tree {i+1}",x,y,s,m,234+i*61)
    gate(garden,m)
    rng=Random(325)
    for patch,(cx,cy) in enumerate([(-8.18,-6.91),(-8.4,-1.64),(7.68,4.67),(9.15,7.6),
                                      (-5.18,2.7),(3.17,1.39),(-.2,6.15)]):
        for i in range(10):
            x=cx+rng.uniform(-.74,.74)
            y=cy+rng.uniform(-.64,.64)
            disc(garden,f"Leaf litter {patch}-{i}",(x,y,GROUND+.023),
                (.13+rng.random()*.11,.066+rng.random()*.06,.014),
                m["leaf"] if i%2 else m["leaf_deep"],rng.uniform(-pi,pi),6)
    for x,y in [(-8.15,-7.06),(-6.51,-1.7),(2.89,6.65),(9.28,6.70),(8.73,9.87)]:
        box(garden,"Reading lamp stand",(x,y,GROUND+.23),(.23,.23,.46),m["wood"],.026)
        box(garden,"Reading lamp paper",(x,y,GROUND+.56),(.20,.19,.22),m["glow"],.028)
        box(garden,"Reading lamp cap",(x,y,GROUND+.681),(.25,.24,.061),m["jade_deep"],.028)

    study=group("11 | Scholars' research hall")
    floor=open_hall(study,"Research hall",3.95,1.79,4.67,2.28,2.43,m)
    person(study,"Scholar drafting",2.47,1.77,floor,1.18,"blue_cloth","scholar",m,-.09)
    person(study,"Scholar exchanging a book",3.74,1.92,floor,1.13,"jade_deep","scholar",m,.12)
    person(study,"Scholar preparing notes",5.31,1.90,floor,1.08,"plum_cloth","scholar",m,.06)
    z=reading_table(study,"Brush writing table",2.51,1.185,floor,1.10,.55,m)
    open_book(study,"Scholar's open draft",2.50,1.16,z,1.05,m)
    brush(study,"Ink brush",2.79,1.19,z,m,1.35)
    box(study,"Black inkstone",(2.17,1.12,z+.016),(.15,.124,.044),m["inkstone"],.014)
    z=reading_table(study,"Collating table",3.87,1.32,floor,1.27,.66,m)
    books(study,"Folded manuscript quires",4.09,1.38,z,.43,.31,m,4)
    for i in range(3):
        box(study,"Unbound hanji sheet",(3.71+i*.013,1.25-i*.015,z+.014+i*.012),
            (.44,.33,.014),m["page"],.011,.10*(i-1))
    brush(study,"Second writing brush",3.49,1.24,z,m,-.65)
    z=reading_table(study,"Woodblock display desk",5.29,1.29,floor,1.12,.58,m)
    woodblock(study,"Small letter relief",5.19,1.26,z,m)
    books(study,"Bound print proofs",5.63,1.40,z,.31,.245,m,2)
    for x,y in [(2.06,2.47),(5.59,2.47)]:
        z=reading_table(study,"Back manuscript chest",x,y,floor,.67,.35,m)
        books(study,"Bound chest records",x,y,z,.46,.274,m,3)
    # Keep the pavilion outside the sightline to the ten reading-court seats.
    relocate=Matrix.Translation(Vector((-5.55,2.13,0)))
    for obj in study.objects:
        obj.data.transform(relocate)
    for letter,x,y,s in [("ㄱ",.42,1.08,.63),("ㄴ",.95,1.09,.56),("ㅎ",.82,1.42,.57)]:
        box(study,"Small consonant demonstration plinth",(x,y,GROUND+.18),(.47,.37,.36),m["ink"],.054)
        glyph_block(study,f"Loose block {letter}",x,y,GROUND+.43+s*.47,letter,s,m["paper"])

    reading=group("12 | Open reading hall and book-sharing courtyard")
    floor=open_hall(reading,"Shared reading hall",6.29,10.19,5.25,2.14,2.26,m)
    for x,y in [(4.68,10.17),(6.05,10.21),(7.55,10.11)]:
        box(reading,"Woven reading mat",(x,y,floor+.006),(1.17,.86,.019),m["leaf_soft"],.064)
    person(reading,"Adult reading aloud",5.10,10.08,floor,1.11,"plum_cloth","knot",m,-.09)
    person(reading,"Child listening",5.74,9.92,floor,.78,"light_cloth","knot",m,-.28)
    person(reading,"Neighbor learning a spelling",6.64,10.21,floor,1.06,"jade_deep","knot",m,.21)
    person(reading,"Neighbor offering book",7.48,10.20,floor,1.11,"blue_cloth","knot",m,.08)
    z=reading_table(reading,"Open communal reading table",5.18,9.63,floor,1.49,.48,m)
    open_book(reading,"Shared open primer",5.21,9.61,z,1.49,m)
    z=reading_table(reading,"Take a booklet stand",7.44,9.68,floor,1.39,.50,m)
    open_book(reading,"First letter reading book",6.99,9.66,z,1.04,m)
    books(reading,"Books to hand out",7.58,9.68,z,.48,.31,m,3)

    # A small open seat outside reflects the way readers share the same book.
    x,y=9.17,8.92
    box(reading,"Outdoor woven reading mat",(x,y,GROUND+.025),(1.31,.92,.050),m["leaf_soft"],.105)
    person(reading,"A neighbor by the ginkgo",x-.22,y+.17,GROUND+.045,.96,"light_cloth","knot",m,.22)
    z=reading_table(reading,"Garden exchange seat",x+.23,y-.14,GROUND+.044,.62,.38,m)
    open_book(reading,"Book read in the garden",x+.19,y-.14,z,.91,m)
    for i,(letter,x,y,s) in enumerate([("ㄱ",9.12,7.52,.55),("ㄴ",9.68,7.76,.62),
                                       ("ㅎ",10.18,8.13,.59)]):
        box(reading,"Letter yard stone rest",(x,y,GROUND+.15),(.56,.46,.30),m["stone"],.08)
        glyph_block(reading,f"Yard letter {letter}",x,y,GROUND+.31+s*.51,letter,s,
                    m["brass" if i==1 else "paper"])


def render_walk_previews():
    scene=bpy.context.scene
    scene.camera.data.angle_y=radians(52)
    for i, label in [(0,"gate"),(4,"study"),(5,"workbench"),(8,"reading")]:
        x,y=ROAD[i]
        eye=Vector((x,y,1.95 if i<8 else 2.78))
        scene.camera.location=eye
        scene.camera.rotation_euler=(Vector(TARGETS[i])-eye).to_track_quat("-Z","Y").to_euler()
        scene.render.filepath=str(ROOT/".work"/"village-blender"/f"hangeul-{label}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    build("hangeul",PALETTE,ROAD,design,565,"letter",TARGETS)
    if "--preview" in sys.argv:
        render_walk_previews()
