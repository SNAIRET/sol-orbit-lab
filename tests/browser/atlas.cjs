const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

async function check(page) {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text().slice(0,300));
    });
    page.setDefaultTimeout(5000);
    await page.context().setOffline(true);
    const url = pathToFileURL(process.cwd() + '/index.html').href;
    const click = selector => page.click(selector);
    const panel = name => click('.drawerTabs [data-page=' + name + ']');
    const settings = () => click('.utilities [data-icon=more]');
    await page.goto(url);
    await page.waitForSelector('#loadingScreen[open] .progress-ring-bar');
    const progress = await page.evaluate(async () => {
        const bar = document.querySelector('#loadingScreen [role=progressbar]');
        const samples = [];
        while (bar.isConnected) {
            samples.push(Number(bar.getAttribute('aria-valuenow')));
            await new Promise(requestAnimationFrame);
        }
        return samples;
    });
    assert.ok(progress.some(n => n > 0 && n < 100 && n % 20 !== 0));
    assert.ok(progress.every((n, i) => i === 0 || n >= progress[i - 1]));
    assert.equal(progress.at(-1), 100);
    await click('#play');
    assert.equal(await page.textContent('#day'), 'День 1');
    assert.equal(await page.title(), 'SOL Солнечная система');
    assert.ok(await page.evaluate(async () => {
        const icon = new Image();
        icon.src = document.querySelector('link[rel=icon]').href;
        await icon.decode();
        return icon.naturalWidth > 0;
    }));
    assert.ok(await page.evaluate(() => isPaused && atlasUI && planets.length === 9));
    const earthLabel = page.locator('#labels').getByText('Земля', {exact:true});
    const beforeFlight = await earthLabel.evaluate(el => parseFloat(el.style.left));
    await click('#earth');
    await page.waitForFunction(() => atlasUI.view.follow && selectedPlanet.userData.key === 'earth');
    await page.waitForFunction(start => {
        const x = parseFloat(document.querySelector('#labels button[aria-pressed=true]').style.left);
        return x > start && x < innerWidth/2;
    }, beforeFlight);
    await page.waitForFunction(() => parseFloat(document.querySelector('#labels button[aria-pressed=true]').style.left) === innerWidth/2);
    await click('#mars');
    await page.waitForFunction(() => selectedPlanet.userData.key === 'mars' && atlasUI.view.follow);
    await click('#languageToggle');
    assert.equal(await page.textContent('article h1'), 'Mars');
    assert.equal(await page.textContent('#day'), 'Day 1');
    assert.equal(await page.title(), 'SOL Solar System');
    assert.equal(await page.textContent('#about h2'), 'About the project');
    await click('#languageToggle');
    assert.equal(await page.textContent('article h1'), 'Марс');
    await click('#earth');
    await click('#followTarget');
    assert.equal(await page.evaluate(()=>atlasUI.view.follow), false);
    await click('#followTarget');
    await click('#in');
    await page.waitForFunction(() => atlasUI.view.follow && atlasUI.view.zoom > 1);
    await click('#home');
    assert.equal(await page.evaluate(()=>atlasUI.view.follow),false);
    await click('#inspect');
    assert.equal(await page.locator('article h1').textContent(), 'Земля');
    await click('[data-mode=top]');
    assert.equal(await page.evaluate(() => atlasUI.view.mode), 'top');
    await click('[data-mode=system]');
    const sunPosition = async () => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return page.locator('#labels').getByText('Солнце', {exact:true}).boundingBox();
    };
    const initialSun = await sunPosition();
    assert.ok(initialSun);
    await settings();
    assert.deepEqual(await sunPosition(), initialSun);
    await click('#closeControlPanel');
    assert.deepEqual(await sunPosition(), initialSun);
    await click('#labToggle');
    assert.deepEqual(await sunPosition(), initialSun);
    assert.ok(await page.isVisible('#experiments') && await page.isVisible('#graphs'));
    assert.equal(await page.isVisible('.drawerTabs'), false);
    for (const key of ['axis', 'mass', 'escape']) {
        await page.selectOption('#scenario', key);
        await click('#runScenario');
        const state = await page.evaluate(() => ({
            name: selectedPlanet.userData.key, days: selectedPlanet.userData.currentPeriodDays,
            axis: selectedPlanet.userData.distance / AU, mass: window.SUN_MASS_SCALE,
            paused: isPaused, time: currentTime, linear: atlasUI.view.linear, forecast: showTrails
        }));
        assert.ok(state.paused && state.linear && !state.time && state.name === 'earth');
        if (key === 'axis') assert.ok(state.axis === 2 && Math.round(state.days) === 1033);
        if (key === 'mass') assert.ok(state.mass === .5 && Math.round(state.days) === 517);
        if (key === 'escape') assert.ok(state.days === null && state.forecast);
        await click('#day');
        await page.selectOption('#stepInterval', '24');
        await click('#stepBtn');
        assert.equal(await page.evaluate(() => currentTime), 1);
        await page.waitForFunction(() => document.getElementById('day').textContent === 'День 2');
        await click('#labToggle');
    }
    console.log('Сценарии и ручные шаги пройдены');
    await click('#openEnergyGraph');
    await click('[data-plot=total]');
    assert.equal(await page.getAttribute('[data-plot=total]', 'aria-pressed'), 'true');
    assert.ok(await page.isVisible('#graphs #energyGraphPanel'));
    assert.equal(await page.getAttribute('#openEnergyGraph', 'aria-expanded'), 'true');
    const panelColors = () => page.evaluate(() => [
        ...['.modes','.transport','.zoom','#objects'].map(s => getComputedStyle(document.querySelector(s)).backgroundImage),
        document.querySelector('#energyGraphCanvas').getContext('2d').strokeStyle
    ]);
    const dark = await panelColors();
    await click('#themeToggle');
    assert.ok((await panelColors()).every((color,i) => color !== dark[i]));
    await click('#themeToggle');
    assert.deepEqual(await panelColors(), dark);
    await click('#openMomentumGraph');
    assert.equal(await page.isVisible('#energyGraphPanel'), false);
    assert.ok(await page.isVisible('#graphs #momentumGraphPanel'));
    const download = page.waitForEvent('download');
    await click('#experiments [data-export]');
    const file = await download;
    assert.match(file.suggestedFilename(), /\.csv$/);
    const rows = readFileSync(await file.path(),'utf8').trim().split(/\r?\n/);
    assert.ok(rows.length >= 3 && rows.every(row=>row.split(',').length === rows[0].split(',').length));
    await click('#openMomentumGraph');
    assert.equal(await page.isVisible('#momentumGraphPanel'), false);
    await settings();
    assert.equal(await page.isVisible('#experiments'), false);
    assert.equal(await page.isVisible('#graphs'), false);
    assert.deepEqual(await page.locator('.drawerTabs button:visible').allTextContents(), ['Физика', 'Вид', 'Время']);
    await panel('clock');
    await click('#resetBtn');
    await click('#realTimeBtn');
    assert.equal(await page.isDisabled('#timeSpeed'),true);
    await click('#realTimeBtn');
    await click('#stopSimulationBtn');
    assert.equal(await page.evaluate(() => simulationActive),false);
    await click('#stopSimulationBtn');
    await panel('physics');
    await page.fill('#newtonG','1.5');
    await click('#applyPhysics');
    assert.equal(await page.evaluate(()=>window.G),1.5);
    await click('[data-formula=kepler]');
    await page.fill('#keplerSemiMajorAxis','1.2');
    await click('#applyKepler');
    assert.equal(await page.evaluate(()=>selectedPlanet.userData.distance),360);
    await click('[data-formula=energy]');
    await click('#calculateEnergy');
    assert.notEqual(await page.textContent('#energyTotal'),'—');
    await click('#editTarget');
    await page.fill('#planetVelocityInput','1.2');
    await page.fill('#planetSizeInput','1.5');
    await page.fill('#planetGravityInput','1.4');
    await click('#applyPlanetParams');
    assert.deepEqual(await page.evaluate(()=>{
        const d = selectedPlanet.userData;
        return [d.velocityScale,d.sizeScale,d.gravityScale];
    }),[1.2,1.5,1.4]);
    await click('#resetPlanetParams');
    assert.equal(await page.evaluate(()=>selectedPlanet.userData.velocityScale),1);
    await settings();
    await panel('physics');
    await click('#starTypeRedDwarf');
    await click('#starCount2');
    assert.equal(await page.locator('#objects button').count(),10);
    await click('#starCount3');
    await click('#star3');
    await click('#editTarget');
    await page.fill('#planetMassInput','1.5');
    await click('#applyPlanetParams');
    assert.equal(await page.evaluate(()=>selectedPlanet.userData.massScale),1.5);
    await settings();
    for (const id of ['showVectors','toggleCenterOfMass','showGrid','showLabels','showOrbits','skybox','rocks','unitKM']) {
        await click('#'+id);
    }
    assert.ok(await page.evaluate(()=>showVectors && showCenterOfMass && showGrid && !showLabels && !showOrbits && distanceUnit==='KM'));
    await click('#labToggle');
    await click('#saveExperiment');
    const state = await page.evaluate(()=>captureExperiment());
    await click('.utilities #themeToggle');
    assert.ok(await page.isVisible('body.theme-light #controlPanel'));
    await page.reload();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#loadingScreen', {state:'detached'});
    assert.ok(await page.isVisible('body.theme-light #themeToggle'));
    assert.equal(await page.getAttribute('#themeToggle', 'aria-label'), 'Включить тёмную тему');
    await click('#labToggle');
    await click('#loadExperiment');
    const restored = await page.evaluate(()=>captureExperiment());
    assert.equal(restored.selected, 'star3');
    assert.equal(restored.type, 'redDwarf');
    assert.deepEqual(restored.bodies,state.bodies);
    assert.deepEqual(restored.physics,state.physics);
    assert.deepEqual(restored.view,state.view);
    console.log('Графики, CSV, параметры и восстановление трёх звёзд пройдены');
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(() => {
        const canvas = document.querySelector('#space');
        return canvas.clientWidth === innerWidth && canvas.clientHeight === innerHeight;
    });
    await click('#closeControlPanel');
    await click('#themeToggle');
    assert.ok(await page.isVisible('body.theme-dark #themeToggle'));
    await click('#earth');
    await click('#inspect');
    await click('#details');
    assert.ok(await page.isVisible('#orbitInfoPanel'));
    assert.match(await page.textContent('#dayNightStateValue'), /, \d{2}:\d{2}$/);
    assert.deepEqual(await page.locator('#orbitInfoPanel .info-line').evaluateAll(lines =>
        lines.map(line => getComputedStyle(line).fontWeight)), ['400','400','400','400']);
    await click('#closeOrbitInfo');
    await click('#labToggle');
    await click('#runScenario');
    assert.ok(await page.evaluate(()=>isPaused && planets.length === 9));
    assert.equal(await page.locator('#sky canvas#space').count(), 1);
    await click('[data-mode=top]');
    await page.reload();
    await page.keyboard.press('Escape');
    await page.waitForSelector('#loadingScreen', {state:'detached'});
    await page.waitForFunction(() => atlasUI?.view.mode === 'top');
    await click('[data-mode=system]');
    await click('#details');
    assert.ok(await page.isVisible('#orbitInfoPanel'));
    await click('#closeOrbitInfo');
    assert.equal(await page.isVisible('#orbitInfoPanel'), false);
    assert.deepEqual(errors,[]);
    console.log('Мобильный экран, запоминание камеры и панель орбиты проверены');
}
(async () => {
    const browser = await chromium.launch({ channel:'chrome', headless:true, args:['--enable-unsafe-swiftshader'] });
    try {
        await check(await browser.newPage({viewport:{width:1440,height:900}}));
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
