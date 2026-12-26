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
const FORCE_CUTOFF = 1e-5;
let maxPairFrequencySquared = 0;
const TWO_PI = Math.PI * 2;
const MAX_SUBSTEP_DT = 2.5;
const MAX_SUBSTEPS = 128;
const TRAIL_SEGMENTS = 720;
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

    planets.forEach(planet => {
        const data = planet.userData;

        if (!data.velocity) {
            if (data.distance > 0) {
                const primary = orbitCenter(planet);
                if (primary) {
                    const relPos = new THREE.Vector3().subVectors(planet.position, primary.position);
                    const r = Math.max(FORCE_CUTOFF, relPos.length());
                    const { mu, exponent } = getOrbitalMu(primary.userData, data);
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
                    const primaryVelocity = primary.userData.velocity || new Vector3D(0, 0, 0);
                    data.velocity = new Vector3D(
                        radialUnit.x * radialSpeed + tangentialUnit.x * tangentialSpeed + primaryVelocity.x,
                        radialUnit.y * radialSpeed + tangentialUnit.y * tangentialSpeed + primaryVelocity.y,
                        radialUnit.z * radialSpeed + tangentialUnit.z * tangentialSpeed + primaryVelocity.z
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

    if (relativeMassCache.length < planets.length) relativeMassCache = new Float64Array(planets.length);
    for (let i = 0; i < planets.length; i++) {
        relativeMassCache[i] = getEffectiveMass(planets[i].userData) / planetData.sun.mass;
    }
    recomputeAccelerations();
    stepLimited = false;
    updateCenterOfMass();
    updateVectorVisuals();
    invalidateScene();
    resetTracks();
    restartMeasurements();
    if (showTrails) {
        for (const planet of planets) updateEnhancedTrail(planet, true);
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

function recomputeAccelerations() {
    if (!planets || planets.length === 0) return;
    const distanceScale = Math.abs(window.DISTANCE_SCALE || 1) || 1;
    const distanceExponent = (Number.isFinite(window.DISTANCE_EXPONENT) ? window.DISTANCE_EXPONENT : 2);
    maxPairFrequencySquared = 0;
    const rootScale = Math.sqrt(distanceScale);
    const usePow = Math.abs(distanceExponent - 2) > 1e-9;
    const gravitationalConstant = getGravityConstant();
    const count = planets.length;
    for (let i = 0; i < count; i++) {
        planets[i].userData.acceleration.set(0, 0, 0);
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

            if (distance < FORCE_CUTOFF) continue;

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

function physicalRadiusKm(data) {
    return data.mergedRadius ?? meanRadiiKm[data.distance ? data.key : currentStarType];
}

function bodyFacts(d) {
    const radius = physicalRadiusKm(d), mass = getInertialMass(d);
    return {radius, mass, density:mass/(4*Math.PI/3*radius**3*1e12), gravity:6.67430e-11*mass/(radius*1000)**2};
}

// A Verlet drift is parabolic. Bound its deviation from the chord before subdividing.
function contactTime(x,y,z,vx,vy,vz,ax,ay,az,r,dt) {
    const c = x*x+y*y+z*z-r*r;
    if (c <= 0) return 0;
    const half = dt/2;
    const dx = vx+half*ax, dy = vy+half*ay, dz = vz+half*az;
    const speed2 = dx*dx+dy*dy+dz*dz;
    const dot = x*dx+y*dy+z*dz;
    const t = speed2 ? Math.max(0, Math.min(dt, -dot/speed2)) : 0;
    const px = x+t*dx, py = y+t*dy, pz = z+t*dz;
    const error = Math.sqrt(ax*ax+ay*ay+az*az)*dt*dt/8;
    if (!Number.isFinite(c+error) || px*px+py*py+pz*pz > (r+error)*(r+error)) return Infinity;
    if (error <= r*1e-10) {
        const discriminant = dot*dot-c*speed2;
        return dot < 0 && discriminant >= 0 ? c/(-dot+Math.sqrt(discriminant)) : Infinity;
    }
    const first = contactTime(x,y,z,vx,vy,vz,ax,ay,az,r,half);
    if (first <= half) return first;
    return half + contactTime(x+half*(vx+half*ax/2), y+half*(vy+half*ay/2), z+half*(vz+half*az/2),
        vx+half*ax, vy+half*ay, vz+half*az, ax,ay,az,r,half);
}

function impactTime(dt, p, u, q, v, r) {
    const x = q.x-p.x, y = q.y-p.y, z = q.z-p.z;
    const c = x*x+y*y+z*z-r*r;
    if (c <= 0) return 0;
    const vx = v.velocity.x-u.velocity.x, vy = v.velocity.y-u.velocity.y, vz = v.velocity.z-u.velocity.z;
    const ax = v.acceleration.x-u.acceleration.x, ay = v.acceleration.y-u.acceleration.y, az = v.acceleration.z-u.acceleration.z;
    // Lower bound on squared separation over the entire step.
    if (c + dt*(2*(x*vx+y*vy+z*vz) + Math.min(0,dt*(x*ax+y*ay+z*az))) > 0) return Infinity;
    return contactTime(x,y,z,vx,vy,vz,ax,ay,az,r,dt);
}

// Use the same moving origin and scale for the entire drift, before camera projection.
const visualShapes = [];
function updateVisualShapes(view) {
    for (let i=0; i<planets.length; i++) {
        const body = planets[i], d = body.userData;
        if (planetData[d.key]?.parent) {
            visualShapes[i] = null;
            continue;
        }
        const shape = visualShapes[i] ??= {
            position:new THREE.Vector3(), velocity:new THREE.Vector3(), acceleration:new THREE.Vector3()
        };
        const scale = atlasOrbitScale(d, view.linear);
        const star = scale === 1 ? null : getNearestStar(body);
        shape.radius = atlasRadius(d, view);
        projectAtlasVector(shape.position, body.position, star?.position, scale);
        projectAtlasVector(shape.velocity, d.velocity, star?.userData.velocity, scale);
        projectAtlasVector(shape.acceleration, d.acceleration, star?.userData.acceleration, scale);
    }
}

function firstImpact(dt, view = atlasUI?.view) {
    const visual = view?.visualCollisions;
    if (visual) updateVisualShapes(view);
    let hit;
    for (let i=0; i<planets.length; i++) {
        const a = planets[i], u = a.userData;
        const ra = physicalRadiusKm(u);
        for (let j=i+1; j<planets.length; j++) {
            const b = planets[j], v = b.userData;
            const r = (ra + physicalRadiusKm(v))*1000/METERS_PER_PIXEL;
            let time = impactTime(dt, a.position, u, b.position, v, r);
            if (visual && visualShapes[i] && visualShapes[j]) {
                const s = visualShapes[i], t = visualShapes[j];
                time = Math.min(time, impactTime(dt, s.position, s, t.position, t, s.radius+t.radius));
            }
            if (time === 0) return {a,b,time};
            if (time <= dt && (!hit || time < hit.time)) hit = {a,b,time};
        }
    }
    return hit;
}

function removeBody(body) {
    clearTrails([body]);
    planets.splice(planets.indexOf(body),1);
    for (const other of planets) {
        const d = other.userData;
        if (d.parent === body.userData.key) delete d.parent;
        delete d.predictionCenter;
    }
    currentStarCount = planets.filter(p => !p.userData.distance).length;
    const extra = planets.find(p => p.userData.key === 'star3');
    if (currentStarCount === 2 && extra) extra.userData.key = 'star2';
    for (const p of planets) {
        if (p.userData.distance) continue;
        const suffix = {sun:' A',star2:' B',star3:' C'}[p.userData.key];
        p.userData.name = starTypes[currentStarType].name + (currentStarCount > 1 ? suffix : '');
    }
}

function refreshSystem() {
    initPhysics(false);
    recomputePlanetPeriods();
    if (!atlasUI) return;
    createAllPredefinedOrbits();
    initVectorVisuals();
    updateVectorVisuals();
    refreshCatalog();
    updateHUD(true);
}

function mergeBodies(a,b) {
    // Preserve the primary star identifier and the more massive planet's identity.
    if (b.userData.key === 'sun' || (a.userData.distance && (!b.userData.distance ||
        getInertialMass(b.userData)>getInertialMass(a.userData)))) [a,b] = [b,a];
    const u = a.userData, v = b.userData;
    const ma = getInertialMass(u), mb = getInertialMass(v), fraction = mb/(ma+mb);
    a.position.lerp(b.position, fraction);
    for (const axis of ['x','y','z']) u.velocity[axis] += (v.velocity[axis]-u.velocity[axis])*fraction;
    const radius = physicalRadiusKm(u);
    u.mergedRadius = Math.cbrt(radius**3 + physicalRadiusKm(v)**3);
    u.originalMass = u.mass = (ma+mb)/(u.distance ? window.MASS_SCALE : window.SUN_MASS_SCALE);
    u.massScale = 1;
    if (selectedPlanet === b) selectedPlanet = a;
    removeBody(b);
    if (atlasUI) announceCollision(u.name, v.name);
}

// Velocity Verlet reuses the previous acceleration and evaluates gravity once per substep.
function updatePhysics(deltaTime, stepDays = null) {
    if (!planets || planets.length === 0) return;
    const days = stepDays ?? (deltaTime / 1000 * getSimulationDaysPerSecond());
    const dtTotal = days / TIME_UNIT_TO_DAYS;
    if (!Number.isFinite(dtTotal) || dtTotal <= 0) return;
    const budget = stepDays === null
        ? Math.ceil(MAX_SUBSTEPS * Math.max(1, timeSpeed / 1000))
        : MAX_SUBSTEPS * 64;
    let count = planets.length;
    let merged = false;

    if (accelScratch.length < count * 3) {
        accelScratch = new Float64Array(count * 3);
    }

    // Limit the angular step during close encounters.
    const angularStep = 0.02 / Math.max(1, Math.abs(window.DISTANCE_EXPONENT - 2));
    let integrated = 0;
    for (let step = 0; step < budget && integrated < dtTotal; step++) {
        const limit = Math.min(dtTotal - integrated, MAX_SUBSTEP_DT, angularStep / Math.sqrt(maxPairFrequencySquared));
        const impact = firstImpact(limit);
        const dt = impact?.time ?? limit;
        integrated += dt;
        for (let i = 0; i < count; i++) {
            const planet = planets[i];
            const data = planet.userData;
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

        recomputeAccelerations();

        for (let i = 0; i < count; i++) {
            const data = planets[i].userData;
            data.velocity.x += 0.5 * (accelScratch[i * 3] + data.acceleration.x) * dt;
            data.velocity.y += 0.5 * (accelScratch[i * 3 + 1] + data.acceleration.y) * dt;
            data.velocity.z += 0.5 * (accelScratch[i * 3 + 2] + data.acceleration.z) * dt;
        }
        if (impact) {
            mergeBodies(impact.a, impact.b);
            merged = true;
            count = planets.length;
            for (let i=0; i<count; i++) relativeMassCache[i] = getEffectiveMass(planets[i].userData)/planetData.sun.mass;
            recomputeAccelerations();
        }
        if (!merged) sampleTracks(currentTime + integrated * TIME_UNIT_TO_DAYS);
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
        });
        recomputeStarVelocities();
        currentTime = 0;
        initPhysics();
        setSimulationPaused(true);
        return;
    }

    stepLimited = integrated < dtTotal * (1 - 1e-12);
    currentTime += stepLimited ? integrated * TIME_UNIT_TO_DAYS : days;
    if (merged) {
        const limited = stepLimited;
        refreshSystem();
        stepLimited = limited;
    }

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

        if (showTrails) updateEnhancedTrail(planet, stepDays !== null);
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
            const distance = Math.max(FORCE_CUTOFF, Math.sqrt(dx * dx + dy * dy + dz * dz));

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
    const key = selectedPlanet?.userData.key;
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
        if (['planetSize', 'labelSize', 'vectorScale','startDate','saveName','luminosity'].includes(input.id) || ['file','checkbox'].includes(input.type)) continue;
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

    planets = [];
    currentStarCount = 1;
    createBodies();
    selectedPlanet = planets.find(p => p.userData.key === key) || planets[0];
    if (currentStarType !== 'sun') setStarType('sun', false);
    getCachedElement('startDate').value = startDate;
    getCachedElement('luminosity').value = 1;
    getCachedElement('collisionNotice').hidden = true;
    getCachedElement('visualCollisions').checked = atlasUI.view.visualCollisions = false;
    setStarCount(1);
    atlasUI.mode(atlasUI.view.mode);
    updateDateTime();
    updateHUD(true);
}

function clearTrails(bodies = planets) {
    for (const { userData } of bodies) {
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

    if (!data.distance || !orbitCenter(planet)) return;
    const points = [];
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
        points.push(orbitPosition(data, i / TRAIL_SEGMENTS * TWO_PI));
    }
    points.push(points[0]);

    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
        color: data.color,
        transparent: true,
        opacity: 0.5,
        linewidth: 2
    });

    const orbitLine = new THREE.Line(geometry, material);
    orbitLine.renderOrder = -1;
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

// Equal steps in eccentric anomaly close an ellipse without numerical drift.
function writePredictedEllipse(position, relative, elements) {
    const {semiMajorAxis:a, semiMinorAxis:b, eccentricity:e, eVec, hVec} = elements;
    const x = e > 1e-10 ? eVec.normalize() : relative.clone().normalize();
    const y = hVec.cross(x).normalize();
    const start = Math.atan2(relative.dot(y)/b, relative.dot(x)/a+e);
    position.setXYZ(0, relative.x, relative.y, relative.z);
    for (let i = 1; i < TRAIL_SEGMENTS; i++) {
        const angle = start + TWO_PI*i/TRAIL_SEGMENTS;
        const u = a*(Math.cos(angle)-e), v = b*Math.sin(angle);
        position.setXYZ(i, x.x*u+y.x*v, x.y*u+y.y*v, x.z*u+y.z*v);
    }
    position.copyAt(TRAIL_SEGMENTS, position, 0);
}

function updateEnhancedTrail(planet, force = false) {
    const data = planet.userData;
    if (!showTrails || !data.distance) return;
    const primary = orbitCenter(planet);
    if (!primary) return;
    if (!force && data.predictionCenter === primary && ++data.orbitUpdateCounter < 120) return;
    data.orbitUpdateCounter = 0;
    data.predictionCenter = primary;
    const { mu, exponent } = getOrbitalMu(primary.userData, data);
    if (!(mu > 0)) {
        if (data.dynamicOrbit) data.dynamicOrbit.visible = false;
        return;
    }
    let orbit = data.dynamicOrbit;
    if (!orbit) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((TRAIL_SEGMENTS+1)*3), 3));
        const material = new THREE.LineBasicMaterial({
            color: data.color, transparent: true, opacity: .8, depthWrite: false
        });
        orbit = new THREE.Line(geometry, material);
        orbit.frustumCulled = false;
        data.dynamicOrbit = orbit;
    }

    const position = orbit.geometry.getAttribute('position');
    const relative = new THREE.Vector3().subVectors(planet.position, primary.position);
    const ellipse = calculateOrbitEllipse(planet);
    let count;
    if (ellipse && ellipse.semiMajorAxis < 20*relative.length()) {
        writePredictedEllipse(position, relative, ellipse);
        count = TRAIL_SEGMENTS+1;
    } else {
        const velocity = new THREE.Vector3().subVectors(data.velocity, primary.userData.velocity);
        count = writeOpenPrediction(position, relative, velocity, mu, exponent);
    }
    orbit.geometry.setDrawRange(0, count);
    position.needsUpdate = true;
    orbit.visible = count > 1;
}

// Escape paths and non-Keplerian predictions must not join back to their starting point.
function writeOpenPrediction(position, p, v, mu, exponent) {
    const maxStep = TWO_PI*p.length() / (Math.max(v.length(), 1e-6)*TRAIL_SEGMENTS);
    let count = 0;
    while (count <= TRAIL_SEGMENTS) {
        const r = p.length();
        if (!(r > FORCE_CUTOFF && r < 1e30)) break;
        position.setXYZ(count++, p.x, p.y, p.z);
        const factor = mu / Math.pow(r, exponent+1);
        const dt = Math.min(maxStep, .04/Math.sqrt(factor));
        if (!(dt > 0) || !Number.isFinite(dt)) break;
        v.addScaledVector(p, -.5*dt*factor);
        p.addScaledVector(v, dt);
        const next = p.length();
        if (!(next > FORCE_CUTOFF)) break;
        v.addScaledVector(p, -.5*dt*mu / Math.pow(next, exponent+1));
    }
    return count;
}

const NSK_DATE_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC'
});
const NSK_TIME_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
    hourCycle: 'h23'
});

function updateDateTime() {
    const simulationDate = new Date(getSimulationDate().getTime()+7*3600000);
    const dateEl = getCachedElement('currentDate');
    const timeEl = getCachedElement('currentTime');
    if (dateEl) dateEl.textContent = NSK_DATE_FORMATTER.format(simulationDate);
    if (timeEl) timeEl.textContent = `${NSK_TIME_FORMATTER.format(simulationDate)} NSK`;
}

function getSimulationDate() {
    const totalDays = Number.isFinite(currentTime) ? currentTime : 0;
    // Clamp timestamps to the range accepted by Date and Intl.
    const timestamp = Math.min(Math.max(startTimeMs + totalDays * 86400000, -8.64e15), 8.64e15);
    return new Date(timestamp);
}

function getSeasonLabelByFraction(fraction) {
    const phase = ((fraction % 1) + 1) % 1;
    if (phase < 0.25) return tr('Зима');
    if (phase < 0.5) return tr('Весна');
    if (phase < 0.75) return tr('Лето');
    return tr('Осень');
}

function getPlanetSeason(planet) {
    const relative = planet.position.clone().sub(getNearestStar(planet).position);
    const angle = getTrueAnomaly(relative, planet.userData);
    return getSeasonLabelByFraction((angle - planet.userData.initialAngle) / TWO_PI + 1e-12);
}

function getSolarDayLengthDays(planet, orbitDays = planet?.userData.currentPeriodDays) {
    if (!planet || planet.userData.distance === 0 || !Number.isFinite(orbitDays)) return null;
    if (planet.userData.parent) orbitDays = calculateOrbitEllipse(orbitCenter(planet))?.periodDays;
    if (!Number.isFinite(orbitDays)) return null;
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
    const primary = orbitCenter(planet);
    if (!primary) return null;

    const velocityData = planet.userData?.velocity;
    if (!velocityData) return null;

    const rVec = new THREE.Vector3().subVectors(planet.position, primary.position);
    const vVec = new THREE.Vector3(velocityData.x, velocityData.y, velocityData.z);
    const primaryVelocity = primary.userData?.velocity;
    if (primaryVelocity) {
        vVec.x -= primaryVelocity.x;
        vVec.y -= primaryVelocity.y;
        vVec.z -= primaryVelocity.z;
    }

    const { mu, exponent } = getOrbitalMu(primary.userData, planet.userData);
    const r = rVec.length();
    const v2 = vVec.lengthSq();
    if (!Number.isFinite(mu) || mu <= 0 || !Number.isFinite(r) || r === 0 || !Number.isFinite(v2)) {
        return null;
    }

    if (Math.abs(exponent - 2) > 1e-9) return null;

    const specificEnergy = 0.5 * v2 - mu / r;
    if (specificEnergy >= -1e-12 * mu / r) return null;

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

    return { perimeter, semiMajorAxis, semiMinorAxis, eccentricity, periodDays, eVec, hVec };
}

// Two opposite sectors of the instantaneous ellipse, each spanning one tenth of a period.
function equalAreaSectors(planet) {
    const orbit = calculateOrbitEllipse(planet);
    if (!orbit || orbit.eccentricity > 0.9999) return null;
    const { semiMajorAxis: a, semiMinorAxis: b, eccentricity: e, periodDays, hVec, eVec } = orbit;
    const x = e > 1e-8 ? eVec.normalize() : planet.position.clone().sub(orbitCenter(planet).position).normalize();
    const y = hVec.cross(x).normalize();
    const halfSpan = Math.PI / 10;
    const arcs = [0, Math.PI].map(center => {
        let lo = 0, hi = Math.PI;
        for (let n = 0; n < 36; n++) {
            const u = (hi + lo) / 2;
            if (u - e * Math.sin(center + u) < halfSpan) lo = u;
            else hi = u;
        }
        return Array.from({length: 65}, (_, i) => {
            const u = center + hi * (i / 32 - 1);
            return x.clone().multiplyScalar(a * (Math.cos(u) - e)).addScaledVector(y, b * Math.sin(u));
        });
    });
    return { arcs, days: periodDays / 10, area: Math.PI * a * b / 10 };
}

const TRACK_POINTS = 512;
const tracks = new WeakMap();
let nextTrackSample = Infinity;

function resetTracks() {
    for (const body of planets) {
        const d = body.userData;
        const center = (d.parent || (d.distance && currentStarCount === 1)) ? orbitCenter(body) : null;
        tracks.set(body, {
            center, points: new Float32Array(TRACK_POINTS * 3), count: 0,
            interval: Math.min(2, (d.period || 100) / 420), next: currentTime
        });
    }
    nextTrackSample = currentTime;
    sampleTracks(currentTime);
}

function sampleTracks(time) {
    if (time < nextTrackSample) return;
    nextTrackSample = Infinity;
    for (const body of planets) {
        const track = tracks.get(body);
        if (time >= track.next) {
            const { x, y, z } = body.position;
            const origin = track.center?.position;
            const i = track.count++ % TRACK_POINTS * 3;
            track.points[i] = x - (origin?.x ?? 0);
            track.points[i + 1] = y - (origin?.y ?? 0);
            track.points[i + 2] = z - (origin?.z ?? 0);
            track.next = time + track.interval;
        }
        nextTrackSample = Math.min(nextTrackSample, track.next);
    }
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

function updateHUD(force = false) {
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
        const star = orbitCenter(selectedPlanet);
        const lunar = !!selectedPlanet.userData.parent;
        setHudHtml(getCachedElement('distanceTitle'), tr(lunar ? (selectedPlanet.userData.parent === 'earth' ? 'До Земли' : 'До Юпитера') : currentStarCount ? 'До звезды' : 'До центра масс'));
        setHudHtml(getCachedElement('periodTitle'), tr(lunar ? 'Период обращения (дни)' : 'Длительность года (дни)'));
        const distancePixels = selectedPlanet.userData.distance && star
            ? star.position.distanceTo(selectedPlanet.position) : selectedPlanet.position.distanceTo(centerOfMass);

        const distanceValueEl = getCachedElement('distanceValue');
        if (distanceValueEl) {
            if (distanceUnit === 'KM') {
                const distanceMillionKm = (distancePixels * METERS_PER_PIXEL) / 1000 / 1e6;
                setHudHtml(distanceValueEl, `${distanceMillionKm.toFixed(2)}<span class="hud-unit">${tr('млн км')}</span>`);
            } else {
                const distanceAU = (distancePixels / AU).toFixed(lunar ? 5 : 2);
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

    updateOrbitInfoUI(force);
    if (force && atlasUI) updateFacts();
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
                : selectedPlanet.userData.parent ? tr('Нет замкнутой орбиты вокруг планеты')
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
        const seasonText = orbitPeriodDays && !selectedPlanet.userData.parent ? getPlanetSeason(selectedPlanet) : null;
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
