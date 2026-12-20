const { expect, test } = require('@playwright/test');
const { once } = require('node:events');
const { readFile, readdir } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join } = require('node:path');

const site = join(__dirname, '../dist');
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
      assets.set(`/${file.name}`, { type, body: await readFile(join(site, file.name)) });
    }
  }

  server = createServer((request, response) => {
    const asset = assets.get(request.url === '/' ? '/index.html' : request.url);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': asset.type }).end(asset.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  address = `http://127.0.0.1:${server.address().port}/`;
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
