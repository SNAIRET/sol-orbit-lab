let noticeTimer;
function labNotice(text) {
    const notice = getCachedElement('labNotice');
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

function advanceOneStep() {
    if (!simulationActive || !isPaused) return;
    const start = currentTime;
    const hours = Number(getCachedElement('stepInterval').value);
    updatePhysics(0, hours / 24);
    recomputePlanetPeriods();
    invalidateScene();
    updateHUD(true);
    updateDateTime();
    if (stepLimited) {
        labNotice(tr('Шаг ограничен. Прошло') + ' ' + ((currentTime - start) * 24).toPrecision(4) + ' ' + tr('ч') + '.');
    }
}

function startPaused() {
    if (!simulationActive) {
        wasPausedBeforeStop = true;
        toggleSimulation();
    }
    setSimulationPaused(true);
    for (const id of ['closePlanetEditor', 'closeOrbitInfo']) {
        if (getCachedElement(id).getClientRects().length) getCachedElement(id).click();
    }
}

function launchEarth(earth, factor) {
    const sun = orbitCenter(earth);
    const position = earth.position.clone().sub(sun.position);
    const relative = new THREE.Vector3().subVectors(earth.userData.velocity, sun.userData.velocity);
    const tangent = position.clone().cross(relative).cross(position).normalize();
    const {mu} = getOrbitalMu(sun.userData, earth.userData);
    boostSystem(earth, tangent.multiplyScalar(factor * Math.sqrt(mu / position.length())).sub(relative));
    initPhysics();
    recomputePlanetPeriods();
}

function runScenario() {
    clearTimeout(noticeTimer);
    getCachedElement('labNotice').hidden = true;
    const key = getCachedElement('scenario').value;
    startPaused();
    resetSimulation(key === 'mass' ? .5 : 1);
    const earth = planets.find(p => p.userData.key === 'earth');
    selectPlanet(earth);
    switch (key) {
        case 'axis':
            getCachedElement('keplerSemiMajorAxis').value = '2';
            getCachedElement('applyKepler').click();
            break;
        case 'mass':
            getCachedElement('newtonM1').value = '0.5';
            getCachedElement('applyPhysics').click();
            break;
        case 'escape':
            applyPlanetParameters(earth, 1, 2, 1);
            break;
        case 'solar':
        case 'lunar':
        case 'impact':
            setupAlignment(key, earth);
            break;
        case 'noSun':
            removeBody(planets[0]);
            refreshSystem();
            break;
        case 'circular':
        case 'parabolic':
        case 'stop':
            launchEarth(earth, {circular:1, parabolic:Math.SQRT2, stop:0}[key]);
            break;
        case 'kepler':
            applyPlanetParameters(earth, 1, .7, 1);
            break;
        case 'precession':
            getCachedElement('newtonN1').value = '9';
            getCachedElement('newtonN2').value = '5';
            getCachedElement('applyPhysics').click();
            applyPlanetParameters(earth, 1, .8, 1);
            break;
        case 'binary':
        case 'triple':
            setStarCount(key === 'binary' ? 2 : 3);
            selectPlanet(planets[0]);
            break;
    }
    const reference = ['axis','mass','escape','moon','jovian'].includes(key);
    const prediction = ['escape','parabolic','circular','kepler','precession'].includes(key);
    if (showOrbits !== reference) getCachedElement('showOrbits').click();
    if (!showLabels) getCachedElement('showLabels').click();
    if (showTrails !== prediction) getCachedElement('showTrails').click();
    for (const [id, enabled] of Object.entries({history: !reference || key === 'moon', areas: key === 'kepler', habitable: false})) {
        const input = getCachedElement(id);
        if (input.checked !== enabled) input.click();
    }
    setInputValue('timeSpeed', ['solar','lunar','impact'].includes(key) ? 1 : key === 'jovian' ? 40 : key === 'moon' ? 200 : 1000);
    atlasUI.startExperiment(key);
    updateHUD(true);
}

function setupLab() {
    getCachedElement('runScenario').addEventListener('click', runScenario);
    getCachedElement('stepBtn').addEventListener('click', advanceOneStep);
    document.querySelectorAll('[data-export]').forEach(button => {
        button.addEventListener('click', downloadMeasurements);
    });
    setupPreferences();
}
