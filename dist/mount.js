// Dimensions in mm. Plate 250 x 200 from the supplied listing. Slot and clamp
// widths estimated from the photo. X runs from rear to front, Y points up.
{
 function placement(env){
  const hung=!!env.hung,offset=env.shift??0,space=env.space??0
  const gap=hung?(env.floor??200):(env.gap??20),top=hung?(env.top??120):Infinity
  const bar=env.bar??60,slot=env.slot??18
  const slots=[-65,0,65].map(x=>x+offset)
  const roof=147.5+top,base=-147.5-gap,plate=-147.5-space
  const bars=[]
  let start=offset-125
  for(const x of slots){
   bars.push([start,x-slot/2])
   start=x+slot/2
  }
  bars.push([start,offset+125])
  // Fraction of a boundary cell under each rectangular feature.
  function overlap(x,dx,a,b){
   return Math.max(0,Math.min(x+dx/2,b)-Math.max(x-dx/2,a))/dx
  }
  function access(d,x,z,dx,dz){
   if(!hung)return 1
   if(d===3)return 1-overlap(x,dx,offset-bar/2,offset+bar/2)
   const cover=overlap(x,dx,offset-125,offset+125)
   const free=slots.reduce((v,s)=>v+overlap(x,dx,s-slot/2,s+slot/2),0)*overlap(z,dz,-75,75)
   // Lateral bypass increases as the case is lifted from the plate.
   return Math.max(0,1-(cover-free)/(1+(space/12)**2))
  }
  return {hung,gap,top,roof,base,plate,space,offset,bar,slot,slots,bars,access}
 }
 if(typeof module!=='undefined')module.exports=placement
 else globalThis.z20Placement=placement
}
