"""Build a hand-cut, friendly Halloween lantern lane."""
from math import cos, pi, sin
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_village_common import GROUND, box, build, catmull, disc, group, jewel, mesh, prism, road_surface, rod, terrace

PALETTE = {
    "earth":"271d34","bank":"4e354f","edge":"6a405b","ground":"564364","road":"756280",
    "road_light":"927895","fleck":"634b70","pad":"5d415b","gallery":"472e49","trim":"c68a5b",
    "deep":"342441","plaster":"81627e","plaster_light":"916c86","roof":"483153","roof_light":"5b3a66",
    "glow":("ffc474",.7),"hot":("ffdeaa",1.25),"pumpkin":"e88340","pumpkin_dark":"bd532b",
    "pumpkin_hi":"f4a454","bark":"58383e","leaf":"ae6b51","ink":"4a2741","green":"747052",
    "violet":("c096ec",.6),"ridge_dark":"262642","ridge":"343755","ridge_face":"44466a",
    "ridge_far":"3a486b","ridge_streak":"5e5879","fir_deep":"2e3a45","fir_light":"435052",
    "stone":"51445b","stone_light":"766075",
}
ROAD = [(-5.98,-8.37),(-4.12,-6.39),(-3.28,-4.77),(-3.13,-2.88),(-2.1,-.67),
        (-.39,1.44),(1.60,3.30),(3.46,4.64),(5.67,5.72)]


def pointed(collection,name,x,y,z,w,h,mat):
    outline=[(x-w/2,z),(x+w/2,z),(x+w/2,z+h*.62),(x+w*.35,z+h*.8),
             (x,z+h),(x-w*.35,z+h*.8),(x-w/2,z+h*.62)]
    return prism(collection,name,outline,y-.026,y+.031,mat)


def pumpkin(collection,name,x,y,z,size,m,face=True):
    rings=[(-.54,.32),(-.43,.71),(-.23,.96),(.04,1),(.29,.96),(.53,.72),(.59,.33)]
    n=24
    vertices=[]
    for h,r in rings:
        for i in range(n):
            a=2*pi*i/n
            ruffle=.87 if i%3==0 else 1
            vertices.append((x+size*r*ruffle*cos(a),y+size*.80*r*ruffle*sin(a),z+size*h))
    polygons=[tuple(reversed(range(n)))]
    accents=[0]
    for row in range(len(rings)-1):
        for i in range(n):
            j=(i+1)%n
            polygons.append((row*n+i,row*n+j,(row+1)*n+j,(row+1)*n+i))
            accents.append((0,2,1)[i%3])
    polygons.append(tuple(range((len(rings)-1)*n,len(rings)*n)))
    accents.append(2)
    mesh(collection,name,vertices,polygons,[m["pumpkin"],m["pumpkin_dark"],m["pumpkin_hi"]],accents)
    rod(collection,name+" stem",(x,y,z+.57*size),(x+size*.11,y+size*.04,z+.86*size),.10*size,m["green"])
    if face:
        front=y-.801*size
        for sign in [-1,1]:
            xx=x+sign*.28*size
            eye=[(xx-.14*size,z+.08*size),(xx+.12*size,z+.08*size),(xx-.02*size,z+.29*size)]
            prism(collection,name+" glowing eye",eye,front-.009,front+.018,m["hot"])
        mouth=[(x-.32*size,z-.11*size),(x-.16*size,z-.20*size),(x,z-.24*size),
               (x+.16*size,z-.19*size),(x+.32*size,z-.09*size),(x+.13*size,z-.33*size),
               (x-.06*size,z-.36*size),(x-.25*size,z-.27*size)]
        prism(collection,name+" glowing grin",mouth,front-.006,front+.02,m["glow"])


def crooked_house(col,name,x,y,w,h,d,offset,m,base=GROUND):
    z=base
    box(col,name+" stone base",(x,y,z+.13),(w+.22,d+.12,.26),m["deep"],.10)
    box(col,name+" angled plaster",(x,y,z+h*.48),(w,d,h*.96),m["plaster_light"] if offset>0 else m["plaster"],.13)
    roof=[(x-w*.61,z+h*.94),(x+w*.62,z+h*.91),(x+offset+w*.29,z+h*1.22),
          (x+offset,z+h*1.64),(x+offset-w*.31,z+h*1.26)]
    prism(col,name+" steep hewn roof",roof,y-d/2-.23,y+d/2+.26,m["roof"])
    for i in range(5):
        t=i*.15+.08
        a=(x+(offset-w*.6)*t,y-d/2-.26,z+h*(1.48-.54*t))
        b=(x+(offset+w*.65)*t,y-d/2-.26,z+h*(1.49-.55*t))
        rod(col,name+" raised slate line",a,b,.026,m["roof_light"],5)
    for side in [-1,1]:
        wx=x+side*w*.26
        for i in range(2):
            wz=z+h*(.39+i*.29)
            pointed(col,name+" deep window sill",wx,y-d/2-.026,wz,w*.26,h*.22,m["ink"])
            pane=m["violet"] if offset<0 and i==0 else m["glow"]
            pointed(col,name+" little stained glass window",wx,y-d/2-.071,wz+h*.016,w*.17,h*.166,pane)
            rod(col,name+" window mullion",(wx,y-d/2-.110,wz),(wx,y-d/2-.110,wz+h*.13),.022,m["bark"],5)
    pointed(col,name+" workshop door",x,y-d/2-.079,z+.02,w*.24,h*.37,m["deep"])
    rod(col,name+" dark chimney",(x+w*.27,y+d*.13,z+h*.99),(x+w*.31,y+d*.14,z+h*1.47),.15,m["bark"],4)


def twisted_tree(col,name,x,y,s,m):
    z=GROUND
    trunk=[(x,y,z),(x+.15*s,y+.10*s,z+1.28*s),(x-.22*s,y+.09*s,z+2.39*s),
           (x-.02*s,y+.12*s,z+3.42*s)]
    for i in range(3):
        rod(col,name+" twisted trunk",trunk[i],trunk[i+1],s*(.19-i*.045),m["bark"])
    for i,(dx,dy,dz) in enumerate([(-1,.15,1.05),(.94,.13,.72),(.62,-.18,.49),(-.58,.08,.68),(.43,.21,.73)]):
        start=trunk[1+i%2]
        e=(start[0]+dx*s,start[1]+dy*s,start[2]+dz*s)
        mid=tuple((a+b)/2 for a,b in zip(start,e))
        rod(col,name+" raised crooked branch",start,mid,s*.058,m["bark"],5)
        rod(col,name+" fork tip",mid,e,s*.035,m["bark"],5)
        jewel(col,name+" last copper leaf",e,s*.11,m["leaf"])


def mountain(col,name,x,y,w,d,h,k,colors):
    ring=[(-1,-.12),(-.66,-.72),(-.35,-.99),(.21,-.93),(.62,-.65),(1,-.11),
          (.76,.45),(.38,.82),(-.36,1),(-.83,.62)]
    tw=len(ring)
    levels=[(-.36,1,1,0,0),(h*.28,.78,.87,w*.06*k,.07*d),
            (h*.53,.59,.64,w*-.11*k,-.12*d),(h*.80,.30,.30,w*.15*k,.08*d)]
    points=[(x+(a*u*w+dx),y+(b*v*d+dy),z) for z,u,v,dx,dy in levels for a,b in ring]
    points.append((x+w*.37*k,y+d*.18,h))
    faces=[]
    shades=[]
    for band in range(len(levels)-1):
        for i in range(tw):
            a=band*tw+i
            b=band*tw+(i+1)%tw
            if (i+band)%3==0:
                faces.extend([(a,b,b+tw),(a,b+tw,a+tw)])
                shades.extend([(i+band)%len(colors),(i+band+1)%len(colors)])
            else:
                faces.append((a,b,b+tw,a+tw))
                shades.append((i+band)%len(colors))
    for i in range(tw):
        faces.append(((len(levels)-1)*tw+i,(len(levels)-1)*tw+(i+1)%tw,len(points)-1))
        shades.append((i+1)%len(colors))
    return mesh(col,name,points,faces,colors,shades)


def fir(col,name,x,y,size,m):
    rod(col,name+" trunk",(x,y,GROUND),(x+.10,y,GROUND+size*2.7),.078*size,m["bark"],6)
    for tier,(z,w,dx) in enumerate([(1.0,1.01,-.09),(1.51,.79,.08),(2.09,.57,-.05),(2.59,.37,.04)]):
        ring=[]
        for i in range(14):
            theta=(i+.18*tier)*pi/7
            radius=w*size*(1 if i%2==0 else .60)
            ring.append((radius*cos(theta),radius*sin(theta)))
        terrain=[(GROUND+z*size,.79,.78,x+dx*size,y),
                 (GROUND+(z+.19)*size,1,.89,x+dx*size,y),
                 (GROUND+(z+.89)*size,.07,.05,x+dx*size+.04,y+.03)]
        terrace(col,name+" folded fir sweep",ring,terrain,[m["fir_deep"],m["fir_light"],m["fir_deep"]])


def ravine(m):
    ridges=group("20 | Distant slate mountains")
    for i,(x,y,w,d,h,k) in enumerate([(-17.1,23.0,6.2,3.7,7.8,-1),(-12.0,23.2,6.7,4.4,10.2,1),
             (-5.1,22.9,5.8,4.9,12.7,-1),(1.52,24.07,6.1,4.2,9.1,-1),
             (6.91,22.5,6.6,4.5,12.9,1),(12.48,23.55,6.7,4.4,9.45,1),(17.5,23.1,5.9,3.4,8.5,-1)]):
        mountain(ridges,f"Backdrop peak {i+1}",x,y,w,d,h,k,[m["ridge"],m["ridge_far"],m["ridge_streak"]])
    for i,(x,y,w,d,h,k) in enumerate([(-14.1,15.9,6.27,3.72,7.45,-1),(-8.05,16.7,5.76,4.7,8.58,1),
             (-2.79,16.25,4.76,3.80,5.61,-1),(3.67,17.39,5.31,4.95,7.90,1),
             (10.4,16.9,6.51,3.84,7.21,-1),(16.28,15.7,5.69,4.55,8.35,1)]):
        mountain(ridges,f"Front ravine ridge {i+1}",x,y,w,d,h,k,[m["ridge_dark"],m["ridge"],m["ridge_face"]])
    forest=group("21 | Pointed pine forest")
    for i,(x,y,s) in enumerate([(-10.3,8.03,1.26),(-9.38,9.39,1.05),(-8.31,10.05,1.38),(-6.81,10.49,.91),
        (-5.87,10.01,.72),(-3.82,10.60,1.09),(-1.75,11.41,1.14),(.03,10.98,.91),
        (1.49,10.47,1.30),(9.93,9.84,1.38),(10.48,8.36,1.14),(10.70,5.92,1.04),
        (10.17,4.17,.88),(9.31,4.91,.65),(10.03,-.02,1.21),(9.73,-2.13,.83),
        (-10.28,.16,.88),(-10.12,-1.64,.67),(-10.32,5.25,1.12),(-8.94,6.48,1.42)]):
        fir(forest,f"Ravine pine {i+1}",x,y,s,m)


def design(m):
    ravine(m)
    street=group("10 | Pumpkin lane")
    for i,(x,y,s) in enumerate([(-8.35,-7.63,.42),(-7.42,-7.40,.26),(-4.37,-8.21,.24),
            (-8.72,-6.75,.38),(-10.02,-5.85,.44),(-5.83,-5.82,.32),(-.25,-3.42,.33),
            (5.35,1.13,.28),(3.40,6.82,.31),(8.74,6.41,.27),(-5.78,-6.85,.29)]):
        pumpkin(street,f"Paper pumpkin {i}",x,y,GROUND+.52*s,s,m,i%3!=2)
    for i,(x,y,s) in enumerate([(-9.78,-2.72,.79),(-9.17,.64,1.15),(-5.20,2.30,.72),
            (9.40,3.41,.95),(10.01,6.46,.88),(4.68,9.85,.58),(-1.0,8.65,.83)]):
        twisted_tree(street,f"Bent copper tree {i}",x,y,s,m)

    square=group("11 | Lantern square")
    disc(square,"Broad lantern plinth",(3.42,1.30,.65),(1.49,1.08,.51),m["deep"],.15,12)
    disc(square,"Copper plinth edge",(3.42,1.30,1.17),(1.51,1.10,.05),m["trim"],.15,12)
    pumpkin(square,"Great lantern face",3.42,1.30,1.93,1.27,m)
    for x in [1.56,5.81]:
        rod(square,"Lantern arch pillar",(x,1.72,GROUND),(x,1.72,3.88),.088,m["bark"])
        jewel(square,"Lantern pinnacle",(x,1.72,3.95),.14,m["trim"])
    curve=[(1.56+i*4.25/12,1.72,3.83+sin(pi*i/12)*.78) for i in range(13)]
    for i in range(len(curve)-1):
        rod(square,"Lantern arch curve",curve[i],curve[i+1],.072,m["bark"],6)
    for i in range(1,12,2):
        x,y,z=curve[i]
        box(square,"Glowing paper lantern",(x,y,z-.30),(.26,.24,.31),m["glow"],.055)
        box(square,"Copper cap",(x,y,z-.13),(.31,.28,.06),m["trim"],.055)

    town=group("12 | Crooked workshop alley")
    for i,(x,y,w,h,d,offset) in enumerate([(3.1,10.08,2.17,2.30,1.65,-.23),
          (5.60,10.43,2.08,2.82,1.82,.19),(8.12,9.98,2.46,2.56,1.64,-.17),
          (9.64,7.55,1.62,2.13,1.38,.16),(-8.65,2.21,2.53,2.57,1.72,.19),
          (-5.82,4.31,1.83,2.29,1.63,-.18),(.02,8.96,1.94,2.11,1.54,-.15),
          (7.13,-4.30,2.11,1.70,1.42,-.17),(9.16,-2.98,1.89,2.03,1.58,.22)]):
        crooked_house(town,f"Workshop {i+1}",x,y,w,h,d,offset,m)
    box(town,"Raised stone upper alley terrace",(5.17,11.74,.30),(8.18,2.65,.57),m["stone"],.25)
    for i,(x,y,w,h,d,offset) in enumerate([(2.0,12.03,1.94,2.88,1.48,.31),
            (4.15,12.44,2.19,3.15,1.60,-.21),(6.48,12.29,2.08,3.45,1.71,.18),
            (8.70,12.12,1.87,3.04,1.57,-.28)]):
        crooked_house(town,f"Tall upper roof house {i+1}",x,y,w,h,d,offset,m,.58)
    for row in range(4):
        box(town,"Uneven upper stone step",(9.50,9.46+row*.30,GROUND+.052+row*.056),
            (1.14,.345,.10+row*.112),m["stone_light"] if row%2 else m["stone"],.06)
    for i in range(6):
        box(town,"Rough garden low-wall stone",(5.65+.73*i,-5.96+.13*i,GROUND+.25+(i%2)*.04),
            (.76,.41,.47),m["stone_light"] if i%3 else m["stone"],.105,.1*i)
    side_lane=catmull([(4.86,-4.64),(6.27,-5.14),(7.2,-5.39),(8.04,-5.06),(8.97,-4.25)])
    road_surface(town,"Cobblestone side street",side_lane,.48,.184,m["road"])
    for i,pt in enumerate(side_lane[2::3]):
        box(town,"Side street stone",(pt.x,pt.y,.191),(.29,.20,.014),m["road_light"],.07,.2*i)
    flags=[(xyz[0],9.41,xyz[1]) for xyz in [(2.20,3.19),(3.20,2.91),(4.28,2.83),
            (5.31,2.79),(6.43,2.88),(7.35,2.99),(8.46,3.26)]]
    for i in range(len(flags)-1):
        a,b=flags[i:i+2]
        rod(town,"Alley streamer cord",a,b,.021,m["bark"],5)
        x=(a[0]+b[0])*.5
        z=(a[2]+b[2])*.5
        prism(town,"Paper pennant",[(x-.20,z),(x+.19,z),(x+.02,z-.35)],9.39,9.42,
              m["pumpkin"] if i%2 else m["plaster_light"])


if __name__=="__main__":
    build("halloween",PALETTE,ROAD,design,447,"stone",
          [(-7.1,-4.65,1.69),(-6.84,-3.51,1.84),(1.4,-.15,1.88),(2.90,.78,2.31),
           (3.5,1.35,2.49),(5.66,5.71,2.10),(6.2,9.48,2.31),(6.1,8.9,2.25),(6.08,8.23,2.15)],
           overview=((2.8,-36.7,25.4),(.25,2.75,4.55)))
