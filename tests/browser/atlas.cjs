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
    assert.equal(await page.title(), 'SOL - Симуляция солнечной системы');
    assert.ok(await page.evaluate(async () => {
        const icon = new Image();
        icon.src = document.querySelector('link[rel=icon]').href;
        await icon.decode();
        return icon.naturalWidth > 0;
    }));
    assert.ok(await page.evaluate(() => isPaused && atlasUI && planets.length === 14));
    assert.equal(await page.locator('#objects button:visible').count(),9);
    assert.equal(await page.isVisible('#moon'),false);
    await page.hover('#jupiter');
    assert.equal(await page.locator('#jupiter-satellites button:visible').count(),4);
    assert.ok(await page.evaluate(() => ['io','europa','ganymede','callisto'].every(key =>
        surfaceMaps[key]?.startsWith('data:image/jpeg') &&
        document.querySelector('#' + key + ' .mini').style.backgroundImage.startsWith('url(')
    )));
    assert.equal(await page.evaluate(()=>selectedPlanet.userData.key),'saturn');
    const jupiter = await page.locator('#jupiter').boundingBox();
    const europa = await page.locator('#europa').boundingBox();
    assert.ok(europa.x>jupiter.x+jupiter.width);
    await page.mouse.move(europa.x+10,europa.y+20,{steps:18});
    await page.waitForSelector('#europa:visible');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#europa'),false);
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
    await click('#graphs [data-export]');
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
    await page.fill('#timeSpeedInput', '12000');
    await page.locator('#timeSpeedInput').blur();
    assert.equal(await page.inputValue('#timeSpeedInput'), '10000');
    assert.equal(await page.inputValue('#timeSpeed'), '10000');
    assert.equal(await page.textContent('#speedMenu span'), '10000×');
    assert.ok(await page.isDisabled('#faster'));
    await click('#slower');
    assert.equal(await page.inputValue('#timeSpeedInput'), '5000');
    await click('#faster');
    assert.equal(await page.evaluate(() => timeSpeed), 10000);
    await page.press('#timeSpeed', 'Home');
    assert.equal(await page.inputValue('#timeSpeedInput'), '1');
    await click('#realTimeBtn');
    assert.equal(await page.textContent('#rate'), '1:1');
    assert.equal(await page.isDisabled('#timeSpeed'),true);
    await click('#realTimeBtn');
    await click('#stopSimulationBtn');
    assert.equal(await page.evaluate(() => simulationActive),false);
    await click('#stopSimulationBtn');
    await panel('physics');
    const lunarState = () => page.evaluate(() => {
        const earth = findBody('earth'), moon = findBody('moon');
        return [...moon.position.clone().sub(earth.position).toArray(),
            ...new THREE.Vector3().subVectors(moon.userData.velocity, earth.userData.velocity).toArray()];
    });
    const lunarBefore = await lunarState();
    await page.fill('#newtonG','1.5');
    await click('#applyPhysics');
    assert.equal(await page.evaluate(()=>window.G),1.5);
    await click('[data-formula=kepler]');
    await page.fill('#keplerSemiMajorAxis','1.2');
    await click('#applyKepler');
    assert.equal(await page.evaluate(()=>selectedPlanet.userData.distance),360);
    const lunarAfter = await lunarState();
    lunarAfter.forEach((value, i) => assert.ok(Math.abs(value - lunarBefore[i]) < 1e-11));
    assert.ok(await page.evaluate(() => Math.abs(estimateOrbit(selectedPlanet).semiMajorAxis - 360) < 1e-8));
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
    const earthMotion = () => page.evaluate(() => {
        const earth = findBody('earth');
        return [...earth.position.toArray(), ...new THREE.Vector3().copy(earth.userData.velocity).toArray()];
    });
    const beforeDwarf = await earthMotion();
    await click('#starTypeRedDwarf');
    assert.deepEqual(await earthMotion(), beforeDwarf);
    assert.equal(await page.evaluate(() => estimateOrbit(findBody('earth'))), null);
    await click('#starCount2');
    assert.equal(await page.locator('#objects button').count(),15);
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
    assert.match(await page.textContent('#dayNightSpeedValue'), /Нет замкнутого эллипса/);
    await click('#closeOrbitInfo');
    await click('#labToggle');
    await page.selectOption('#scenario', 'axis');
    await click('#runScenario');
    assert.ok(await page.evaluate(()=>isPaused && planets.length === 14));
    await click('#earth');
    await click('#inspect');
    await click('#details');
    assert.ok(await page.isVisible('#orbitInfoPanel'));
    assert.match(await page.textContent('#dayNightStateValue'), /, \d{2}:\d{2}$/);
    assert.deepEqual(await page.locator('#orbitInfoPanel .info-line').evaluateAll(lines =>
        lines.map(line => getComputedStyle(line).fontWeight)), ['400','400','400','400']);
    await click('#closeOrbitInfo');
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
    await page.waitForSelector('#orbitInfoPanel', {state:'hidden'});
    await click('#play');
    await click('#earth');
    await click('#moon');
    assert.deepEqual(await page.evaluate(async () => {
        const image = new Image();
        image.src = surfaceMaps.moon;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
    }), [2048, 1024]);
    await click('#details');
    assert.equal(await page.textContent('#distanceTitle'), 'До Земли');
    await click('#closeOrbitInfo');
    await click('#languageToggle');
    assert.equal(await page.textContent('article h1'), 'Moon');
    await click('#languageToggle');
    await settings();
    await click('#habitable');
    assert.ok(await page.evaluate(() => atlasUI.view.linear && atlasUI.view.habitable));
    await click('#linear');
    assert.equal(await page.isChecked('#habitable'), false);
    await click('#cinema');
    const yaw = await page.evaluate(() => atlasUI.view.yaw);
    await page.waitForFunction(old => atlasUI.view.yaw > old, yaw);
    assert.ok(!await page.isVisible('header') && await page.isVisible('#leaveFrame'));
    await click('#leaveFrame');
    await page.keyboard.press('h');
    assert.ok(!await page.isVisible('#objects'));
    const png = page.waitForEvent('download');
    await page.keyboard.press('p');
    const snapshot = readFileSync(await (await png).path());
    assert.equal(snapshot.toString('hex',0,8), '89504e470d0a1a0a');
    assert.ok(snapshot.length > 10000);
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('header'));
    await page.setViewportSize({width:1366,height:840});
    const scenarioKeys = ['binary','triple','noSun','precession','stop','circular','parabolic','moon','kepler'];
    for (const key of scenarioKeys) {
        await click('#labToggle');
        await page.selectOption('#scenario', key);
        await click('#runScenario');
        const state = await page.evaluate(() => {
            const planet = planets.find(b => b.userData.key === 'earth');
            const speed = measureMotion(calculateSystemMomentum()).earth.speed;
            const orbit = calculateOrbitEllipse(planet);
            const {mu} = getOrbitalMu(planets[0].userData, planet.userData);
            const ratio = speed / (Math.sqrt(mu / planet.position.distanceTo(planets[0].position))
                * METERS_PER_PIXEL / TIME_UNIT_TO_DAYS / 86400000);
            advanceOneStep();
            return {count:currentStarCount, sun:!!findBody("sun"),
                speed, ratio, eccentricity:orbit?.eccentricity, exponent:DISTANCE_EXPONENT,
                valid:validExperiment(captureExperiment()), running:!isPaused, days:currentTime,
                history:atlasUI.view.history, areas:atlasUI.view.areas};
        });
        assert.ok(state.valid && !state.running && state.history && state.days > 0, key);
        if (key === 'binary') assert.equal(state.count, 2);
        if (key === 'triple') assert.equal(state.count, 3);
        if (key === 'noSun') assert.ok(!state.sun && state.count===0);
        if (key === 'precession') assert.equal(state.exponent, 1.8);
        if (key === 'stop') assert.ok(state.speed < 1e-10);
        if (key === 'circular') assert.ok(state.eccentricity < 1e-10);
        if (key === 'parabolic') assert.ok(Math.abs(state.ratio - Math.SQRT2) < 1e-10);
        if (key === 'moon') assert.equal(await page.evaluate(() => atlasUI.view.follow), true);
        if (key === 'kepler') assert.ok(state.areas && state.eccentricity > .45);
    }
    await page.waitForSelector('#areaReadout:visible');
    assert.match(await page.textContent('#areaReadout'), /S₁ = S₂/);
    await click('#labToggle');
    await click('#openEnergyGraph');
    for (const f of ['kinetic','potential']) await click('[data-plot='+f+']');
    await click('#openMomentumGraph');
    for (const f of ['px','py','pz']) await click('[data-plot='+f+']');
    await click('#openOrbitGraph');
    await click('[data-plot=distance]');
    await page.hover('#earth');
    await click('#moon');
    assert.equal(await page.textContent('#orbitObject'), 'Луна');
    assert.match(await page.textContent('#orbitReference'), /Земля/);
    await click('[data-plot=speed]');
    assert.match(await page.textContent('#orbitValue'), /км\/с/);
    const saveFile = page.waitForEvent('download');
    await click('#exportExperiment');
    const saved = JSON.parse(readFileSync(await (await saveFile).path(),'utf8'));
    const upload = state => page.setInputFiles('#experimentFile', {
        name:'test.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(state))
    });
    await upload({...saved, physics:{...saved.physics,unexpected:3}});
    await page.waitForFunction(() => document.querySelector('#labNotice').textContent.includes('некорректен'));
    assert.deepEqual(await page.evaluate(() => captureExperiment().bodies), saved.bodies);
    await page.evaluate(() => advanceOneStep());
    await upload(saved);
    await page.waitForFunction(t => currentTime === t, saved.time);
    const recovered = await page.evaluate(() => captureExperiment());
    for (const key of ['bodies','physics','view','selected','camera']) assert.deepEqual(recovered[key], saved[key]);
    const legacy = {...saved, selected:'earth', bodies:saved.bodies.filter(b => b.key !== 'moon')};
    delete legacy.version;
    delete legacy.camera;
    await upload(legacy);
    await page.waitForFunction(() => selectedPlanet.userData.key === 'earth');
    assert.ok(await page.evaluate(() => validExperiment(captureExperiment()) && planets.length === 14));
    await click('#closeControlPanel');
    await click('#day');
    await page.fill('#startDate','2024-02-29');
    await click('#dateForm button');
    assert.deepEqual(await page.evaluate(()=>[isPaused, currentTime, getSimulationDate().toISOString()]),
        [true,0,'2024-02-28T17:00:00.000Z']);
    assert.equal(await page.textContent('#currentDate'),'29.02.2024');
    assert.equal(await page.textContent('#currentTime'),'00:00:00 NSK');
    await click('#closeControlPanel');
    await click('#earth');
    await click('#details');
    await page.selectOption('#compareBody','mars');
    assert.match(await page.textContent('#facts'),/ЗемляМарс/);
    assert.equal(await page.locator('#facts tr').count(),5);
    await click('#closeOrbitInfo');
    await page.keyboard.press('?');
    assert.ok(await page.isVisible('#keys'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#keys',{state:'hidden'});
    await settings();
    await page.locator('#lagrange').scrollIntoViewIfNeeded();
    await page.mouse.move(0,0);
    await page.hover('#lagrange');
    await page.waitForSelector('#tip:visible');
    assert.match(await page.textContent('#tip'),/L1/);
    await click('#lagrange');
    await page.selectOption('#primary','earth');
    await page.selectOption('#secondary','moon');
    await click('#framePair');
    await page.waitForFunction(()=>[...document.querySelectorAll('#lagrangeLabels b')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.width && r.x>0 && r.right<innerWidth && r.y>0 && r.bottom<innerHeight;
    }));
    assert.equal(await page.locator('#lagrangeLabels b').count(),5);
    await settings();
    await click('#lagrange');
    await click('#habitable');
    await page.fill('#luminosity','4');
    assert.match(await page.textContent('#zoneRange'),/1.9–3.34/);
    await panel('physics');
    await click('#starTypeRedDwarf');
    await panel('display');
    assert.equal(await page.inputValue('#luminosity'),'0.003');
    await click('#closeControlPanel');

    async function preset(key) {
        await click('#labToggle');
        await page.selectOption('#scenario',key);
        await click('#runScenario');
        await page.waitForSelector('#controlPanel',{state:'hidden'});
    }
    for (const [key,caption] of [['solar','Солнечное'],['lunar','Лунное']]) {
        await preset(key);
        await page.waitForFunction(c => document.querySelector('#eclipseNotice').textContent.includes(c),caption);
        assert.ok(await page.isVisible('#eclipseNotice'));
    }
    await preset('jovian');
    await page.hover('#jupiter');
    await click('#io');
    await click('#details');
    assert.equal(await page.textContent('#distanceTitle'),'До Юпитера');
    await click('#closeOrbitInfo');
    await page.evaluate(()=>advanceOneStep());
    await click('#labToggle');
    await page.selectOption('#saveSlot','1');
    await page.fill('#saveName','Юпитер');
    await click('#saveExperiment');
    await click('#pinSeries');
    await click('#closeControlPanel');
    await preset('impact');
    await page.waitForFunction(()=>{
        const label = document.querySelector('#labels button[aria-pressed=true]');
        return label?.textContent === 'Земля' && document.getElementById('labNotice').hidden;
    });
    assert.ok(!await page.isVisible('#eclipseNotice'));
    await page.evaluate(()=>advanceOneStep());
    assert.ok(await page.evaluate(()=>!findBody('moon') && !!findBody('earth').userData.mergedRadius));
    await page.evaluate(()=>advanceOneStep());
    await click('#labToggle');
    await page.selectOption('#saveSlot','2');
    await page.fill('#saveName','Слияние');
    await click('#saveExperiment');
    await click('#openEnergyGraph');
    await click('[data-plot=both]');
    assert.equal(await page.locator('#plotLegend span').count(),4);
    await click('#openOrbitGraph');
    await click('[data-plot=relation]');
    assert.equal(await page.locator('#plotLegend .reference').count(),1);
    await click('#unpinSeries');
    await page.selectOption('#saveSlot','1');
    await click('#loadExperiment');
    assert.equal(await page.inputValue('#saveName'),'Юпитер');
    assert.ok(await page.evaluate(()=>selectedPlanet.userData.key==='io' && !!findBody('moon')));
    await page.selectOption('#saveSlot','2');
    await click('#loadExperiment');
    assert.ok(await page.evaluate(()=>!findBody('moon') && !!findBody('earth').userData.mergedRadius));
    await click('#closeControlPanel');
    await preset('noSun');
    assert.ok(await page.evaluate(()=>{
        const state=captureExperiment();
        restoreExperiment(state);
        return !findBody('sun') && !currentStarCount && validExperiment(captureExperiment());
    }));
    assert.ok(!await page.isVisible('#sun'));
    await preset('axis');
    assert.ok(await page.isVisible('#sun'));
    await settings();
    await panel('physics');
    assert.equal(await page.isChecked('#visualCollisions'), false);
    await click('#visualCollisions');
    const visualState = await page.evaluate(() => captureExperiment());
    assert.equal(visualState.view.visualCollisions, true);
    await click('#visualCollisions');
    await page.evaluate(state => restoreExperiment(state), visualState);
    assert.ok(await page.isChecked('#visualCollisions'));
    assert.ok(await page.evaluate(() => {
        const earth = findBody('earth'), venus = findBody('venus');
        venus.position.copy(earth.position).addScalar(5);
        const mass = getInertialMass(earth.userData) + getInertialMass(venus.userData);
        updatePhysics(1);
        return !findBody('venus') && !!findBody('moon') && getInertialMass(earth.userData) === mass;
    }));
    delete visualState.view.visualCollisions;
    await page.evaluate(state => restoreExperiment(state), visualState);
    assert.equal(await page.isChecked('#visualCollisions'), false);
    assert.ok(await page.evaluate(() => !!findBody('venus')));
    console.log('Дата, слоты, сравнение, L1–L5, затмения и столкновения проверены');
    console.log('SOL: сценарии, слои, кинорежим, PNG, графики, JSON и прежние опыты пройдены');
    assert.deepEqual(errors,[]);
    console.log('Мобильный экран, запоминание камеры и панель орбиты проверены');
}
(async () => {
    const browser = await chromium.launch({ channel:'chrome', headless:true, args:['--enable-unsafe-swiftshader'] });
    try {
        await check(await browser.newPage({locale:'ru-RU', viewport:{width:1440,height:900}}));
        const en = await browser.newPage({locale:'en-US',hasTouch:true,viewport:{width:390,height:844}});
        await en.context().setOffline(true);
        await en.goto(pathToFileURL(process.cwd()+'/index.html').href);
        await en.keyboard.press('Escape');
        await en.waitForSelector('#loadingScreen',{state:'detached'});
        assert.equal(await en.getAttribute('html','lang'),'en');
        assert.equal(await en.locator('label:has(#visualCollisions)').textContent(), 'Collisions on visual contact');
        await en.tap('#jupiter');
        assert.ok(await en.isVisible('#callisto'));
        await en.tap('#callisto');
        assert.equal(await en.textContent('article h1'),'Callisto');
        assert.equal(await en.isVisible('#callisto'),false);
        await en.click('#languageToggle');
        await en.reload();
        await en.keyboard.press('Escape');
        await en.waitForSelector('#loadingScreen',{state:'detached'});
        assert.equal(await en.getAttribute('html','lang'),'ru');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
