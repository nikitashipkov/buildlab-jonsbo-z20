// Procedural listening model. The level is digital gain, not calibrated SPL.
// Position in mm, blade count and reference speed follow the viewer's rotors.
const emitters = [
 [-94,-130,19,5,1800],[-106,105,22,5,1800],[-170,19,25,5,1800],
 [-121,-85,12,9,2400],[167,46,0,7,1800],[26,-130,19,5,1800],
 [14,105,22,5,1800],[-17,-85,12,9,2400],[87,-85,12,9,2400],
 [-46,34,-10,6,2400]
]
const meshIndex=[0,1,2,-1,3,0,1,-1,-1]
const clamp=(x,low,high)=>Math.min(high,Math.max(low,x))

function buildEngine(ctx){
 const master=ctx.createGain(),limiter=ctx.createDynamicsCompressor()
 master.gain.value=0
 limiter.threshold.value=-10;limiter.knee.value=6;limiter.ratio.value=12
 limiter.attack.value=.003;limiter.release.value=.15
 master.connect(limiter).connect(ctx.destination)
 // Each rotor reads a different part of a shared loop of white noise.
 const buffer=ctx.createBuffer(1,ctx.sampleRate*5,ctx.sampleRate)
 const samples=buffer.getChannelData(0)
 for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1
 const nodes=emitters.map((_,i)=>{
  const gain=ctx.createGain(),pan=ctx.createStereoPanner(),glass=ctx.createBiquadFilter()
  gain.gain.value=0;glass.type='lowpass';glass.Q.value=-3
  gain.connect(glass).connect(pan).connect(master)
  const air=ctx.createBufferSource();air.buffer=buffer;air.loop=true
  const filter=(type,q,level)=>{
   const f=ctx.createBiquadFilter(),v=ctx.createGain()
   f.type=type;f.Q.value=q;v.gain.value=level
   air.connect(f).connect(v).connect(gain)
   return [f.frequency,v.gain]
  }
  const [wind]=filter('bandpass',.72,1.35)
  const [whistle,hiss]=filter('bandpass',3.8,0)
  const [chassis,rumble]=filter('bandpass',4,0)
  chassis.value=118
  air.start(0,i*.463)
  const tone=ctx.createOscillator(),motor=ctx.createGain()
  // Blade passage and harmonics produce natural beating between close speeds.
  const real=new Float32Array(5)
  const imaginary=new Float32Array(i===9?[0,1,.6,.16,.08]:[0,1,.28,.14,.05])
  tone.setPeriodicWave(ctx.createPeriodicWave(real,imaginary))
  tone.connect(motor).connect(gain);tone.start()
  return {gain:gain.gain,pan:pan.pan,cutoff:glass.frequency,wind,whistle,hiss,rumble,
   pitch:tone.frequency,motor:motor.gain}
 })
 const targets=new WeakMap()
 function ramp(param,value,tau=.12){
  if(targets.get(param)===value)return
  targets.set(param,value)
  param.setTargetAtTime(value,ctx.currentTime,tau)
 }
 function update(config,camera,solo,volume,distance,swap){
  ramp(master.gain,volume*.92,.034)
  nodes.forEach((s,i)=>{
   const [x,y,z,blades,max]=emitters[i],pump=i===9,gpu=max===2400&&!pump
   const rpm=pump?2200:config.rpm[i],ratio=rpm/max
   const hz=rpm*blades/60
   const dx=camera[0]*distance-x/1000,dy=camera[1]*distance-y/1000,dz=camera[2]*distance-z/1000
   const range=Math.hypot(dx,dy,dz)
   const side=(x*camera[2]-z*camera[0])/Math.max(.15,Math.hypot(camera[0],camera[2]))
   const open=config.open,internal=pump||gpu
   const mesh=config.mesh[meshIndex[i]]||0
   const intake=[1,6].includes(i)?config.sign[i]<0:config.sign[i]>0
   const restriction=mesh?180/(mesh+180):0
   const panel=open?1:config.sideMesh?(internal ? .86:.94):internal ? .58:.84
   const level=pump ? .032:(gpu ? .32:i===4 ? .17:.245)*ratio**2.5
   const enabled=solo<0||solo===i
   const tau=swap ? .045:.24
   ramp(s.pan,clamp(side/(175+distance*90),-.9,.9),.065)
   ramp(s.gain,enabled?level*panel/(.42+range):0,enabled?tau:.04)
   ramp(s.cutoff,(open?9000:config.sideMesh?6500:internal?1900:4200)/(1+distance*.22),.09)
   ramp(s.wind,pump?520:(gpu?420:190)+ratio*(gpu?1250:720),tau)
   ramp(s.whistle,700+ratio*(1400+restriction*850),tau)
   ramp(s.hiss,pump ? .02:gpu ? .18:.18+(intake ? .9:.58)*restriction,.1)
   ramp(s.rumble,pump ? .2:(open ? .15:config.sideMesh ? .22:.34)+.75*Math.exp(-(((hz-118)/15)**2)),tau)
   ramp(s.pitch,Math.max(1,hz),tau)
   ramp(s.motor,pump ? .85:.19+.07*restriction,tau)
  })
 }
 return {update,fade:()=>ramp(master.gain,0,.012)}
}

export function setupListening({lab,climate,names,profiles,camera}){
 const el=id=>document.getElementById(id)
 const toggle=el('soundToggle'),panel=el('soundPanel'),edit=el('soundEdit')
 const solo=el('soundSolo'),volume=el('soundLevel'),distance=el('soundDistance')
 const selector=el('soundProfiles'),a=el('soundA'),b=el('soundB')
 let context,engine,interval,selected=null,reference=null,listeningB=false,epoch=0
 const current=()=>({removed:lab.removed,rpm:lab.rpm,sign:lab.sign,mesh:climate.mesh,sideMesh:lab.sideMesh,open:lab.open})
 for(const [i,name] of [...names,'Помпа СЖО'].entries())solo.add(new Option(name,i))
 function refreshChoices(){
  const previous=selector.value
  selector.replaceChildren(new Option('Снимок текущих оборотов',''))
  for(const name of Object.keys(profiles()))selector.add(new Option(name,name))
  if([...selector.options].some(o=>o.value===previous))selector.value=previous
  else {selected=null;listeningB=false}
  if(selector.value)selected=profiles()[selector.value]
 }
 function update(swap=false){
  if(!engine)return
  if(!lab.wind||document.hidden){off();return}
  const cfg=listeningB?(selected||reference):current()
  engine.update(cfg,camera(),+solo.value,+volume.value/100,+distance.value,swap)
  const rpm=cfg.rpm[+solo.value]
  const status=+solo.value===9?'Помпа · постоянный тон':+solo.value<0?
   cfg.rpm.filter(r=>r>0).length+' из '+(9-Object.keys(cfg.removed||{}).length)+' вентиляторов и помпа':+solo.value in (cfg.removed||{})?'Снят':rpm?rpm+' об/мин':'Остановлен'
  const value=status+' · '+(cfg.sideMesh?'панель Mesh':cfg.open?'без панели':'со стеклом')
  if(el('sourceInfo').textContent!==value)el('sourceInfo').textContent=value
 }
 function switchProfile(useB){
  listeningB=useB
  a.setAttribute('aria-pressed',String(!useB));b.setAttribute('aria-pressed',String(useB))
  toggle.lastElementChild.textContent=useB?'Звук B':'Звук'
  update(true)
 }
 function capture(){
  reference=structuredClone(current());selected=null;selector.value=''
  el('capture').textContent='Обновить снимок B'
  switchProfile(false)
 }
 selector.onchange=()=>{
  selected=selector.value?profiles()[selector.value]:null
  switchProfile(true)
 }
 a.onclick=()=>switchProfile(false);b.onclick=()=>switchProfile(true)
 el('capture').onclick=capture
 solo.onchange=()=>update(true)
 volume.oninput=()=>{el('levelLabel').value=volume.value+' %';update()}
 distance.oninput=()=>{el('rangeLabel').value=Number(distance.value).toLocaleString('ru-RU')+' м';update()}
 function openPanel(){
  refreshChoices();switchProfile(listeningB)
  panel.showPopover()
 }
 edit.onclick=openPanel
 el('soundClose').onclick=()=>panel.hidePopover()
 function off(){
  epoch++;clearInterval(interval)
  engine?.fade();engine=null
  const previous=context;context=null
  if(previous)setTimeout(()=>previous.close().catch(()=>{}),90)
  toggle.setAttribute('aria-pressed','false');toggle.lastElementChild.textContent='Звук'
  edit.hidden=true
  if(panel.hidePopover&&panel.matches(':popover-open'))panel.hidePopover()
 }
 toggle.onclick=async()=>{
  if(context){off();return}
  const generation=++epoch
  try{
   const ctx=context=new AudioContext({latencyHint:'interactive'})
   await ctx.resume()
   if(generation!==epoch)return
   engine=buildEngine(ctx)
   toggle.setAttribute('aria-pressed','true');edit.hidden=false
   if(!reference)capture()
   openPanel();interval=setInterval(()=>update(),90)
  }catch{
   off();toggle.lastElementChild.textContent='Нет звука'
  }
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)off()})
 window.addEventListener('pagehide',off)
 lab.stopSound=off
}
