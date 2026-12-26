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
    for (const file of ['language', 'physics-utils', 'simulation-params', 'simulation', 'measurements', 'main']) {
        run(fs.readFileSync(path.join(__dirname, '../js', file + '.js'), 'utf8'));
    }
    run(`
        const realRestart = restartMeasurements, realRecord = recordEnergySample;
        restartMeasurements = recordEnergySample = () => {};
        createBodies();
        if (keys) planets = planets.filter(p => keys.includes(p.userData.key));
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
    near(run('earth.position.x/AU'), -0.1787, 0.002);
    near(run('earth.userData.currentPeriodDays'), 365.25, 0.01);
    near(run('getSolarDayLengthDays(earth)*24'), 24, 0.0001);
    assert.equal(run('computeSolarDayLength(10,10)'), Infinity);
    near(run('computeSolarDayLength(-243,224.7,-1)'), 116.75, 0.1);
});

test('all initial ellipses recover their catalogue elements', () => {
    const run = model(null);
    for (const [actualAxis, axis, actualE, e] of run(`planets.slice(1).map(p => {
        const stats = calculateOrbitEllipse(p);
        return [stats.semiMajorAxis, p.userData.distance, stats.eccentricity, p.userData.eccentricity];
    })`)) {
        near(actualAxis, axis, 1e-7);
        near(actualE, e, 1e-9);
    }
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
