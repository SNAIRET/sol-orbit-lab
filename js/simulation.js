window.G = 1.0;
window.MASS_SCALE = 1.0;
window.SUN_MASS_SCALE = 1.0;
window.DISTANCE_SCALE = 1.0;
let exponentFraction = [2, 1];
window.DISTANCE_EXPONENT = 2;

const ASTRONOMICAL_UNIT_METERS = 149597870700;
const METERS_PER_PIXEL = ASTRONOMICAL_UNIT_METERS / AU;

const elementCache = new Map();
function getCachedElement(id) {
    const cached = elementCache.get(id);
    if (cached && cached.isConnected) return cached;
    const element = document.getElementById(id);
    if (element) elementCache.set(id, element);
    return element;
}

const centerOfMass = new THREE.Vector3(0, 0, 0);

const velocityArrowMap = new Map();
const forceArrowMap = new Map();
const tempDirectionVector = new THREE.Vector3(1, 0, 0);
const defaultArrowDirection = new THREE.Vector3(1, 0, 0);
const VELOCITY_VECTOR_SCALE = 60;
const FORCE_VECTOR_SCALE = 400000;
const MIN_VECTOR_LENGTH = 5;
const MAX_VECTOR_LENGTH = 220;
let vectorScaleFactor = 3;
const STAR_SOFTENING = 20;
let maxPairFrequencySquared = 0;
const TWO_PI = Math.PI * 2;
const MAX_SUBSTEP_DT = 2.5;
const MAX_SUBSTEPS = 64;
const TRAIL_SEGMENTS = 360;
let stepLimited = false;
let accelScratch = new Float64Array(0);
let relativeMassCache = new Float64Array(0);
function setVectorScaleFactor(value) {
    vectorScaleFactor = Math.max(0, Number(value) || 0);
    updateVectorVisuals();
}

class Vector3D {
    constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
    }

    set(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }
    
    magnitude() {
        return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
    }
}

function initPhysics(recenter = true) {
    if (!planets || planets.length === 0) {
        console.warn('Планеты еще не созданы, пропускаем initPhysics');
        return;
    }
    const stars = planets.filter(p => p.userData.distance === 0);
    const sunMassBase = planetData?.sun?.mass || 1;

    planets.forEach(planet => {
        const data = planet.userData;

        if (!data.velocity) {
            if (data.distance > 0) {
                const nearestStar = stars.reduce((closest, star) => {
                    const dist = planet.position.distanceTo(star.position);
                    if (dist < (closest?.distance ?? Infinity)) {
                        return { star, distance: dist };
                    }
                    return closest;
                }, null)?.star;

                if (nearestStar) {
                    const relPos = new THREE.Vector3().subVectors(planet.position, nearestStar.position);
                    const r = Math.max(1, relPos.length());
                    const { mu, exponent } = getOrbitalMu(nearestStar.userData, data);
                    const eccentricity = Math.min(Math.max(Math.abs(data.eccentricity || 0), 0), 0.95);
                    const semiMajorAxis = Math.max(Math.abs(data.distance || r), 1e-6);
                    const planeNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(data.orbitFrame);
                    const radialUnit = relPos.clone().divideScalar(r);
                    const tangentialUnit = new THREE.Vector3().crossVectors(radialUnit, planeNormal);
                    if (!tangentialUnit.lengthSq()) tangentialUnit.copy(new THREE.Vector3(0, 0, 1));
                    tangentialUnit.normalize();

                    let radialSpeed = 0;
                    let tangentialSpeed;
                    if (Math.abs(exponent - 2) < 1e-9) {
                        const h = Math.sqrt(Math.max(mu * semiMajorAxis * (1 - eccentricity * eccentricity), 0));
                        tangentialSpeed = h / r;
                        const radialSpeedSq = mu * (2 / r - 1 / semiMajorAxis) - tangentialSpeed * tangentialSpeed;
                        const theta = getTrueAnomaly(relPos, data);
                        const direction = Math.sin(theta) < 0 ? -1 : 1;
                        radialSpeed = direction * Math.sqrt(Math.max(0, radialSpeedSq));
                    } else {
                        // For a central force proportional to 1/rⁿ, circular speed obeys v² = μr^(1−n).
                        tangentialSpeed = Math.sqrt(Math.max(mu * Math.pow(r, 1 - exponent), 0));
                    }

                    radialSpeed *= data.velocityScale ?? 1;
                    tangentialSpeed *= data.velocityScale ?? 1;
                    const starVelocity = nearestStar.userData.velocity || new Vector3D(0, 0, 0);
                    data.velocity = new Vector3D(
                        radialUnit.x * radialSpeed + tangentialUnit.x * tangentialSpeed + starVelocity.x,
                        radialUnit.y * radialSpeed + tangentialUnit.y * tangentialSpeed + starVelocity.y,
                        radialUnit.z * radialSpeed + tangentialUnit.z * tangentialSpeed + starVelocity.z
                    );
                } else {
                    data.velocity = new Vector3D(0, 0, 0);
                }
            } else {
                data.velocity = new Vector3D(0, 0, 0);
            }
        }

        if (!data.acceleration) {
            data.acceleration = new Vector3D(0, 0, 0);
        }
    });

    let totalMass = 0;
    let totalVx = 0;
    let totalVy = 0;
    let totalVz = 0;
    planets.forEach(planet => {
        const mass = getInertialMass(planet.userData);
        const velocity = planet.userData.velocity;
        if (!mass || !velocity) return;
        totalMass += mass;
        totalVx += mass * velocity.x;
        totalVy += mass * velocity.y;
        totalVz += mass * velocity.z;
    });
    if (recenter && totalMass > 0) {
        const comVx = totalVx / totalMass;
        const comVy = totalVy / totalMass;
        const comVz = totalVz / totalMass;
        planets.forEach(planet => {
            const velocity = planet.userData.velocity;
            if (!velocity) return;
            velocity.x -= comVx;
            velocity.y -= comVy;
            velocity.z -= comVz;
        });
    }

    recomputeAccelerations(sunMassBase);
    stepLimited = false;
    updateCenterOfMass();
    updateVectorVisuals();
    invalidateScene();
    restartMeasurements();
    if (showTrails) {
        for (const planet of planets) {
            planet.userData.orbitUpdateCounter = 120;
            updateEnhancedTrail(planet, stars);
        }
    }
}

function getEffectiveMass(data) {
    return getInertialMass(data) * (data.gravityScale ?? 1);
}

function getInertialMass(data) {
    const baseMass = data.mass ?? data.originalMass ?? 0;
    if (!baseMass) return 0;
    const globalScale = data.distance === 0
        ? (window.SUN_MASS_SCALE ?? 1)
        : (window.MASS_SCALE ?? 1);
    return baseMass * globalScale;
}

function getRelativeMass(data, sunMass) {
    const effectiveMass = getEffectiveMass(data);
    return effectiveMass ? effectiveMass / sunMass : 0;
}

// Normalize gravity to the same acceleration at 1 AU for every exponent.
function getGravityConstant() {
    return window.G * Math.pow(AU, window.DISTANCE_EXPONENT - 2);
}

function getOrbitalMu(starData, companion = null) {
    const exponent = window.DISTANCE_EXPONENT;
    const mass = getInertialMass(starData) + (companion ? getInertialMass(companion) : 0);
    const coupling = (starData.gravityScale ?? 1) * (companion?.gravityScale ?? 1);
    const mu = getGravityConstant() * coupling * (mass / planetData.sun.mass) /
        Math.pow(window.DISTANCE_SCALE, exponent / 2);
    return { mu, exponent };
}

// Local orbits lie in the XZ plane with periapsis on +X.
function getOrbitFrame(data) {
    const rad = Math.PI / 180;
    const y = new THREE.Vector3(0, 1, 0);
    return new THREE.Quaternion().setFromAxisAngle(y, -(data.ascendingNode || 0) * rad)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), data.inclination * rad))
        .multiply(new THREE.Quaternion().setFromAxisAngle(y, -(data.periapsisArgument || 0) * rad));
}

function getTrueAnomaly(relative, data) {
    const local = relative.clone().applyQuaternion(data.orbitFrame.clone().invert());
    return Math.atan2(local.z, local.x);
}

function orbitPosition(data, theta) {
    const e = data.eccentricity;
    const r = data.distance * (1 - e * e) / (1 + e * Math.cos(theta));
    return new THREE.Vector3(r * Math.cos(theta), 0, r * Math.sin(theta)).applyQuaternion(data.orbitFrame);
}

function recomputeAccelerations(sunMass) {
    if (!planets || planets.length === 0) return;
    const distanceScale = Math.abs(window.DISTANCE_SCALE || 1) || 1;
    const distanceExponent = (Number.isFinite(window.DISTANCE_EXPONENT) ? window.DISTANCE_EXPONENT : 2);
    maxPairFrequencySquared = 0;
    const rootScale = Math.sqrt(distanceScale);
    const usePow = Math.abs(distanceExponent - 2) > 1e-9;
    const gravitationalConstant = getGravityConstant();
    const count = planets.length;
    if (relativeMassCache.length < count) {
        relativeMassCache = new Float64Array(count);
    }

    for (let i = 0; i < count; i++) {
        const data = planets[i].userData;
        relativeMassCache[i] = getRelativeMass(data, sunMass);
        if (!data.acceleration) {
            data.acceleration = new Vector3D(0, 0, 0);
        } else {
            data.acceleration.set(0, 0, 0);
        }
    }

    for (let i = 0; i < count; i++) {
        const planetA = planets[i];
        const massA = relativeMassCache[i];
        const dataA = planetA.userData;
        const posA = planetA.position;
        const isStarA = dataA.distance === 0;

        for (let j = i + 1; j < count; j++) {
            const planetB = planets[j];
            const massB = relativeMassCache[j];
            const posB = planetB.position;
            const isStarB = planetB.userData.distance === 0;

            const dx = posB.x - posA.x;
            const dy = posB.y - posA.y;
            const dz = posB.z - posA.z;
            const distanceSquared = dx * dx + dy * dy + dz * dz;
            const distance = Math.sqrt(distanceSquared);
            const scaledDistance = distance * rootScale;

            if (distance < 1) continue;

            const bothStars = isStarA && isStarB;
            const effectiveDistance = (bothStars && scaledDistance < STAR_SOFTENING)
                ? STAR_SOFTENING
                : scaledDistance;
            const distancePowered = usePow
                ? Math.pow(effectiveDistance, distanceExponent)
                : (effectiveDistance * effectiveDistance);
            if (!Number.isFinite(distancePowered) || distancePowered === 0) continue;

            const invDistance = 1 / distance;
            const dirX = dx * invDistance;
            const dirY = dy * invDistance;
            const dirZ = dz * invDistance;
            const factor = gravitationalConstant / distancePowered;
            const accelMagnitudeA = factor * massB * (dataA.gravityScale ?? 1);
            const accelMagnitudeB = factor * massA * (planetB.userData.gravityScale ?? 1);
            maxPairFrequencySquared = Math.max(maxPairFrequencySquared, (accelMagnitudeA + accelMagnitudeB) / distance);

            if (massB !== 0) {
                dataA.acceleration.x += dirX * accelMagnitudeA;
                dataA.acceleration.y += dirY * accelMagnitudeA;
                dataA.acceleration.z += dirZ * accelMagnitudeA;
            }

            if (massA !== 0) {
                const dataB = planetB.userData;
                dataB.acceleration.x -= dirX * accelMagnitudeB;
                dataB.acceleration.y -= dirY * accelMagnitudeB;
                dataB.acceleration.z -= dirZ * accelMagnitudeB;
            }
        }
    }
}

function updateCenterOfMass() {
    if (!planets || planets.length === 0) return;
    let totalMass = 0;
    centerOfMass.set(0, 0, 0);
    
    planets.forEach(planet => {
        const data = planet.userData;
        const effectiveMass = getInertialMass(data) || 0;
        if (!effectiveMass) return;
        totalMass += effectiveMass;
        centerOfMass.x += planet.position.x * effectiveMass;
        centerOfMass.y += planet.position.y * effectiveMass;
        centerOfMass.z += planet.position.z * effectiveMass;
    });
    
    if (totalMass > 0) {
        centerOfMass.divideScalar(totalMass);
    } else {
        centerOfMass.set(0, 0, 0);
    }
    
    if (centerOfMassMarker) {
        centerOfMassMarker.position.copy(centerOfMass);
        centerOfMassMarker.visible = showCenterOfMass;
    }
}

function createVectorArrow(color) {
    const arrow = new THREE.ArrowHelper(
        defaultArrowDirection.clone(),
        new THREE.Vector3(0, 0, 0),
        0.1,
        color,
        6,
        3
    );
    arrow.visible = false;
    return arrow;
}

function disposeVectorArrows(map) {
    if (!map || map.size === 0) return;
    map.forEach(arrow => {
        if (!arrow) return;
        if (arrow.parent) {
            arrow.parent.remove(arrow);
        }
        if (arrow.line) {
            if (arrow.line.geometry) arrow.line.geometry.dispose();
            if (arrow.line.material) arrow.line.material.dispose();
        }
        if (arrow.cone) {
            if (arrow.cone.geometry) arrow.cone.geometry.dispose();
            if (arrow.cone.material) arrow.cone.material.dispose();
        }
    });
    map.clear();
}

function initVectorVisuals() {
    disposeVectorArrows(velocityArrowMap);
    disposeVectorArrows(forceArrowMap);
    
    planets.forEach(planet => {
        const velocityArrow = createVectorArrow(0x00e5ff);

        velocityArrowMap.set(planet, velocityArrow);
        
        const forceArrow = createVectorArrow(0xff7043);

        forceArrowMap.set(planet, forceArrow);
    });
}

function setAllVectorVisibility(isVisible) {
    velocityArrowMap.forEach(arrow => {
        if (arrow) arrow.visible = !!isVisible;
    });
    forceArrowMap.forEach(arrow => {
        if (arrow) arrow.visible = !!isVisible;
    });
}

function computeVectorLength(magnitude, scale) {
    if (!Number.isFinite(magnitude) || magnitude <= 0) return 0;
    const scaled = magnitude * scale * vectorScaleFactor + MIN_VECTOR_LENGTH;
    return Math.max(0, Math.min(scaled, MAX_VECTOR_LENGTH));
}

function applyVectorToArrow(arrow, origin, vector, scale) {
    if (!arrow || !origin || !vector) {
        if (arrow) arrow.visible = false;
        return;
    }
    const magnitude = vector.magnitude();
    const length = computeVectorLength(magnitude, scale);
    if (length === 0) {
        arrow.visible = false;
        return;
    }
    tempDirectionVector.set(vector.x, vector.y, vector.z).normalize();
    if (!Number.isFinite(tempDirectionVector.lengthSq()) || tempDirectionVector.lengthSq() === 0) {
        tempDirectionVector.copy(defaultArrowDirection);
    }
    arrow.visible = true;
    arrow.position.copy(origin);
    arrow.setDirection(tempDirectionVector);
    const headLength = Math.min(Math.max(length * 0.35, 2), 10);
    const headWidth = Math.min(Math.max(length * 0.15, 1), 5);
    arrow.setLength(length, headLength, headWidth);
}

function updateVectorVisuals() {
    if (!planets || planets.length === 0) return;
    if (!showVectors) {
        setAllVectorVisibility(false);
        return;
    }
    planets.forEach(planet => {
        const velocityArrow = velocityArrowMap.get(planet);
        applyVectorToArrow(
            velocityArrow,
            planet.position,
            planet.userData.velocity,
            VELOCITY_VECTOR_SCALE
        );
        
        const forceArrow = forceArrowMap.get(planet);
        applyVectorToArrow(
            forceArrow,
            planet.position,
            planet.userData.acceleration,
            FORCE_VECTOR_SCALE
        );
    });
}

// Velocity Verlet reuses the previous acceleration and evaluates gravity once per substep.
function updatePhysics(deltaTime, stepDays = null) {
    if (!planets || planets.length === 0) return;
    const days = stepDays ?? (deltaTime / 1000 * getSimulationDaysPerSecond());
    const dtTotal = days / TIME_UNIT_TO_DAYS;
    if (!Number.isFinite(dtTotal) || dtTotal <= 0) return;
    const budget = stepDays === null ? MAX_SUBSTEPS : MAX_SUBSTEPS * 64;
    const sunMass = planetData?.sun?.mass || 1;
    const count = planets.length;

    if (accelScratch.length < count * 3) {
        accelScratch = new Float64Array(count * 3);
    }

    // Limit the angular step during close encounters.
    const angularStep = 0.02 / Math.max(1, Math.abs(window.DISTANCE_EXPONENT - 2));
    let integrated = 0;
    for (let step = 0; step < budget && integrated < dtTotal; step++) {
        const dt = Math.min(dtTotal - integrated, MAX_SUBSTEP_DT, angularStep / Math.sqrt(maxPairFrequencySquared));
        integrated += dt;
        for (let i = 0; i < count; i++) {
            const planet = planets[i];
            const data = planet.userData;
            if (!data.velocity) data.velocity = new Vector3D(0, 0, 0);
            if (!data.acceleration) data.acceleration = new Vector3D(0, 0, 0);
            const ax = data.acceleration.x;
            const ay = data.acceleration.y;
            const az = data.acceleration.z;
            accelScratch[i * 3] = ax;
            accelScratch[i * 3 + 1] = ay;
            accelScratch[i * 3 + 2] = az;

            planet.position.x += data.velocity.x * dt + 0.5 * ax * dt * dt;
            planet.position.y += data.velocity.y * dt + 0.5 * ay * dt * dt;
            planet.position.z += data.velocity.z * dt + 0.5 * az * dt * dt;
        }

        recomputeAccelerations(sunMass);

        for (let i = 0; i < count; i++) {
            const data = planets[i].userData;
            data.velocity.x += 0.5 * (accelScratch[i * 3] + data.acceleration.x) * dt;
            data.velocity.y += 0.5 * (accelScratch[i * 3 + 1] + data.acceleration.y) * dt;
            data.velocity.z += 0.5 * (accelScratch[i * 3 + 2] + data.acceleration.z) * dt;
        }
    }

    let stateValid = true;
    for (let i = 0; i < count; i++) {
        const planet = planets[i];
        const data = planet.userData;
        if (!Number.isFinite(planet.position.x) || !Number.isFinite(planet.position.y) || !Number.isFinite(planet.position.z) ||
            !Number.isFinite(data.velocity.x) || !Number.isFinite(data.velocity.y) || !Number.isFinite(data.velocity.z)) {
            stateValid = false;
            break;
        }
    }
    if (!stateValid) {
        console.warn('Физика потеряла устойчивость — восстанавливаю исходное состояние системы');
        planets.forEach(planet => {
            const base = planet.userData.initialPosition || planet.userData.baseInitialPosition;
            if (base) planet.position.copy(base);
            planet.userData.velocity = null;
            planet.userData.acceleration = null;
            planet.userData.orbitUpdateCounter = 120;
        });
        recomputeStarVelocities();
        currentTime = 0;
        initPhysics();
        setSimulationPaused(true);
        return;
    }

    stepLimited = integrated < dtTotal * (1 - 1e-12);
    currentTime += stepLimited ? integrated * TIME_UNIT_TO_DAYS : days;

    const stars = planets.filter(p => p.userData.distance === 0);
    planets.forEach(planet => {
        const data = planet.userData;

        if (data.rotationPeriod) {
            const absPeriod = Math.abs(data.rotationPeriod);
            if (Number.isFinite(absPeriod) && absPeriod > 0 && Number.isFinite(currentTime)) {
                const angle = ((currentTime / absPeriod) * TWO_PI) % TWO_PI;
                const signedAngle = angle * Math.sign(data.rotationPeriod);
                planet.rotation.y = -signedAngle;
            }
        }

        if (data.predefinedOrbit) {
            const center = stars.length === 1 ? stars[0] : getNearestStar(planet);
            data.predefinedOrbit.position.copy(center.position);
        }
        if (showTrails) {
            if (stepDays !== null) data.orbitUpdateCounter = 120;
            updateEnhancedTrail(planet, stars);
        }
    });

    updateCenterOfMass();
    if (showVectors) updateVectorVisuals();
    recordEnergySample(deltaTime, stepDays !== null);
}

function getSimulationUnitScales() {
    const secondsPerTimeUnit = TIME_UNIT_TO_DAYS * 86400;
    const sunMass = planetData?.sun?.mass || 1;
    return { metersPerPixel: METERS_PER_PIXEL, secondsPerTimeUnit, sunMass };
}

function calculateSystemEnergy() {
    if (!planets || planets.length === 0) {
        return { kinetic: 0, potential: 0, total: 0 };
    }
    const { metersPerPixel, secondsPerTimeUnit, sunMass } = getSimulationUnitScales();
    const exponent = Number.isFinite(window.DISTANCE_EXPONENT) ? window.DISTANCE_EXPONENT : 2;
    const distanceScale = Math.abs(window.DISTANCE_SCALE || 1) || 1;
    const distanceScalePow = Math.pow(distanceScale, exponent / 2);
    const gravitationalConstant = getGravityConstant();
    const count = planets.length;
    const inertialMasses = new Float64Array(count);
    const gravitationalMasses = new Float64Array(count);
    let kineticSim = 0;
    let potentialSim = 0;

    for (let i = 0; i < count; i++) {
        const data = planets[i].userData;
        inertialMasses[i] = (getInertialMass(data) || 0) / sunMass;
        gravitationalMasses[i] = (getEffectiveMass(data) || 0) / sunMass;
        const velocity = data.velocity;
        if (velocity && inertialMasses[i] !== 0) {
            kineticSim += 0.5 * inertialMasses[i] * (velocity.x * velocity.x + velocity.y * velocity.y + velocity.z * velocity.z);
        }
    }

    for (let i = 0; i < count; i++) {
        const planetA = planets[i];
        const massA = gravitationalMasses[i];
        if (!massA) continue;
        const isStarA = planetA.userData.distance === 0;
        for (let j = i + 1; j < count; j++) {
            const massB = gravitationalMasses[j];
            if (!massB) continue;
            const planetB = planets[j];
            const dx = planetB.position.x - planetA.position.x;
            const dy = planetB.position.y - planetA.position.y;
            const dz = planetB.position.z - planetA.position.z;

            // Below the force cutoff, the potential is constant.
            const distance = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz));

            const bothStars = isStarA && planetB.userData.distance === 0;
            const coupling = (gravitationalConstant * massA * massB) / distanceScalePow;
            const softenedDistance = bothStars
                ? Math.max(distance, STAR_SOFTENING / Math.sqrt(distanceScale))
                : distance;

            if (bothStars && distance < softenedDistance) {
                const S = softenedDistance;
                if (Math.abs(exponent - 1) < 1e-6) {
                    potentialSim += coupling * (distance / S + Math.log(S) - 1);
                } else {
                    potentialSim += coupling * (
                        distance / Math.pow(S, exponent) -
                        (exponent / (exponent - 1)) * Math.pow(S, 1 - exponent)
                    );
                }
            } else if (Math.abs(exponent - 1) < 1e-6) {
                potentialSim += coupling * Math.log(distance);
            } else {
                potentialSim -= coupling / ((exponent - 1) * Math.pow(distance, exponent - 1));
            }
        }
    }

    const energyScale = sunMass * Math.pow(metersPerPixel / secondsPerTimeUnit, 2);
    const kinetic = kineticSim * energyScale;
    const potential = potentialSim * energyScale;
    return { kinetic, potential, total: kinetic + potential };
}

function calculateSystemMomentum() {
    if (!planets || planets.length === 0) return null;
    const { metersPerPixel, secondsPerTimeUnit } = getSimulationUnitScales();
    const velocityToMetersPerSecond = metersPerPixel / secondsPerTimeUnit;
    let px = 0;
    let py = 0;
    let pz = 0;

    planets.forEach(planet => {
        const data = planet.userData;
        const mass = getInertialMass(data);
        const velocity = data?.velocity;
        if (!mass || !velocity) return;

        px += mass * velocity.x * velocityToMetersPerSecond;
        py += mass * velocity.y * velocityToMetersPerSecond;
        pz += mass * velocity.z * velocityToMetersPerSecond;
    });

    return {
        px,
        py,
        pz,
        magnitude: Math.sqrt(px * px + py * py + pz * pz)
    };
}

function resetSimulation() {
    clearTimeout(starDistanceUpdateTimer);
    starDistanceUpdateTimer = null;
    currentTime = 0;
    window.G = window.MASS_SCALE = window.SUN_MASS_SCALE = window.DISTANCE_SCALE = 1;
    window.DISTANCE_EXPONENT = 2;
    exponentFraction = [2, 1];
    starDistance = Number(getCachedElement('starDistanceSlider').defaultValue);
    timeSpeed = timeSpeedBeforeRealTime = 1;
    realTimeMode = false;
    for (const input of document.querySelectorAll('#controlPanel input, #transport input')) {
        if (['planetSize', 'labelSize', 'vectorScale'].includes(input.id)) continue;
        input.value = input.defaultValue;
        input.disabled = false;
    }
    getCachedElement('realTimeBtn').classList.remove('active');
    const labels = {
        speedDisplay: '1x', starDistanceDisplay: starDistance + ' px',
        currentG: '(текущее: 1.0)', currentM1: '(масса ☉: 1.0)',
        currentM2: '(масса планет: 1.0)', currentR2: '(множитель r²: 1.0)', currentN: '(степень = 2.00)',
        keplerStatus: '', keplerPeriodValue: '—'
    };
    for (const [id, value] of Object.entries(labels)) setLocalizedText(getCachedElement(id), () => tr(value));
    showTrails = false;
    getCachedElement('showTrails').classList.remove('active');
    clearTrails();

    for (const body of planets) {
        const data = body.userData;
        const initial = planetData[data.key];
        if (!initial) continue;
        Object.assign(data, initial, {
            massScale: 1, gravityScale: 1, velocityScale: 1, sizeScale: 1,
            originalMass: initial.mass,
            initialAngle: (initial.trueAnomaly || 0) * Math.PI / 180,
            velocity: null, acceleration: null
        });
        body.rotation.y = 0;
        body.position.copy(orbitPosition(data, data.initialAngle));
        data.initialPosition.copy(body.position);
        data.baseInitialPosition.copy(body.position);
        for (const key of Object.keys(data)) {
            if (key.startsWith('baseline')) delete data[key];
        }
    }
    if (currentStarType !== 'sun') setStarType('sun', false);
    setStarCount(1);
    atlasUI.mode(atlasUI.view.mode);
    updateDateTime();
    updateHUD();
    updateOrbitInfoUI(true);
}

function clearTrails() {
    for (const { userData } of planets) {
        delete userData.predictionCenter;
        for (const key of ['predefinedOrbit', 'dynamicOrbit']) {
            const line = userData[key];
            if (!line) continue;
            line.parent?.remove(line);
            line.geometry.dispose();
            line.material.dispose();
            userData[key] = null;
        }
    }
}

function createPredefinedOrbit(planet) {
    const data = planet.userData;

    if (data.distance === 0) return;
    const points = [];
    const segments = 360;
    for (let i = 0; i <= segments; i++) {
        points.push(orbitPosition(data, i / segments * TWO_PI));
    }

    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
        color: data.color,
        transparent: true,
        opacity: 0.5,
        linewidth: 2
    });

    const orbitLine = new THREE.Line(geometry, material);
    orbitLine.position.copy(getNearestStar(planet).position);
    orbitLine.visible = showOrbits;

    data.predefinedOrbit = orbitLine;
}

function createAllPredefinedOrbits() {
    if (!planets || planets.length === 0) {
        console.warn('Планеты еще не созданы, пропускаем создание орбит');
        return;
    }

    planets.forEach(planet => {
        const existing = planet.userData.predefinedOrbit;
        if (existing) {
            existing.parent?.remove(existing);
            if (existing.geometry) existing.geometry.dispose();
            if (existing.material) existing.material.dispose();
            planet.userData.predefinedOrbit = null;
        }
        createPredefinedOrbit(planet);
    });
}

function updateEnhancedTrail(planet, starList) {
    if (!showTrails) return;

    const data = planet.userData;
    if (!data || data.distance === 0) return;

    if (data.dynamicOrbit && data.predictionCenter) {
        data.dynamicOrbit.position.copy(data.predictionCenter.position);
    }
    if (!data.orbitUpdateCounter) data.orbitUpdateCounter = 0;
    data.orbitUpdateCounter++;
    if (data.orbitUpdateCounter < 120 && data.dynamicOrbit) return;
    data.orbitUpdateCounter = 0;

    const stars = starList || planets.filter(p => p.userData.distance === 0);
    let nearestStar = null;
    let nearestDistance = Infinity;
    for (let i = 0; i < stars.length; i++) {
        const dist = planet.position.distanceTo(stars[i].position);
        if (dist < nearestDistance) {
            nearestDistance = dist;
            nearestStar = stars[i];
        }
    }

    data.predictionCenter = nearestStar;
    const { mu, exponent } = nearestStar
        ? getOrbitalMu(nearestStar.userData, planet.userData)
        : { mu: 0, exponent: 2 };

    const originX = nearestStar ? nearestStar.position.x : 0;
    const originY = nearestStar ? nearestStar.position.y : 0;
    const originZ = nearestStar ? nearestStar.position.z : 0;

    let px = planet.position.x - originX;
    let py = planet.position.y - originY;
    let pz = planet.position.z - originZ;
    let vx = data.velocity ? data.velocity.x : 0;
    let vy = data.velocity ? data.velocity.y : 0;
    let vz = data.velocity ? data.velocity.z : 0;
    if (nearestStar && nearestStar.userData.velocity) {
        vx -= nearestStar.userData.velocity.x;
        vy -= nearestStar.userData.velocity.y;
        vz -= nearestStar.userData.velocity.z;
    }

    const r0 = Math.sqrt(px * px + py * py + pz * pz);
    const v0 = Math.sqrt(vx * vx + vy * vy + vz * vz);
    let dt = 0;
    if (Math.abs(exponent - 2) < 1e-9 && mu > 0 && r0 > 1 && v0 > 0) {
        const semiMajorAxis = 1 / (2 / r0 - (v0 * v0) / mu);
        if (Number.isFinite(semiMajorAxis) && semiMajorAxis > 0) {
            const period = TWO_PI * Math.sqrt((semiMajorAxis * semiMajorAxis * semiMajorAxis) / mu);
            dt = period / TRAIL_SEGMENTS;
        }
    }
    if (!Number.isFinite(dt) || dt <= 0) {
        dt = (TWO_PI * r0 / Math.max(v0, 1e-6)) / TRAIL_SEGMENTS;
    }
    if (!Number.isFinite(dt) || dt <= 0) return;

    let orbit = data.dynamicOrbit;
    if (!orbit) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((TRAIL_SEGMENTS + 1) * 3), 3));
        geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(TRAIL_SEGMENTS + 1), 1));
        const material = new THREE.LineDashedMaterial({
            color: data.color,
            transparent: true,
            opacity: 0.8,
            linewidth: 2,
            dashSize: 5,
            gapSize: 3,
            depthTest: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
        });
        orbit = new THREE.Line(geometry, material);
        orbit.frustumCulled = false;
        orbit.renderOrder = -1;

        data.dynamicOrbit = orbit;
    }

    const positionAttribute = orbit.geometry.getAttribute('position');
    if (!positionAttribute || positionAttribute.count !== TRAIL_SEGMENTS + 1) {
        orbit.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((TRAIL_SEGMENTS + 1) * 3), 3));
    }
    const positions = orbit.geometry.getAttribute('position').array;
    const isNewtonian = Math.abs(exponent - 2) < 1e-9;

    for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
        if (!(Math.abs(px) < 1e30 && Math.abs(py) < 1e30 && Math.abs(pz) < 1e30)) {
            orbit.visible = false;
            return;
        }
        positions[i * 3] = px;
        positions[i * 3 + 1] = py;
        positions[i * 3 + 2] = pz;

        if (i === TRAIL_SEGMENTS) break;

        const r2 = px * px + py * py + pz * pz;
        if (r2 <= 1e-6 || mu <= 0) continue;
        const r = Math.sqrt(r2);
        let ax;
        let ay;
        let az;
        if (isNewtonian) {
            const factor = mu / (r2 * r);
            ax = -px * factor;
            ay = -py * factor;
            az = -pz * factor;
        } else {
            const factor = mu / Math.pow(r, exponent + 1);
            ax = -px * factor;
            ay = -py * factor;
            az = -pz * factor;
        }
        if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) continue;

        px += vx * dt + 0.5 * ax * dt * dt;
        py += vy * dt + 0.5 * ay * dt * dt;
        pz += vz * dt + 0.5 * az * dt * dt;

        const r2New = px * px + py * py + pz * pz;
        if (r2New <= 1e-6) continue;
        const rNew = Math.sqrt(r2New);
        let axNew;
        let ayNew;
        let azNew;
        if (isNewtonian) {
            const factor = mu / (r2New * rNew);
            axNew = -px * factor;
            ayNew = -py * factor;
            azNew = -pz * factor;
        } else {
            const factor = mu / Math.pow(rNew, exponent + 1);
            axNew = -px * factor;
            ayNew = -py * factor;
            azNew = -pz * factor;
        }
        if (!Number.isFinite(axNew) || !Number.isFinite(ayNew) || !Number.isFinite(azNew)) continue;

        vx += 0.5 * (ax + axNew) * dt;
        vy += 0.5 * (ay + ayNew) * dt;
        vz += 0.5 * (az + azNew) * dt;
    }

    orbit.geometry.getAttribute('position').needsUpdate = true;

    const distances = orbit.geometry.getAttribute('lineDistance');
    distances.array[0] = 0;
    for (let i = 1; i <= TRAIL_SEGMENTS; i++) {
        const k = i * 3;
        const dx = positions[k] - positions[k - 3];
        const dy = positions[k + 1] - positions[k - 2];
        const dz = positions[k + 2] - positions[k - 1];
        distances.array[i] = distances.array[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    distances.needsUpdate = true;
    orbit.position.set(originX, originY, originZ);
    orbit.visible = showTrails;
}

const NSK_DATE_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Novosibirsk'
});
const NSK_TIME_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Novosibirsk',
    hourCycle: 'h23'
});

function updateDateTime() {
    const simulationDate = getSimulationDate();
    const dateEl = getCachedElement('currentDate');
    const timeEl = getCachedElement('currentTime');
    if (dateEl) dateEl.textContent = NSK_DATE_FORMATTER.format(simulationDate);
    if (timeEl) timeEl.textContent = `${NSK_TIME_FORMATTER.format(simulationDate)} NSK`;
}

function getSimulationDate() {
    const totalDays = Number.isFinite(currentTime) ? currentTime : 0;
    // Clamp timestamps to the range accepted by Date and Intl.
    const timestamp = Math.min(Math.max(SIMULATION_START_MS + totalDays * 86400000, -8.64e15), 8.64e15);
    return new Date(timestamp);
}

function getSeasonLabel(date) {
    const month = date.getUTCMonth();
    if (month === 11 || month <= 1) return tr('Зима');
    if (month >= 2 && month <= 4) return tr('Весна');
    if (month >= 5 && month <= 7) return tr('Лето');
    return tr('Осень');
}

function getSeasonLabelByFraction(fraction) {
    const phase = ((fraction % 1) + 1) % 1;
    if (phase < 0.25) return tr('Зима');
    if (phase < 0.5) return tr('Весна');
    if (phase < 0.75) return tr('Лето');
    return tr('Осень');
}

function getPlanetSeason(planet) {
    if (!planet || planet.userData?.distance === 0) return '—';

    const stars = planets.filter(p => p.userData.distance === 0);
    let nearestStar = null;
    let nearestDistance = Infinity;
    stars.forEach(star => {
        const distance = planet.position.distanceTo(star.position);
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestStar = star;
        }
    });

    if (nearestStar) {
        const relative = new THREE.Vector3().subVectors(planet.position, nearestStar.position);
        const currentAngle = getTrueAnomaly(relative, planet.userData);
        const initialAngle = Number.isFinite(planet.userData.initialAngle)
            ? planet.userData.initialAngle
            : 0;
        const orbitFraction = (((currentAngle - initialAngle) / TWO_PI + 1e-12) % 1 + 1) % 1;
        return getSeasonLabelByFraction(orbitFraction);
    }

    const periodDays = Math.abs(planet.userData?.currentPeriodDays || planet.userData?.period || 0);
    if (!Number.isFinite(periodDays) || periodDays === 0) {
        return getSeasonLabel(getSimulationDate());
    }
    const orbitFraction = ((currentTime / periodDays) % 1 + 1) % 1;
    return getSeasonLabelByFraction(orbitFraction);
}

function getSolarDayLengthDays(planet, orbitDays = planet?.userData.currentPeriodDays) {
    if (!planet || planet.userData.distance === 0 || !Number.isFinite(orbitDays)) return null;
    const rotation = planet.userData.rotationPeriod;
    return computeSolarDayLength(rotation, orbitDays, Math.sign(rotation));
}

function getDayNightInfo() {
    const rotationDays = getSolarDayLengthDays(selectedPlanet);
    if (!Number.isFinite(rotationDays) || rotationDays <= 0) return null;

    const localDayFraction = (((currentTime / rotationDays) % 1) + 1) % 1;
    const hours = Math.floor(localDayFraction * 24);
    const minutes = Math.floor((localDayFraction * 24 - hours) * 60);
    const state = hours >= 6 && hours < 18 ? tr('День') : tr('Ночь');
    const timeLabel = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    
    return { state, timeLabel };
}

function calculateOrbitEllipse(planet) {
    if (!planet || planet.userData?.distance === 0) return null;
    const nearestStar = getNearestStar(planet);
    if (!nearestStar) return null;

    const velocityData = planet.userData?.velocity;
    if (!velocityData) return null;

    const rVec = new THREE.Vector3().subVectors(planet.position, nearestStar.position);
    const vVec = new THREE.Vector3(velocityData.x, velocityData.y, velocityData.z);
    const starVelocity = nearestStar.userData?.velocity;
    if (starVelocity) {
        vVec.x -= starVelocity.x;
        vVec.y -= starVelocity.y;
        vVec.z -= starVelocity.z;
    }

    const { mu, exponent } = getOrbitalMu(nearestStar.userData, planet.userData);
    const r = rVec.length();
    const v2 = vVec.lengthSq();
    if (!Number.isFinite(mu) || mu <= 0 || !Number.isFinite(r) || r === 0 || !Number.isFinite(v2)) {
        return null;
    }

    if (Math.abs(exponent - 2) > 1e-9) return null;

    const specificEnergy = 0.5 * v2 - mu / r;
    if (specificEnergy >= 0) return null;

    const semiMajorAxis = -mu / (2 * specificEnergy);
    if (!Number.isFinite(semiMajorAxis) || semiMajorAxis <= 0) return null;

    const hVec = new THREE.Vector3().crossVectors(rVec, vVec);
    const eVec = new THREE.Vector3().crossVectors(vVec, hVec).divideScalar(mu).sub(rVec.clone().normalize());
    const eccentricity = eVec.length();
    if (eccentricity >= 1) return null;
    const semiMinorAxis = semiMajorAxis * Math.sqrt(1 - eccentricity * eccentricity);

    const h = Math.pow(semiMajorAxis - semiMinorAxis, 2) / Math.pow(semiMajorAxis + semiMinorAxis, 2);
    const perimeter = Math.PI * (semiMajorAxis + semiMinorAxis) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    const periodSimUnits = TWO_PI * Math.sqrt(Math.pow(semiMajorAxis, 3) / mu);
    const periodDays = periodSimUnits * TIME_UNIT_TO_DAYS;

    return { perimeter, semiMajorAxis, semiMinorAxis, eccentricity, periodDays };
}

function getCurrentPeriodDays(planet, orbitStats) {
    if (!planet || planet.userData.distance === 0) return null;
    return Number.isFinite(orbitStats?.periodDays) ? orbitStats.periodDays : null;
}

const lastHudHtml = new Map();
function setHudHtml(element, html) {
    if (!element) return;
    if (lastHudHtml.get(element) === html) return;
    lastHudHtml.set(element, html);
    element.innerHTML = html;
}

function updateHUD() {
    const rate = getCachedElement('rate');
    if (rate) {
        const hours = getSimulationDaysPerSecond() * 24;
        const text = stepLimited ? tr('Шаг ограничен') : realTimeMode ? '1:1' : hours < 1
            ? `${(hours * 60).toFixed(1)} ${tr('мин/с')}` : `${hours.toFixed(1)} ${tr('ч/с')}`;
        if (rate.textContent !== text) rate.textContent = text;
    }
    const days = Number(currentTime.toFixed(3));
    setHudHtml(getCachedElement('simTime'), `${days}<span class="hud-unit">${tr('дн.')}</span>`);

    if (selectedPlanet) {
        const star = getNearestStar(selectedPlanet);
        const distancePixels = selectedPlanet.userData.distance && star
            ? star.position.distanceTo(selectedPlanet.position) : 0;

        const distanceValueEl = getCachedElement('distanceValue');
        if (distanceValueEl) {
            if (distanceUnit === 'KM') {
                const distanceMillionKm = (distancePixels * METERS_PER_PIXEL) / 1000 / 1e6;
                setHudHtml(distanceValueEl, `${distanceMillionKm.toFixed(2)}<span class="hud-unit">${tr('млн км')}</span>`);
            } else {
                const distanceAU = (distancePixels / AU).toFixed(2);
                setHudHtml(distanceValueEl, `${distanceAU}<span class="hud-unit">${tr('а.е.')}</span>`);
            }
        }
    }

    const comElement = getCachedElement('centerOfMassValue');
    if (comElement) {
        const sun = planets.find(p => p.userData.distance === 0);
        if (sun) {
            const distance = sun.position.distanceTo(centerOfMass);
            if (Number.isFinite(distance)) {
                if (distanceUnit === 'KM') {
                    const distanceKm = (distance * METERS_PER_PIXEL) / 1000;
                    setHudHtml(comElement, `${(distanceKm / 1e6).toFixed(4)}<span class="hud-unit">${tr('млн км')}</span>`);
                } else {
                    const distanceAU = (distance / AU).toFixed(4);
                    setHudHtml(comElement, `${distanceAU}<span class="hud-unit">${tr('а.е.')}</span>`);
                }
            } else {
                setHudHtml(comElement, '—');
            }
        } else {
            setHudHtml(comElement, '—');
        }
    }

    updateOrbitInfoUI();
}

let lastOrbitInfoRenderTime = 0;
function updateOrbitInfoUI(force = false) {
    const orbitPanel = getCachedElement('orbitInfoPanel');
    if (orbitPanel && orbitPanel.classList.contains('hidden')) return;

    const now = performance.now();
    if (!force && now - lastOrbitInfoRenderTime < 250) return;
    lastOrbitInfoRenderTime = now;

    const ellipseEl = getCachedElement('ellipseLengthValue');
    const speedEl = getCachedElement('dayNightSpeedValue');
    const lengthEl = getCachedElement('dayNightLengthValue');
    const stateEl = getCachedElement('dayNightStateValue');
    
    if (!ellipseEl && !speedEl && !lengthEl && !stateEl) return;
    
    const orbitStats = calculateOrbitEllipse(selectedPlanet);
    
    const formatDelta = (current, base) => {
        if (!Number.isFinite(current) || !Number.isFinite(base)) return '';
        const diff = current - base;
        const useFraction = Math.max(Math.abs(current), Math.abs(base)) < 2;
        const formatted = useFraction ? diff.toFixed(2) : Math.round(diff).toString();
        if (formatted === '0' || formatted === '0.00') return '';
        const delta = Number(formatted);
        const signClass = delta > 0 ? 'delta-positive' : 'delta-negative';
        const sign = delta > 0 ? '+' : '';
        return ` <span class="delta ${signClass}"><strong>(${sign}${formatted})</strong></span>`;
    };
    
    const formatDeltaFloat = (current, base, digits = 3, epsilon = 0.0005) => {
        if (!Number.isFinite(current) || !Number.isFinite(base)) return '';
        const delta = current - base;
        if (Math.abs(delta) < epsilon) return '';
        const signClass = delta > 0 ? 'delta-positive' : 'delta-negative';
        const sign = delta > 0 ? '+' : '';
        return ` <span class="delta ${signClass}"><strong>(${sign}${delta.toFixed(digits)})</strong></span>`;
    };
    
    const formatDayValue = (value) => {
        if (!Number.isFinite(value)) return '—';
        const abs = Math.abs(value);
        if (abs < 2) return value.toFixed(2);
        return Math.round(value).toString();
    };

    const formatHoursValue = (days) => {
        if (!Number.isFinite(days)) return '—';
        const hours = days * 24;
        const abs = Math.abs(hours);
        if (abs < 48) return hours.toFixed(1);
        return Math.round(hours).toString();
    };

    const formatHoursDelta = (currentDays, baseDays) => {
        if (!Number.isFinite(currentDays) || !Number.isFinite(baseDays)) return '';
        const delta = (currentDays - baseDays) * 24;
        if (Math.abs(delta) < 0.05) return '';
        const signClass = delta > 0 ? 'delta-positive' : 'delta-negative';
        const sign = delta > 0 ? '+' : '';
        return ` <span class="delta ${signClass}"><strong>(${sign}${delta.toFixed(1)} ${tr('ч')})</strong></span>`;
    };

    if (ellipseEl) {
        if (orbitStats) {
            const perimeterAu = orbitStats.perimeter / AU;
            selectedPlanet.userData.baselineEllipsePerimeterAu ??= perimeterAu;
            const perimeterKm = (orbitStats.perimeter * METERS_PER_PIXEL) / 1000;
            const basePerimeterAu = selectedPlanet.userData.baselineEllipsePerimeterAu;
            const deltaEllipse = formatDeltaFloat(perimeterAu, basePerimeterAu);
            const ellipseTooltip = `<span class="tooltip-icon" title="${tr('Периметр орбитального эллипса в астрономических единицах (1 а.е. ≈ 149 597 871 км)')}">(?)</span>`;
            if (distanceUnit === 'KM') {
                setHudHtml(ellipseEl, `${ellipseTooltip} <strong>${(perimeterKm / 1e6).toFixed(3)} ${tr('млн км')}</strong>`);
            } else {
                setHudHtml(ellipseEl, `${ellipseTooltip} <strong>${perimeterAu.toFixed(3)} ${tr('а.е.')}</strong>${deltaEllipse}`);
            }
        } else {
            setHudHtml(ellipseEl, '—');
        }
    }
    
    const orbitPeriodDays = getCurrentPeriodDays(selectedPlanet, orbitStats);
    if (selectedPlanet) selectedPlanet.userData.currentPeriodDays = orbitPeriodDays;
    const dayInfo = getDayNightInfo();
    const baseOrbitPeriodDays = Math.abs(selectedPlanet?.userData?.period || 0) || null;
    
    const siderealDays = Math.abs(selectedPlanet?.userData?.rotationPeriod || 0) || null;
    const solarDays = getSolarDayLengthDays(selectedPlanet, orbitPeriodDays) || null;
    const baseSolarDays = getSolarDayLengthDays(selectedPlanet, baseOrbitPeriodDays) || null;
    const planetaryYearDays = (Number.isFinite(solarDays) && solarDays > 0 && Number.isFinite(orbitPeriodDays))
        ? (orbitPeriodDays / solarDays)
        : null;
    const basePlanetaryYearDays = baseSolarDays && baseOrbitPeriodDays ? (baseOrbitPeriodDays / baseSolarDays) : null;

    const baseline = selectedPlanet?.userData || {};
    if (Number.isFinite(orbitPeriodDays) && baseline.baselineOrbitPeriodDays === undefined) {
        baseline.baselineOrbitPeriodDays = orbitPeriodDays;
    }
    if (Number.isFinite(siderealDays) && baseline.baselineSiderealDays === undefined) {
        baseline.baselineSiderealDays = siderealDays;
    }
    if (Number.isFinite(solarDays) && baseline.baselineSolarDays === undefined) {
        baseline.baselineSolarDays = solarDays;
    }
    if (speedEl) {
        if (orbitPeriodDays) {
            const baseOrbitRef = (baseline.baselineOrbitPeriodDays !== undefined)
                ? baseline.baselineOrbitPeriodDays
                : (baseOrbitPeriodDays || orbitPeriodDays);
            const approxEarth = formatDayValue(orbitPeriodDays);
            const earthDelta = formatDelta(orbitPeriodDays, baseOrbitRef);
            const approxPlanetVal = planetaryYearDays !== null ? planetaryYearDays : null;
            const basePlanetYearRef = (baseline.baselineSolarDays !== undefined && baseline.baselineOrbitPeriodDays !== undefined)
                ? (baseline.baselineOrbitPeriodDays / baseline.baselineSolarDays)
                : (basePlanetaryYearDays ?? approxPlanetVal);
            const planetDelta = approxPlanetVal !== null ? formatDelta(approxPlanetVal, basePlanetYearRef) : '';
            const earthTooltip = `<span class="tooltip-icon" title="${tr('Земные сутки — 24 часа')}">(?)</span>`;
            const planetTooltip = `<span class="tooltip-icon" title="${tr('Сутки этой планеты, измеряемые локально от восхода до восхода')}">(?)</span>`;
            const lines = [
                `<div class="info-line">${earthTooltip} ${tr('земные сутки')}: <strong>${approxEarth}</strong>${earthDelta}</div>`,
                `<div class="info-line">${planetTooltip} ${tr('планетарные сутки')}: ${approxPlanetVal !== null ? `<strong>${formatDayValue(approxPlanetVal)}</strong>${planetDelta}` : '—'}</div>`
            ];
            setHudHtml(speedEl, lines.join(''));
        } else {
            const reason = selectedPlanet?.userData.distance === 0 ? '—'
                : window.DISTANCE_EXPONENT !== 2 ? tr('Кеплеровская оценка недоступна при n ≠ 2')
                : tr('Нет замкнутого эллипса у ближайшей звезды');
            setHudHtml(speedEl, reason);
        }
    }
    
    if (lengthEl) {
        if (siderealDays) {
            const sidValue = siderealDays;
            const solarValue = solarDays;
            const baseSidRef = (baseline.baselineSiderealDays !== undefined) ? baseline.baselineSiderealDays : siderealDays;
            const baseSolarRef = (baseline.baselineSolarDays !== undefined) ? baseline.baselineSolarDays : (baseSolarDays || solarDays);
            const sidDelta = formatHoursDelta(siderealDays, baseSidRef);
            const solarDelta = formatHoursDelta(solarDays, baseSolarRef);
            const sidTooltip = `<span class="tooltip-icon" title="${tr('Полный оборот планеты вокруг своей оси относительно звёзд, в часах')}">(?)</span>`;
            const solarTooltip = `<span class="tooltip-icon" title="${tr('Время между двумя местными полднями (восходами), в часах')}">(?)</span>`;
            const lines = [
                `<div class="info-line">${sidTooltip} ${tr('звездные сутки')}: <strong>${formatHoursValue(sidValue)}</strong>${sidDelta}</div>`,
                `<div class="info-line">${solarTooltip} ${tr('солнечные сутки')}: ${solarValue !== null ? `<strong>${formatHoursValue(solarValue)}</strong>${solarDelta}` : '—'}</div>`
            ];
            setHudHtml(lengthEl, lines.join(''));
        } else {
            setHudHtml(lengthEl, `<div class="info-line">—</div>`);
        }
    }
    
    if (stateEl) {
        setHudHtml(stateEl, dayInfo ? `<strong>${dayInfo.state}, ${dayInfo.timeLabel}</strong>` : '—');
    }
    
    const seasonEl = getCachedElement('seasonValue');
    if (seasonEl) {
        const seasonText = orbitPeriodDays ? getPlanetSeason(selectedPlanet) : null;
        setHudHtml(seasonEl, seasonText ? `<strong>${seasonText}</strong>` : '—');
    }
}

function recomputePlanetPeriods() {
    planets.forEach(planet => {
        if (planet.userData.distance === 0) {
            planet.userData.currentPeriodDays = null;
            return;
        }
        const stats = calculateOrbitEllipse(planet);
        planet.userData.currentPeriodDays = getCurrentPeriodDays(planet, stats);
    });
}
