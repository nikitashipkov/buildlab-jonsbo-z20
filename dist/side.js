// Dimensions in mm estimated from JONSBO's straight-on Z20 Mesh image.
// Diameter is approximate. This is a geometric proxy, not a measured loss curve.
{
 const columns=108,rows=82,pitch=3,diameter=1.5
 const width=columns*pitch,height=rows*pitch
 const porosity=Math.PI*(diameter/(2*pitch))**2
 const overlap=(center,step,span)=>Math.max(0,Math.min(1,.5+(span/2-Math.abs(center))/step))
 const geometry=Object.freeze({
  columns,rows,pitch,diameter,width,height,porosity,
  conductance(x,y,dx,dy){
   return porosity*overlap(x,dx,width)*overlap(y,dy,height)
  },
  holes(draw){
   for(let j=0;j<rows;j++)for(let i=0;i<columns;i++)
    draw((i+.5)*pitch,(j+.5)*pitch,diameter/2)
  }
 })
 if(typeof module!=='undefined')module.exports=geometry
 else globalThis.z20SidePanel=geometry
}
