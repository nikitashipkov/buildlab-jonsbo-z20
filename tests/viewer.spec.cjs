const { expect, test } = require('@playwright/test');
const { once } = require('node:events');
const { readFile, readdir } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join } = require('node:path');

const site = join(__dirname, '../dist');
const basePath = '/buildlab-jonsbo-z20/';
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

let server;
let address;

test.beforeAll(async () => {
  const files = await readdir(site, { withFileTypes: true });
  const assets = new Map();
  for (const file of files) {
    const type = contentTypes[extname(file.name)];
    if (file.isFile() && type) {
      assets.set(`${basePath}${file.name}`, { type, body: await readFile(join(site, file.name)) });
    }
  }

  server = createServer((request, response) => {
    const asset = assets.get(request.url.split('?')[0] === basePath ? `${basePath}index.html` : request.url.split('?')[0]);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': asset.type }).end(asset.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  address = `http://127.0.0.1:${server.address().port}${basePath}`;
});

test.afterAll(async () => {
  if (server?.listening) {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
});

test('opens the 3D viewer and starts disassembly', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(address);
  await expect(page).toHaveTitle('BuildLab — JONSBO Z20');
  await expect(page.locator('#scene canvas[data-engine]')).toBeVisible();
  await expect(page.locator('#parts')).toContainText('Jonsbo Z20 White');

  await page.getByRole('button', { name: 'Разобрать', exact: true }).press('Enter');
  await expect(page.getByRole('slider', { name: 'Этап сборки' })).toBeVisible();
  await expect(page.locator('#buildStage')).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test('calculates intake and exhaust in the airflow view', async ({ page }) => {
  await page.goto(address);
  await expect(page.locator('#scene canvas[data-engine]')).toBeVisible();

  const [worker] = await Promise.all([
    page.waitForEvent('worker'),
    page.locator('#air').press('Enter'),
  ]);
  expect(worker.url().split('?')[0]).toBe(`${address}flow.js`);
  await expect(page.locator('#inlet')).toHaveText(/\d+\.\d м³\/ч/);
  await expect(page.locator('#outlet')).toHaveText(/\d+\.\d м³\/ч/);
  await expect(page.locator('#exterior')).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-pane=overview]').press('Enter');
  await expect(page.locator('#outletList')).toContainText('Сверху');
  await page.locator('#exterior').press('Enter');
  await expect(page.locator('#outletList')).toBeHidden();
  await page.locator('#layer').selectOption('smoke');
  await page.locator('[data-source="2"]').press('Enter');
  await expect(page.locator('#probe')).toHaveText('Внешняя точка');
});

test('PSU drives airflow independently and responds to the front mesh', () => {
  const solve = require('../dist/flow.js');
  const run = (rpm, mesh = 0) => solve({
    rpm: [0, 0, 0, 0, rpm], sign: [1, 1, -1, 1, -1], mesh: [0, 0, 0, mesh],
  });
  expect(run(0).psu).toBe(0);
  const low = run(900);
  const high = run(1800);
  expect(low.psu).toBeGreaterThan(0);
  expect(high.psu).toBeGreaterThan(low.psu);
  expect(high.frontSupply).toBeGreaterThan(0);
  expect(run(1800, 100).frontSupply).toBeLessThan(high.frontSupply);
  expect(Math.abs(high.inlet - high.outlet)).toBeLessThan(0.02);
});

test('heat and pressure fields respond to load and preserve ambient offsets', () => {
  const solve = require('../dist/flow.js');
  const run = (room, gpu) => solve({
    rpm: [1000, 1200, 900, 1100, 900], sign: [1, 1, -1, 1, -1], load: [room, 95, gpu],
  });
  const base = run(23, 260);
  const hot = run(30, 260);
  const idle = run(23, 30);
  expect(Math.max(...base.pressure)).toBeGreaterThan(0);
  expect(Math.min(...base.pressure)).toBeLessThan(0);
  expect(Math.max(...hot.temperature) - Math.max(...base.temperature)).toBeCloseTo(7);
  expect(Math.max(...idle.temperature)).toBeLessThan(Math.max(...base.temperature));
  expect(base.residual).toBeLessThan(.003);
});

test('bench records warmup, switches loads and restores independent fan settings', async ({page}) => {
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(address);
  await page.locator('#air').press('Enter');
  await page.locator('[data-pane=fans]').press('Enter');
  await expect(page.locator('#rotor option')).toHaveCount(9);
  await page.locator('#scenario').selectOption('4');
  await expect(page.locator('#watts')).toContainText('160 Вт');
  await page.locator('#rotor').selectOption('5');
  await page.locator('#speed').press('Home');
  await expect(page.locator('#actual')).toHaveText('0 об/мин');
  await page.locator('#rotor').selectOption('0');
  await expect(page.locator('#actual')).toHaveText('1000 об/мин');
  await page.locator('#rigs summary').click();
  await page.locator('#rigName').fill('Стенд');
  await page.locator('#saveRig').click();
  await page.locator('#scenario').selectOption('0');
  await expect(page.locator('#inlet')).toHaveText(/м³/);
  await page.locator('#rate').selectOption('20');
  await page.locator('#run').click();
  await expect(page.locator('#clock')).not.toHaveText('0:00');
  await page.locator('#run').click();
  await expect(page.locator('#run')).toHaveText('Продолжить');
  await page.locator('#source').selectOption({index:3});
  await page.locator('#stopFan').check();
  await expect(page.locator('#actual')).toHaveText('0 об/мин');
  await page.reload();
  await page.locator('#air').press('Enter');
  await page.locator('[data-pane=fans]').press('Enter');
  await page.locator('#rigs summary').click();
  await page.locator('#saved').selectOption('Стенд');
  await page.locator('#applyRig').click();
  await expect(page.locator('#scenario')).toHaveValue('4');
  await page.locator('#rotor').selectOption('5');
  await expect(page.locator('#actual')).toHaveText('0 об/мин');
  expect(errors).toEqual([]);
});

test('front bottom fan can reverse independently', () => {
  const solve = require('../dist/flow.js');
  const run = direction => solve({rpm:[0,0,0,0,0,1200,0,0,0], sign:[1,1,-1,1,-1,direction,1,1,1]});
  const intake = run(1), exhaust = run(-1);
  expect(intake.inlet).toBeGreaterThan(0);
  expect(intake.bottom).toBeGreaterThan(exhaust.bottom);
});

test('dust accumulates with exposure, cleaning restores flow and quick estimates agree', () => {
  const solve = require('../dist/flow.js');
  const input = {
    rpm:[1000,1200,900,1100,900,1000,1200,1100,1100],
    sign:[1,1,-1,1,-1,1,1,1,1], mesh:[200,0,0,0],
  };
  const clean = solve(input);
  const old = solve({...input, env:{days:180}});
  const fast = solve({...input, env:{days:180},quick:true});
  expect(old.inlet).toBeLessThan(clean.inlet);
  expect(old.chips[1]).toBeGreaterThan(clean.chips[1]);
  expect(old.aging.filters[2]).toBeGreaterThan(0);
  expect(old.parts.every(Number.isFinite)).toBe(true);
  expect(fast.chips).toEqual(old.chips);
  const clear = solve({...input, quick:true,env:{days:180,pollution:0}});
  expect(clear.inlet).toBeCloseTo(clean.inlet);
  const tight = solve({...input,quick:true,env:{wall:10,gap:5}});
  expect(tight.recycled).toBeGreaterThan(clean.recycled);
});

test('foldable layouts keep controls and scene on separate panels', async ({page}) => {
  await page.setViewportSize({width:782,height:880});
  await page.goto(address);
  await expect(page.locator('body')).toHaveAttribute('data-layout','book');
  const scene = page.locator('section');
  const panel = page.locator('aside');
  expect((await scene.boundingBox()).width).toBeLessThanOrEqual(391);
  expect((await panel.boundingBox()).x).toBeGreaterThanOrEqual(391);
  await page.setViewportSize({width:880,height:782});
  await page.locator('#layoutMode').selectOption('table');
  await expect(page.locator('body')).toHaveAttribute('data-layout','table');
  expect((await panel.boundingBox()).y).toBeGreaterThanOrEqual(390);
  await page.setViewportSize({width:376,height:820});
  await expect(page.locator('body')).toHaveAttribute('data-layout','normal');
  expect(await page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(376);
});

test('refinement and external discharge respect the selected boundaries', () => {
  const solve = require('../dist/flow.js');
  const input = {
    rpm:[1000,1200,900,1100,900,1000,1200,1100,1100],
    sign:[1,1,-1,1,-1,1,1,1,1], load:[25,95,260],
  };
  const f = solve({...input, env:{fine:true,wall:45,gap:12}});
  expect(f.grid).toEqual([62,49,31]);
  expect(f.temperature.length).toBe(62*49*31);
  expect(f.outside.intakes.reduce((s,j)=>s+j.q,0)).toBeCloseTo(f.inlet,5);
  expect(f.outside.intakes.every(j=>!f.solid[j.a]&&f.faces[6*j.a+j.d]*(j.d%2?1:-1)<0&&j.path.every(([x,y])=>x>=-230&&y>=-159.5))).toBe(true);
  expect(f.outside.jets.length).toBeGreaterThan(0);
  expect(f.outside.discharge.reduce((sum,q)=>sum+q,0)).toBeCloseTo(f.outlet,5);
  expect(f.outside.jets.every(j=>Number.isFinite(j.speed)&&j.speed>0)).toBe(true);
  expect(f.outside.jets.some(j=>j.d===0&&j.path.at(-1)[1]>j.path[0][1])).toBe(true);
  expect(f.outside.wall).toBeGreaterThan(25);
  expect(f.outside.desk).toBeGreaterThanOrEqual(25);
  expect(Math.abs(f.inlet-f.outlet)).toBeLessThan(.02);
  expect(f.outside.jets.every(j=>j.path.every(([x,y])=>x>=-230&&y>=-159.5))).toBe(true);
  const off = solve({...input,rpm:Array(9).fill(0)});
  expect(off.outside.intakes).toHaveLength(0);
  expect(off.outside.jets).toHaveLength(0);
  expect(off.outside.wall).toBe(25);
});

test('report deep link loads measured results and exports them on mobile', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:376,height:820});
  await page.goto(address+'?v=0.10.0#report');
  await expect(page.locator('#reportSheet')).toBeVisible();
  await expect(page.locator('#reportNumbers b')).toHaveCount(4);
  await expect(page.locator('#findings')).toContainText('Пик воздуха');
  const [file] = await Promise.all([page.waitForEvent('download'),page.locator('#saveReport').press('Enter')]);
  expect(await readFile(await file.path(),'utf8')).toContain('CPU / GPU:');
  await page.locator('#closeReport').press('Enter');
  await expect(page.locator('#reportSheet')).toBeHidden();
  await page.locator('#openReport').press('Enter');
  await expect(page.locator('#reportSheet')).toBeVisible();
  expect(errors).toEqual([]);
});

test('listening is opt-in and solo Fan Stop silences the generated signal', async ({page}) => {
  test.setTimeout(150000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const Native=window.AudioContext;
    window.AudioContext=class extends Native {
      constructor(...args){
        super(...args);
        window.testAudio=this;
      }
      createDynamicsCompressor(){
        const limiter=super.createDynamicsCompressor();
        const analyzer=this.createAnalyser();
        limiter.connect(analyzer);
        window.signal=()=>{
          const data=new Float32Array(analyzer.fftSize);
          analyzer.getFloatTimeDomainData(data);
          return Math.sqrt(data.reduce((s,n)=>s+n*n,0)/data.length);
        };
        return limiter;
      }
    };
  });
  await page.setViewportSize({width:376,height:820});
  await page.goto(address);
  await page.locator('#air').press('Enter');
  expect(await page.evaluate(()=>!!window.testAudio)).toBe(false);
  await page.locator('#soundToggle').press('Enter');
  await expect(page.locator('#soundPanel')).toBeVisible();
  await page.locator('#soundSolo').selectOption('0');
  await expect.poll(()=>page.evaluate(()=>window.signal())).toBeGreaterThan(.0001);
  await page.locator('#soundClose').press('Enter');
  await page.locator('[data-pane=fans]').press('Enter');
  await page.locator('#speed').press('Home');
  await expect.poll(()=>page.evaluate(()=>window.signal())).toBeLessThan(.00001);
  await page.locator('#soundEdit').press('Enter');
  await page.locator('#soundPanel summary').click();
  await page.locator('#soundB').press('Enter');
  await expect.poll(()=>page.evaluate(()=>window.signal())).toBeGreaterThan(.0001);
  await page.locator('#soundA').press('Enter');
  await expect.poll(()=>page.evaluate(()=>window.signal())).toBeLessThan(.00001);
  await page.locator('#soundClose').press('Enter');
  await page.locator('#build').press('Enter');
  await expect.poll(()=>page.evaluate(()=>window.testAudio.state)).toBe('closed');
  expect(errors).toEqual([]);
});

test('tuner ranks profiles and applies independent CPU and GPU curves', async ({page})=>{
  test.setTimeout(240000);
  await page.setViewportSize({width:782,height:880});
  await page.goto(address);
  await page.locator('#air').press('Enter');
  await expect(page.locator('#inlet')).toHaveText(/м³/);
  await page.locator('#tuner summary').click();
  await page.locator('#searchRig').click();
  await expect(page.locator('#acceptRig')).toBeVisible({timeout:180000});
  await expect(page.locator('#picks circle')).toHaveCount(17);
  await page.locator('#goal').selectOption({index:2});
  await page.locator('#picks').evaluate(e=>e.scrollIntoView({block:'center'}));
  await page.screenshot({path:'test-results/tuner.png'});
  await page.setViewportSize({width:376,height:820});
  await page.locator('#acceptRig').scrollIntoViewIfNeeded();
  await expect.poll(()=>page.locator('#picks').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator('#acceptRig').click();
  await page.locator('[data-pane=fans]').press('Enter');
  for(const [i,name] of [[1,'От CPU'],[6,'От CPU'],[3,'От GPU'],[7,'От GPU'],[8,'От GPU']]){
    await page.locator('#rotor').selectOption(String(i));
    await expect(page.locator('#source')).toHaveValue(name);
  }
});

test('side mesh passes air through the perforations only',()=>{
  const solve=require('../dist/flow.js');
  const run=options=>solve({...options,rpm:[1000,1200,900,1100,900,1000,1200,1100,1100],sign:[1,1,-1,1,-1,1,1,1,1],mesh:[200,0,0,0]});
  const glass=run({}),mesh=run({sideMesh:true}),open=run({open:true});
  expect(glass.incomingFlow[5]).toBe(0);
  expect(mesh.incomingFlow[5]).toBeGreaterThan(0);
  expect(mesh.incomingFlow[5]).toBeLessThan(open.incomingFlow[5]);
  expect(mesh.outside.discharge[5]).toBeGreaterThan(0);
  expect(mesh.outside.intakes.filter(j=>j.d===5).every(j=>Math.abs(j.pos[0])<162+185/46&&Math.abs(j.pos[1])<123+147.5/37)).toBe(true);
});

test('side panel selection changes airflow and survives profile loading',async({page})=>{
  test.setTimeout(150000);
  await page.setViewportSize({width:782,height:880});
  await page.goto(address);
  await page.locator('#glass').selectOption('mesh');
  await page.waitForTimeout(1100);
  await page.screenshot({path:'test-results/mesh.png'});
  await page.locator('#air').press('Enter');
  await expect(page.locator('#outletList')).toContainText('Сбоку',{timeout:60000});
  await page.locator('#layer').selectOption('smoke');
  await page.locator('[data-source="5"]').press('Enter');
  await expect(page.locator('#probe')).toHaveText('Внешняя точка');
  await page.locator('[data-pane=fans]').press('Enter');
  await page.locator('#rigs summary').click();
  const inner=page.getByRole('slider',{name:'Mesh · изнутри'});
  await page.locator('#fans details summary').filter({hasText:'Пылевые фильтры'}).click();
  await expect(inner).toHaveValue('150');
  await inner.press('ArrowLeft');
  await expect(inner).toHaveValue('100');
  await expect(page.locator('#inlet')).toHaveText(/м³/);
  await expect(page.locator('#deposits')).toContainText('Mesh изнутри');
  await inner.evaluate(e=>e.scrollIntoView({block:'center'}));
  await page.screenshot({path:'test-results/inner.png'});
  await page.locator('#rigName').fill('Mesh');
  await page.locator('#saveRig').click();
  await page.locator('#glass').selectOption('open');
  await page.locator('#saved').selectOption('Mesh');
  await page.locator('#applyRig').click();
  await expect(page.locator('#glass')).toHaveValue('mesh');
  await expect(inner).toHaveValue('100');
  await page.locator('#glass').selectOption('glass');
  await expect(page.locator('#inlet')).toHaveText(/м³/);
  await expect(page.locator('#outletList')).not.toContainText('Сбоку');
});

test('side perforations and both solver grids agree on open area',()=>{
  const panel=require('../dist/side.js');
  const holes=[];
  panel.holes((x,y,r)=>holes.push([x,y,r]));
  expect(holes.length).toBe(8856);
  expect(holes[0]).toEqual([1.5,1.5,.75]);
  expect(holes[108]).toEqual([1.5,4.5,.75]);
  expect(holes.at(-1)).toEqual([322.5,244.5,.75]);
  expect(panel.porosity).toBeCloseTo(Math.PI/16,8);
  for(const [nx,ny] of [[46,37],[62,49]]){
    const dx=370/nx,dy=295/ny;
    let area=0;
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)
      area+=dx*dy*panel.conductance((i+.5)*dx-185,(j+.5)*dy-147.5,dx,dy);
    expect(area).toBeCloseTo(8856*Math.PI*.75**2,6);
  }
});

test('inner side filter traps dust only on the removable mesh panel',()=>{
 const solve=require('../dist/flow.js');
 const run=(size,options={})=>solve({quick:true,sideMesh:true,rpm:[1000,1200,900,1100,900],sign:[1,1,-1,1,-1],mesh:[200,0,0,0,size],...options});
 const bare=run(0),filtered=run(150),old=run(150,{env:{days:180}});
 expect(filtered.incomingFlow[5]).toBeLessThan(bare.incomingFlow[5]);
 expect(filtered.dust).toBeLessThan(bare.dust);
 expect(old.aging.filters[5]).toBeGreaterThan(0);
 for(const open of [false,true]){
  const opts={sideMesh:false,open,env:{days:180}};
  expect(run(150,opts).dust).toEqual(run(0,opts).dust);
 }
});

test('mount plate, local gaps and overhead tabletop affect the field',()=>{
 const solve=require('../dist/flow.js'),placement=require('../dist/mount.js');
 const m=placement({hung:true});
 expect(m.access(2,0,0,8,8)).toBe(1);
 expect(m.access(2,35,0,8,8)).toBe(0);
 expect(m.access(3,0,0,8,8)).toBe(0);
 const run=env=>solve({env:{hung:true,...env},sideMesh:true,mesh:[200,0,0,0,150],rpm:[1000,1200,900,1100,900],sign:[1,1,-1,1,-1]});
 const contact=run({top:45}),raised=run({space:20,top:45}),clear=run({space:20,top:250});
 expect(raised.bottom).toBeGreaterThan(contact.bottom);
 expect(clear.recycled).toBeLessThan(raised.recycled);
 for(const jet of [...contact.outside.intakes,...contact.outside.jets])
  expect(jet.path.every(([x,y])=>x>=-385&&y<=192.5&&y>=-347.5)).toBe(true);
});

test('mount comparison works from both placements', async({page})=>{
 test.setTimeout(180000);
 await page.setViewportSize({width:782,height:880});
 await page.goto(address);
 await page.locator('#glass').selectOption('mesh');
 await page.locator('#air').press('Enter');
 await page.locator('#mountLab summary').first().press('Enter');
 const compare=page.locator('#compareMount');
 await expect(compare).toBeEnabled({timeout:60000});
 await compare.press('Enter');
 const table=page.locator('#mountResult table');
 await expect(table).toBeVisible();
 const initial=await table.textContent();
 await page.locator('[data-mount="1"]').press('Enter');
 await expect(compare).toBeEnabled({timeout:60000});
 await compare.press('Enter');
 await expect(table).toHaveText(initial);
 await page.locator('#mountLab').evaluate(e=>e.scrollIntoView({block:'center'}));
 await page.screenshot({path:'test-results/mount.png'});
 await page.setViewportSize({width:376,height:820});
 await expect.poll(()=>table.evaluate(e=>e.offsetWidth-e.parentElement.clientWidth)).toBeLessThanOrEqual(1);
 await page.locator('#mountLab details summary').press('Enter');
 await page.locator('#env-space').press('ArrowRight');
 await expect(table).toHaveCount(0);
});

test('scene menus share the dock and dismiss after selection or Escape',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto(address);
  await expect(page.locator('#scene canvas[data-engine]')).toBeVisible();
  const dock=page.locator('.dock');
  const bounds=await dock.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(360);
  await dock.getByText('Ракурс').click();
  await dock.getByText('Сверху').click();
  await expect(dock.locator('nav')).toBeHidden();
  await expect(dock.getByText('Сверху')).toHaveClass(/active/);
  await dock.getByText('Инструменты').click();
  await expect(page.locator('#night')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#studioTools')).toBeHidden();
  await expect(dock.getByText('Инструменты')).toBeFocused();
});

test('uses the system theme and remembers a keyboard toggle on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(address);
  const root = page.locator('html');
  const toggle = page.getByRole('button', { name: 'Тёмная тема' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('aside')).toHaveCSS('background-color', 'rgb(17, 26, 37)');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toBeInViewport();
  await toggle.press('Enter');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(root).toHaveAttribute('data-theme', 'light');
});

test('case fans can be removed independently and restored from a profile', async ({page})=>{
  test.setTimeout(180000);
  await page.goto(address);
  await page.locator('#air').press('Enter');
  await page.locator('[data-pane=fans]').press('Enter');
  const rotor=page.locator('#rotor'), button=page.locator('#toggleFan');
  for(const i of [0,5,2,1,6]){
    await rotor.selectOption(String(i));
    await button.click();
    await expect(page.locator('#actual')).toHaveText('Снят');
    await expect(page.locator('#speed')).toBeDisabled();
  }
  await rotor.selectOption('3');
  await expect(button).toBeHidden();
  await page.locator('#rigs summary').click();
  await page.locator('#rigName').fill('Без P12');
  await page.locator('#saveRig').click();
  await rotor.selectOption('2');
  await button.click();
  await expect(page.locator('#actual')).toHaveText('900 об/мин');
  await page.locator('#applyRig').click();
  await expect(button).toHaveText('Вернуть');
});

test('removed bottom fans leave less resistance than stopped fans', ()=>{
  const solve=require('../dist/flow.js');
  const input={rpm:[0,1200,900,1100,900,0,1200,1100,1100],sign:[1,1,-1,1,-1,1,1,1,1]};
  expect(solve({...input,removed:{0:0,5:0}}).bottom).toBeGreaterThan(solve(input).bottom);
});
