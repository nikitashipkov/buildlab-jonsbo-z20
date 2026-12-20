// Fan indices follow the original five groups, then the second and third rotors.
export function createBench({lab,climate,calculate,refresh,project}) {
 const el=s=>document.querySelector(s)
 const names=['Дно · задний','Крыша · задний','Задняя стенка','GPU · задний','Блок питания','Дно · передний','Крыша · передний','GPU · центр','GPU · передний']
 const order=[0,5,1,6,2,3,7,8,4]
 const loads=[[15,12],[35,20],[75,260],[140,200],[160,300]]
 const defaults=()=>names.map(()=>({sensor:0,stop:false,points:[25,45,75,100]}))
 const limit=i=>[3,7,8].includes(i)?2400:1800
 let curves=defaults(),target,live,seconds=0,history=[],last=performance.now(),nextAuto=0
 const profiles=()=>{
  try{return JSON.parse(localStorage.getItem('buildlab.profiles.v1')||'{}')}catch{return {}}
 }
 const current=()=>+el('#rotor').value
 const num=v=>v.toFixed(1)
 const run=el('#run')
 const source=el('#source')
 const plot=el('#trace')
 const storage=el('#saved')
 const data=()=>({forecast:target,rpm:lab.rpm,sign:lab.sign,curves,mesh:climate.mesh,load:climate.load,open:lab.open})
 function reset(){
  seconds=0;live=null;history=[];nextAuto=0
  run.textContent='Старт';draw()
 }
 function redrawFans(){
  const i=current(),curve=curves[i]
  source.selectedIndex=curve.sensor
  el('#stopFan').checked=curve.stop
  el('#curve').hidden=!curve.sensor
  el('#speed').disabled=!!curve.sensor
  el('#speed').max=limit(i)
  el('#speed').value=lab.rpm[i]
  el('#direction').hidden=![0,1,2,5,6].includes(i)
  el('#direction').textContent=lab.sign[i]*([1,6].includes(i)?-1:1)>0?'Вдув':'Выдув'
  el('#knots').replaceChildren()
  curve.points.forEach((v,j)=>{
   const label=document.createElement('label')
   label.innerHTML=[30,50,70,90][j]+'°<input type="range" min="0" max="100" step="5" aria-label="Мощность при '+[30,50,70,90][j]+' °C"><output>'+v+'%</output>'
   const input=label.querySelector('input');input.value=v
   input.oninput=()=>{curve.points[j]=+input.value;label.querySelector('output').value=input.value+'%';auto(true)}
   el('#knots').append(label)
  })
  draw()
 }
 function auto(force=false){
  if((!target&&!live)||(!force&&(!lab.field||lab.pending||seconds<nextAuto)))return
  nextAuto=seconds+3
  const temps=live||target
  let change=false
  curves.forEach(({sensor,points,stop},i)=>{
   if(!sensor)return
   const t=temps[sensor-1],x=Math.max(0,Math.min(3,(t-30)/20)),j=Math.min(2,Math.floor(x))
   const percent=points[j]+(points[j+1]-points[j])*(x-j)
   const rpm=stop&&t<=30?0:Math.max(300,Math.round(limit(i)*percent/5000)*50)
   if(rpm!==lab.rpm[i]){lab.rpm[i]=rpm;change=true}
  })
  if(change){draw();calculate(!!lab.field)}
 }
 for(const i of order)el('#rotor').add(new Option(names[i],i))
 el('#rotor').onchange=redrawFans
 source.onchange=()=>{curves[current()].sensor=source.selectedIndex;redrawFans();auto(true)}
 el('#stopFan').onchange=e=>{curves[current()].stop=e.target.checked;auto(true)}
 el('#speed').oninput=e=>{lab.rpm[current()]=+e.target.value;draw();calculate()}
 el('#direction').onclick=()=>{lab.sign[current()]*=-1;refresh();redrawFans();calculate()}
 el('#scenario').onchange=e=>{
  const preset=loads[+e.target.value]
  if(!preset)return
  climate.load.splice(1,2,...preset);refresh();calculate()
 }
 function toggle(){
  if(!live){
   live=[climate.load[0],climate.load[0],climate.load[0]]
   lab.paused=false;history.push([...live,lab.rpm.slice(),0])
  }else lab.paused=!lab.paused
  last=performance.now();run.textContent=lab.paused?'Продолжить':'Пауза'
  draw()
 }
 run.onclick=toggle
 el('#restart').onclick=()=>{lab.paused=false;reset()}
 el('#expandLab').onclick=async()=>{
  if(document.fullscreenElement)await document.exitFullscreen()
  else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen()
  else document.body.classList.toggle('focusLab')
 }
 function list(){
  storage.replaceChildren(new Option('Выбрать профиль',''))
  for(const name of Object.keys(profiles()))storage.add(new Option(name,name))
 }
 list()
 el('#saveRig').onclick=()=>{
  const key=el('#rigName').value.trim()
  if(!key)return el('#rigName').focus()
  try{
   localStorage.setItem('buildlab.profiles.v1',JSON.stringify({...profiles(),[key]:data()}))
   list();storage.value=key;compare()
  }catch{el('#comparison').textContent='Хранилище браузера недоступно'}
 }
 function compare(){
  const p=profiles()[storage.value]
  el('#comparison').textContent=p?'Сохранено → сейчас · CPU '+p.load[1]+' → '+climate.load[1]+' Вт · GPU '+p.load[2]+' → '+climate.load[2]+' Вт · '+names[current()]+' '+p.rpm[current()]+' → '+lab.rpm[current()]+' об/мин':''
  if(p?.forecast&&target)el('#comparison').textContent+=' · Прогрев CPU '+num(p.forecast[0])+' → '+num(target[0])+' °C · GPU '+num(p.forecast[1])+' → '+num(target[1])+' °C'
 }
 storage.onchange=compare
 el('#applyRig').onclick=()=>{
  const p=profiles()[storage.value];if(!p)return
  reset();lab.paused=false;lab.rpm=p.rpm;lab.sign=p.sign;curves=p.curves
  climate.mesh=p.mesh;climate.load=p.load
  refresh();redrawFans()
  if(lab.open!==p.open)el('#glass').click();else calculate()
 }
 function draw(){
  const i=current(),v=live||target
  el('#clock').textContent=Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
  el('#actual').textContent=lab.rpm[i]+' об/мин'
  el('#speed').value=lab.rpm[i]
  const power=lab.rpm.reduce((sum,r,k)=>sum+10**((limit(k)===2400?32:29)/10)*(r/limit(k))**5,0)
  el('#noise').textContent=power?'≈ '+num(Math.max(0,10*Math.log10(power)))+' дБА':'Вентиляторы выключены'
  el('#scenario').value=String(loads.findIndex(([c,g])=>c===climate.load[1]&&g===climate.load[2]))
  el('#watts').textContent='CPU '+climate.load[1]+' Вт · GPU '+climate.load[2]+' Вт'
  el('#traceTitle').textContent=(live?'Сейчас':'Прогноз')+' · '+names[i]+' '+lab.rpm[i]+' об/мин'
  for(let k=0;k<3;k++){
   const badge=el('#badge'+k)
   badge.hidden=!v||!lab.wind
   badge.textContent=['CPU','GPU','СЖО'][k]+' '+(v?num(v[k]):'…')+'°'
  }
  compare()
  const ctx=plot.getContext('2d'),w=plot.width,h=plot.height
  ctx.clearRect(0,0,w,h)
  const scale=Math.max(100,...history.map(p=>Math.ceil(Math.max(...p.slice(0,3))/20)*20))
  ctx.font='19px sans-serif';ctx.fillStyle='#a5b4c6'
  for(const t of [0,.5,1]){
   const y=18+(1-t)*(h-36)
   ctx.fillText(t*scale+'°',0,y+6);ctx.fillText(String(t*limit(i)),w-52,y+6)
   ctx.fillRect(54,y,w-114,1)
  }
  const span=Math.max(60,seconds)
  ctx.fillStyle='#849ab4';ctx.fillText('0 с',56,19);ctx.fillText(Math.ceil(span)+' с',w-130,19)
  ;['#ff9361','#54e2dd','#8eafff','#edce71'].forEach((color,k)=>{
   ctx.strokeStyle=color;ctx.lineWidth=3;ctx.beginPath()
   for(const p of history)ctx.lineTo(55+p[4]/span*(w-116),h-18-(h-36)*(k===3?p[3][i]/limit(i):p[k]/scale))
   ctx.stroke()
  })
  if(!live){ctx.fillStyle='#d5dde9';ctx.fillText('Нажмите «Старт» для записи',w/2-130,h/2-9)}
 }
 setInterval(()=>{
  const now=performance.now(),dt=Math.min(.75,(now-last)/1000)*Number(el('#rate').value)
  last=now
  if(!lab.wind||lab.paused||!target||!live||!lab.field)return
  seconds+=dt
  // First-order responses, illustrative time constants in seconds.
  live[2]+=(target[2]-live[2])*(1-Math.exp(-dt/95))
  live[0]+=(target[0]+live[2]-target[2]-live[0])*(1-Math.exp(-dt/6))
  live[1]+=(target[1]-live[1])*(1-Math.exp(-dt/22))
  history.push([...live,lab.rpm.slice(),seconds])
  if(history.length>720)history=history.filter((_,i)=>i%2===0)
  auto();draw()
 },300)
 redrawFans()
 return {
  update(values){
   target=values.length?[values[0],values[1],climate.load[0]+.085*climate.load[1]+Math.max(0,values[0]-climate.load[0]-.30*climate.load[1])*.35]:null
   draw()
   if(!live&&target&&!lab.pending)auto()
  },
  reset(){curves=defaults();lab.paused=false;reset();redrawFans()},
  place(){
   if(!lab.wind)return
   ;[[-46,34,10],[-18,-55,74],[-80,128,60]].forEach((pos,i)=>{
    const [x,y]=project(pos),badge=el('#badge'+i)
    badge.style.left=Math.max(12,Math.min(88,x))+'%';badge.style.top=Math.max(6,Math.min(94,y))+'%'
   })
  }
 }
}
