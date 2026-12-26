let atlasUI;
let planets = [];
let gridHelper;
let selectedPlanet = null;
let centerOfMassMarker = null;
let simulationActive = true;
let currentStarType = 'sun';
let currentStarCount = 1;
let starDistance = 200;
let starDistanceUpdateTimer = null;

let timeSpeed = 1.0;
let isPaused = false;
let showOrbits = true;
let showLabels = true;
let showTrails = false;
let showGrid = false;
let showVectors = false;
let showCenterOfMass = false;
let currentTime = 0;
let planetSizeScale = 1;
let labelSizeScale = 3;
let activeGraph = null;
let realTimeMode = false;
let timeSpeedBeforeRealTime = 1.0;
let wasPausedBeforeStop = false;
const THEME_STORAGE_KEY = 'solar-system-theme';
let distanceUnit = 'AU';
function updateDistanceUnitNote() {
    const note = document.getElementById('distanceUnitNote');
    if (!note) return;
    if (distanceUnit === 'KM') {
        note.textContent = tr('1 млн км = 1 000 000 км');
    } else {
        note.textContent = tr('1 а.е. ≈ 149 597 871 км');
    }
}



function setSimulationPaused(paused) {
    invalidateScene();
    isPaused = paused;
    document.querySelector('.step-tools').hidden = !paused || !simulationActive;
    if (paused && planets.length) {
        sampleMeasurements();
        updateHUD(true);
        updateDateTime();
    }
    atlasUI?.sync();
    updatePlaybackLabels();
    lastTime = performance.now();
}

function updatePlaybackLabels() {
    document.querySelector('.status-text').textContent = !simulationActive
        ? tr('Симуляция неактивна') : isPaused ? tr('Пауза') : tr('Симуляция активна');
    getCachedElement('pauseBtn').textContent = isPaused ? tr('Играть') : tr('Пауза');
    getCachedElement('stopSimulationBtn').textContent = simulationActive
        ? tr('Остановить симуляцию') : tr('Запустить симуляцию');
}

function applyTheme(themeName) {
    const theme = themeName === 'theme-light' ? 'theme-light' : 'theme-dark';
    const body = document.body;
    if (!body) return;
    body.classList.remove('theme-light', 'theme-dark');
    body.classList.add(theme);
    try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (e) {
        console.warn('Не удалось сохранить тему', e);
    }
}

function initThemeFromStorage() {
    let savedTheme = null;
    try {
        savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    } catch (e) {
        savedTheme = null;
    }
    applyTheme(savedTheme || 'theme-dark');
}

async function initModel(nextStage) {
    document.addEventListener('input', invalidateScene);
    document.addEventListener('click', invalidateScene, true);
    createBodies();
    createGrid();
    createCenterOfMassMarker();
    initVectorVisuals();

    await nextStage('Включаем гравитацию');
    initPhysics();
    recomputePlanetPeriods();

    await nextStage('Расставляем планеты по местам');
    createAllPredefinedOrbits();
    setupAdvancedUI();
}

async function init(nextStage) {
    const [graphics] = await Promise.all([prepareAtlasGraphics(), initModel(nextStage)]);
    atlasUI = setupAtlas(graphics);
    setupStudy();
    setupLab();
    updateDateTime();
    updateHUD();
    await Promise.all([
        nextStage('Добавляем щепотку звездной пыли'),
        atlasUI.compile(),
        document.fonts.ready
    ]);
}

function createBodies() {
    Object.keys(planetData).forEach(planetKey => {
        const data = planetData[planetKey];
        const planet = new THREE.Object3D();
        const initialAngle = (data.trueAnomaly || 0) * Math.PI / 180;
        const orbitFrame = getOrbitFrame(data);
        const initialPos = orbitPosition({ ...data, orbitFrame }, initialAngle);
        if (data.parent) initialPos.add(planets.find(p => p.userData.key === data.parent).position);
        planet.position.copy(initialPos);

        planet.userData = {
            ...data,
            key: planetKey,
            massScale:1, gravityScale:1, velocityScale:1, sizeScale:1,
            initialAngle: initialAngle,
            initialPosition: initialPos.clone(),
            baseInitialPosition: initialPos.clone(),
            originalRadius: data.radius,
            originalMass: data.mass,
            orbitFrame
        };

        planets.push(planet);
    });
}

function orbitCenter(planet) {
    const parent = planet?.userData.parent;
    return (parent && planets.find(p => p.userData.key === parent)) || getNearestStar(planet);
}

function getNearestStar(planet) {
    if (!planet) return null;
    if (planet.userData.distance === 0) return planet;
    if (currentStarCount === 1) return planets[0];
    let nearest = null;
    let nearestDistance = Infinity;
    for (const candidate of planets) {
        if (candidate.userData.distance !== 0) continue;
        const distance = planet.position.distanceToSquared(candidate.position);
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearest = candidate;
        }
    }
    return nearest;
}

function formatEnergyValue(value) {
    if (!Number.isFinite(value)) return '—';
    const absValue = Math.abs(value);
    const formatted = absValue >= 1e3 ? value.toExponential(2) : value.toFixed(2);
    return `${formatted} ${tr('Дж')}`;
}

function formatMomentumValue(value) {
    if (!Number.isFinite(value)) return '—';
    const absValue = Math.abs(value);
    return absValue >= 1e3 ? `${value.toExponential(2)} ${tr('кг·м/с')}` : `${value.toFixed(2)} ${tr('кг·м/с')}`;
}

function getSimulationDaysPerSecond() {
    if (realTimeMode) {
        return 1 / 86400;
    }
    return Math.max(0, timeSpeed * TIME_UNIT_TO_DAYS);
}

function createGrid() {
    gridHelper = new THREE.GridHelper(2000, 20, 0x444444, 0x222222);
    gridHelper.visible = showGrid;
}

function createCenterOfMassMarker() {
    const geometry = new THREE.SphereGeometry(2, 16, 16);
    const material = new THREE.MeshBasicMaterial({
        color: 0xff66ff,
        transparent: true,
        opacity: 1,
        depthTest: false
    });
    centerOfMassMarker = new THREE.Mesh(geometry, material);
    centerOfMassMarker.renderOrder = 5;
    centerOfMassMarker.name = 'centerOfMassMarker';
    centerOfMassMarker.position.copy(centerOfMass);
    centerOfMassMarker.visible = showCenterOfMass;
}

function refreshCatalog() {
    if (selectedPlanet) {
        document.getElementById('selectedTarget').textContent = tr(selectedPlanet.userData.name);
        if (!document.getElementById('planetEditorPanel').classList.contains('hidden')) updatePlanetEditorUI(selectedPlanet);
    }
    atlasUI.catalog();
    refreshStudyControls();
}

function selectPlanet(planet) {
    if (selectedPlanet !== planet) closePlanetEditor();
    selectedPlanet = planet;
    getCachedElement('selectedTarget').textContent = tr(planet.userData.name);
    atlasUI?.sync();
    invalidateScene();
    updateHUD(true);
}

function openPlanetEditor(planet) {
    const panel = document.getElementById('planetEditorPanel');

    selectPlanet(planet);
    panel.classList.remove('hidden');

    if (planet.userData.massScale === undefined) planet.userData.massScale = 1.0;
    if (planet.userData.velocityScale === undefined) planet.userData.velocityScale = 1.0;
    if (planet.userData.sizeScale === undefined) planet.userData.sizeScale = 1.0;
    if (planet.userData.gravityScale === undefined) planet.userData.gravityScale = 1.0;

    updatePlanetEditorUI(planet);
}

function updatePlanetEditorUI(planet) {
        const title = document.getElementById('planetEditorTitle');
        if (title) title.textContent = tr(planet.userData.name);
        const massSlider = document.getElementById('planetMassSlider');
        const massDisplay = document.getElementById('planetMassDisplay');
        const massInput = document.getElementById('planetMassInput');
        const velocitySlider = document.getElementById('planetVelocitySlider');
        const velocityDisplay = document.getElementById('planetVelocityDisplay');
        const velocityInput = document.getElementById('planetVelocityInput');
        const gravitySlider = document.getElementById('planetGravitySlider');
        const gravityDisplay = document.getElementById('planetGravityDisplay');
        const gravityInput = document.getElementById('planetGravityInput');
        const sizeSlider = document.getElementById('planetSizeSlider');
        const sizeDisplay = document.getElementById('planetSizeDisplay');
        const sizeInput = document.getElementById('planetSizeInput');

        const velocitySection = velocitySlider?.closest('.control-section');
        if (velocitySection) {
            if (planet.userData.distance === 0) {
                velocitySection.style.display = 'none';
            } else {
                velocitySection.style.display = 'block';
            }
        }

        if (massSlider && massDisplay) {
            const massValue = planet.userData.massScale ?? 1;
            massSlider.value = Math.min(massValue, 10);
            massDisplay.textContent = massValue.toFixed(1) + 'x';
            if (massInput) massInput.value = massValue.toFixed(1);
        }

        if (velocitySlider && velocityDisplay) {
            const velocityValue = planet.userData.velocityScale ?? 1;
            velocitySlider.value = Math.min(velocityValue, 3);
            velocityDisplay.textContent = velocityValue.toFixed(1) + 'x';
            if (velocityInput) velocityInput.value = velocityValue.toFixed(1);
        }

        if (gravitySlider && gravityDisplay) {
            const gravityValue = planet.userData.gravityScale ?? 1;
            gravitySlider.value = Math.min(gravityValue, 5);
            gravityDisplay.textContent = gravityValue.toFixed(1) + 'x';
            if (gravityInput) gravityInput.value = gravityValue.toFixed(1);
        }

        if (sizeSlider && sizeDisplay) {
            const sizeValue = planet.userData.sizeScale ?? 1;
            sizeSlider.value = Math.min(sizeValue, 3);
            sizeDisplay.textContent = sizeValue.toFixed(1) + 'x';
            if (sizeInput) sizeInput.value = sizeValue.toFixed(1);
        }
}

function closePlanetEditor() {
    getCachedElement('planetEditorPanel').classList.add('hidden');
}

function setupAdvancedUI() {
    const timeSpeedSlider = document.getElementById('timeSpeed');
    const speedDisplay = document.getElementById('speedDisplay');
    const timeSpeedInput = document.getElementById('timeSpeedInput');
    timeSpeedInput.addEventListener('change', () => {
        timeSpeedInput.value = timeSpeed;
    });

    const applyRealTimeMode = (active) => {
        const nextMode = !!active;
        if (nextMode === realTimeMode) return;
        if (nextMode) {
            timeSpeedBeforeRealTime = timeSpeed;
        } else {
            timeSpeed = timeSpeedBeforeRealTime;
        }
        realTimeMode = nextMode;
        document.getElementById('realTimeBtn')?.classList.toggle('active', realTimeMode);
        if (timeSpeedSlider) {
            timeSpeedSlider.disabled = realTimeMode;
            timeSpeedSlider.value = timeSpeed;
        }
        if (timeSpeedInput) {
            timeSpeedInput.disabled = realTimeMode;
            timeSpeedInput.value = realTimeMode ? '' : timeSpeed.toFixed(0);
        }
        speedDisplay.textContent = realTimeMode ? '1:1' : timeSpeed.toFixed(0) + 'x';
        if (isPaused) updateHUD();
    };

    function changeSpeed(value) {
        timeSpeed = Math.max(1, Math.min(Number(timeSpeedSlider.max), Math.round(Number(value) || 1)));
        speedDisplay.textContent = timeSpeed + 'x';
        realTimeMode = false;
        getCachedElement('realTimeBtn').classList.remove('active');
        if (isPaused) updateHUD();
    }
    timeSpeedSlider.addEventListener('input', () => {
        changeSpeed(timeSpeedSlider.value);
        timeSpeedInput.value = timeSpeed;
    });
    timeSpeedInput.addEventListener('input', () => {
        changeSpeed(timeSpeedInput.value);
        timeSpeedSlider.value = timeSpeed;
    });

    const planetVisualSizeSlider = document.getElementById('planetSize');
    const sizeDisplay = document.getElementById('sizeDisplay');
    planetVisualSizeSlider.addEventListener('input', (e) => {
        planetSizeScale = parseFloat(e.target.value);
        sizeDisplay.textContent = planetSizeScale.toFixed(1) + 'x';

    });

    const labelSizeSlider = document.getElementById('labelSize');
    const labelSizeDisplay = document.getElementById('labelSizeDisplay');
    if (labelSizeSlider && labelSizeDisplay) {
        labelSizeSlider.addEventListener('input', (e) => {
            labelSizeScale = parseFloat(e.target.value);
            labelSizeDisplay.textContent = labelSizeScale.toFixed(1) + 'x';
        });
    }

    const vectorScaleSlider = document.getElementById('vectorScale');
    const vectorScaleDisplay = document.getElementById('vectorScaleDisplay');
    if (vectorScaleSlider && vectorScaleDisplay) {
        const initialVectorScale = vectorScaleFactor;
        vectorScaleSlider.value = initialVectorScale.toString();
        vectorScaleDisplay.textContent = initialVectorScale.toFixed(0) + 'x';

        vectorScaleSlider.addEventListener('input', (e) => {
            const scaleValue = parseFloat(e.target.value) || 0;
            setVectorScaleFactor(scaleValue);
            vectorScaleDisplay.textContent = scaleValue.toFixed(1) + 'x';
        });
    }

    const formulaTabs = document.querySelectorAll('.formula-tab');
    const formulaPanels = document.querySelectorAll('.formula-panel');
    if (formulaTabs.length && formulaPanels.length) {
        formulaTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const target = tab.dataset.formula;
                formulaTabs.forEach(btn => btn.classList.remove('active'));
                tab.classList.add('active');
                formulaPanels.forEach(panel => {
                    const key = panel.dataset.formulaPanel;
                    panel.classList.toggle('active', key === target);
                });
            });
        });
    }
    const keplerAInput = document.getElementById('keplerSemiMajorAxis');
    const keplerPeriodValue = document.getElementById('keplerPeriodValue');
    const keplerStatus = document.getElementById('keplerStatus');
    const keplerCalculateBtn = document.getElementById('calculateKepler');
    const keplerApplyBtn = document.getElementById('applyKepler');

    const formatKeplerPeriod = (days) => {
        if (!Number.isFinite(days) || days <= 0) return '—';
        if (days >= EARTH_YEAR * 2) return `${(days / EARTH_YEAR).toFixed(2)} ${tr('лет')}`;
        if (days >= 1) return `${days.toFixed(1)} ${tr('дн')}`;
        return `${(days * 24).toFixed(1)} ${tr('ч')}`;
    };

    const updateKeplerPeriod = () => {
        if (!currentStarCount || selectedPlanet?.userData.parent) {
            setLocalizedText(keplerStatus, () => tr('Для расчёта орбиты вокруг звезды выберите планету.'));
            return null;
        }
        const a = parseFloat(keplerAInput.value);
        if (!Number.isFinite(a) || a < 0.1 || !Number.isFinite(Math.fround(a * AU * 2))) {
            setLocalizedText(keplerPeriodValue, () => '—');
            setLocalizedText(keplerStatus, () => tr('Введите полуось от 0,1 а.е. в пределах точности графики.'));
            return null;
        }
        if (window.DISTANCE_EXPONENT !== 2) {
            setLocalizedText(keplerPeriodValue, () => '—');
            setLocalizedText(keplerStatus, () => tr('Для третьего закона Кеплера установите n = 2.'));
            return null;
        }
        keplerAInput.value = a.toString();

        const star = selectedPlanet && selectedPlanet.userData.distance > 0
            ? getNearestStar(selectedPlanet)
            : planets.find(p => p.userData.distance === 0);
        const { mu, exponent } = star
            ? getOrbitalMu(star.userData, selectedPlanet?.userData.distance > 0 ? selectedPlanet.userData : null)
            : { mu: 1, exponent: 2 };
        const radiusPixels = a * AU;
        let periodDays = NaN;
        if (mu > 0 && radiusPixels > 0) {
            const periodSimUnits = TWO_PI * Math.sqrt(Math.pow(radiusPixels, exponent + 1) / mu);
            periodDays = periodSimUnits * TIME_UNIT_TO_DAYS;
        }
        setLocalizedText(keplerPeriodValue, () => formatKeplerPeriod(periodDays));
        return { a, periodDays };
    };

    keplerCalculateBtn?.addEventListener('click', () => {
        const result = updateKeplerPeriod();
        if (!result) return;
        const { periodDays } = result;
        if (keplerStatus) {
            setLocalizedText(keplerStatus, () => `${tr('Период орбиты ≈')} ${formatKeplerPeriod(periodDays)}.`);
        }
    });

    keplerApplyBtn?.addEventListener('click', () => {
        const result = updateKeplerPeriod();
        if (!result) return;
        const { a, periodDays } = result;
        if (!selectedPlanet || selectedPlanet.userData.distance === 0) {
            if (keplerStatus) {
                setLocalizedText(keplerStatus, () => tr('Выберите планету (не звезду), чтобы применить радиус.'));
            }
            return;
        }

        const data = selectedPlanet.userData;
        const star = getNearestStar(selectedPlanet);
        const center = star ? star.position : new THREE.Vector3();
        const relative = new THREE.Vector3().subVectors(selectedPlanet.position, center);
        const theta = getTrueAnomaly(relative, data);
        const newDistance = a * AU;
        const localPosition = orbitPosition({ ...data, distance: newDistance }, theta);

        const shift = localPosition.clone().sub(relative);
        for (const moon of planets.filter(p => p.userData.parent === data.key)) {
            moon.position.add(shift);
            moon.userData.initialPosition.copy(moon.position);
            moon.userData.baseInitialPosition.copy(moon.position).sub(center);
            moon.userData.velocity = null;
        }
        selectedPlanet.position.copy(center).add(localPosition);
        data.velocityScale = 1;
        data.distance = newDistance;
        data.initialAngle = theta;
        data.initialPosition = selectedPlanet.position.clone();
        data.baseInitialPosition = localPosition.clone();
        if (Number.isFinite(periodDays)) {
            data.period = periodDays;
        }
        delete data.baselineOrbitPeriodDays;
        delete data.baselineSiderealDays;
        delete data.baselineSolarDays;
        delete data.baselineEllipsePerimeterAu;
        data.velocity = null;
        data.acceleration = null;
        initPhysics();
        recomputePlanetPeriods();
        createAllPredefinedOrbits();
        refreshCatalog();
        if (keplerStatus) {
            setLocalizedText(keplerStatus, () => `${tr('Орбита')} ${tr(data.name)}: ${a.toFixed(2)} ${tr('а.е.')}, ${tr('период')} ${formatKeplerPeriod(periodDays)}.`);
        }
    });

    const energyBtn = document.getElementById('calculateEnergy');
    const energyStatus = document.getElementById('energyStatus');
    energyBtn?.addEventListener('click', () => {
        const { kinetic, potential, total } = calculateSystemEnergy();

        const kineticEl = document.getElementById('energyKinetic');
        const potentialEl = document.getElementById('energyPotential');
        const totalEl = document.getElementById('energyTotal');
        if (kineticEl) setLocalizedText(kineticEl, () => formatEnergyValue(kinetic));
        if (potentialEl) setLocalizedText(potentialEl, () => formatEnergyValue(potential));
        if (totalEl) setLocalizedText(totalEl, () => formatEnergyValue(total));
        if (energyStatus) setLocalizedText(energyStatus, () => tr('Энергия пересчитана по текущему состоянию системы.'));
    });

    document.getElementById('pauseBtn').addEventListener('click', () => {
        setSimulationPaused(!isPaused);
    });

    document.getElementById('resetBtn').addEventListener('click', () => {
        resetSimulation();
    });

    document.getElementById('realTimeBtn').addEventListener('click', () => {
        applyRealTimeMode(!realTimeMode);
    });

    document.getElementById('showOrbits').addEventListener('click', (e) => {
        showOrbits = !showOrbits;
        planets.forEach(planet => {
            if (planet.userData.predefinedOrbit) {
                planet.userData.predefinedOrbit.visible = showOrbits;
            }
        });
        e.target.classList.toggle('active', showOrbits);
    });

    document.getElementById('showLabels').addEventListener('click', (e) => {
        showLabels = !showLabels;
        e.target.classList.toggle('active', showLabels);
    });

    document.getElementById('showTrails').addEventListener('click', (e) => {
        showTrails = !showTrails;
        for (const planet of planets) {
            if (showTrails) updateEnhancedTrail(planet, true);
            else if (planet.userData.dynamicOrbit) planet.userData.dynamicOrbit.visible = false;
        }
        e.currentTarget.classList.toggle('active', showTrails);
    });

    document.getElementById('showGrid').addEventListener('click', (e) => {
        showGrid = !showGrid;
        if (gridHelper) gridHelper.visible = showGrid;
        e.target.classList.toggle('active', showGrid);
    });

    const showVectorsBtn = document.getElementById('showVectors');
    if (showVectorsBtn) {
        showVectorsBtn.addEventListener('click', (e) => {
            showVectors = !showVectors;
            updateVectorVisuals();
            e.target.classList.toggle('active', showVectors);
        });
    }

    const centerOfMassBtn = document.getElementById('toggleCenterOfMass');
    if (centerOfMassBtn) {
        centerOfMassBtn.addEventListener('click', (e) => {
            showCenterOfMass = !showCenterOfMass;
            centerOfMassMarker.visible = showCenterOfMass;
            e.target.classList.toggle('active', showCenterOfMass);
        });
    }

    setupAdvancedUIExtraBindings();
    setupGraphControls();
    setupSeriesComparison();

}

function showGraph(id) {
    if (id) sampleMeasurements();
    for (const button of document.querySelectorAll('.graph-buttons button')) {
        const panel = getCachedElement(button.getAttribute('aria-controls'));
        const active = panel.id === id;
        panel.hidden = !active;
        button.classList.toggle('active', active);
        button.setAttribute('aria-expanded', active);
    }
    activeGraph = id;
    getCachedElement('plotLegend').hidden = !id;
    refreshGraph();
    if (id) getCachedElement('graphs').scrollIntoView({block: 'start'});
}

function setupGraphControls() {
    for (const button of document.querySelectorAll('.graph-buttons button')) {
        const panel = getCachedElement(button.getAttribute('aria-controls'));
        button.onclick = () => showGraph(panel.hidden ? panel.id : null);
    }
    for (const group of document.querySelectorAll('.plot-tabs')) {
        const tabs = group.querySelectorAll('button');
        for (const tab of tabs) {
            tab.onclick = () => {
                for (const other of tabs) other.setAttribute('aria-pressed', other === tab);
                refreshGraph();
            };
        }
    }
}

function refreshGraph() {
    if (!activeGraph || !energyHistory.length) return;
    const panel = getCachedElement(activeGraph);
    const ctx = panel.querySelector('canvas').getContext('2d');
    const field = panel.querySelector('[aria-pressed=true]').dataset.plot;
    if (activeGraph === 'orbitGraphPanel') {
        drawOrbitGraph(ctx, field);
    } else if (activeGraph === 'energyGraphPanel') {
        updateEnergyPanelStats();
        const errorField = energyHistory[0].relativeError === null ? 'delta' : 'relativeError';
        const metric = field === 'error' ? errorField : field;
        const symbol = {total:'E', kinetic:'K', potential:'U', delta:'ΔE'};
        const label = metric === 'both' ? 'K, U · '+tr('Дж') : metric === 'relativeError' ? 'ΔE / |E₀|' : symbol[metric] + ', ' + tr('Дж');
        drawMeasurements(ctx, metric, label, '--energy-line');
    } else {
        updateMomentumPanelStats(energyHistory.at(-1));
        const label = field === 'magnitude' ? '|p|' : field;
        drawMeasurements(ctx, field, label + ', ' + tr('кг·м/с'), '--momentum-line');
    }
}

function updateEnergyPanelStats() {
    const sample = energyHistory.at(-1);
    if (!sample) return;
    const { kinetic, potential, total, relativeError, delta } = sample;
    const absolute = relativeError === null;
    getCachedElement('errorLabel').textContent = absolute ? tr('ΔE при E₀ ≈ 0') : 'ΔE / |E₀|';
    getCachedElement('energyError').textContent = absolute ? formatEnergyValue(delta) : relativeError.toExponential(3);
    const kineticEl = document.getElementById('energyKineticValue');
    const potentialEl = document.getElementById('energyPotentialValue');
    const totalEl = document.getElementById('energyTotalValue');
    if (kineticEl) kineticEl.textContent = formatEnergyValue(kinetic);
    if (potentialEl) potentialEl.textContent = formatEnergyValue(potential);
    if (totalEl) totalEl.textContent = formatEnergyValue(total);
}

function updateMomentumPanelStats(momentum) {
    const magnitudeEl = document.getElementById('momentumMagnitudeValue');
    const xEl = document.getElementById('momentumXValue');
    const yEl = document.getElementById('momentumYValue');
    const zEl = document.getElementById('momentumZValue');
    if (!magnitudeEl || !xEl || !yEl || !zEl) return;
    if (!Number.isFinite(momentum?.magnitude)) {
        momentum = calculateSystemMomentum();
    }

    if (!momentum || !Number.isFinite(momentum.magnitude)) {
        magnitudeEl.textContent = '—';
        xEl.textContent = '—';
        yEl.textContent = '—';
        zEl.textContent = '—';
        return;
    }

    magnitudeEl.textContent = formatMomentumValue(momentum.magnitude);
    xEl.textContent = formatMomentumValue(momentum.px);
    yEl.textContent = formatMomentumValue(momentum.py);
    zEl.textContent = formatMomentumValue(momentum.pz);
}

function setupAdvancedUIExtraBindings() {
    document.getElementById('starTypeSun')?.addEventListener('click', () => {
        setStarType('sun');
    });

    document.getElementById('starTypeRedDwarf')?.addEventListener('click', () => {
        setStarType('redDwarf');
    });

    document.getElementById('starCount1')?.addEventListener('click', () => {
        if (currentStarCount !== 1) setStarCount(1);
    });

    document.getElementById('starCount2')?.addEventListener('click', () => {
        if (currentStarCount !== 2) setStarCount(2);
    });

    document.getElementById('starCount3')?.addEventListener('click', () => {
        if (currentStarCount !== 3) setStarCount(3);
    });

    document.getElementById('stopSimulationBtn').addEventListener('click', () => {
        toggleSimulation();
    });

    const unitAU = document.getElementById('unitAU');
    const unitKM = document.getElementById('unitKM');
    const updateUnitButtons = () => {
        unitAU?.classList.toggle('active', distanceUnit === 'AU');
        unitKM?.classList.toggle('active', distanceUnit === 'KM');
        updateDistanceUnitNote();
    };
    if (unitAU && unitKM) {
        unitAU.addEventListener('click', () => {
            distanceUnit = 'AU';
            updateUnitButtons();
            refreshCatalog();
            updateHUD();
        });
        unitKM.addEventListener('click', () => {
            distanceUnit = 'KM';
            updateUnitButtons();
            refreshCatalog();
            updateHUD();
        });
        updateUnitButtons();
    }

    const starDistanceSlider = document.getElementById('starDistanceSlider');
    const starDistanceDisplay = document.getElementById('starDistanceDisplay');
    if (starDistanceSlider && starDistanceDisplay) {
        starDistanceSlider.addEventListener('input', (e) => {
            starDistance = parseFloat(e.target.value);
            starDistanceDisplay.textContent = starDistance + ' px';

            if (currentStarCount > 1) {
                if (starDistanceUpdateTimer) clearTimeout(starDistanceUpdateTimer);
                starDistanceUpdateTimer = setTimeout(() => {
                    starDistanceUpdateTimer = null;
                    setStarCount(currentStarCount);
                }, 60);
            }
        });
    }

    document.getElementById('applyPhysics').addEventListener('click', () => {
        const newtonG = document.getElementById('newtonG');
        const newtonM1 = document.getElementById('newtonM1');
        const newtonM2 = document.getElementById('newtonM2');
        const newtonR2 = document.getElementById('newtonR2');
        const newtonN1 = document.getElementById('newtonN1');
        const newtonN2 = document.getElementById('newtonN2');

        for (const input of [newtonG, newtonM1, newtonM2, newtonR2, newtonN1, newtonN2]) {
            if (!input.value || !input.checkValidity()) {
                input.required = true;
                document.querySelector('[data-formula="newton"]').click();
                input.reportValidity();
                return;
            }
        }
        if (newtonN1 && newtonN2) {
            const parsedN1 = parseFloat(newtonN1.value);
            const parsedN2 = parseFloat(newtonN2.value);
            const n1 = Number.isFinite(parsedN1) ? parsedN1 : 2;
            const n2 = Number.isFinite(parsedN2) && parsedN2 !== 0 ? parsedN2 : 1;
            window.DISTANCE_EXPONENT = n1 / n2;
            exponentFraction = [n1, n2];

            const currentN = document.getElementById('currentN');
            if (currentN) {
                setLocalizedText(currentN, () => `(${tr('степень')} = ${(n1/n2).toFixed(2)})`);
            }
        }

        const [g, m1, m2, r2] = [newtonG, newtonM1, newtonM2, newtonR2].map(input => input.value);
        const currentG = document.getElementById('currentG');
        const currentM1 = document.getElementById('currentM1');
        const currentM2 = document.getElementById('currentM2');
        const currentR2 = document.getElementById('currentR2');

        if (currentG) setLocalizedText(currentG, () => `(${tr('текущее')}: ${g})`);
        if (currentM1) setLocalizedText(currentM1, () => `(${tr('масса ☉')}: ${m1})`);
        if (currentM2) setLocalizedText(currentM2, () => `(${tr('масса планет')}: ${m2})`);
        if (currentR2) setLocalizedText(currentR2, () => `(${tr('множитель r²')}: ${r2})`);

        applyPhysicsParameters(
            parseFloat(newtonG.value) || 1.0,
            parseFloat(newtonM2.value) || 1.0,
            parseFloat(newtonM1.value) || 1.0,
            parseFloat(newtonR2.value) || 1.0
        );
    });

    const closePlanetEditorBtn = document.getElementById('closePlanetEditor');
    if (closePlanetEditorBtn) {
        closePlanetEditorBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            closePlanetEditor();
        });
    }

    const planetMassSlider = document.getElementById('planetMassSlider');
    const planetMassDisplay = document.getElementById('planetMassDisplay');
    const planetMassInput = document.getElementById('planetMassInput');
    if (planetMassSlider && planetMassDisplay) {
        planetMassSlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            planetMassDisplay.textContent = val.toFixed(1) + 'x';
            if (planetMassInput) planetMassInput.value = val.toFixed(1);
        });
    }
    if (planetMassInput) {
        planetMassInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value) || 0.1;
            planetMassDisplay.textContent = val.toFixed(1) + 'x';
            if (val <= 10) planetMassSlider.value = val;
        });
    }

    const planetVelocitySlider = document.getElementById('planetVelocitySlider');
    const planetVelocityDisplay = document.getElementById('planetVelocityDisplay');
    const planetVelocityInput = document.getElementById('planetVelocityInput');
    if (planetVelocitySlider && planetVelocityDisplay) {
        planetVelocitySlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            planetVelocityDisplay.textContent = val.toFixed(1) + 'x';
            if (planetVelocityInput) planetVelocityInput.value = val.toFixed(1);
        });
    }
    if (planetVelocityInput) {
        planetVelocityInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value) || 0.1;
            planetVelocityDisplay.textContent = val.toFixed(1) + 'x';
            if (val <= 3) planetVelocitySlider.value = val;
        });
    }

    const planetGravitySlider = document.getElementById('planetGravitySlider');
    const planetGravityDisplay = document.getElementById('planetGravityDisplay');
    const planetGravityInput = document.getElementById('planetGravityInput');
    if (planetGravitySlider && planetGravityDisplay) {
        planetGravitySlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            planetGravityDisplay.textContent = val.toFixed(1) + 'x';
            if (planetGravityInput) planetGravityInput.value = val.toFixed(1);
        });
    }
    if (planetGravityInput) {
        planetGravityInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value) || 0;
            planetGravityDisplay.textContent = val.toFixed(1) + 'x';
            if (val <= 5) planetGravitySlider.value = val;
        });
    }

    const planetSizeSlider = document.getElementById('planetSizeSlider');
    const planetSizeDisplay = document.getElementById('planetSizeDisplay');
    const planetSizeInput = document.getElementById('planetSizeInput');
    if (planetSizeSlider && planetSizeDisplay) {
        planetSizeSlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            planetSizeDisplay.textContent = val.toFixed(1) + 'x';
            if (planetSizeInput) planetSizeInput.value = val.toFixed(1);
        });
    }
    if (planetSizeInput) {
        planetSizeInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value) || 0.1;
            planetSizeDisplay.textContent = val.toFixed(1) + 'x';
            if (val <= 3) planetSizeSlider.value = val;
        });
    }

    const applyPlanetParamsBtn = document.getElementById('applyPlanetParams');
    if (applyPlanetParamsBtn) {
        applyPlanetParamsBtn.addEventListener('click', () => {
            if (selectedPlanet) {
                const massInput = document.getElementById('planetMassInput');
                const velocityInput = document.getElementById('planetVelocityInput');
                const gravityInput = document.getElementById('planetGravityInput');
                const sizeInput = document.getElementById('planetSizeInput');

                for (const input of [massInput, velocityInput, gravityInput, sizeInput]) {
                    if (input === velocityInput && selectedPlanet.userData.distance === 0) continue;
                    input.required = true;
                    if (!input.reportValidity()) return;
                }
                applyPlanetParameters(
                    selectedPlanet,
                    parseFloat(massInput.value),
                    parseFloat(velocityInput.value),
                    parseFloat(sizeInput.value),
                    parseFloat(gravityInput.value)
                );
                updatePlanetEditorUI(selectedPlanet);
            }
        });
    }

    const resetPlanetParamsBtn = document.getElementById('resetPlanetParams');
    if (resetPlanetParamsBtn) {
        resetPlanetParamsBtn.addEventListener('click', () => {
            if (selectedPlanet) {
                resetPlanetParameters(selectedPlanet);
                initPhysics();
                recomputePlanetPeriods();
                updatePlanetEditorUI(selectedPlanet);
            }
        });
    }

}

function setStarType(type, rebuild = true) {
    if (type === currentStarType || !currentStarCount) return;
    for (const body of planets) if (!body.userData.distance) delete body.userData.mergedRadius;
    currentStarType = type;
    getCachedElement('luminosity').value = type === 'sun' ? 1 : .003;

    document.getElementById('starTypeSun')?.classList.remove('active');
    document.getElementById('starTypeRedDwarf')?.classList.remove('active');

    if (type === 'sun') {
        document.getElementById('starTypeSun')?.classList.add('active');
    } else {
        document.getElementById('starTypeRedDwarf')?.classList.add('active');
    }

    const starData = starTypes[type];
    const sun = planets.find(p => p.userData.distance === 0);

    if (sun && starData) {

        sun.userData.sizeScale = starData.radius / planetData.sun.radius;

        sun.userData.originalMass = starData.mass;
        sun.userData.mass = starData.mass * (sun.userData.massScale || 1.0);
        sun.userData.name = currentStarCount > 1 ? `${starData.name} A` : starData.name;
        sun.userData.radius = starData.radius;
        sun.userData.color = starData.color;

        planets.forEach(other => {
            if (other === sun || other.userData.distance !== 0) return;
            other.userData.originalMass = starData.mass;
            other.userData.mass = starData.mass * (other.userData.massScale || 1.0);
            other.userData.radius = starData.radius;
            other.userData.sizeScale = sun.userData.sizeScale;
            other.userData.color = starData.color;
            const suffix = other.userData.key === 'star3' ? 'C' : 'B';
            other.userData.name = `${starData.name} ${suffix}`;
        });

        if (!rebuild) return;
        const anchor = sun.position;
        planets.forEach(p => {
            if (p.userData.distance > 0) {
                const base = p.userData.baseInitialPosition || p.userData.initialPosition;
                if (base) {
                    p.position.set(base.x + anchor.x, base.y + anchor.y, base.z + anchor.z);
                    p.userData.initialPosition = p.position.clone();
                }
                p.userData.velocity = null;
                p.userData.acceleration = null;
            }
        });

        recomputeStarVelocities();
        initPhysics();
        recomputePlanetPeriods();
        createAllPredefinedOrbits();
        refreshCatalog();

    }
}

function setStarCount(count) {
    if (!currentStarCount) {
        const star = new THREE.Object3D();
        const d = planetData.sun;
        star.userData = {...d,key:'sun',originalMass:d.mass, originalRadius:d.radius, initialAngle:0,
            orbitFrame:getOrbitFrame(d), initialPosition:star.position.clone(), baseInitialPosition:star.position.clone()};
        planets.unshift(star);
    }
    currentStarCount = count;

    document.getElementById('starCount1')?.classList.remove('active');
    document.getElementById('starCount2')?.classList.remove('active');
    document.getElementById('starCount3')?.classList.remove('active');
    document.getElementById(`starCount${count}`)?.classList.add('active');

    const distanceControl = document.getElementById('starDistanceControl');
    if (distanceControl) {
        distanceControl.style.display = count > 1 ? 'block' : 'none';
    }

    const starData = starTypes[currentStarType];
    for (const body of planets) delete body.userData.predictionCenter;
    invalidateScene();

    const starsToRemove = planets.filter(p => p.userData.key?.startsWith('star'));
    starsToRemove.forEach(star => {
        const index = planets.indexOf(star);
        if (index > -1) planets.splice(index, 1);
    });

    const mainStar = planets.find(p => p.userData.key === 'sun');
    if (!mainStar) return;

    if (selectedPlanet && (starsToRemove.includes(selectedPlanet) || !planets.includes(selectedPlanet))) {
        selectedPlanet = mainStar;
        document.getElementById('selectedTarget').textContent = tr(mainStar.userData.name);
    }
    const editorPanel = document.getElementById('planetEditorPanel');
    if (editorPanel && !editorPanel.classList.contains('hidden') &&
        starsToRemove.some(star => document.getElementById('planetEditorTitle')?.textContent.includes(tr(star.userData.name)))) {
        closePlanetEditor();
    }

    const cloneStar = (source, key, name, position) => {
        const clone = source.clone(true);
        clone.userData = Object.assign({}, source.userData, {
            name,
            key,
            distance: 0,
            velocity: new Vector3D(0, 0, 0),
            acceleration: new Vector3D(0, 0, 0),
            initialPosition: position.clone(),
            baseInitialPosition: position.clone(),
            dynamicOrbit: null,
            predefinedOrbit: null
        });
        clone.position.copy(position);

        return clone;
    };

    const previousAnchor = mainStar.position.clone();
    const starName = starData.name;
    if (count === 1) {
        mainStar.position.set(0, 0, 0);
        mainStar.userData.name = starName;
        mainStar.userData.velocity = new Vector3D(0, 0, 0);
        mainStar.userData.acceleration = new Vector3D(0, 0, 0);
        mainStar.userData.initialPosition = mainStar.position.clone();
    } else if (count === 2) {
        mainStar.userData.name = `${starName} A`;
        const massMain = getEffectiveMass(mainStar.userData) || starData.mass || planetData.sun.mass;
        const massStar2 = massMain;
        const r1 = starDistance * (massStar2 / (massMain + massStar2));
        const r2 = starDistance - r1;

        mainStar.position.set(-r1, 0, 0);
        mainStar.userData.initialPosition = mainStar.position.clone();
        mainStar.userData.velocity = new Vector3D(0, 0, 0);
        mainStar.userData.acceleration = new Vector3D(0, 0, 0);

        const star2 = cloneStar(mainStar, 'star2', `${starName} B`, new THREE.Vector3(r2, 0, 0));
        planets.push(star2);
    } else if (count === 3) {
        const angle120 = TWO_PI / 3;
        const radius = starDistance / Math.sqrt(3);

        mainStar.position.set(radius, 0, 0);
        mainStar.userData.name = `${starName} A`;
        mainStar.userData.initialPosition = mainStar.position.clone();
        mainStar.userData.velocity = new Vector3D(0, 0, 0);
        mainStar.userData.acceleration = new Vector3D(0, 0, 0);

        const star2 = cloneStar(mainStar, 'star2', `${starName} B`, new THREE.Vector3(
            radius * Math.cos(angle120), 0, radius * Math.sin(angle120)
        ));
        planets.push(star2);

        const star3 = cloneStar(mainStar, 'star3', `${starName} C`, new THREE.Vector3(
            radius * Math.cos(2 * angle120), 0, radius * Math.sin(2 * angle120)
        ));
        planets.push(star3);
    }

    const newAnchor = mainStar.position.clone();
    const anchorDelta = new THREE.Vector3().subVectors(newAnchor, previousAnchor);
    if (anchorDelta.lengthSq() > 0) {
        planets.forEach(p => {
            if (p.userData.distance > 0) {
                p.position.add(anchorDelta);
                if (p.userData.initialPosition) {
                    p.userData.initialPosition.add(anchorDelta);
                }
            }
        });
    }

    recomputeStarVelocities();
    planets.forEach(p => {
        if (p.userData.distance > 0) {
            p.userData.velocity = null;
            p.userData.acceleration = null;
        }
    });

    initPhysics();
    recomputePlanetPeriods();

    refreshCatalog();
    initVectorVisuals();
    updateVectorVisuals();
    createAllPredefinedOrbits();
}

function boostSystem(planet, change) {
    for (const body of planets) {
        if (body !== planet && body.userData.parent !== planet.userData.key) continue;
        const velocity = body.userData.velocity;
        if (!velocity) continue;
        velocity.x += change.x;
        velocity.y += change.y;
        velocity.z += change.z;
    }
}

function scalePlanetVelocity(planet, ratio) {
    const data = planet.userData;
    if (!data.velocity || !Number.isFinite(ratio) || ratio <= 0) return;
    const star = orbitCenter(planet);
    const starVelocity = star?.userData.velocity || { x: 0, y: 0, z: 0 };

    const change = new THREE.Vector3().subVectors(data.velocity, starVelocity).multiplyScalar(ratio - 1);
    boostSystem(planet, change);
    data.acceleration = null;
}

function applyPlanetParameters(planet, massScale, velocityScale, sizeScale, gravityScale = 1.0) {
    invalidateScene();
    const isSun = planet.userData.distance === 0;
    const data = planet.userData;

    const sanitize = (value, fallback, max) =>
        (Number.isFinite(value) && value > 0) ? Math.min(value, max) : fallback;
    massScale = sanitize(massScale, 1, 1000);
    velocityScale = sanitize(velocityScale, 1, 100);
    sizeScale = sanitize(sizeScale, 1, 10);
    gravityScale = gravityScale === 0 ? 0 : sanitize(gravityScale, 1, 1000);

    const oldMass = data.mass;
    const oldMassScale = data.massScale ?? 1.0;
    const oldVelocityScale = data.velocityScale ?? 1.0;
    const oldGravityScale = data.gravityScale ?? 1.0;

    data.massScale = massScale;
    data.mass = data.originalMass * massScale;
    data.sizeScale = sizeScale;
    data.gravityScale = gravityScale;
    if (!isSun) {
        data.velocityScale = velocityScale;
    }

    const physicsChanged = (oldMassScale !== massScale) ||
        (oldVelocityScale !== velocityScale && !isSun) ||
        (oldGravityScale !== gravityScale);

    if (isSun && gravityScale && (oldMass !== data.mass || oldGravityScale !== gravityScale)) {
        planets.forEach(p => {
            if (p.userData.distance > 0) {
                p.userData.velocity = null;
                p.userData.acceleration = null;
            }
        });
        recomputeStarVelocities();
    }

    if (!isSun && oldVelocityScale !== velocityScale) {
        if (!data.velocity) initPhysics();
        scalePlanetVelocity(planet, velocityScale / oldVelocityScale);
    }

    updateFacts();
    if (physicsChanged) {
        showTrails = true;
        document.getElementById('showTrails').classList.add('active');
        initPhysics();
        recomputePlanetPeriods();
    }
}

function resetPlanetParameters(planet) {
    if (planet.userData.originalMass) {
        planet.userData.mass = planet.userData.originalMass;
    }

    planet.userData.massScale = 1.0;
    planet.userData.velocityScale = 1.0;
    planet.userData.gravityScale = 1.0;

    const baseRadius = planet.userData.originalRadius || planet.userData.radius || 1;
    planet.userData.sizeScale = (planet.userData.radius || baseRadius) / baseRadius;

    for (const body of planets) {
        if (body !== planet && body.userData.parent !== planet.userData.key) continue;
        body.userData.velocity = null;
        body.userData.acceleration = null;
    }

    if (planet.userData.distance === 0) {
        for (const body of planets) {
            if (body.userData.distance > 0) body.userData.velocity = null;
        }
        recomputeStarVelocities();
    }
}

function recomputeStarVelocities() {
    const stars = planets.filter(p => p.userData.distance === 0);
    if (stars.length < 2) return;
    const sunMassBase = planetData?.sun?.mass || 1;
    const distanceScale = Math.abs(window.DISTANCE_SCALE || 1) || 1;
    const exponent = window.DISTANCE_EXPONENT;

    const axisY = new THREE.Vector3(0, 1, 0);

    if (stars.length === 2) {
        const [s1, s2] = stars;
        const m1 = getInertialMass(s1.userData) || sunMassBase;
        const m2 = getInertialMass(s2.userData) || sunMassBase;
        const { mu } = getOrbitalMu(s1.userData, s2.userData);
        const sep = new THREE.Vector3().subVectors(s2.position, s1.position);
        const dRaw = sep.length();
        const softeningRaw = STAR_SOFTENING / Math.sqrt(Math.abs(distanceScale) || 1);
        const d = Math.max(softeningRaw, dRaw || 1);
        const r1 = dRaw * (m2 / (m1 + m2));
        const r2 = dRaw - r1;
        const velDir = new THREE.Vector3().crossVectors(sep, axisY).normalize();
        if (!velDir.lengthSq()) velDir.set(0, 0, 1);
        const omega = Math.sqrt(mu / (Math.pow(d, exponent) * (dRaw || 1)));
        const v1 = omega * r1;
        const v2 = omega * r2;
        s1.userData.velocity = new Vector3D(velDir.x * v1, velDir.y * v1, velDir.z * v1);
        s2.userData.velocity = new Vector3D(-velDir.x * v2, -velDir.y * v2, -velDir.z * v2);
        s1.userData.acceleration = new Vector3D(0, 0, 0);
        s2.userData.acceleration = new Vector3D(0, 0, 0);
    } else {
        const totalMass = stars.reduce((sum, s) => sum + (getInertialMass(s.userData) || sunMassBase), 0);
        if (totalMass <= 0) return;
        const bary = new THREE.Vector3();
        stars.forEach(s => {
            const m = getInertialMass(s.userData) || sunMassBase;
            bary.addScaledVector(s.position, m);
        });
        bary.divideScalar(totalMass);

        const omegas = [];
        stars.forEach(star => {
            let ax = 0;
            let ay = 0;
            let az = 0;
            stars.forEach(other => {
                if (other === star) return;
                const dx = other.position.x - star.position.x;
                const dy = other.position.y - star.position.y;
                const dz = other.position.z - star.position.z;
                const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (distance < 1) return;
                const scaledDistance = distance * Math.sqrt(distanceScale);
                const effectiveDistance = scaledDistance < STAR_SOFTENING ? STAR_SOFTENING : scaledDistance;
                const otherMassRel = (getEffectiveMass(other.userData) || sunMassBase) / sunMassBase;
                const magnitude = getGravityConstant() * otherMassRel * (star.userData.gravityScale ?? 1) / Math.pow(effectiveDistance, exponent);
                ax += (dx / distance) * magnitude;
                ay += (dy / distance) * magnitude;
                az += (dz / distance) * magnitude;
            });

            const rel = new THREE.Vector3().subVectors(star.position, bary);
            const r = rel.length();
            if (r === 0 || !Number.isFinite(ax)) {
                omegas.push(0);
                return;
            }
            const inward = -(ax * rel.x + ay * rel.y + az * rel.z) / r;
            omegas.push(Math.max(0, inward / r));
        });

        const averageOmegaSq = omegas.reduce((sum, value) => sum + value, 0) / Math.max(omegas.length, 1);
        const omega = Math.sqrt(Math.max(averageOmegaSq, 0));

        stars.forEach(star => {
            const rel = new THREE.Vector3().subVectors(star.position, bary);
            const r = rel.length();
            if (r === 0) {
                star.userData.velocity = new Vector3D(0, 0, 0);
                return;
            }
            const velDir = new THREE.Vector3().crossVectors(rel, axisY).normalize();
            if (!velDir.lengthSq()) velDir.set(0, 0, 1);
            const speed = omega * r;
            star.userData.velocity = new Vector3D(velDir.x * speed, velDir.y * speed, velDir.z * speed);
            star.userData.acceleration = new Vector3D(0, 0, 0);
        });
    }
}

function applyPhysicsParameters(newG, newMassScale, newSunMassScale = 1.0, newDistanceScale = 1.0) {
    const positive = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);
    window.G = positive(newG, 1);
    window.MASS_SCALE = positive(newMassScale, 1);
    window.SUN_MASS_SCALE = positive(newSunMassScale, 1);
    window.DISTANCE_SCALE = positive(newDistanceScale, 1);

    showTrails = true;
    getCachedElement('showTrails').classList.add('active');
    clearTrails();

    planets.forEach(planet => {
        if (planet.userData.distance > 0 && orbitCenter(planet)) {
            planet.userData.velocity = null;
            planet.userData.acceleration = null;
        }
    });

    recomputeStarVelocities();
    initPhysics();
    recomputePlanetPeriods();

    createAllPredefinedOrbits();

    refreshCatalog();
}

function toggleSimulation() {
    simulationActive = !simulationActive;
    getCachedElement('pauseBtn').disabled = !simulationActive;
    if (!simulationActive) wasPausedBeforeStop = isPaused;
    setSimulationPaused(simulationActive ? wasPausedBeforeStop : true);
}

let sceneDirty = true;
function invalidateScene() {
    sceneDirty = true;
}

let lastTime = performance.now();
const MAX_FRAME_DELTA_MS = 50;
const HUD_UPDATE_INTERVAL_MS = 100;
const DATE_UPDATE_INTERVAL_MS = 250;
let hudAccumulator = 0;
let dateAccumulator = 0;

function animate() {
    requestAnimationFrame(animate);

    const now = performance.now();
    const rawDelta = now - lastTime;
    lastTime = now;
    const deltaTime = Math.min(Math.max(rawDelta, 0), realTimeMode ? 1000 : MAX_FRAME_DELTA_MS);

    if (!isPaused && deltaTime > 0) {
        updatePhysics(deltaTime);
    }

    if (isPaused && !sceneDirty) return;
    sceneDirty = false;
    if (isPaused) {
        atlasUI.render();
        return;
    }

    hudAccumulator += deltaTime;
    dateAccumulator += deltaTime;
    if (hudAccumulator >= HUD_UPDATE_INTERVAL_MS) {
        hudAccumulator = 0;
        updateHUD();
    }
    if (dateAccumulator >= DATE_UPDATE_INTERVAL_MS) {
        dateAccumulator = 0;
        updateDateTime();
    }

    atlasUI.render();
}

window.addEventListener('resize', () => {
    if (!atlasUI) return;
    refreshGraph();
});

// Composited transforms keep the indicator moving during synchronous scene setup.
function createLoadingIndicator(progress) {
    const halves = progress.querySelectorAll('.progress-half span');
    const digits = progress.querySelector('.progress-text span');
    digits.textContent = Array.from({length: 101}, (_, n) => n + '%').join('\n');
    let animations = [];
    let from = 0, to = 0;

    function current() {
        if (!animations.length) return 0;
        const fraction = animations[0].effect.getComputedTiming().progress ?? 0;
        return from + (to - from) * fraction;
    }

    function fillTo(value, duration, easing = 'linear') {
        if (value <= to) return;
        from = current();
        to = value;
        for (const animation of animations) animation.cancel();
        const options = {duration, easing, fill: 'both'};
        const points = from < 50 && to > 50 ? [from, 50, to] : [from, to];
        animations = Array.from(halves, (half, index) => {
            const frames = points.map(point => {
                const angle = Math.min(50, Math.max(0, point - 50 * index)) * 3.6;
                return {offset: (point - from) / (to - from), transform: `rotate(${angle}deg)`};
            });
            return half.animate(frames, options);
        });
        const first = Math.floor(from);
        animations.push(digits.animate([
            {transform: `translateY(-${first * 100}%)`, easing: `steps(${to - first})`},
            {transform: `translateY(-${to * 100}%)`}
        ], options));
        return animations[0];
    }

    function updateAccessibility() {
        const value = String(Math.floor(current()));
        if (progress.getAttribute('aria-valuenow') !== value) progress.setAttribute('aria-valuenow', value);
        if (progress.isConnected && !progress.hidden && value !== '100') requestAnimationFrame(updateAccessibility);
    }
    requestAnimationFrame(updateAccessibility);
    return {fillTo, current, finish: () => animations.forEach(animation => animation.finish())};
}

async function loadSimulation(screen) {
    const speed = 1.68;
    const minCaptionMs = 375;
    const title = screen.querySelector('.loading-title');
    const progress = screen.querySelector('.progress-container');
    const indicator = createLoadingIndicator(progress);
    const nextFrame = () => new Promise(requestAnimationFrame);
    let skipAnimation = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let fade;
    function skipIntro() {
        skipAnimation = true;
        indicator.finish();
        fade?.finish();
    }
    screen.style.setProperty('--intro-speed', speed);
    screen.onclick = skipIntro;
    screen.oncancel = event => {
        event.preventDefault();
        skipIntro();
    };

    let captionSince = performance.now();
    async function nextStage(text) {
        while (!skipAnimation && performance.now() - captionSince < minCaptionMs) {
            await nextFrame();
        }
        title.textContent = tr(text);
        captionSince = performance.now();
        await nextFrame();
        if (!skipAnimation) await nextFrame();
    }

    // Keep a single compositor animation running through scene and texture setup.
    indicator.fillTo(98, skipAnimation ? 0 : 3500, 'cubic-bezier(.32,.48,.53,1)');
    await nextFrame();
    if (!skipAnimation) await nextFrame();
    await init(nextStage);
    await nextStage('И немного тёмной материи');
    atlasUI.render();
    await nextFrame();
    const remaining = Math.max(minCaptionMs - (performance.now() - captionSince),
                               (100 - indicator.current()) * 20);
    const lastFill = indicator.fillTo(100, skipAnimation ? 0 : remaining);
    if (!skipAnimation) await lastFill.finished;
    progress.setAttribute('aria-valuenow', '100');
    screen.classList.add('ready');
    await nextStage('Готово');
    if (!skipAnimation) {
        fade = screen.animate([{opacity: 1}, {opacity: 0}], {
            duration: 1000 / speed, easing: 'ease-out', fill: 'forwards'
        });
        await fade.finished;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const screen = document.getElementById('loadingScreen');
    screen.showModal();
    initThemeFromStorage();
    document.addEventListener('languagechange', updatePlaybackLabels);
    try {
        initLanguage();
        if (typeof surfaceMaps === 'undefined') throw new Error(tr('Не удалось загрузить карты планет'));
        await loadSimulation(screen);
        screen.remove();
        lastTime = performance.now();
        animate();
    } catch (error) {
        console.error('Ошибка инициализации симуляции:', error);
        screen.querySelector('.progress-container').hidden = true;
        screen.querySelector('.loading-title').textContent = tr('Ошибка инициализации') + ': ' + error.message;
    }
});
