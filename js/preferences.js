const PREFERENCES_KEY = 'sol-view-v1';
const EXPERIMENT_KEY = 'sol-experiment-v1';
const viewLayers = ['rocks', 'skybox', 'linear', 'history', 'areas', 'habitable'];
const physicsInputs = ['newtonG', 'newtonM1', 'newtonM2', 'newtonR2', 'newtonN1', 'newtonN2'];
const viewSliders = ['planetSize', 'labelSize', 'vectorScale', 'timeSpeed'];
const viewButtons = ['showLabels', 'showOrbits', 'showTrails', 'showGrid', 'showVectors', 'toggleCenterOfMass'];

function readLocal(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

function setInputValue(id, value) {
    const input = getCachedElement(id);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function captureView() {
    return {
        cameraMode: atlasUI.view.mode === 'top' ? 'top' : 'free',
        distanceUnit, realTimeMode,
        step: getCachedElement('stepInterval').value,
        ...Object.fromEntries(viewLayers.map(id => [id, getCachedElement(id).checked])),
        ...Object.fromEntries(viewSliders.map(id => [id, Number(getCachedElement(id).value)])),
        ...Object.fromEntries(viewButtons.map(id => [id, getCachedElement(id).classList.contains('active')]))
    };
}

function applyView(view) {
    if (!view || typeof view !== 'object') return;
    if (realTimeMode) getCachedElement('realTimeBtn').click();
    for (const id of viewSliders) {
        const input = getCachedElement(id);
        if (Number.isFinite(view[id]) && view[id] >= +input.min && view[id] <= +input.max) {
            setInputValue(id, view[id]);
        }
    }
    if (view.realTimeMode === true) getCachedElement('realTimeBtn').click();
    if (['1', '24', '168'].includes(view.step)) getCachedElement('stepInterval').value = view.step;
    if (['KM', 'AU'].includes(view.distanceUnit)) getCachedElement('unit' + view.distanceUnit).click();
    for (const id of viewButtons) {
        const button = getCachedElement(id);
        if (typeof view[id] === 'boolean' && view[id] !== button.classList.contains('active')) button.click();
    }
    for (const id of viewLayers) {
        const checkbox = getCachedElement(id);
        if (typeof view[id] === 'boolean' && view[id] !== checkbox.checked) checkbox.click();
    }
    atlasUI.mode(view.cameraMode === 'top' ? 'top' : 'system');
    updateHUD();
}

function captureExperiment() {
    return {
        version: 2, savedAt: Date.now(), time: currentTime, selected: selectedPlanet.userData.key,
        view: captureView(),
        camera: Object.fromEntries(['mode','zoom','pitch','yaw','follow','panX','panY'].map(id => [id, atlasUI.view[id]])),
        type: currentStarType, count: currentStarCount, starDistance,
        physics: {
            newtonG: window.G, newtonM1: window.SUN_MASS_SCALE, newtonM2: window.MASS_SCALE,
            newtonR2: window.DISTANCE_SCALE, newtonN1: exponentFraction[0], newtonN2: exponentFraction[1]
        },
        bodies: planets.map(({ userData: d, position }) => ({
            key: d.key, position: position.toArray(), velocity: [d.velocity.x, d.velocity.y, d.velocity.z],
            base: d.baseInitialPosition.toArray(), initial: d.initialPosition.toArray(),
            axis: d.distance, angle: d.initialAngle, period: d.period,
            mass: d.massScale ?? 1, gravity: d.gravityScale ?? 1,
            speed: d.velocityScale ?? 1, size: d.sizeScale ?? 1
        }))
    };
}

function validExperiment(state) {
    if (!state || ![undefined, 2].includes(state.version) || ![1, 2, 3].includes(state.count) || !['sun', 'redDwarf'].includes(state.type)) return false;
    const inRange = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
    if (!inRange(state.time, 0, 1e8) || !inRange(state.starDistance, 50, 500) ||
        !inRange(state.savedAt, 0, 8.64e15) || !state.physics || !Array.isArray(state.bodies)) return false;
    if (Object.keys(state.physics).length !== physicsInputs.length || typeof state.physics !== 'object') return false;
    if (state.version === 2) {
        const c = state.camera, view = state.view;
        if (!c || !['system','top','focus'].includes(c.mode) || typeof c.follow !== 'boolean' ||
            !inRange(c.zoom, .015, 650) || !inRange(c.pitch, -1.57, 1.57) ||
            ![c.yaw, c.panX, c.panY].every(n => inRange(n, -1e9, 1e9))) return false;
        if (!view || !['AU','KM'].includes(view.distanceUnit) ||
            !['1','24','168'].includes(view.step) || !['free','top'].includes(view.cameraMode) ||
            ![...viewButtons, ...viewLayers, 'realTimeMode'].every(id => typeof view[id] === 'boolean') ||
            !viewSliders.every(id => inRange(view[id], +getCachedElement(id).min, +getCachedElement(id).max))) return false;
    }
    for (const id of physicsInputs) {
        const input = getCachedElement(id);
        const value = state.physics[id];
        if (!inRange(value, +input.min, +input.max)) return false;
        const ticks = (value - Number(input.min)) / Number(input.step);
        if (Math.abs(ticks - Math.round(ticks)) > 1e-7) return false;
    }
    const keys = new Set([...Object.keys(planetData), ...['star2', 'star3'].slice(0, state.count - 1)]);
    if (state.version === undefined && !state.bodies.some(b => b?.key === 'moon')) keys.delete('moon');
    if (!keys.has(state.selected) || keys.size !== state.bodies.length) return false;
    const vector = a => Array.isArray(a) && a.length === 3 && a.every(v => inRange(v, -1e37, 1e37));
    return state.bodies.every(b => {
        if (!b || !keys.delete(b.key)) return false;
        const isPlanet = planetData[b.key]?.distance > 0;
        return [b.position, b.velocity, b.initial, b.base].every(vector) &&
            inRange(b.mass, 0.1, 1000) && inRange(b.gravity, 0, 1000) &&
            inRange(b.speed, 0.1, 100) && inRange(b.size, 0.1, 10) &&
            Number.isFinite(b.angle) && Number.isFinite(b.period) &&
            (b.key === 'moon' ? Math.abs(b.axis - planetData.moon.distance) < 1e-9 :
                isPlanet ? inRange(b.axis, 30, 1e37) : b.axis === 0);
    });
}

function restoreExperiment(state) {
    if (!validExperiment(state)) {
        labNotice(tr('Нет доступного сохранения. Текущий опыт оставлен без изменений.'));
        return;
    }
    startPaused();
    resetSimulation();
    setInputValue('starDistanceSlider', state.starDistance);
    if (state.type !== 'sun') setStarType(state.type, false);
    setStarCount(state.count);
    for (const id of physicsInputs) getCachedElement(id).value = state.physics[id];
    getCachedElement('applyPhysics').click();
    currentTime = state.time;
    for (const body of planets) {
        const d = body.userData;
        const saved = state.bodies.find(b => b.key === d.key);
        if (!saved && d.key === 'moon') {
            const earth = orbitCenter(body);
            const offset = orbitPosition(d, d.initialAngle);
            body.position.copy(earth.position).add(offset);
            d.initialPosition.copy(earth.userData.initialPosition).add(offset);
            d.baseInitialPosition.copy(earth.userData.baseInitialPosition).add(offset);
            d.velocity = null;
            continue;
        }
        body.position.fromArray(saved.position);
        d.initialPosition.fromArray(saved.initial);
        d.baseInitialPosition.fromArray(saved.base);
        d.velocity = new Vector3D(...saved.velocity);
        d.initialAngle = saved.angle;
        d.distance = saved.axis;
        d.period = saved.period;
        d.massScale = saved.mass;
        d.mass = d.originalMass * saved.mass;
        d.gravityScale = saved.gravity;
        d.velocityScale = saved.speed;
        d.sizeScale = saved.size;
        body.rotation.y = -((currentTime / d.rotationPeriod * TWO_PI) % TWO_PI);
    }
    initPhysics(false);
    recomputePlanetPeriods();
    createAllPredefinedOrbits();
    applyView(state.view);
    refreshCatalog();
    selectPlanet(planets.find(p => p.userData.key === state.selected));
    if (state.version === 2) atlasUI.restoreCamera(state.camera);
    updateDateTime();
    updateHUD();
    invalidateScene();
    labNotice(tr('Опыт восстановлен на паузе. Начата новая серия измерений.'));
}

function snapshotExperiment() {
    if (starDistanceUpdateTimer) {
        clearTimeout(starDistanceUpdateTimer);
        starDistanceUpdateTimer = null;
        setStarCount(currentStarCount);
    }
    const state = captureExperiment();
    if (validExperiment(state)) return state;
    labNotice(tr('Параметры вышли за пределы сохранения.'));
    return null;
}

function setupPreferences() {
    applyView(readLocal(PREFERENCES_KEY));
    const load = getCachedElement('loadExperiment');
    function showSaved(state) {
        load.disabled = !validExperiment(state);
        load.title = load.disabled ? '' : tr('Сохранено') + ' ' + new Date(state.savedAt).toLocaleString(language === 'en' ? 'en-US' : 'ru-RU');
    }
    showSaved(readLocal(EXPERIMENT_KEY));
    document.addEventListener('languagechange', () => showSaved(readLocal(EXPERIMENT_KEY)));
    getCachedElement('saveExperiment').addEventListener('click', () => {
        const state = snapshotExperiment();
        if (!state) return;
        try {
            localStorage.setItem(EXPERIMENT_KEY, JSON.stringify(state));
            showSaved(state);
            labNotice(tr('Опыт сохранён.'));
        } catch {
            labNotice(tr('Браузер запретил локальное сохранение.'));
        }
    });
    load.addEventListener('click', () => restoreExperiment(readLocal(EXPERIMENT_KEY)));
    getCachedElement('exportExperiment').onclick = () => {
        const state = snapshotExperiment();
        if (state) downloadFile(new Blob([JSON.stringify(state, null, 2)], {type:'application/json'}),
            'SOL-' + state.selected + '-' + (Math.floor(state.time) + 1) + '.json');
    };
    const fileInput = getCachedElement('experimentFile');
    getCachedElement('importExperiment').onclick = () => fileInput.click();
    fileInput.onchange = async () => {
        const file = fileInput.files[0];
        fileInput.value = '';
        if (!file) return;
        let state;
        try {
            if (file.size <= 256 * 1024) state = JSON.parse(await file.text());
        } catch {}
        if (!validExperiment(state)) {
            labNotice(tr('Файл опыта некорректен. Текущий опыт сохранён без изменений.'));
            return;
        }
        restoreExperiment(state);
        saveView();
    };

    const buttons = [...viewButtons, 'unitAU', 'unitKM', 'realTimeBtn', 'resetBtn', 'loadExperiment', 'runScenario'];
    for (const id of buttons) getCachedElement(id).addEventListener('click', saveView);
    for (const id of [...viewSliders, 'timeSpeedInput', 'stepInterval', ...viewLayers]) {
        getCachedElement(id).addEventListener('change', saveView);
    }
}

function saveView() {
    try {
        localStorage.setItem(PREFERENCES_KEY, JSON.stringify(captureView()));
    } catch {
        labNotice(tr('Настройки действуют до закрытия страницы. Хранилище недоступно.'));
    }
}
