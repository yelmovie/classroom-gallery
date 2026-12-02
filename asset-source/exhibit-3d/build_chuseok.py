"""Build the Chuseok harvest walk and tiled-roof moon courtyard."""
from math import cos, pi, sin
from pathlib import Path
from random import Random
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_village_common import GROUND, box, build, disc, ellipse_front, group, jewel, mesh, rod, terrace

PALETTE = {
    "earth":"343743","bank":"5e524d","edge":"806954","ground":"8e825d","road":"b39a70",
    "road_light":"d0aa6d","fleck":"aa975f","pad":"86765d","gallery":"6f5647","trim":"deab65",
    "tile":"3a4553","tile_light":"535564","tile_dark":"35414b","plaster":"b78c69","paper":"eacc96",
    "beam":"5f473e","brick":"766c60","rice":"b88e55","rice_light":"d7a958","rice_deep":"89714b",
    "leaf":"6f7759","leaf_light":"9b8758","warm":("fbbe7b",.72),"moon":("f5d794",.61),
    "moon_halo":("85775b",.20),"wood_light":"a97455","songpyeon_green":"a6ad81",
    "persimmon":"cd7950","chestnut":"674737","cream":"e6d1a8","skin":"c69a7b","hair":"55464a",
    "silk_celadon":"759e93","silk_rose":"b27671","silk_blue":"718a98","silk_oat":"bdaa87",
    "silk_grape":"927c91","silk_yellow":"d7aa65","stone_blue":"5b676c",
}
ROAD = [(-6.17,-8.48),(-4.57,-6.25),(-3.28,-4.56),(-3.13,-2.20),(-2.44,-.35),
        (-.73,1.72),(1.30,3.55),(3.47,4.80),(5.70,5.96)]


def tiled_roof(col,name,x,y,z,w,d,rise,m):
    nx,ny=18,10
    verts=[]
    for j in range(ny+1):
        v = j/ny*2-1
        for i in range(nx+1):
            u=i/nx*2-1
            height = z+rise*(1-abs(v)**.68)+.28*abs(u)**4*abs(v)**2+.082*cos(2*pi*i*.5)
            verts.append((x+u*w*.5*(.81+.19*abs(v)),y+v*d*.5,height))
    faces=[]
    indices=[]
    for j in range(ny):
        for i in range(nx):
            a=j*(nx+1)+i
            faces.append((a,a+1,a+nx+2,a+nx+1))
            indices.append(1 if i%4==1 else 0 if i%4==2 else 2)
    for edge in [tuple(range(nx+1)),tuple(ny*(nx+1)+i for i in range(nx,-1,-1))]:
        previous=None
        for vertex in edge:
            if previous is not None:
                rod(col,name+" rolled eave",verts[previous],verts[vertex],.047,m["tile_dark"],6)
            previous=vertex
    for i in range(nx):
        vertex=(ny//2)*(nx+1)+i
        a=(verts[vertex][0],y,verts[vertex][2]+.08)
        b=(verts[vertex+1][0],y,verts[vertex+1][2]+.08)
        rod(col,name+" raised ridge join",a,b,.072,m["tile_dark"],7)
    mesh(col,name+" curved dark tiles",verts,faces,[m["tile"],m["tile_light"],m["tile_dark"]],indices)


def hanok(col,name,x,y,w,d,h,m):
    z=GROUND
    box(col,name+" cut stone platform",(x,y,z+.14),(w+.32,d+.25,.28),m["brick"],.12)
    box(col,name+" lifted wood floor",(x,y,z+.33),(w+.16,d+.17,.12),m["wood_light"],.07)
    box(col,name+" paper and clay walls",(x,y,z+.39+h*.45),(w*.89,d*.87,h*.91),m["plaster"],.025)
    for i in range(5):
        px=x+w*(i-2)*.232
        box(col,name+" post",(px,y-d*.48,z+.34+h*.50),(.118,.123,h),m["beam"],.012)
    for i in range(4):
        px=x+w*(i-1.5)*.231
        box(col,name+" warm paper panel",(px,y-d*.445-.02,z+.46+h*.47),(w*.196,.036,h*.55),m["paper"],.023)
        for j in range(1,4):
            box(col,name+" lattice vertical",(px+w*.046*(j-2),y-d*.446-.049,z+.46+h*.47),
                (.025,.020,h*.55),m["beam"])
        for j in range(2):
            box(col,name+" lattice accent",(px,y-d*.446-.049,z+.43+h*(.36+j*.24)),
                (w*.197,.020,.026),m["beam"])
    box(col,name+" lower front truss",(x,y-d*.48,z+.37+h),(w+.13,.13,.14),m["beam"],.018)
    box(col,name+" upper front truss",(x,y-d*.41,z+.52+h),(w+.13,.20,.12),m["wood_light"],.02)
    tiled_roof(col,name,x,y,z+.50+h,w*1.13,d*1.48,h*.60,m)


def crop_cluster(col,name,x,y,tall,m,seed):
    random=Random(seed)
    for i in range(5):
        b=(x+random.uniform(-.18,.18),y+random.uniform(-.13,.13),GROUND+.01)
        h=tall*random.uniform(.73,1.14)
        p=(b[0]+random.uniform(-.24,.24),b[1]+.07,GROUND+h)
        a=(b[0]+(p[0]-b[0])*.53,b[1]+.018,GROUND+h*.52)
        rod(col,name+" hay stalk",b,a,.016,m["rice_deep"],5)
        rod(col,name+" bent stalk",a,p,.014,m["rice"],5)
        for j in range(2):
            top=(p[0]+random.uniform(-.042,.041),p[1]+random.uniform(-.04,.04),p[2]-.075*j)
            jewel(col,name+" ripe rice kernel",top,.042+.006*(j%2),m["rice_light"])


def rounded_shrub(col,name,x,y,s,m):
    rod(col,name+" angled trunk",(x,y,GROUND),(x+.04,y,GROUND+s*1.83),s*.12,m["beam"])
    for i,(dx,dy,h,q) in enumerate([(-.49,.03,1.49,.6),(.42,.06,1.77,.60),(-.02,.10,2.17,.69),(.05,-.30,1.76,.52)]):
        disc(col,name+" rounded foliage",(x+dx*s,y+dy*s,GROUND+h*s),
             (q*s,q*s,.31*s),m["leaf_light"] if i%3==0 else m["leaf"],.26*i,9)


def seated_hanbok(col,name,x,y,z,size,yaw,jacket,skirt,m):
    def local(a,b,c):
        return (x+(a*cos(yaw)-b*sin(yaw))*size,y+(a*sin(yaw)+b*cos(yaw))*size,z+c*size)

    coords=[(local(.35*cos(i*pi/6),.247*sin(i*pi/6),0)[0]-x,
             local(.35*cos(i*pi/6),.247*sin(i*pi/6),0)[1]-y) for i in range(12)]
    terrace(col,name+" folded skirt",
            coords,[(z+.014,1,1,x,y),(z+size*.15,1.14,1.05,x,y),(z+size*.43,.57,.60,x,y)],
            [skirt,skirt,jacket])
    disc(col,name+" jacket",local(0,0,.51),(.227*size,.145*size,.218*size),jacket,yaw,10)
    rod(col,name+" front collar",local(.13,-.13,.71),local(-.027,-.17,.53),.023*size,m["cream"],5)
    for sign in (-1,1):
        elbow=local(.29*sign,-.072,.55)
        end=local(.177*sign,-.317,.44)
        rod(col,name+" jeogori sleeve upper",local(.17*sign,-.018,.68),elbow,.076*size,jacket,7)
        rod(col,name+" jeogori sleeve rolled",elbow,end,.055*size,jacket,6)
        disc(col,name+" hand",end,(.047*size,.034*size,.047*size),m["skin"],yaw,8)
    disc(col,name+" head",local(0,-.017,.86),(.126*size,.119*size,.15*size),m["skin"],yaw,10)
    disc(col,name+" tidy hair",local(0,.014,.980),(.137*size,.127*size,.054*size),m["hair"],yaw,10)
    disc(col,name+" back bun",local(0,.121,.918),(.061*size,.063*size,.068*size),m["hair"],yaw,10)


def family_courtyard(m):
    family=group("13 | Family sharing a Chuseok table")
    x,y=3.13,1.93
    disc(family,"Raised wood maru platform",(x,y,GROUND+.078),(1.92,1.42,.08),m["beam"],-.05,14)
    disc(family,"Maru floor wood edge",(x,y,GROUND+.164),(1.88,1.39,.043),m["wood_light"],-.05,14)
    deck=GROUND+.22
    for k in range(8):
        xx=x-.92+k*.27
        box(family,"Maru timber line",(xx,y-0.07,GROUND+.21),(.029,1.85,.013),m["beam"],.012)
    for i,(dx,dy,scale,yaw,jacket,skirt) in enumerate([(-.83,-.29,1.06,pi*.63,"silk_oat","silk_blue"),
        (-.64,.57,1.38,pi*.27,"cream","silk_grape"),(.20,.85,1.27,0,"silk_celadon","silk_rose"),
        (.90,.46,1.31,-pi*.25,"silk_blue","silk_oat"),(.81,-.40,.83,-pi*.66,"silk_yellow","silk_rose")]):
        seated_hanbok(family,f"Family silhouette {i+1}",x+dx,y+dy,deck,scale,yaw,m[jacket],m[skirt],m)

    table_z=deck+.28
    for sign_x in (-1,1):
        for sign_y in (-1,1):
            rod(family,"Short soban leg",(x+.37*sign_x,y+.27*sign_y,deck),
                (x+.37*sign_x,y+.27*sign_y,table_z),.054,m["beam"],7)
    disc(family,"Round family soban",(x,y,table_z),(.59,.45,.048),m["beam"],0,14)
    disc(family,"Hand-finished soban rim",(x,y,table_z+.054),(.577,.437,.026),m["wood_light"],0,14)
    for i,(dx,dy,s) in enumerate([(-.20,-.08,.182),(.24,-.07,.155),(.035,.21,.148)]):
        disc(family,f"Ceramic harvest plate {i+1}",(x+dx,y+dy,table_z+.102),(s,s*.86,.028),m["cream"],0,10)
    for i,(dx,dy) in enumerate([(-.23,-.07),(-.11,-.06),(-.19,-.18),(-.30,-.12),(-.23,.022)]):
        disc(family,"Half-moon rice cakes on plate",(x+dx,y+dy,table_z+.14),(.056,.045,.033),
             m["songpyeon_green"] if i%2 else m["paper"],.3*i,8)
    for i,(dx,dy) in enumerate([(.22,-.08),(.30,-.08),(.24,-.01),(.30,-.15),(.16,-.11)]):
        jewel(family,"Chestnuts on plate",(x+dx,y+dy,table_z+.137),.038 if i%2 else .042,m["chestnut"])
    for i,(dx,dy) in enumerate([(.01,.24),(.092,.198),(.002,.149)]):
        disc(family,"Ripe persimmon",(x+dx,y+dy,table_z+.148),(.058,.058,.041),m["persimmon"],0,8)
        disc(family,"Persimmon calyx",(x+dx,y+dy,table_z+.191),(.023,.023,.012),m["leaf"],0,6)


def design(m):
    harvest=group("10 | Ripe rice field")
    for patch,(x,y,cols,rows) in enumerate([(-9.3,-7.9,4,3),(-1.5,-6.8,5,4),
            (-8.9,.94,4,3),(6.91,-5.98,5,3),(-7.75,5.28,5,3),(3.20,-6.27,5,3)]):
        box(harvest,"Raised golden field",(x+(cols-1)*.30,y+(rows-1)*.25,GROUND+.018),
            (cols*.63,rows*.55,.036),m["rice_deep"],.13,.035*(patch-2))
        for i in range(cols):
            for j in range(rows):
                crop_cluster(harvest,f"Harvest {patch}-{i}-{j}",x+i*.59,y+j*.47,.53+.03*((i+j)%3),
                             m,453+patch*109+i*31+j)
    for i,(x,y,s) in enumerate([(-10.47,-6.50,.68),(-9.14,-1.48,.67),(-9.43,3.4,.82),
                           (8.90,3.40,.81),(10.05,6.31,.99),(2.87,10.4,.68),(-3.2,8.26,.86)]):
        rounded_shrub(harvest,f"Walnut grove {i}",x,y,s,m)

    court=group("11 | Full moon and low stone rail")
    ellipse_front(court,"Wide glowing paper moon",(3.28,4.67,6.10),1.83,1.83,.18,m["moon"],48)
    for i, (dx,dz,s) in enumerate([(-.44,-.44,.27),(.49,.60,.24),(-.75,.61,.17),(.38,-.67,.12)]):
        ellipse_front(court,f"Moon paper texture {i}",(3.28+dx,4.558,6.10+dz),s,s*.80,.026,m["paper"],12)
    for i in range(4):
        x=5.76+i*.69
        box(court,"Moon courtyard dry stone step",(x,1.57,GROUND+.13),(.60,.41,.26),m["brick"],.10)
        if i%2:
            box(court,"Square courtyard lantern",(x,1.57,GROUND+.47),(.235,.235,.36),m["warm"],.027)
            box(court,"Low tile lantern cap",(x,1.57,GROUND+.68),(.31,.31,.085),m["tile"],.072)
    for i,(x,y) in enumerate([(-8.7,-6.5),(8.12,4.18),(9.30,7.16),(4.8,6.62)]):
        rod(court,"Court timber lantern post",(x,y,GROUND),(x,y,1.30),.045,m["beam"],6)
        box(court,"Court lamp paper",(x,y,1.37),(.26,.27,.32),m["warm"],.036)
        box(court,"Court lamp cap",(x,y,1.58),(.34,.34,.088),m["tile_dark"],.063)

    village=group("12 | Inner quarters and guest house roofs")
    for name,x,y,w,d,h in [("Inner house",6.2,10.08,5.70,1.69,1.67),
        ("Guest house",8.58,.88,3.39,1.62,1.81),("Outer house",-8.22,3.03,3.94,1.65,1.68),
        ("Grain storehouse",-4.10,8.09,3.32,1.60,1.4),("Annex",9.66,7.35,1.55,1.23,1.33)]:
        hanok(village,name,x,y,w,d,h,m)
    for i in range(4):
        box(village,"Sarangchae stone apron",(7.27+i*.83,-.38,GROUND+.034),(.74,.32,.068),m["stone_blue"],.074)
    for i in range(8):
        x=-8.88+i*.63
        box(village,"Earth courtyard wall block",(x,5.31,GROUND+.20),(.73,.32,.40),m["plaster"],.055)
        box(village,"Roof tiles above wall",(x,5.32,GROUND+.423),(.74,.45,.065),m["tile"],.044)
    for i,(x,y) in enumerate([(-7.1,-6.27),(-8.30,-1.73),(8.84,8.82),(2.56,5.7)]):
        disc(village,"Low harvest table",(x,y,GROUND+.23),(.39,.30,.10),m["beam"],.13,9)
        for j in range(4):
            dx=(j-1.5)*.19
            disc(village,"Rice cake on tray",(x+dx,y-.06+.055*(j%2),GROUND+.36),
                 (.085,.066,.073),m["paper"] if j%2 else m["songpyeon_green"],.21*j,8)
    family_courtyard(m)


if __name__=="__main__":
    build("chuseok",PALETTE,ROAD,design,194,"grain",
          [(-7.15,-4.75,1.53),(-7.16,-3.48,1.58),(1.36,-.16,1.98),(3.32,1.70,1.48),
           (3.30,1.79,1.62),(4.90,5.65,1.91),(6.23,9.28,2.03),(6.12,9.01,2.15),(6.05,8.31,1.98)])
