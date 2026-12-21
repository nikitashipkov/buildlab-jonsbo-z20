if(typeof importScripts==='function')importScripts('./mount.js?v=0.10.0')
const resolvePlacement=typeof module==='undefined'?globalThis.z20Placement:require('./mount.js')
if(typeof importScripts==='function')importScripts('./side.js?v=0.10.0')
const sideGrid=typeof module==='undefined'?globalThis.z20SidePanel:require('./side.js')
// Steady finite-volume pressure network. Lengths in mm, pressure Pa, velocity m/s.
// Filter slots follow the UI. Pressure faces are rear, front, bottom, roof, fixed, removable.
function faceFilters(mesh,sideMesh,open){
 return [mesh[2],mesh[3],mesh[0],mesh[1],0,sideMesh&&!open?mesh[4]||0:0]
}
function field({removed={},env={},aging,quick,rpm,sign,open,sideMesh,load:[room,cpu,gpu]=[23,95,260],mesh=[],obstacles=[]}){
 const [X,Y,Z]=env.fine?[62,49,31]:[46,37,23]
 const mx=(X-1)/2,my=(Y-1)/2,mz=(Z-1)/2,scale=46/X,S=X*Y,N=S*Z,step=[1,X,S],h=[370/X,295/Y,186/Z]
 const solid=new Uint8Array(N),loss=new Float32Array(N),fans=new Int8Array(N).fill(-1)
 const p=new Float64Array(N+1),g=new Float64Array(N*6),target=new Int32Array(N*6).fill(N),b=new Float64Array(N),diag=new Float64Array(N)
 const centers=[[0,-170.5,19,25,57,2],[1,-106,105,22,57,1],[1,14,105,22,57,1],[1,-94,-130,19,57,0],[1,26,-130,19,57,0],[1,-121,-85,12,50,3],[1,-17,-85,12,45,3],[1,87,-85,12,50,3],[0,167,46,0,56,4]]
 // Face order: rear, front, bottom, roof, fixed wall, glass.
 const aperture=faceFilters(mesh,sideMesh,open)
 const resistance=aperture.map(a=>a?((1+80/a)**2-1)*3:0)
 // Clearance losses are heuristic; the front and glass remain unobstructed.
 const wall=env.wall??200,mount=resolvePlacement(env),{gap,top}=mount
 resistance[3]+=1.2*(15/top)**2
 resistance[0]+=2*(30/wall)**2
 resistance[2]+=1.2*(15/gap)**2
 for(let d=0;d<6;d++)if(aperture[d])resistance[d]*=1+4*(aging?.filters[d]||0)
 const channels=[2,1,6,0,5,3,7,8,4]
 const cells=[]
 for(let k=0;k<Z;k++)for(let j=0;j<Y;j++)for(let i=0;i<X;i++){
  let a=i+j*X+k*S,x=(i+.5-X/2)*h[0],y=(j+.5-Y/2)*h[1],z=(k+.5-Z/2)*h[2]
  if(obstacles.some(([l,d,f,r,u,t])=>x>=l&&x<=r&&y>=d&&y<=u&&z>=f&&z<=t)||
    (x+46)**2+(y-34)**2<36**2&&z>=-60&&z<=-5||
    x>=-178&&x<144&&y>=-52&&y<=-41&&z>=-55&&z<=80)solid[a]=1
  if(x>=-178&&x<144&&y>=-76&&y< -52&&z>=-55&&z<=80)loss[a]=1.3*(1+(aging?.inside||0)*2)
  if(x<90&&x> -182&&y>=118.5&&Math.abs(z-22)<61)loss[a]=2*(env.rad??1)*(1+3*(aging?.inside||0))
  // Vertical ATX supply: front intake and a perforated top outlet.
  // The outermost x layer represents the narrow gap at the front panel.
  if(x>90&&x<180&&y>-28&&y<120&&Math.abs(z)<79){
   const radius=Math.hypot(y-46,z)
   const outlet=x>102&&x<170&&Math.abs(z)<64
   if(x<99||y< -20||Math.abs(z)>71||(y>110&&!outlet)||(x>158&&radius>56))solid[a]=1
   loss[a]=y>110?3:x<158?1.2:.35
  }
  for(let n=0;n<centers.length;n++){
   if(n<5&&channels[n] in removed)continue
   const [axis,cx,cy,cz,r]=centers[n],d=axis?y-cy:x-cx,w=axis?x-cx:y-cy
   if(Math.abs(d)>(n<5?12.5:8)||Math.abs(w)>r+5||Math.abs(z-cz)>r+5)continue
   let rad=Math.hypot(w,z-cz)
   if(rad>r||rad<r*.29)solid[a]=1
   else if(d<0&&d>=-h[axis])fans[a]=n
  }
  if(!solid[a])cells.push(a)
 }
 const drives=new Float64Array(3*N)
 for(let a of cells){
  let i=a%X,j=Math.floor(a/X)%Y,k=Math.floor(a/S)
  for(let d=0;d<6;d++){
   let l=d>>1,m=a*6+d,positive=d%2,q=a+(positive?1:-1)*step[l]
   let area=h[(l+1)%3]*h[(l+2)%3]/64
   let outer=positive?[i===X-1,j===Y-1,k===Z-1][l]:[!i,!j,!k][l]
   if(outer){
    const sidePass=l===2&&positive&&sideMesh?sideGrid.conductance((i-mx)*h[0],(j-my)*h[1],h[0],h[1]):0
    let pass=l===2?(positive?(open?2:sidePass):0):l===1?(i*scale>1.5&&(X-i-1)*scale>1.5&&k*scale>1.5&&(Z-k-1)*scale>1.5?(positive?.45:.31):0):
      positive?(j*scale>8.5&&j*scale<34.5&&k>0&&k<Z-1?.37:0):(j*scale>13.5&&j*scale<33.5&&k*scale>6.5&&k<Z-1?.35:0)
    if(pass&&mount.hung&&l===1)pass*=mount.access(d,(i-mx)*h[0],(k-mz)*h[2],h[0],h[2])
    diag[a]+=g[m]=pass*area/(1+pass*resistance[d])
   }else if(!solid[q]){
    target[m]=q
    let R=(.24+(loss[a]+loss[q])*.5)*scale,n=fans[positive?a:q]
    if(n>=0&&centers[n][0]===l){
     let group=centers[n][5],channel=channels[n],ratio=(rpm[channel]??rpm[group]??0)/1800,dp=(group===4?16:group===3?10:21.575)*ratio**2*(group===4?-1:(sign[channel]??sign[group]))
     R+=Math.max(1.7,ratio*(group===3?5:7.54))
     if(positive)drives[a*3+l]=dp
     b[a]+=(positive?-1:1)*dp*area/R
    }
    diag[a]+=g[m]=area/R
   }
  }
 }
 let err=0
 for(let iter=0;iter<(env.fine?1900:1000);iter++){
  err=0
  for(let a of cells){
   if(!diag[a])continue
   let v=b[a],m=a*6
   for(let d=m;d<m+6;d++)v+=g[d]*p[target[d]]
   let change=v/diag[a]-p[a]
   p[a]+=1.83*change;err=Math.max(err,Math.abs(change))
  }
  if(err<1e-7)break
 }
 const ports=[],entries=[]
 const incomingFlow=Array(6).fill(0)
 let frontSupply=0,psu=0,dust=0,roof=0,bottom=0,faces=new Float32Array(6*N),inlet=0,outlet=0,vel=new Float32Array(N*3),peak=0,seeds=[]
 for(let a of cells){
  for(let d=0;d<6;d++){
   let m=6*a+d,q=target[m],l=d>>1,dir=d%2?1:-1
   let u=g[m]*64/(h[(l+1)%3]*h[(l+2)%3])*(p[a]-p[q]+(q===N?0:dir*drives[3*(dir===1?a:q)+l]))
   if(d===1&&fans[a]===8)psu-=u*h[1]*h[2]*.0036
   faces[m]=dir*u;vel[3*a+l]+=dir*u*.5
   if(q===N){let flow=u*h[(l+1)%3]*h[(l+2)%3]*.0036;
    if(d===1&&Math.hypot((Math.floor(a/X)%Y-my)*h[1]-46,(Math.floor(a/S)-mz)*h[2])<56)frontSupply+=Math.max(0,-flow)
    if(d===3&&(a%X-mx)*h[0]<90)roof+=Math.abs(flow)
    if(d===2)bottom-=Math.min(0,flow)
    if(flow<0){
     if(!quick)entries.push([a,d,-flow,(a%X-mx)*h[0],(Math.floor(a/X)%Y-my)*h[1],(Math.floor(a/S)-mz)*h[2],-u])
     incomingFlow[d]-=flow;inlet-=flow
     dust-=flow*(aperture[d]?aperture[d]/(aperture[d]+180):1)
    }else if(flow>0){outlet+=flow;if(!quick)ports.push([a,d,flow,(a%X-mx)*h[0],(Math.floor(a/X)%Y-my)*h[1],(Math.floor(a/S)-mz)*h[2],u])}}
  }
  let speed=Math.hypot(vel[3*a],vel[3*a+1],vel[3*a+2]);peak=Math.max(peak,speed)
  if(speed>.04)seeds.push(a)
 }
 // Estimate the portion of warm discharge returning to the inlets.
 const rearOut=!(2 in removed)&&sign[2]<0?rpm[2]/1800:0
 const topReturn=mount.hung ? .18*40/(top+40)*Math.max(0,roof-2*incomingFlow[3])/Math.max(1,inlet):0
 const returnFraction=Math.min(.35,topReturn+.24*rearOut*50/(wall+50)+.14*15/(gap+15)*bottom/Math.max(1,inlet))
 const recycled=returnFraction*(cpu+gpu+25)/(4+inlet/3)
 room+=recycled
 const common={frontSupply,psu,dust:dust*(env.pollution??1),roof,bottom,inlet,outlet,err,incomingFlow,recycled}
 if(quick)return common
 // Upwind heat transport. Internal faces exchange advected heat and
 // effective mixing. Ambient inflow carries zero excess temperature.
 const sources=[[],[],[],[]],heat=new Float64Array(N),rise=new Float64Array(N)
 const links=new Float32Array(6*N),capacity=new Float64Array(N)
 let mean=0,slow=0
 for(const a of cells){
  const x=(a%X-mx)*h[0],y=(Math.floor(a/X)%Y-my)*h[1],z=(Math.floor(a/S)-mz)*h[2]
  if(x<85&&y>118&&Math.abs(z-22)<61)sources[0].push(a)
  if(x<144&&y>=-76&&y< -52&&z>=-55&&z<=80)sources[1].push(a)
  if(x>100&&x<155&&y>0&&y<100&&Math.abs(z)<60)sources[2].push(a)
  if(x<70&&y>0&&y<90&&z< -25)sources[3].push(a)
  mean+=p[a]
  if(Math.hypot(...vel.subarray(a*3,a*3+3))<.05)slow++
  capacity[a]=4/cells.length
  for(let d=0;d<6;d++){
   const m=6*a+d,l=d>>1
   const incoming=Math.max(0,faces[m]*(d%2?-1:1))*h[(l+1)%3]*h[(l+2)%3]*.0012
   const coupling=incoming+(target[m]===N?0:.006*scale)
   capacity[a]+=coupling
   if(target[m]!==N)links[m]=coupling
  }
 }
 const watts=[cpu,gpu,(cpu+gpu+25)/9,25]
 for(const [i,zone] of sources.entries())for(const a of zone)heat[a]+=watts[i]/zone.length
 let residual=0
 for(let iteration=0;iteration<(env.fine?1100:600);iteration++){
  residual=0
  for(const a of cells){
   let energy=heat[a]
   for(let m=a*6;m<a*6+6;m++)if(links[m])energy+=links[m]*rise[target[m]]
   const change=energy/capacity[a]-rise[a]
   rise[a]+=change
   residual=Math.max(residual,Math.abs(change))
  }
  if(residual<.002)break
 }
 const temperature=Float32Array.from(rise,v=>room+v)
 const sample=(x,y,z)=>{
  let sum=0,count=0
  for(const a of cells){
   if(Math.abs((a%X-mx)*h[0]-x)>30||Math.abs((Math.floor(a/X)%Y-my)*h[1]-y)>26||Math.abs((Math.floor(a/S)-mz)*h[2]-z)>32)continue
   sum+=temperature[a];count++
  }
  return count?sum/count:room
 }
 const parts=[sample(-55,-20,-35)+11,sample(-106,56,-22)+14,sample(12,40,-20)+6,sample(125,80,0)+5]
 const outside=exterior(ports,temperature,room-recycled,wall,gap,mount)
 outside.intakes=intakeStreams(entries,wall,gap,mount)
 return {...common,outside,grid:[X,Y,Z],parts,temperature,pressure:p,mean:mean/cells.length,slow:slow/cells.length,residual,
faces,vel,solid,seeds,peak,inlet,outlet,err}
}

// Discharge-weighted plume approximation outside the enclosure.
// Surfaces exchange heat with room air as well as the incident stream.
// Each incoming stream ends at a real inward-facing boundary cell.
// Bend the outside trace toward the nearest opening at the plate.
function guidePlate(point,m){
 const [x,y,z]=point
 if(Math.abs(x-m.offset)>125||Math.abs(z)>100)return
 const near=[m.offset-127,...m.slots,m.offset+127].reduce((a,b)=>Math.abs(a-x)<Math.abs(b-x)?a:b)
 const t=Math.max(0,1-Math.abs(y-m.plate)/Math.max(1,y>m.plate?m.space:55))
 point[0]+=(near-x)*t
 if(Math.abs(near-m.offset)<125)point[2]+=(Math.min(73,Math.max(-73,z))-z)*t
}
function intakeStreams(ports,wall,gap,mount){
 const groups=new Map()
 for(const [a,d,q,x,y,z,speed] of ports){
  const key=[d,Math.floor((d<2?y:x)/30),Math.floor((d===5?y:z)/38)].join(':')
  if(!groups.has(key))groups.set(key,{q:0,peak:0})
  const g=groups.get(key)
  g.q+=q
  if(q>g.peak)Object.assign(g,{a,d,peak:q,pos:[x,y,z],speed})
 }
 return Array.from(groups.values(),({a,d,q,pos,speed})=>{
  const axis=d>>1,dir=d%2?1:-1
  const path=[]
  for(let i=0;i<=16;i++){
   const t=1-i/16,p=pos.slice()
   p[axis]=dir*[185,147.5,93][axis]
   if(d===2&&mount.hung){
    p[1]-=Math.min(160,gap*.92)*t
    p[0]+=pos[0]*t*.1
   }else if(d===2){
    // Feed the shallow floor gap from the closest side, then turn upwards.
    const side=pos[0]<0?-1:1,edge=side*(185+(side<0?Math.min(90,wall*.86):90))
    p[0]+=(edge-pos[0])*t*t
    p[1]-=gap*.64*(1-(1-t)**5)
    p[2]+=pos[2]*.18*t
   }else{
    p[axis]+=dir*t*(d===0?Math.min(160,wall*.94):160)
    if(d===0)p[1]+=t*t*65
    if(d===1)p[1]+=t*t*pos[1]*.32
    if(d===3)p[0]+=(pos[0]<0?-1:1)*Math.max(0,160*t-mount.top)+t*t*pos[0]*.2
   }
   if(mount.hung&&d===2)guidePlate(p,mount)
   p[0]=Math.max(-185-wall,p[0])
   p[1]=Math.min(mount.roof,Math.max(-147.5-gap,p[1]))
   path.push(p)
  }
  return {a,d,q,path,pos,intake:true,speed:Math.max(.24,Math.min(1.4,speed*.9))}
 })
}

function exterior(ports,temperature,ambient,wall,gap,mount){
 const discharge=Array(6).fill(0),jets=[],zones=new Map(),loads=[0,0],weights=[0,0]
 for(const [a,d,q,x,y,z,speed] of ports){
  discharge[d]+=q
  const key=d+':'+Math.floor((d<2?y:x)/28)+':'+Math.floor((d===5?y:z)/36)
  if(!zones.has(key))zones.set(key,{d,q:0,x:0,y:0,z:0,heat:0,velocity:0})
  const v=zones.get(key)
  v.velocity+=speed*q;v.q+=q;v.x+=x*q;v.y+=y*q;v.z+=z*q;v.heat+=q*(temperature[a]-ambient)
 }
 for(const v of zones.values()){
  const {d,q}=v
  const p=[v.x/q,v.y/q,v.z/q],delta=v.heat/q
  const axis=d>>1,dir=d%2?1:-1
  p[axis]=dir*[185,147.5,93][axis]
  const distance=d===0?wall:d===2?gap:d===3?mount.top:Infinity
  if(d===0||d===(mount.hung?3:2)){
   const face=d===0?0:1,hit=q/(1+distance/85)**2
   loads[face]+=delta*hit;weights[face]+=hit
  }
  if(q<.012)continue
  const path=[]
  for(let n=0;n<=16;n++){
   const r=n*(d===0?Math.min(350,wall+105)/16:13),coord=p.slice(),bend=Math.max(0,r-distance)
   coord[axis]+=dir*Math.min(distance,r)
   if(d===0)coord[1]+=bend
   if(d===3)coord[0]+=p[0]*.15*(r/208)**2+bend*(p[0]<0?-1:1)
   if(d===2)coord[0]+=bend*(p[0]<0?-1:1)
   if(axis!==1)coord[1]+=Math.min(.2,delta/180)*r*r/210
   if(coord[1]>mount.roof){
    coord[0]+=coord[1]-mount.roof
    coord[1]=mount.roof
   }
   if(mount.hung&&d===2)guidePlate(coord,mount)
   coord[0]=Math.max(-185-wall,coord[0])
   path.push(coord)
  }
  jets.push({d,q,delta,path,speed:Math.max(.18,Math.min(1.3,v.velocity/q*.85))})
 }
 return {jets,discharge,wall:ambient+loads[0]/(weights[0]+12),desk:ambient+loads[1]/(weights[1]+18)}
}

function solve(input){
 const started=performance.now()
 const {env={},mesh=[],rpm,sign,load=[23,95,260]}=input
 const exposure=(env.days||0)*(env.hours??8)/1440
 const aging={filters:[0,0,0,0,0,0],inside:0}
 if(exposure){
  // Use clean intake by face to estimate deposited dust at fixed duty.
  const clean=field({...input,quick:true})
  const apertures=faceFilters(mesh,input.sideMesh,input.open)
  aging.filters=apertures.map((size,d)=>size?1-Math.exp(-exposure*(env.pollution??1)*clean.incomingFlow[d]*180/(size+180)/20):0)
  aging.inside=1-Math.exp(-exposure*clean.dust/65)
 }
 const f=field({...input,aging})
 const [ambient,cpu,gpu]=load,room=ambient+f.recycled
 const roofRPM=i=>i in (input.removed||{})?0:rpm[i]||0
 const exhaust=[1,6].reduce((n,i)=>n+(sign[i]>0?roofRPM(i):0),0)/Math.max(1,roofRPM(1)+roofRPM(6))
 const bypass=Math.max(0,Math.min(f.psu,f.frontSupply))
 const waste=(cpu+gpu+25)/9
 const rise=(gpu+25+cpu*(1-.88*exhaust)+waste/(1+bypass/4))/(4+(f.inlet-bypass)/3)
 const cooling=(rpm[3]+(rpm[7]??rpm[3])+(rpm[8]??rpm[3]))/3
 f.chips=[room+rise*(.15+.85*exhaust)+cpu*(.21+9/(32+f.roof)+.06*aging.inside)+(env.offset?.[0]||0),
  room+rise/(1+f.bottom/90)+gpu*(.085+120/(500+cooling)+.04*aging.inside)+(env.offset?.[1]||0)]
 f.ms=Math.round(performance.now()-started)
 f.aging=aging
 return f
}
if(typeof self!=='undefined')self.onmessage=e=>self.postMessage(solve(e.data))
else module.exports=solve
