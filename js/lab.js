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
    updateHUD();
    updateOrbitInfoUI(true);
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

function runScenario() {
    const key = getCachedElement('scenario').value;
    startPaused();
    resetSimulation();
    const earth = planets.find(p => p.userData.key === 'earth');
    selectPlanet(earth);
    if (key === 'axis') {
        getCachedElement('keplerSemiMajorAxis').value = '2';
        getCachedElement('applyKepler').click();
    } else if (key === 'mass') {
        getCachedElement('newtonM1').value = '0.5';
        getCachedElement('applyPhysics').click();
    } else {
        applyPlanetParameters(earth, 1, 2, 1);
    }
    if (!showOrbits) getCachedElement('showOrbits').click();
    if (!showLabels) getCachedElement('showLabels').click();
    if (showTrails !== (key === 'escape')) getCachedElement('showTrails').click();
    setInputValue('timeSpeed', 1000);
    atlasUI.startExperiment();
    updateHUD();
    updateOrbitInfoUI(true);
}

function setupLab() {
    getCachedElement('runScenario').addEventListener('click', runScenario);
    getCachedElement('stepBtn').addEventListener('click', advanceOneStep);
    document.querySelectorAll('[data-export]').forEach(button => {
        button.addEventListener('click', downloadMeasurements);
    });
    setupPreferences();
}
