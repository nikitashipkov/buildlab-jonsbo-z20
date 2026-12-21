import './mount.js?v=0.10.0'
import { setupListening } from './sound.js?v=0.10.0'
// Fan indices follow the original five groups, then the second and third rotors.
export function createBench({lab,climate,calculate,refresh,project,camera}) {
 const el=s=>document.querySelector(s)
 const names=['Дно · задний','Крыша · задний','Задняя стенка','GPU · задний','Блок питания','Дно · передний','Крыша · передний','GPU · центр','GPU · передний']
 // Store previous RPM by absent channel. A stopped fan still occupies its opening.
 lab.removed={}
 const removable=[0,5,1,6,2]
 const fanButton=el('#toggleFan')
 const order=[0,5,1,6,2,3,7,8,4]
 const loads=[[15,12],[35,20],[75,260],[140,200],[160,300]]
 const defaults=()=>names.map(()=>({sensor:0,stop:false,points:[25,45,75,100]}))
 const limit=i=>[3,7,8].includes(i)?2400:1800
 let curves=defaults(),target,live,seconds=0,history=[],last=performance.now(),nextAuto=0
 const profiles=()=>{
  try{return JSON.parse(localStorage.getItem('buildlab.profiles.v1')||'{}')}catch{return {}}
 }
 setupListening({lab,climate,names,profiles,camera})
 const current=()=>+el('#rotor').value
 const num=v=>v.toFixed(1)
 const run=el('#run')
 const source=el('#source')
 const plot=el('#trace')
 const storage=el('#saved')
 const data=()=>({env:climate.env,removed:lab.removed,forecast:target,rpm:lab.rpm,sign:lab.sign,curves,mesh:climate.mesh,load:climate.load,sideMesh:lab.sideMesh,open:lab.open})
 function reset(){
  seconds=0;live=null;history=[];nextAuto=0
  run.textContent='Старт';draw()
 }
 function redrawFans(){
  const i=current(),curve=curves[i]
  const absent=i in lab.removed
  fanButton.hidden=!removable.includes(i)
  fanButton.textContent=absent?'Вернуть':'Снять'
  source.disabled=absent
  for(const opt of el('#rotor').options)opt.textContent=names[opt.value]+(opt.value in lab.removed?' · снят':'')
  source.selectedIndex=curve.sensor
  el('#stopFan').checked=curve.stop
  el('#curve').hidden=absent||!curve.sensor
  el('#speed').disabled=absent||!!curve.sensor
  el('#speed').max=limit(i)
  el('#speed').value=lab.rpm[i]
  el('#direction').hidden=absent||!removable.includes(i)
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
   if(!sensor||i in lab.removed)return
   const rpm=fanTarget(i,curves[i],temps[sensor-1])
   if(rpm!==lab.rpm[i]&&(force||!curves[i].tuned||Math.abs(rpm-lab.rpm[i])>50)){lab.rpm[i]=rpm;change=true}
  })
  if(change){draw();calculate(!!lab.field)}
 }
 for(const i of order)el('#rotor').add(new Option(names[i],i))
 el('#rotor').onchange=redrawFans
 fanButton.onclick=()=>{
  const i=current()
  if(!removable.includes(i))return
  if(i in lab.removed){
   lab.rpm[i]=lab.removed[i]
   delete lab.removed[i]
  }else{
   lab.removed[i]=lab.rpm[i]
   lab.rpm[i]=0
  }
  refresh();redrawFans();calculate()
 }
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
  reset();lab.paused=false;lab.removed=p.removed||{};lab.rpm=p.rpm;lab.sign=p.sign;curves=p.curves
  climate.mesh=[...p.mesh.slice(0,4),p.mesh[4]||0];climate.load=p.load;maintenance.restore(p.env)
  refresh();redrawFans()
  el('#glass').value=p.sideMesh?'mesh':p.open?'open':'glass'
  el('#glass').onchange()
 }
 function draw(){
  document.body.classList.toggle('recording',!!live)
  const i=current(),v=live||target
  el('#clock').textContent=Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
  el('#actual').textContent=i in lab.removed?'Снят':lab.rpm[i]+' об/мин'
  el('#speed').value=lab.rpm[i]
  el('#noise').textContent=lab.rpm.some(Boolean)?'≈ '+num(noiseLevel(lab.rpm))+' дБА':'Вентиляторы выключены'
  el('#scenario').value=String(loads.findIndex(([c,g])=>c===climate.load[1]&&g===climate.load[2]))
  el('#watts').textContent='CPU '+climate.load[1]+' Вт · GPU '+climate.load[2]+' Вт'
  el('#traceTitle').textContent=(live?'Сейчас':'Прогноз')+' · '+names[i]+' '+lab.rpm[i]+' об/мин'
  for(let k=0;k<3;k++){
   const badge=el('#badge'+k)
   badge.hidden=!v||!lab.wind
   badge.textContent=['CPU','GPU','СЖО'][k]+' '+(v?num(v[k]):'…')+'°'
  }
  compare()
  if(plot.clientWidth){plot.width=plot.clientWidth*2;plot.height=plot.clientHeight*2}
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
 new ResizeObserver(draw).observe(plot)
 const diagnostics=engineeringPanel(lab,climate,calculate)
 const maintenance=createMaintenance({lab,climate,calculate,apply(control){
  reset();lab.paused=false
  curves=control.map((c,i)=>c&&!(i in lab.removed)?{...c,points:c.points.slice(),stop:false,tuned:true}:curves[i])
  refresh();redrawFans()
 }})
 redrawFans()
 return {
  update(values){
   maintenance.update(lab.field);diagnostics(lab.field)
   target=values.length?[values[0],values[1],climate.load[0]+.085*climate.load[1]+Math.max(0,values[0]-climate.load[0]-.30*climate.load[1])*.35]:null
   draw()
   if(!live&&target&&!lab.pending)auto()
  },
  reset(){lab.removed={};maintenance.restore();curves=defaults();lab.paused=false;reset();redrawFans()},
  place(){
   if(!lab.wind)return
   ;[[-46,34,10],[-18,-55,74],[-80,128,60]].forEach((pos,i)=>{
    const [x,y]=project(pos),badge=el('#badge'+i)
    badge.style.left=Math.max(12,Math.min(88,x))+'%';badge.style.top=Math.max(6,Math.min(94,y))+'%'
   })
  }
 }
}

function fanTarget(i,curve,t){
 const x=Math.max(0,Math.min(3,(t-30)/20)),j=Math.min(2,Math.floor(x))
 const percent=curve.points[j]+(curve.points[j+1]-curve.points[j])*(x-j)
 const max=[3,7,8].includes(i)?2400:1800
 return curve.stop&&t<=30?0:Math.max(300,Math.round(max*percent/5000)*50)
}
function candidates(lab,climate){
 const base={rpm:lab.rpm.slice(),sign:lab.sign.slice(),mesh:climate.mesh.slice(),current:true}
 const queue=[base]
 // PWM at 30, 50, 70 and 90 °C. Leave PSU control untouched.
 for(const [cpu,gpu,bottom,rear] of [
  [[20,30,50,85],[15,25,40,75],750,650],
  [[25,40,65,100],[15,30,55,90],1150,900],
  [[30,55,85,100],[25,45,75,100],1600,1300],
  [[20,25,40,70],[15,20,30,60],650,550]
 ])for(const direction of [-1,1])for(const size of [100,350])for(const side of (lab.sideMesh?[100,200]:[base.mesh[4]])){
  const rpm=base.rpm.slice(),sign=base.sign.slice(),mesh=base.mesh.slice()
  rpm[0]=rpm[5]=bottom;rpm[2]=rear
  sign[0]=sign[5]=sign[1]=sign[6]=1;sign[2]=direction
  mesh[4]=side;mesh[0]=mesh[3]=size;mesh[2]=direction===1?size:0
  const control=rpm.map((_,i)=>i===4?null:
   [1,6].includes(i)?{sensor:1,points:cpu}:
   [3,7,8].includes(i)?{sensor:2,points:gpu}:{sensor:0,points:[25,45,75,100]})
  for(const [i,c] of control.entries())if(c?.sensor)rpm[i]=fanTarget(i,c,lab.field.chips[c.sensor-1])
  for(const i of Object.keys(lab.removed))rpm[i]=0
  queue.push({rpm,sign,mesh,control})
 }
 return queue
}
function noiseLevel(rpm){
 const power=rpm.reduce((sum,r,k)=>sum+10**(([3,7,8].includes(k)?32:29)/10)*(r/([3,7,8].includes(k)?2400:1800))**5,0)
 return power?Math.max(0,10*Math.log10(power)):0
}
function createMaintenance({lab,climate,calculate,apply}){
 const el=s=>document.querySelector(s)
 const env=climate.env
 const defaults={fine:false,days:0,hours:8,pollution:1,hung:false,top:120,floor:200,space:0,shift:0,slot:18,bar:60,wall:200,gap:20,rad:1,offset:[0,0]}
 const inputs=[]
 let worker,results=[],rows=[],activeKey=''
 let pairWorker,pairKey=''
 const pairButton=el('#compareMount'),pairOutput=el('#mountResult')
 function cancelPair(){
  pairWorker?.terminate();pairWorker=null
  pairOutput.replaceChildren();pairButton.textContent='Сравнить при тех же оборотах'
 }
 for(const button of document.querySelectorAll('[data-mount]'))button.onclick=()=>{
  env.hung=!!Number(button.dataset.mount);change()
 }
 function placementUI(){
  el('#mountName').textContent=env.hung?'На подвесе':'На столе'
  for(const button of document.querySelectorAll('[data-mount]'))button.setAttribute('aria-pressed',String(env.hung===!!Number(button.dataset.mount)))
  const m=globalThis.z20Placement(env),Y=m.hung?112+m.space*.45:112+env.gap*.45
  const x=v=>170+v*.54
  const beam=(a,b,y)=>'<rect x="'+x(a)+'" width="'+(b-a)*.54+'" y="'+y+'" height="5" rx="1" fill="#ffb16e"/>'
  const plate=m.bars.map(([a,b])=>beam(a,b,Y)).join('')
  el('#mountScene').innerHTML=`<svg viewBox="0 0 340 164" role="img" aria-label="Схема корпуса сбоку. Оранжевым показаны опора и прижим">
   <rect x="70" y="46" width="200" height="66" rx="6" fill="#214361" stroke="#7195af"/>
   <g font-size="12" fill="#d9eeff" text-anchor="middle">
   <text x="170" y="76">${m.hung?'Опора · 250 × 200 мм':'Корпус · 370 мм'}</text>
   <text x="170" y="94" fill="#89efdd">${m.hung?'Зазор до опоры '+m.space:'Зазор снизу '+env.gap} мм</text>
   ${m.hung?`<path d="M15 8H325M15 155H325" stroke="#93b9ce" stroke-width="4"/>
   <text x="170" y="29">До столешницы · ${m.top} мм</text>
   ${beam(m.offset-m.bar/2,m.offset+m.bar/2,41)+plate}
   <text x="170" y="149">До пола · ${m.gap} мм</text>`:`<path d="M15 ${Y}H325" stroke="#93b9ce" stroke-width="5"/><text x="170" y="29">Свободный выдув вверх</text>`}
   </g></svg>`
 }
 pairButton.onclick=()=>{
  if(pairWorker){cancelPair();return}
  if(!lab.field||lab.pending)return
  if(el('#run').textContent==='Пауза')el('#run').click()
  pairKey=key()
  const ref=lab.field
  const w=pairWorker=new Worker('./flow.js?v=0.10.0')
  pairButton.textContent='Остановить сравнение'
  pairOutput.textContent='Считаем второй вариант…'
  w.onerror=()=>{cancelPair();pairOutput.textContent='Ошибка расчёта'}
  w.onmessage=({data})=>{
   if(w!==pairWorker||pairKey!==key())return
   cancelPair()
   const [a,b]=env.hung?[data,ref]:[ref,data]
   const n=x=>x.toFixed(1),diff=x=>(x>=.05?'+':'')+n(x)
   const row=(name,x,y)=>`<tr><th>${name}</th><td>${n(x)}</td><td>${n(y)}</td><td>${diff(y-x)}</td></tr>`
   pairOutput.innerHTML=`<table><thead><tr><th></th><th>Стол</th><th>Подвес</th><th>Δ</th></tr></thead><tbody>
    ${row('CPU °C',a.chips[0],b.chips[0])+row('GPU °C',a.chips[1],b.chips[1])+row('Вдув м³/ч',a.inlet,b.inlet)+row('Снизу',a.bottom,b.bottom)+row('Пыль',a.dust,b.dust)}</tbody></table>
    <p>Δ — изменение на подвесе. Пыль — индекс притока при одинаковой запылённости воздуха. Схема условная, размеры прорезей и прижима оценочные.</p>`
  }
  w.postMessage({removed:lab.removed,rpm:lab.rpm,sign:lab.sign,open:lab.open,sideMesh:lab.sideMesh,obstacles:lab.obstacles,mesh:climate.mesh,load:climate.load,env:{...env,hung:!env.hung},quick:true})
 }
 function change(){sync();calculate()}
 for(const [key,name,min,max,step,unit,group] of [
  ['pollution','Пыль в комнате',0,3,.1,'×','duty'],['hours','Время работы',1,24,1,' ч/сут','duty'],
  ['wall','До задней стены',10,500,10,' мм','clearances'],['gap','На столе · зазор снизу',5,80,5,' мм','mountDims'],
  ['space','Дно → опора',0,40,1,' мм','mountDims'],
  ['top','Крыша → столешница',20,500,5,' мм','mountDims'],
  ['floor','Дно → пол',50,700,10,' мм','mountDims'],
  ['shift','Смещение крепления',-60,60,5,' мм','mountDims'],
  ['slot','Ширина прорези',10,35,1,' мм','mountDims'],
  ['bar','Ширина прижима сверху',0,110,5,' мм','mountDims'],
  ['rad','Сопротивление СЖО',.5,2,.1,'×','clearances']]){
  const wrap=document.createElement('div')
  wrap.innerHTML='<label for="env-'+key+'">'+name+'<output></output></label><input id="env-'+key+'" type="range">'
  const input=wrap.querySelector('input')
  Object.assign(input,{min,max,step});input.oninput=()=>{env[key]=+input.value;change()}
  inputs.push(()=>{input.value=env[key];wrap.querySelector('output').value=env[key]+unit})
  el('#'+group).append(wrap)
 }
 function sync(){
  placementUI()
  inputs.forEach(fn=>fn())
  el('#days').value=env.days
  el('#elapsedDays').textContent=env.days?env.days+' дн. после чистки':'После чистки'
  el('#correction').textContent='Поправка CPU / GPU · '+env.offset.map(x=>x.toFixed(1)+' °C').join(' / ')
 }
 function restore(saved){Object.assign(env,defaults,saved||{});sync()}
 restore()
 el('#days').oninput=e=>{env.days=+e.target.value;change()}
 el('#clean').onclick=()=>{env.days=0;change()}
 for(const button of document.querySelectorAll('#months button'))button.onclick=()=>{env.days=+button.dataset.day;change()}
 function key(){return JSON.stringify([lab.removed,lab.rpm,lab.sign,lab.sideMesh,lab.open,climate,lab.obstacles])}
 function stop(){
  worker?.terminate();worker=null;el('#rigMeter').value=0;el('#goal').disabled=false;el('#searchRig').textContent='Подобрать'
 }
 function update(f){
  if(pairKey&&pairKey!==key()){cancelPair();pairKey=''}
  pairButton.disabled=!f||lab.pending
  if(activeKey&&activeKey!==key()){
   stop();results=[];activeKey='';el('#picks').replaceChildren();el('#progressRig').textContent='Настройки изменились. Запустите подбор заново.'
  }
  el('#adjust').disabled=!f||lab.pending
  el('#partsHeat').innerHTML=['SSD','VRM','RAM','БП'].map((name,i)=>'<span>'+name+'<b>'+(f?f.parts[i].toFixed(1)+'°':'…')+'</b></span>').join('')
  el('#deposits').replaceChildren()
  el('#returnHeat').textContent=f?'Подогрев притока из-за возврата воздуха · +'+f.recycled.toFixed(1)+' °C':''
  if(!f)return
  const amounts=[f.aging.inside,...f.aging.filters]
  const labels=['Внутри','Сзади','Спереди','Дно','Крыша','','Mesh изнутри']
  amounts.forEach((v,i)=>{
   if(i===5||i===6&&!lab.sideMesh||i&&!climate.mesh[[2,3,0,1,-1,4][i-1]])return
   const percent=Math.round(v*100)+'%'
   el('#deposits').insertAdjacentHTML('beforeend','<div>'+labels[i]+'<i style="--dust:'+percent+'"></i>'+percent+'</div>')
  })
 }
 function show(){
  const panel=el('#picks');panel.replaceChildren()
  if(results.length<2)return
  const weights=[[.48,.24,.28],[.9,.05,.05],[.2,.75,.05],[.2,.05,.75]][el('#goal').selectedIndex]
  const heat=r=>Math.max(...r.chips)*.6+(r.chips[0]+r.chips[1])*.2
  const scale=fn=>{
   const values=results.map(fn),min=Math.min(...values)
   return r=>(fn(r)-min)/Math.max(1,Math.max(...values)-min)
  }
  const axes=[scale(heat),scale(r=>r.sound),scale(r=>r.dust)]
  const rank=r=>axes.reduce((s,fn,i)=>s+fn(r)*weights[i],0)+Math.max(0,...r.chips.map(t=>t-90))*.25
  const sorted=results.slice(1).sort((a,b)=>rank(a)-rank(b)),base=results[0]
  const fmt=n=>n.toFixed(1)
  panel.innerHTML=`<div class="sky"><strong>Шум и нагрев</strong><span> ↑ горячее</span>
   <svg viewBox="0 0 310 144" role="img" aria-label="Левее тише, ниже холоднее. Размер точки показывает приток пыли"></svg>
   <div>○ Сейчас　<span>● Выбор</span>　Крупнее — пыльнее</div></div>
   <div class="rigTabs"></div><div class="rigDetail"></div>`
  const tabs=el('.rigTabs')
  function select(r){
   for(const [i,b] of [...tabs.children].entries())b.setAttribute('aria-pressed',String(sorted[i]===r))
   const point=o=>`<circle cx="${26+axes[1](o)*256}" cy="${104-axes[0](o)*86}" r="${4+axes[2](o)*6}" fill="${o===base?'none':o===r?'#5af5de':'#71a9ff88'}" stroke="${o===base?'white':o===r?'#5af5de':'#89bfff'}" stroke-width="2"/>`
   const sound=results.map(o=>o.sound)
   el('#picks svg').innerHTML=`<path d="M12 18H298M12 61H298M12 104H298" stroke="#ffffff30"/>${sorted.filter(o=>o!==r).map(point).join('')+point(r)+point(base)}
    <g fill="#cadbe9" font-size="12"><text x="12" y="136">${fmt(Math.min(...sound))} дБА</text><text x="298" y="136" text-anchor="end">${fmt(Math.max(...sound))} дБА →</text></g>`
   const metric=(label,v,b,u)=>{
    const d=+(v-b).toFixed(1)
    return `<div>${label}<b>${fmt(v)}${u}</b><span style="color:${d>0?'#b94719':'#046b64'}">${d>0?'+':''}${fmt(d)}</span></div>`
   }
   const line=(i,color)=>`<polyline points="${r.control[i].points.map((v,k)=>(20+k*90)+','+(88-v*.8)).join(' ')}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`
   const speedLabel=i=>i in lab.removed?'снят':r.rpm[i]+' об/мин'
   el('.rigDetail').innerHTML=`
    <div class="rigMetrics">${metric('CPU',r.chips[0],base.chips[0],'°')+metric('GPU',r.chips[1],base.chips[1],'°')+metric('дБА',r.sound,base.sound,'')+metric('Пыль',r.dust,base.dust,'')}</div>
    <p>Разница с текущим режимом · пыль по индексу притока</p>
    ${rank(base)<=rank(r)?'<p>По выбранной цели текущий режим не хуже.</p>':''}
    ${Math.max(...r.chips)>90?'<b>Прогноз выше 90 °C</b>':''}
    <strong style="color:#b94c1c">СЖО · CPU → ${speedLabel(1)} / ${speedLabel(6)}</strong>　<strong style="color:#087373">GPU → ${r.rpm[3]}</strong>
    <svg viewBox="0 0 310 114" aria-label="Мощность вентиляторов по температуре" role="img">
    <path d="M20 8H290M20 48H290M20 88H290" stroke="#d7e3ed"/>${line(1,'#ed662c')+line(3,'#049790')}
    <g font-size="12" fill="#46617a"><text x="0" y="43">%</text>${[30,50,70,90].map((t,i)=>`<text x="${20+90*i}" y="108" text-anchor="middle">${t}°</text>`).join('')}</g></svg>
    <p>Дно на вдув · ${speedLabel(0)} / ${speedLabel(5)}<br>Сзади ${2 in lab.removed?"":r.sign[2]>0?"на вдув":"на выдув"} · ${speedLabel(2)}<br>Фильтры · ${r.mesh[0]} мкм снизу и спереди${r.mesh[2]?', а также сзади':'. Сзади без сетки'}${lab.sideMesh?'<br>Изнутри Mesh · '+r.mesh[4]+' мкм':''}</p>
    <button id="acceptRig">Применить профиль</button>`
   el('#acceptRig').onclick=()=>{
    if(key()!==activeKey)return
    activeKey='';results=[];panel.replaceChildren()
    lab.rpm=r.rpm.slice();lab.sign=r.sign.slice();climate.mesh=r.mesh.slice()
    apply(r.control);calculate()
    el('#progressRig').textContent='Применено · СЖО от CPU, вентиляторы видеокарты от GPU'
   }
  }
  sorted.slice(0,3).forEach((r,i)=>{
   const b=document.createElement('button');b.textContent=['№ 1','№ 2','№ 3'][i]
   b.onclick=()=>select(r);tabs.append(b)
  })
  select(sorted[0])
 }
 el('#goal').onchange=show
 el('#searchRig').onclick=()=>{
  if(worker){stop();results=[];show();el('#progressRig').textContent='Подбор остановлен';return}
  if(!lab.field||lab.pending){el('#progressRig').textContent='Дождитесь расчёта потока';return}
  if(el('#run').textContent==='Пауза')el('#run').click()
  activeKey=key();results=[];show()
  const queue=candidates(lab,climate)
  el('#searchRig').textContent='Стоп'
  el('#goal').disabled=true
  worker=new Worker('./flow.js?v=0.10.0')
  let iteration=0
  function next(){
   el('#progressRig').textContent='Проверено '+results.length+' / '+queue.length
   el('#rigMeter').value=results.length/queue.length
   if(results.length===queue.length){stop();el('#rigMeter').value=1;show();return}
   const {rpm,sign,mesh}=queue[results.length]
   worker.postMessage({removed:lab.removed,rpm,sign,mesh,quick:true,load:climate.load,env,sideMesh:lab.sideMesh,open:lab.open,obstacles:lab.obstacles})
  }
  worker.onmessage=({data})=>{
   const option=queue[results.length]
   // Recalculate the operating point with feedback before scoring.
   if(!option.current&&iteration<4){
    let changed=false
    option.control.forEach((c,i)=>{
     if(!c?.sensor||i in lab.removed)return
     const rpm=fanTarget(i,c,data.chips[c.sensor-1])
     if(Math.abs(rpm-option.rpm[i])>50){
      option.rpm[i]=Math.round((rpm*.65+option.rpm[i]*.35)/50)*50;changed=true
     }
    })
    if(changed){iteration++;next();return}
   }
   iteration=0
   results.push({...option,chips:data.chips,dust:data.dust,sound:noiseLevel(option.rpm)})
   next()
  }
  worker.onerror=()=>{stop();results=[];el('#progressRig').textContent='Ошибка подбора'}
  next()
 }
 const status=el('#importStatus')
 el('#hwFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  el('#mapping').hidden=true
  try{
   const bytes=await file.arrayBuffer()
   let text=new TextDecoder().decode(bytes)
   if(text.includes('�'))text=new TextDecoder('windows-1251').decode(bytes)
   const lines=text.trim().split(/\r?\n/)
   const split=(line,sep)=>{let cells=[''],q=false;for(const c of line){if(c==='"')q=!q;else if(c===sep&&!q)cells.push('');else cells[cells.length-1]+=c}return cells}
   const head=[',',';','\t'].map(sep=>({sep,cols:split(lines[0],sep)})).sort((a,b)=>b.cols.length-a.cols.length)[0]
   rows=lines.slice(1).map(l=>split(l,head.sep)).filter(r=>r.length===head.cols.length).slice(-61)
   if(!rows.length||head.cols.length<2)throw Error()
   for(const [id,re] of [['#cpuCol',/CPU Package|CPU.*Tctl|ЦП.*пакет/i],['#gpuCol',/GPU Temperature|Температура ГП/i]]){
    const sel=el(id);sel.replaceChildren(new Option('Выберите столбец',''))
    head.cols.forEach((label,i)=>{const opt=new Option(label,i);sel.add(opt);if(re.test(label)&&/°C|\[C\]/i.test(label)&&!sel.value)sel.value=String(i)})
   }
   status.textContent='Проверьте выбранные датчики';el('#mapping').hidden=false
  }catch{status.textContent='Не удалось прочитать CSV. Нужна строка заголовков и данные.'}
 }
 el('#adjust').onclick=()=>{
  const cols=[el('#cpuCol').value,el('#gpuCol').value]
  if(cols.includes('')||cols[0]===cols[1]){status.textContent='Выберите два разных датчика в °C';return}
  const pairs=rows.map(r=>cols.map(i=>Number(r[i].trim().replace(',','.')))).filter(p=>p.every(t=>t>0&&t<150)).slice(-60)
  if(!pairs.length||!lab.field){status.textContent='Нет подходящих показаний';return}
  env.offset=cols.map((_,i)=>pairs.reduce((s,p)=>s+p[i],0)/pairs.length-lab.field.chips[i]+env.offset[i])
  status.textContent='Поправка по '+pairs.length+' строкам. Для этой рабочей точки.'
  change()
 }
 el('#removeOffset').onclick=()=>{env.offset=[0,0];status.textContent='';change()}
 return {update,restore}
}

function engineeringPanel(lab,climate,calculate){
 const el=s=>document.querySelector(s)
 const text=el('#findings'),compare=el('#comparePhysics'),output=el('#comparisonPhysics')
 let signature='',worker
 const fixed=x=>x.toFixed(1),signed=x=>(x>0?'+':'')+fixed(x)
 function stop(){worker?.terminate();worker=null;compare.textContent='Сравнить варианты охлаждения'}
 for(const b of document.querySelectorAll('[data-grid]'))b.onclick=()=>{
  climate.env.fine=!!Number(b.dataset.grid);calculate()
 }
 function update(f){
  const key=JSON.stringify([lab.removed,climate,lab.rpm,lab.sign,lab.sideMesh,lab.open])
  if(key!==signature){stop();output.replaceChildren();signature=key}
  for(const b of document.querySelectorAll('[data-grid]'))b.setAttribute('aria-pressed',String(!!Number(b.dataset.grid)===!!climate.env.fine))
  el('#saveReport').disabled=compare.disabled=!f||lab.pending
  el('#gridTime').textContent=f?f.grid.join('×')+' · '+f.ms+' мс':'Расчёт…'
  text.replaceChildren();el('#surfaceTemps').replaceChildren()
  el('#reportNumbers').replaceChildren()
  el('#reportMeta').textContent=f?(climate.env.hung?'Подвес':'Стол')+' · После прогрева · '+climate.load[0]+' °C в комнате · '+climate.load[1]+' / '+climate.load[2]+' Вт CPU / GPU':'Рассчитываем поток и температуры…'
  if(f)el('#reportNumbers').innerHTML=['CPU','GPU','Приток','Индекс пыли'].map((name,i)=>'<div>'+name+'<b>'+fixed([...f.chips,f.inlet,f.dust][i])+[' °C',' °C',' м³/ч',''][i]+'</b></div>').join('')
  if(!f)return
  const {wall,desk}=f.outside
  el('#surfaceTemps').innerHTML='<span>Стена <b>'+fixed(wall)+'°</b></span><span>Стол <b>'+fixed(desk)+'°</b></span>'
  const notes=[]
  const score=Math.max(...f.chips)
  notes.push(['Горячее всего '+(f.chips[0]>f.chips[1]?'CPU':'GPU')+' · '+fixed(score)+' °C после прогрева.',score>85])
  if(f.recycled>.5)notes.push(['Возврат тепла добавляет '+fixed(f.recycled)+' °C к притоку. Проверьте зазор сзади и под корпусом.',true])
  if(f.aging.inside>.1||Math.max(...f.aging.filters)>.2)notes.push(['Загрязнение внутри '+Math.round(100*f.aging.inside)+' %. Сравните с чистым корпусом.',true])
  let best=-1,peak=-Infinity
  for(let i=0;i<f.temperature.length;i++)if(!f.solid[i]&&f.temperature[i]>peak){best=i;peak=f.temperature[i]}
  const [x,y]=f.grid
  const zone=(best%x<x/3?'сзади':best%x<2*x/3?'в центре':'спереди')+', '+(Math.floor(best/x)%y<y/3?'внизу':Math.floor(best/x)%y<2*y/3?'посередине':'сверху')
  notes.push(['Пик воздуха '+fixed(peak)+' °C · '+zone+'. Медленный поток занимает '+Math.round(100*f.slow)+' % объёма.',f.slow>.3])
  if(f.psu<-.1)notes.push(['Обратная тяга через БП. Проверьте его обороты и переднюю сетку.',true])
  if(f.residual>=.002||Math.abs(f.inlet-f.outlet)>.01*Math.max(f.inlet,1))notes.push(['Расчёт не достиг целевой сходимости. Значения менее надёжны.',true])
  for(const [msg,warn] of notes){const p=document.createElement('p');p.textContent=msg;p.classList.toggle('warn',warn);text.append(p)}
 }
 compare.onclick=()=>{
  if(worker){stop();output.textContent='Сравнение остановлено';return}
  if(!lab.field)return
  if(el('#run').textContent==='Пауза')el('#run').click()
  const ref=lab.field,env=climate.env
  const base={removed:lab.removed,load:climate.load,env,mesh:climate.mesh,rpm:lab.rpm,sign:lab.sign,sideMesh:lab.sideMesh,open:lab.open,obstacles:lab.obstacles}
  const jobs=[[env.hung?'На столе':'На подвесе',{env:{...env,hung:!env.hung},quick:true}],['Сетка '+(env.fine?'8':'6')+' мм',{env:{...env,fine:!env.fine}}]]
  if(env.days)jobs.push(['Чистка',{env:{...env,days:0},quick:true}])
  if(!env.hung&&(env.wall<300||env.gap<35))jobs.push(['Зазоры ≥ 300 / 35 мм',{env:{...env,wall:Math.max(env.wall,300),gap:Math.max(env.gap,35)},quick:true}])
  if(lab.sideMesh&&climate.mesh[4])jobs.push(['Без фильтра изнутри Mesh',{mesh:climate.mesh.slice(0,4),quick:true}])
  if(climate.mesh[0])jobs.push(['Без нижней сетки',{mesh:[0,...climate.mesh.slice(1)],quick:true}])
  if([0,5].some(i=>!(i in lab.removed)&&lab.rpm[i]<1800))jobs.push(['Дно +300 об/мин (до 1800)',{rpm:lab.rpm.map((r,i)=>[0,5].includes(i)&&!(i in lab.removed)?Math.min(1800,r+300):r),quick:true}])
  const values=[]
  compare.textContent='Остановить';worker=new Worker('./flow.js?v=0.10.0')
  function next(){
   output.textContent='Проверено '+values.length+' / '+jobs.length
   if(values.length<jobs.length){worker.postMessage({...base,...jobs[values.length][1]});return}
   stop();output.textContent='Изменения относительно текущего режима'
   values.forEach((v,i)=>{
    const row=document.createElement('p')
    row.textContent=jobs[i][0]+(i===0?' · '+v.ms+' мс':'')+'\nCPU '+signed(v.chips[0]-ref.chips[0])+'° · GPU '+signed(v.chips[1]-ref.chips[1])+'° · приток '+signed(v.inlet-ref.inlet)+' м³/ч · пыль '+signed(v.dust-ref.dust)
    output.append(row)
   })
   const best=values.map((v,i)=>[Math.max(...ref.chips)-Math.max(...v.chips),i]).slice(1).sort((a,b)=>b[0]-a[0])[0]
   if(best&&best[0]>.1)output.append('Для снижения максимальной температуры: '+jobs[best[1]][0]+' (−'+fixed(best[0])+' °C).')
  }
  worker.onmessage=({data})=>{values.push(data);next()}
  worker.onerror=()=>{stop();output.textContent='Не удалось завершить сравнение'}
  next()
 }
 el('#saveReport').onclick=()=>{
  const f=lab.field;if(!f)return
  const lines=['BuildLab · JONSBO Z20',new Date().toLocaleString('ru-RU'),el('#gridTime').textContent,
   'Комната / CPU / GPU: '+climate.load.join(' / ')+' (°C, Вт, Вт)',
   'Сзади: '+climate.env.wall+' мм',climate.env.hung?'Подвес, мм. До пола / до столешницы / до опоры / сдвиг / прорезь / прижим: '+[climate.env.floor,climate.env.top,climate.env.space,climate.env.shift,climate.env.slot,climate.env.bar].join(' / '):'На столе, снизу: '+climate.env.gap+' мм',
   'Боковая панель: '+(lab.sideMesh?'Mesh':lab.open?'снята':'стекло'), 'Дно (задний, передний), крыша (задний, передний), сзади: '+[0,5,1,6,2].map(i=>i in lab.removed?'снят':lab.sign[i]*([1,6].includes(i)?-1:1)>0?'вдув':'выдув').join(', '),
   'Дней после чистки: '+climate.env.days,'Фильтры (дно, крыша, задняя, передняя), мкм: '+climate.mesh.slice(0,4).join(', '),...(lab.sideMesh?['Фильтр изнутри Mesh: '+(climate.mesh[4]?climate.mesh[4]+' мкм':'снят')]:[]),
   'Обороты (дно сзади, крыша сзади, задний, GPU сзади, БП, дно спереди, крыша спереди, GPU центр, GPU спереди): '+lab.rpm.join(', '),
   'CPU / GPU: '+f.chips.map(fixed).join(' / ')+' °C','SSD / VRM / RAM / БП: '+f.parts.map(fixed).join(' / ')+' °C',
   'Приток / вытяжка: '+fixed(f.inlet)+' / '+fixed(f.outlet)+' м³/ч','Индекс пыли: '+fixed(f.dust),
   'Стена / стол: '+fixed(f.outside.wall)+' / '+fixed(f.outside.desk)+' °C',text.innerText,output.innerText,'Оценочная модель. Для проверки нужны измерения.']
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\n')],{type:'text/plain;charset=utf-8'}))
  a.download='BuildLab-report.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 return update
}
