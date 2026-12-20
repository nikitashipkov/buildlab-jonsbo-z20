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
 const data=()=>({env:climate.env,forecast:target,rpm:lab.rpm,sign:lab.sign,curves,mesh:climate.mesh,load:climate.load,open:lab.open})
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
  climate.mesh=p.mesh;climate.load=p.load;maintenance.restore(p.env)
  refresh();redrawFans()
  if(lab.open!==p.open)el('#glass').click();else calculate()
 }
 function draw(){
  const i=current(),v=live||target
  el('#clock').textContent=Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
  el('#actual').textContent=lab.rpm[i]+' об/мин'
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
 const maintenance=createMaintenance({lab,climate,calculate,apply(){
  for(const i of [0,1,2,5,6])curves[i].sensor=0
  refresh();redrawFans()
 }})
 redrawFans()
 return {
  update(values){
   maintenance.update(lab.field)
   target=values.length?[values[0],values[1],climate.load[0]+.085*climate.load[1]+Math.max(0,values[0]-climate.load[0]-.30*climate.load[1])*.35]:null
   draw()
   if(!live&&target&&!lab.pending)auto()
  },
  reset(){maintenance.restore();curves=defaults();lab.paused=false;reset();redrawFans()},
  place(){
   if(!lab.wind)return
   ;[[-46,34,10],[-18,-55,74],[-80,128,60]].forEach((pos,i)=>{
    const [x,y]=project(pos),badge=el('#badge'+i)
    badge.style.left=Math.max(12,Math.min(88,x))+'%';badge.style.top=Math.max(6,Math.min(94,y))+'%'
   })
  }
 }
}

function noiseLevel(rpm){
 const power=rpm.reduce((sum,r,k)=>sum+10**(([3,7,8].includes(k)?32:29)/10)*(r/([3,7,8].includes(k)?2400:1800))**5,0)
 return power?Math.max(0,10*Math.log10(power)):0
}
function createMaintenance({lab,climate,calculate,apply}){
 const el=s=>document.querySelector(s)
 const env=climate.env
 const defaults={days:0,hours:8,pollution:1,wall:200,gap:20,rad:1,offset:[0,0]}
 const inputs=[]
 let worker,results=[],rows=[],activeKey=''
 function change(){sync();calculate()}
 for(const [key,name,min,max,step,unit,group] of [
  ['pollution','Пыль в комнате',0,3,.1,'×','duty'],['hours','Время работы',1,24,1,' ч/сут','duty'],
  ['wall','До задней стены',10,500,10,' мм','clearances'],['gap','Зазор под дном',5,80,5,' мм','clearances'],
  ['rad','Сопротивление СЖО',.5,2,.1,'×','clearances']]){
  const wrap=document.createElement('div')
  wrap.innerHTML='<label for="env-'+key+'">'+name+'<output></output></label><input id="env-'+key+'" type="range">'
  const input=wrap.querySelector('input')
  Object.assign(input,{min,max,step});input.oninput=()=>{env[key]=+input.value;change()}
  inputs.push(()=>{input.value=env[key];wrap.querySelector('output').value=env[key]+unit})
  el('#'+group).append(wrap)
 }
 function sync(){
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
 function key(){return JSON.stringify([lab.rpm,lab.sign,lab.open,climate])}
 function stop(){
  worker?.terminate();worker=null;el('#searchRig').textContent='Подобрать'
 }
 function update(f){
  if(activeKey&&activeKey!==key()){
   stop();results=[];activeKey='';el('#picks').replaceChildren();el('#progressRig').textContent='Настройки изменились. Запустите подбор заново.'
  }
  el('#adjust').disabled=!f||lab.pending
  el('#partsHeat').innerHTML=['SSD','VRM','RAM','БП'].map((name,i)=>'<span>'+name+'<b>'+(f?f.parts[i].toFixed(1)+'°':'…')+'</b></span>').join('')
  el('#deposits').replaceChildren()
  el('#returnHeat').textContent=f?'Подогрев притока из-за возврата воздуха · +'+f.recycled.toFixed(1)+' °C':''
  if(!f)return
  const amounts=[f.aging.inside,...f.aging.filters]
  const labels=['Внутри','Сзади','Спереди','Дно','Крыша']
  amounts.forEach((v,i)=>{
   if(i&&!climate.mesh[[2,3,0,1][i-1]])return
   const percent=Math.round(v*100)+'%'
   el('#deposits').insertAdjacentHTML('beforeend','<div>'+labels[i]+'<i style="--dust:'+percent+'"></i>'+percent+'</div>')
  })
 }
 function show(){
  const panel=el('#picks');panel.replaceChildren()
  const weights=[[.48,.24,.28],[1,0,0],[.15,.85,0],[.15,0,.85]][el('#goal').selectedIndex]
  const rank=r=>weights[0]*((r.chips[0]+r.chips[1])/2-40)/55+weights[1]*r.sound/40+weights[2]*r.dust/50+Math.max(0,...r.chips.map(t=>t-90))*.12
  for(const r of results.slice().sort((a,b)=>rank(a)-rank(b)).slice(0,3)){
   const button=document.createElement('button')
   button.innerHTML='<b>'+r.title+'</b>CPU '+r.chips[0].toFixed(1)+'° · GPU '+r.chips[1].toFixed(1)+'° · '+r.sound.toFixed(1)+' дБА · пыль '+r.dust.toFixed(1)
   if(r.current)button.disabled=true
   else button.onclick=()=>{stop();lab.rpm=r.rpm.slice();lab.sign=r.sign.slice();climate.mesh=r.mesh.slice();apply();calculate()}
   panel.append(button)
  }
 }
 el('#goal').onchange=show
 el('#searchRig').onclick=()=>{
  if(worker){stop();el('#progressRig').textContent='Подбор остановлен';return}
  if(!lab.field||lab.pending){el('#progressRig').textContent='Дождитесь расчёта потока';return}
  if(el('#run').textContent==='Пауза')el('#run').click()
  activeKey=key();results=[];show()
  const base={rpm:lab.rpm.slice(),sign:lab.sign.slice(),mesh:climate.mesh.slice(),title:'Текущая конфигурация',current:true}
  const queue=[base]
  for(const speed of [700,1150,1650])for(const rear of [-1,1])for(const size of [100,350]){
   const rpm=base.rpm.slice(),sign=base.sign.slice(),mesh=base.mesh.slice()
   for(const i of [0,1,2,5,6]){rpm[i]=speed;sign[i]=i===2?rear:1}
   mesh[0]=size;mesh[2]=rear===1?size:0
   queue.push({rpm,sign,mesh,title:speed+' об/мин · сзади '+(rear===1?'вдув':'выдув')+' · '+size+' мкм'})
  }
  el('#searchRig').textContent='Стоп'
  worker=new Worker('./flow.js')
  function next(){
   el('#progressRig').textContent='Проверено '+results.length+' / '+queue.length+' · Дно на вдув, крыша на выдув. Сетка на вдуве снизу и сзади. Нажмите вариант для ручного режима корпусных вентиляторов.'
   if(results.length===queue.length){stop();show();return}
   worker.postMessage({...queue[results.length],quick:true,load:climate.load,env,open:lab.open,obstacles:lab.obstacles})
  }
  worker.onmessage=({data})=>{
   const option=queue[results.length]
   results.push({...option,chips:data.chips,dust:data.dust,sound:noiseLevel(option.rpm)})
   next()
  }
  worker.onerror=()=>{stop();el('#progressRig').textContent='Ошибка подбора'}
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
