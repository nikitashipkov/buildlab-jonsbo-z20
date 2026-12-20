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
    const asset = assets.get(request.url === basePath ? `${basePath}index.html` : request.url);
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
  expect(worker.url()).toBe(`${address}flow.js`);
  await expect(page.locator('#inlet')).toHaveText(/\d+\.\d м³\/ч/);
  await expect(page.locator('#outlet')).toHaveText(/\d+\.\d м³\/ч/);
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
