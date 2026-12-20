// Steady finite-volume pressure network. Lengths in mm, pressure Pa, velocity m/s.
function solve({rpm,sign,open,mesh=[],obstacles=[]}){
 const X=46,Y=37,Z=23,S=X*Y,N=S*Z,step=[1,X,S],h=[370/X,295/Y,186/Z]
 const solid=new Uint8Array(N),loss=new Float32Array(N),fans=new Int8Array(N).fill(-1)
 const p=new Float64Array(N+1),g=new Float64Array(N*6),target=new Int32Array(N*6).fill(N),b=new Float64Array(N),diag=new Float64Array(N)
 const centers=[[0,-170.5,19,25,57,2],[1,-106,105,22,57,1],[1,14,105,22,57,1],[1,-94,-130,19,57,0],[1,26,-130,19,57,0],[1,-121,-85,12,50,3],[1,-17,-85,12,45,3],[1,87,-85,12,50,3],[0,167,46,0,56,4]]
 // Face order: rear, front, bottom, roof, fixed wall, glass.
 const aperture=[mesh[2],mesh[3],mesh[0],mesh[1],0,0]
 const resistance=aperture.map(a=>a?((1+80/a)**2-1)*3:0)
 const cells=[]
 for(let k=0;k<Z;k++)for(let j=0;j<Y;j++)for(let i=0;i<X;i++){
  let a=i+j*X+k*S,x=(i+.5-X/2)*h[0],y=(j+.5-Y/2)*h[1],z=(k+.5-Z/2)*h[2]
  if(obstacles.some(([l,d,f,r,u,t])=>x>=l&&x<=r&&y>=d&&y<=u&&z>=f&&z<=t)||
    (x+46)**2+(y-34)**2<36**2&&z>=-60&&z<=-5||
    x>=-178&&x<144&&y>=-52&&y<=-41&&z>=-55&&z<=80)solid[a]=1
  if(x>=-178&&x<144&&y>=-76&&y< -52&&z>=-55&&z<=80)loss[a]=1.3
  if(x<90&&x> -182&&y>=118.5&&Math.abs(z-22)<61)loss[a]=2
  // Vertical ATX supply: front intake and a perforated top outlet.
  // The outermost x layer represents the narrow gap at the front panel.
  if(x>90&&x<180&&y>-28&&y<120&&Math.abs(z)<79){
   const radius=Math.hypot(y-46,z)
   const outlet=x>102&&x<170&&Math.abs(z)<64
   if(x<99||y< -20||Math.abs(z)>71||(y>110&&!outlet)||(x>158&&radius>56))solid[a]=1
   loss[a]=y>110?3:x<158?1.2:.35
  }
  for(let n=0;n<centers.length;n++){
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
    let pass=l===2?(positive&&open?2:0):l===1?(i>1&&i<X-2&&k>1&&k<Z-2?(positive?.45:.31):0):
      positive?(j>8&&j<35&&k>0&&k<22?.37:0):(j>13&&j<34&&k>=7&&k<22?.35:0)
    diag[a]+=g[m]=pass*area/(1+pass*resistance[d])
   }else if(!solid[q]){
    target[m]=q
    let R=.24+(loss[a]+loss[q])*.5,n=fans[positive?a:q]
    if(n>=0&&centers[n][0]===l){
     let group=centers[n][5],ratio=(rpm[group]??0)/1800,dp=(group===4?16:group===3?10:21.575)*ratio**2*(group===4?-1:sign[group])
     R+=Math.max(1.7,ratio*(group===3?5:7.54))
     if(positive)drives[a*3+l]=dp
     b[a]+=(positive?-1:1)*dp*area/R
    }
    diag[a]+=g[m]=area/R
   }
  }
 }
 let err=0
 for(let iter=0;iter<1000;iter++){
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
 let frontSupply=0,psu=0,dust=0,roof=0,bottom=0,faces=new Float32Array(6*N),inlet=0,outlet=0,vel=new Float32Array(N*3),peak=0,seeds=[]
 for(let a of cells){
  for(let d=0;d<6;d++){
   let m=6*a+d,q=target[m],l=d>>1,dir=d%2?1:-1
   let u=g[m]*64/(h[(l+1)%3]*h[(l+2)%3])*(p[a]-p[q]+(q===N?0:dir*drives[3*(dir===1?a:q)+l]))
   if(d===1&&fans[a]===8)psu-=u*h[1]*h[2]*.0036
   faces[m]=dir*u;vel[3*a+l]+=dir*u*.5
   if(q===N){let flow=u*h[(l+1)%3]*h[(l+2)%3]*.0036;
    if(d===1&&Math.hypot((Math.floor(a/X)%Y-18)*h[1]-46,(Math.floor(a/S)-11)*h[2])<56)frontSupply+=Math.max(0,-flow)
    if(d===3&&a%X<34)roof+=Math.abs(flow)
    if(d===2)bottom-=Math.min(0,flow)
    if(flow<0){
     inlet-=flow
     dust-=flow*(aperture[d]?aperture[d]/(aperture[d]+180):1)
    }else outlet+=flow}
  }
  let speed=Math.hypot(vel[3*a],vel[3*a+1],vel[3*a+2]);peak=Math.max(peak,speed)
  if(speed>.04)seeds.push(a)
 }
 return {frontSupply,psu,dust,roof,bottom,faces,vel,solid,seeds,peak,inlet,outlet,err}
}
if(typeof self!=='undefined')self.onmessage=e=>self.postMessage(solve(e.data))
else module.exports=solve
