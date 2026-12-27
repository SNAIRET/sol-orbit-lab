const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../vendor/three-r128/three.min.js');

function model(keys = ['sun', 'earth']) {
    const context = vm.createContext({
        THREE, performance, keys, addEventListener() {},
        document: { addEventListener() {} }
    });
    context.window = context;
    const run = code => vm.runInContext(code, context);
    for (const file of ['language', 'physics-utils', 'simulation-params', 'simulation', 'measurements', 'study', 'atlas-scene', 'main']) {
        run(fs.readFileSync(path.join(__dirname, '../js', file + '.js'), 'utf8'));
    }
    run(`
        const realRestart = restartMeasurements, realRecord = recordEnergySample;
        restartMeasurements = recordEnergySample = () => {};
        createBodies(keys ?? undefined);
        const star = planets[0], earth = planets.find(p => p.userData.key === 'earth');
        initPhysics();
        recomputePlanetPeriods();
    `);
    return run;
}

function near(actual, expected, tolerance) {
    assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected} ± ${tolerance}`);
}

test('Earth starts at its January position, solar day is about 24 h', () => {
    const run = model();
    near(run('earth.position.length()/AU'), 0.9833, 0.0001);
    near(run('earth.position.x/AU'), -0.17367, 0.0001);
    near(run('earth.userData.currentPeriodDays'), 365.25, 0.01);
    near(run('getSolarDayLengthDays(earth)*24'), 24, 0.0001);
    assert.equal(run('computeSolarDayLength(10,10)'), Infinity);
    near(run('computeSolarDayLength(-243,224.7,-1)'), 116.75, 0.1);
});

test('planetary barycentres and satellite orbits recover their catalogue elements', () => {
    const run = model(null);
    for (const [actualAxis, axis, actualE, e] of run(`planets.slice(1).map(p => {
        const stats = estimateOrbit(p);
        return [stats.semiMajorAxis, p.userData.distance, stats.eccentricity, p.userData.eccentricity];
    })`)) {
        near(actualAxis, axis, 1e-7);
        near(actualE, e, 1e-9);
    }
});

test('the catalogue sets both position and velocity of each planet–moon barycentre', () => {
    const run = model(null);
    const errors = run(`
        const errors = [];
        for (const date of ['1800-01-02', '2025-01-01', '2050-12-31']) {
            setEpoch(date);
            planets = [];
            createBodies();
            initPhysics();
            for (const key of ['earth', 'jupiter']) {
                const body = findBody(key);
                const members = planets.filter(p => p === body || p.userData.parent === key);
                const mass = members.reduce((sum, p) => sum + p.userData.mass, 0);
                const center = new THREE.Vector3(), speed = new THREE.Vector3();
                for (const p of members) {
                    center.addScaledVector(p.position, p.userData.mass / mass);
                    speed.addScaledVector(p.userData.velocity, p.userData.mass / mass);
                }
                speed.sub(findBody('sun').userData.velocity);
                const d = body.userData, e = d.eccentricity, theta = d.initialAngle;
                const target = orbitPosition(d, theta);
                const mu = 1 + mass / planetData.sun.mass;
                const expected = new THREE.Vector3(-Math.sin(theta), 0, e + Math.cos(theta))
                    .multiplyScalar(Math.sqrt(mu/(d.distance*(1-e*e)))).applyQuaternion(d.orbitFrame);
                errors.push([center.distanceTo(target), speed.distanceTo(expected)]);
            }
        }
        errors;
    `);
    for (const [position, velocity] of errors) {
        near(position, 0, 1e-11);
        near(velocity, 0, 1e-15);
    }
});

test('SI acceleration and potential use the same solar GM and Newtonian constant', () => {
    const run = model();
    const [acceleration, energy, mass] = run(`
        earth.position.set(AU, 0, 0);
        recomputeAccelerations();
        [earth.userData.acceleration.magnitude()*METERS_PER_PIXEL/(TIME_UNIT_TO_DAYS*86400)**2,
            calculateSystemEnergy().potential, earth.userData.mass]
    `);
    const gm = 1.3271244004127942e20;
    near(acceleration / (gm / 149597870700**2), 1, 1e-13);
    near(energy / (-gm * mass / 149597870700), 1, 1e-13);
    near(mass * 6.67430e-11 / 3.98600435507e14, 1, 1e-13);
});

test('real-time mode uses the same increment for date and motion', () => {
    const run = model();
    run('timeSpeed=1000; realTimeMode=true; const before=earth.position.clone(); updatePhysics(1000)');
    near(run('currentTime * 86400'), 1, 1e-10);
    near(run('earth.position.distanceTo(before)*METERS_PER_PIXEL'), 30290, 50);
});

test('escape trajectory and non-Newtonian forces have no Kepler year', () => {
    const run = model();
    run('scalePlanetVelocity(earth,2); recomputePlanetPeriods()');
    assert.equal(run('earth.userData.currentPeriodDays'), null);
    assert.equal(run('getSolarDayLengthDays(earth)'), null);
    run('scalePlanetVelocity(earth,0.5); DISTANCE_EXPONENT=1; recomputePlanetPeriods()');
    assert.equal(run('earth.userData.currentPeriodDays'), null);
});

test('predicted ellipses are continuous and close exactly, escape paths stay open', () => {
    const run = model();
    run(`
        showTrails = true;
        scalePlanetVelocity(earth,.55);
        updateEnhancedTrail(earth,true);
        const line = earth.userData.dynamicOrbit;
        const path = line.geometry.getAttribute('position');
        function endpointGap() {
            const last = line.geometry.drawRange.count - 1;
            return new THREE.Vector3().fromBufferAttribute(path,0)
                .distanceTo(new THREE.Vector3().fromBufferAttribute(path,last));
        }
    `);
    assert.equal(run('line.material.type'), 'LineBasicMaterial');
    assert.equal(run('endpointGap()'), 0);
    assert.ok(run(`(() => {
        const {semiMajorAxis:a, eVec} = calculateOrbitEllipse(earth);
        const focus = eVec.multiplyScalar(-2*a);
        const p = new THREE.Vector3();
        for (let i=0; i<path.count; i++) {
            p.fromBufferAttribute(path,i);
            if (Math.abs(p.length()+p.distanceTo(focus)-2*a)>1e-4) return false;
        }
        return true;
    })()`));
    run('scalePlanetVelocity(earth,4); updateEnhancedTrail(earth,true)');
    assert.ok(run('endpointGap() > AU && path.array.every(Number.isFinite)'));
    run('DISTANCE_EXPONENT=1.8; updateEnhancedTrail(earth,true)');
    assert.ok(run('endpointGap() > 0 && path.array.every(Number.isFinite)'));
});

test('modified attraction preserves action and reaction and matches potential', () => {
    const run = model();
    for (const exponent of [1, 1.5, 2, 3]) {
        run(`DISTANCE_EXPONENT=${exponent}; DISTANCE_SCALE=1.7; G=2;
            star.userData.gravityScale=0.8; earth.userData.gravityScale=3;
            earth.userData.velocity=null; initPhysics();`);
        const [forceRatio, derivativeRatio] = run(`(() => {
            const a=star.userData, b=earth.userData;
            const force=b.acceleration.x * getInertialMass(b);
            const h=0.0001, x=earth.position.x;
            earth.position.x=x+h;
            const plus=calculateSystemEnergy().potential;
            earth.position.x=x-h;
            const minus=calculateSystemEnergy().potential;
            earth.position.x=x;
            const {metersPerPixel,secondsPerTimeUnit}=getSimulationUnitScales();
            return [a.acceleration.x*getInertialMass(a)/force,
                (minus-plus)/(2*h*force*(metersPerPixel/secondsPerTimeUnit)**2)];
        })()`);
        near(forceRatio, -1, 1e-12);
        near(derivativeRatio, 1, 1e-7);
    }
});

test('edits change forces without resetting velocities or imparting impulses to other bodies', () => {
    const run = model(['sun','earth','moon']);
    run(`
        document.getElementById = () => ({classList: {add() {}}});
        updateFacts = refreshCatalog = () => {};
        const moon = findBody('moon');
        updatePhysics(0, 2);
        const snapshot = () => planets.flatMap(p => {
            const v = p.userData.velocity;
            return [...p.position.toArray(), v.x, v.y, v.z];
        });
        const before = snapshot();
        const a0 = star.userData.acceleration.magnitude();
        applyPlanetParameters(star, 2, 1, 1);
    `);
    assert.deepEqual(run('snapshot()'), run('before'));
    run('applyPlanetParameters(star, 2, 1, 1, .25)');
    near(run('star.userData.acceleration.magnitude()/a0'), .25, 1e-13);
    assert.deepEqual(run('snapshot()'), run('before'));
    run('resetPlanetParameters(star); initPhysics(false); applyPhysicsParameters(2, 1, .5, 1)');
    near(run('star.userData.acceleration.magnitude()/a0'), 2, 1e-13);
    assert.deepEqual(run('snapshot()'), run('before'));
    run(`
        applyPlanetParameters(moon, 1, 1.1, 1);
        const edited = snapshot();
        applyPlanetParameters(earth, 1.5, .8, 1);
        resetPlanetParameters(earth);
        initPhysics(false);
    `);
    for (const change of run('snapshot().map((value, i) => value - edited[i])')) near(change, 0, 1e-14);
});

test('one year in the full system preserves energy and centre of mass', t => {
    const run = model(null);
    const [drift, displacement, days] = run(`(() => {
        const initial = calculateSystemEnergy().total, origin = centerOfMass.clone();
        timeSpeed = 1000;
        let worst = 0;
        for (let frame = 0; frame < 700 && currentTime < 365.25; frame++) {
            updatePhysics(50);
            worst = Math.max(worst, Math.abs(calculateSystemEnergy().total / initial - 1));
        }
        return [worst, origin.distanceTo(centerOfMass)/AU, currentTime];
    })()`);
    t.diagnostic(`max relative energy error ${drift}, barycentre drift ${displacement} au`);
    assert.ok(days >= 365.25 && days < 366);
    assert.ok(drift < 1e-7);
    assert.ok(displacement < 1e-12);
});

test('equal stars orbit the barycentre with full mutual gravity', () => {
    const run = model(['sun']);
    const [speed, acceleration, momentum] = run(`
        star.position.x = -100;
        const second = new THREE.Object3D();
        second.userData = { ...planetData.sun, key: 'star2' };
        second.position.x = 100;
        planets.push(second);
        recomputeStarVelocities();
        initPhysics();
        [star.userData.velocity.magnitude(), star.userData.acceleration.x, calculateSystemMomentum().magnitude]
    `);
    near(speed, 0.05, 1e-14);
    near(acceleration, 1 / 200 ** 2, 1e-14);
    near(momentum, 0, 1e-10);
});

test('non-contacting close binary stars follow the same force and potential as planets', () => {
    const run = model(['sun']);
    run(`
        const twin = new THREE.Object3D();
        twin.userData = { ...planetData.sun, key: 'star2' };
        twin.position.x = 10;
        planets.push(twin);
        recomputeStarVelocities();
        initPhysics();
    `);
    near(run('star.userData.acceleration.x'), .01, 1e-14);
    near(run('star.userData.velocity.magnitude()**2'), .05, 1e-14);
    near(run('calculateSystemEnergy().potential/calculateSystemEnergy().kinetic'), -2, 1e-12);
    run('updatePhysics(0, TWO_PI*Math.sqrt(10**3/2)*TIME_UNIT_TO_DAYS)');
    near(run('star.position.distanceTo(twin.position)'), 10, .001);
});

test('fast, non-colliding flyby resolves the transverse gravitational impulse', () => {
    const run = model(['sun','venus','earth']);
    const [delta, expected, elapsed] = run(`
        removeBody(star);
        const venus = findBody('venus');
        venus.position.set(0,0,0);
        earth.position.set(-1,.04,0);
        venus.userData.velocity.set(0,0,0);
        earth.userData.velocity.set(1,0,0);
        initPhysics(false);
        const mu = getOrbitalMu(earth.userData,venus.userData).mu;
        const direction = () => earth.position.clone().sub(venus.position).normalize().x;
        const initialX = direction();
        updatePhysics(0, 2*TIME_UNIT_TO_DAYS);
        // The x component of v × h / μ − r̂ is conserved, with h_z = −0.04.
        [earth.userData.velocity.y - venus.userData.velocity.y,
            (direction()-initialX)*mu/(-.04), currentTime/TIME_UNIT_TO_DAYS]
    `);
    near(elapsed, 2, 1e-12);
    near(delta / expected, 1, .002);
});

test('10000x advances the full system through a 50 ms frame without dropping time', () => {
    const run = model(null);
    run('timeSpeed = 10000; updatePhysics(50)');
    assert.equal(run('stepLimited'), false);
    near(run('currentTime'), run('500 * TIME_UNIT_TO_DAYS'), 1e-12);
});

test('step budget limits both the orbit and the clock', () => {
    const run = model();
    const [days, expected, limited] = run(`
        const duration = MAX_SUBSTEPS * MAX_SUBSTEP_DT;
        timeSpeed = 1000;
        updatePhysics(1000);
        [currentTime, duration * TIME_UNIT_TO_DAYS, stepLimited]
    `);
    assert.equal(limited, true);
    near(days, expected, 1e-12);
});

test('manual steps ignore playback speed and use bounded Verlet substeps', () => {
    const oneStep = model();
    const sevenSteps = model();
    oneStep('realTimeMode=true; updatePhysics(0, 7)');
    sevenSteps('timeSpeed=1000; for (let i=0;i<7;i++) updatePhysics(0, 1)');
    assert.equal(oneStep('currentTime'), 7);
    assert.equal(sevenSteps('currentTime'), 7);
    assert.equal(oneStep('stepLimited'), false);
    near(oneStep('earth.position.distanceTo(earth.userData.initialPosition)/AU'), 0.122, 0.001);
    for (const axis of ['x', 'y', 'z']) {
        near(oneStep('earth.position.' + axis), sevenSteps('earth.position.' + axis), 1e-7);
    }
    oneStep('updatePhysics(0, 1/24)');
    near(oneStep('currentTime'), 7 + 1/24, 1e-12);
});

test('energy drift uses a signed difference and an absolute denominator', () => {
    const run = model();
    const drift = run('makeMeasurement(0, {total:-9}, {}, {total:-10, kinetic:10, potential:-20})');
    assert.equal(drift.relativeError, 0.1);
    const zero = run('makeMeasurement(0, {total:3}, {}, {total:0, kinetic:10, potential:-10})');
    assert.equal(zero.delta, 3);
    assert.equal(zero.relativeError, null);
});

test('measurements use a fixed reference through rollover and export one CSV row per time', () => {
    const run = model();
    run(`
        getCachedElement = () => ({});
        recordEnergySample = realRecord;
        realRestart();
        const initial = energyHistory[0].total;
        for(let i=0; i<725; i++) updatePhysics(0, 1/24);
        sampleMeasurements();
    `);
    assert.equal(run('energyHistory.length'), 720);
    assert.equal(run('energyBaseline.total === initial'), true);
    assert.equal(run('energyHistory.at(-1).delta === energyHistory.at(-1).total - initial'), true);
    const rows = run('measurementsCsv(energyHistory)').trim().split(/\r?\n/);
    assert.equal(rows.length, 721);
    assert.equal(rows[0].split(',').length, 10);
    assert.ok(rows.slice(1).every(row => row.split(',').length === 10 && !/NaN|Infinity/.test(row)));
    near(Number(rows.at(-1).split(',')[0]), 725/24, 1e-10);
    run('realRestart()');
    assert.equal(run('energyHistory.length'), 1);
    assert.equal(run('energyHistory[0].relativeError'), 0);
});

test('the Moon is bound to Earth and returns after one sidereal month', () => {
    const run = model(null);
    const [period, ratio, min, max, samples] = run(`(() => {
        const moon = planets.find(p => p.userData.key === 'moon');
        const start = moon.position.clone().sub(earth.position);
        const period = calculateOrbitEllipse(moon).periodDays;
        let min = Infinity, max = 0;
        for (let i = 0; i < 110; i++) {
            updatePhysics(0, 27.322 / 110);
            const km = earth.position.distanceTo(moon.position)*METERS_PER_PIXEL/1000;
            min = Math.min(min, km);
            max = Math.max(max, km);
        }
        const end = moon.position.clone().sub(earth.position);
        return [period, start.angleTo(end), min, max, tracks.get(moon).count];
    })()`);
    near(period, 27.32, .05);
    assert.ok(ratio < .12);
    assert.ok(min > 340000 && max < 430000);
    assert.ok(samples > 250);
});

test('equal-time sectors of an eccentric orbit have equal areas and different angles', () => {
    const run = model();
    const [first, second, analytic, nearAngle, farAngle] = run(`(() => {
        scalePlanetVelocity(earth, .7);
        const {arcs, area} = equalAreaSectors(earth);
        const measure = arc => arc.slice(1).reduce((sum, p, i) =>
            sum + new THREE.Vector3().crossVectors(arc[i],p).length()/2, 0);
        return [...arcs.map(measure), area, ...arcs.map(a => a[0].angleTo(a.at(-1)))];
    })()`);
    near(first / analytic, 1, .0002);
    near(second / analytic, 1, .0002);
    assert.ok(nearAngle > 3 * farAngle);
    assert.equal(run('DISTANCE_EXPONENT=1.8; equalAreaSectors(earth)'), null);
});

test('bounded tracks use the Earth frame, follow a velocity change and reset with the model', () => {
    const run = model(null);
    run(`
        const moon = planets.find(p => p.userData.key === 'moon');
        const relative = new THREE.Vector3().subVectors(moon.userData.velocity,earth.userData.velocity);
        scalePlanetVelocity(earth, 2);
    `);
    near(run('new THREE.Vector3().subVectors(moon.userData.velocity,earth.userData.velocity).distanceTo(relative)'), 0, 1e-14);
    run('initPhysics(); for (let i=0; i<45; i++) updatePhysics(0,1)');
    assert.ok(run('tracks.get(moon).count > TRACK_POINTS'));
    assert.equal(run('tracks.get(moon).points.length'), 512*3);
    assert.ok(run('tracks.get(moon).center === earth'));
    run('initPhysics()');
    assert.equal(run('tracks.get(moon).count'), 1);
});

test('NSK epoch changes the orbits and rejects invalid calendar dates', () => {
    const run = model(null);
    assert.equal(run('getSimulationDate().toISOString()'), '2024-12-31T17:00:00.000Z');
    assert.equal(run("setEpoch('2025-02-29')"), false);
    assert.equal(run("setEpoch('2025-07-01')"), true);
    run("planets=[]; createBodies(); initPhysics()");
    const radius = run("findBody('earth').position.length()/AU");
    near(radius,1.0167,.001);
    assert.ok(run("findBody('earth').position.dot(earth.position)<0"));
    assert.equal(run("setEpoch('2024-02-29')"),true);
    assert.equal(run("setEpoch('2200-01-01')"),false);
});

test('date and solar longitude set the season and local time independently of the current period', () => {
    const run = model(null);
    assert.equal(run("getPlanetSeason(earth)"), run("tr('Зима')"));
    run(`
        setEpoch('2025-07-01');
        planets = [];
        createBodies();
        initPhysics();
        selectedPlanet = findBody('earth');
        recomputePlanetPeriods();
    `);
    assert.equal(run('getPlanetSeason(selectedPlanet)'), run("tr('Лето')"));
    assert.equal(run('getDayNightInfo().timeLabel'), '00:00');
    run('currentTime = 50; const local = getDayNightInfo().timeLabel; selectedPlanet.userData.currentPeriodDays /= 2');
    assert.equal(run('getDayNightInfo().timeLabel'), run('local'));
    run(`
        showTrails = true;
        updateEnhancedTrail(selectedPlanet, true);
        removeBody(findBody('sun'));
        refreshSystem();
    `);
    assert.equal(run('selectedPlanet.userData.dynamicOrbit.visible'), false);
    assert.equal(run('getPlanetSeason(selectedPlanet)'), null);
    assert.equal(run('getDayNightInfo()'), null);
    assert.equal(run("getPlanetSeason(findBody('moon'))"), null);
    assert.equal(run("getSolarDayLengthDays(findBody('moon'))"), null);
    assert.ok(run("calculateOrbitEllipse(findBody('moon')).periodDays > 27"));
});

test('all Galilean moons stay bound to Jupiter', () => {
    const run = model(null);
    run('updatePhysics(0, 17)');
    assert.equal(run('currentTime'),17);
    for (const key of ['io','europa','ganymede','callisto']) {
        assert.equal(run("orbitCenter(findBody('"+key+"')).userData.key"), 'jupiter');
        const [actual, expected] = run("(()=>{const b=findBody('"+key+"');return [calculateOrbitEllipse(b).periodDays,b.userData.period]})()");
        near(actual/expected,1,.02);
    }
});

test('swept impact conserves scaled mass, linear momentum and material volume', () => {
    const run = model();
    run(`
        G=0; MASS_SCALE=3; SUN_MASS_SCALE=.7;
        earth.position.set(8,0,0);
        star.userData.velocity.set(1,.05,-.2);
        earth.userData.velocity.set(-20,.05,-.2);
        initPhysics(false);
        const before=calculateSystemMomentum();
        const mass=getInertialMass(earth.userData)+getInertialMass(star.userData);
        const volume=physicalRadiusKm(earth.userData)**3+physicalRadiusKm(star.userData)**3;
        selectedPlanet=earth;
        updatePhysics(0,TIME_UNIT_TO_DAYS);
        const after=calculateSystemMomentum();
    `);
    assert.equal(run('planets.length'),1);
    assert.ok(run('selectedPlanet===star'));
    near(run('getInertialMass(star.userData)/mass'),1,1e-14);
    near(run('physicalRadiusKm(star.userData)**3/volume'),1,1e-14);
    for (const axis of ['px','py','pz']) near(run('after.'+axis+'/before.'+axis),1,1e-13);
});

test('a merger preserves the gravitational contribution with different attraction multipliers', () => {
    const run = model(['sun','earth','moon']);
    run(`
        const moon = findBody('moon');
        earth.userData.gravityScale = .4;
        moon.userData.gravityScale = 2;
        const total = getEffectiveMass(earth.userData) + getEffectiveMass(moon.userData);
        moon.position.copy(earth.position);
        initPhysics(false);
        updatePhysics(0, .0001);
    `);
    assert.equal(run('planets.length'), 2);
    near(run('getEffectiveMass(earth.userData) / total'), 1, 1e-14);
    near(run('star.userData.acceleration.magnitude() * star.position.distanceToSquared(earth.position) * planetData.sun.mass / total'), 1, 1e-13);
});

test('impact time follows the accelerated Verlet drift even for grazing paths', () => {
    const run = model();
    run(`
        const r = (meanRadiiKm.sun + meanRadiiKm.earth)*1000/METERS_PER_PIXEL;
        star.position.set(0,0,0);
        star.userData.velocity.set(0,0,0);
        star.userData.acceleration.set(0,0,0);
        earth.position.set(3,0,0);
        earth.userData.velocity.set(0,0,0);
        earth.userData.acceleration.set(-4,0,0);
    `);
    near(run('firstImpact(1).time'), run('Math.sqrt((3-r)/2)'), 1e-9);
    run(`
        earth.position.set(-2,r+.3,0);
        earth.userData.velocity.set(4,-1.6,0);
        earth.userData.acceleration.set(0,3.2,0);
        const t = firstImpact(1).time;
    `);
    near(run('Math.hypot(4*t-2, r+.3-1.6*t*(1-t))'), run('r'), 1e-9);
    run(`
        earth.position.set(-2,r-.1,0);
        earth.userData.velocity.set(4,1.6,0);
        earth.userData.acceleration.set(0,-3.2,0);
    `);
    assert.equal(run('firstImpact(1)'), undefined);
});

test('a grazing near miss is not a collision, even with exaggerated display sizes', () => {
    const run = model();
    run(`
        G=0; planetSizeScale=10;
        star.userData.velocity.set(0,0,0);
        earth.userData.velocity.set(-10,0,0);
        earth.position.set(5,1.5,0);
        initPhysics(false);
        updatePhysics(0,TIME_UNIT_TO_DAYS);
    `);
    assert.equal(run('planets.length'),2);
    near(run('earth.position.x'),-5,1e-12);
});

test('visual contact sweeps the displayed orbit relative to a moving star', () => {
    const run = model();
    run(`
        G=0;
        star.position.set(120,40,0);
        earth.position.set(270,60,0);
        star.userData.velocity.set(15,4,0);
        earth.userData.velocity.set(-285,4,0);
        initPhysics(false);
        const view = {visualCollisions:true, linear:false, zoom:1};
    `);
    assert.equal(run('firstImpact(1)'), undefined);
    const radius = (55+24)*run('planetData.earth.distance')/296;
    near(run('firstImpact(1,view).time'), (150-Math.sqrt(radius**2-20**2))/300, 1e-10);
    assert.equal(run('firstImpact(1,{...view,visualCollisions:false})'), undefined);
});

test('visual collisions use 3D separation and the global and individual size controls', () => {
    const run = model(['sun','venus','earth']);
    run(`
        const venus = planets[1], view = {visualCollisions:true,linear:true,zoom:1};
        star.position.set(0,0,0);
        earth.position.set(300,0,0);
        venus.position.set(300,0,65);
    `);
    assert.equal(run('firstImpact(0,view)'), undefined);
    assert.equal(run('planetSizeScale=2; firstImpact(0,view)'), undefined);
    assert.ok(run('venus.userData.sizeScale=2; firstImpact(0,view).time === 0'));
    assert.equal(run('firstImpact(0)'), undefined);
});

test('satellites use only physical radii even inside a large display sphere', () => {
    const run = model(['sun','earth','moon']);
    run(`
        const moon=planets[2], view={visualCollisions:true,linear:true,zoom:1};
        planetSizeScale=3;
    `);
    assert.equal(run('firstImpact(0,view)'), undefined);
    assert.ok(run('moon.position.copy(earth.position); firstImpact(0,view).b === moon'));
});

test('Lagrange points satisfy the circular restricted three-body equations', () => {
    const run = model();
    run(`
        star.position.set(0,0,0); earth.position.set(1,0,0);
        const points=lagrangePoints(star,earth);
        const mu=earth.userData.mass/(earth.userData.mass+star.userData.mass);
    `);
    assert.equal(run('points.length'),5);
    assert.ok(run('points[0].x<1 && points[1].x>1 && points[2].x<0'));
    for (const residual of run('points.slice(0,3).map(({x})=>x-mu-(1-mu)*x/Math.abs(x)**3-mu*(x-1)/Math.abs(x-1)**3)')) near(residual,0,1e-12);
    for (const dist of run('points.slice(3).flatMap(p=>[p.length(),p.distanceTo(earth.position)])')) near(dist,1,1e-12);
    assert.equal(run('DISTANCE_EXPONENT=1.8; lagrangePoints(star,earth).length'),0);
});

test('shadow cones distinguish solar and lunar alignments from a miss', () => {
    const run = model(['sun','earth','moon']);
    run("const moon=findBody('moon'); earth.position.set(AU,0,0); moon.position.set(AU-.72,0,0)");
    assert.equal(run('eclipseGeometry(star,moon,earth).solar'),true);
    assert.equal(run('eclipseGeometry(star,earth,moon)'),null);
    run('moon.position.set(AU+.72,0,0)');
    assert.equal(run('eclipseGeometry(star,earth,moon).solar'),false);
    assert.equal(run('moon.position.y=.1; eclipseGeometry(star,earth,moon)'),null);
    near(run('zoneBounds(4)[1]'),3.34,1e-12);
    near(run('bodyFacts(earth.userData).gravity'),9.82,.01);
});

test('Lagrange equilibria use inertial masses and independent attraction multipliers', () => {
    const run = model();
    const residuals = run(`
        star.position.set(0,0,0);
        earth.position.set(1,0,0);
        star.userData.gravityScale = 1.5;
        earth.userData.gravityScale = .75;
        const m = earth.userData.mass/(earth.userData.mass + star.userData.mass);
        lagrangePoints(star, earth).map(({x,y,z}) => {
            const a = (1-m)*1.5 / Math.hypot(x,y,z)**3;
            const b = m*.75 / Math.hypot(x-1,y,z)**3;
            const omegaSquared = 1.5*.75;
            return Math.hypot((x-m)*omegaSquared-a*x-b*(x-1),
                y*(omegaSquared-a-b), z*(omegaSquared-a-b));
        });
    `);
    assert.equal(residuals.length, 5);
    for (const error of residuals) near(error, 0, 1e-10);
    assert.equal(run('star.userData.gravityScale=.05; lagrangePoints(star,earth).length'), 3);
    assert.equal(run('star.userData.gravityScale=0; lagrangePoints(star,earth).length'), 0);
});

test('an off-centre umbra can reach the limb even if its axis misses Earth', () => {
    const run = model(['sun','earth','moon']);
    run(`
        const moon = findBody('moon');
        star.position.set(0,0,0);
        moon.position.set(AU,0,0);
        const radius = meanRadiiKm.earth*1000/METERS_PER_PIXEL;
        earth.position.set(AU+.7,1.01*radius,0);
    `);
    assert.equal(run('eclipseGeometry(star,moon,earth).kind'), 'Полное');
    assert.equal(run('earth.position.y=1.05*radius; eclipseGeometry(star,moon,earth).kind'), 'Частичное');
    assert.equal(run('earth.position.set(AU+.85,0,0); eclipseGeometry(star,moon,earth).kind'), 'Кольцеобразное');
});

test('elliptical and radial predictions end at first physical contact with the star', () => {
    const run = model();
    run(`
        showTrails = true;
        function radii() {
            const line = earth.userData.dynamicOrbit;
            const path = line.geometry.getAttribute('position');
            return Array.from({ length: line.geometry.drawRange.count }, (_, i) =>
                new THREE.Vector3().fromBufferAttribute(path, i).length());
        }
        const radius = (meanRadiiKm.sun + meanRadiiKm.earth) * 1000 / METERS_PER_PIXEL;
        scalePlanetVelocity(earth,.05);
        initPhysics(false);
    `);
    for (const radial of [false, true]) {
        if (radial) run('earth.userData.velocity.set(0,0,0); star.userData.velocity.set(0,0,0); initPhysics(false)');
        const path = run('radii()');
        assert.ok(path.length > 1);
        near(Math.min(...path), run('radius'), 1e-6);
        near(path.at(-1), run('radius'), 1e-6);
        assert.ok(path[0] > 290);
    }
});

test('the escape prediction starts at the moving planet during fast playback', () => {
    const run = model();
    const gap = run(`
        showTrails = true;
        timeSpeed = 10000;
        scalePlanetVelocity(earth, 2);
        initPhysics(false);
        for (let i = 0; i < 10; i++) updatePhysics(50);
        const path = earth.userData.dynamicOrbit.geometry.getAttribute('position');
        new THREE.Vector3().fromBufferAttribute(path, 0).distanceTo(earth.position.clone().sub(star.position));
    `);
    near(gap, 0, 1e-4);
});
