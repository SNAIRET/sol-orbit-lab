const AU = 300;
const EARTH_YEAR = 365.25;

// JPL DE440, SI units. Simulation units use G = 1 and one solar mass.
const ASTRONOMICAL_UNIT_METERS = 149597870700;
const METERS_PER_PIXEL = ASTRONOMICAL_UNIT_METERS / AU;
const G_SI = 6.67430e-11;
const SOLAR_GM = 1.3271244004127942e20;
const SOLAR_MASS = SOLAR_GM / G_SI;
const TIME_UNIT_TO_DAYS = Math.sqrt(METERS_PER_PIXEL ** 3 / SOLAR_GM) / 86400;

const starTypes = {
    sun: {
        name: "Солнце",
        radius: 20,
        color: 0xFFAA00,
        mass: SOLAR_MASS,
    },
    redDwarf: {
        name: "Красный карлик",
        radius: 10,
        color: 0xFF4500,
        mass: 0.15 * SOLAR_MASS,
    }
};

// Orbital angles in degrees, masses in kg, periods in days.
const planetData = {
    sun: {
        name: "Солнце",
        radius: 20,
        color: 0xFFAA00,
        distance: 0,
        period: 0,
        inclination: 0,
        eccentricity: 0,
        rotationPeriod: 25.38,
        mass: SOLAR_MASS,
    },
    mercury: {
        name: "Меркурий",
        radius: 1.91,
        color: 0x8C7853,
        period: 87.97,
        rotationPeriod: 58.6462,
        mass: 3.30103e23,
    },
    venus: {
        name: "Венера",
        radius: 4.745,
        color: 0xFFB649,
        period: 224.7,
        rotationPeriod: -243.018,
        mass: 4.86731e24,
    },
    earth: {
        name: "Земля",
        radius: 5.0,
        color: 0x1E90FF,
        period: EARTH_YEAR,
        rotationPeriod: 0.99726968,
        mass: 3.98600435507e14 / G_SI,
    },
    // Mean lunar elements with an illustrative initial phase.
    moon: {
        name: "Луна",
        parent: 'earth',
        radius: 1.36,
        color: 0xd0cfca,
        distance: 384400000 / METERS_PER_PIXEL,
        period: 27.322,
        inclination: 5.145,
        ascendingNode: 1,
        periapsisArgument: 358,
        trueAnomaly: 300,
        eccentricity: 0.0549,
        rotationPeriod: 27.322,
        mass: 4.902800118e12 / G_SI,
    },
    mars: {
        name: "Марс",
        radius: 2.66,
        color: 0xCD5C5C,
        period: 687,
        rotationPeriod: 1.02595676,
        mass: 6.41691e23,
    },
    jupiter: {
        name: "Юпитер",
        radius: 28.0,
        color: 0xD2691E,
        period: 4333,
        rotationPeriod: 0.41354,
        mass: 1.898125e27,
    },
    saturn: {
        name: "Сатурн",
        radius: 23.5,
        color: 0xFAD5A5,
        period: 10759,
        rotationPeriod: 0.44401,
        mass: 5.68317e26,
    },
    uranus: {
        name: "Уран",
        radius: 10.0,
        color: 0x4FD0E7,
        period: 30687,
        rotationPeriod: -0.71833,
        mass: 8.68099e25,
    },
    neptune: {
        name: "Нептун",
        radius: 9.7,
        color: 0x4169E1,
        period: 60190,
        rotationPeriod: 0.67125,
        mass: 1.024092e26,
    }
};

// JPL fitted elements and rates per Julian century (Table 1, 1800–2050).
// https://ssd.jpl.nasa.gov/planets/approx_pos.html
const elements = {
    mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593,
        3.7e-7, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255,
        0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0,
        0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
    mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891,
        0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909,
        -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448,
        -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503,
        -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
    neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574,
        0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]
};

const meanRadiiKm = {
    sun:695700, redDwarf:125226, mercury:2439.4, venus:6051.8, earth:6371, moon:1737.4,
    mars:3389.5, jupiter:69911, saturn:58232, uranus:25362, neptune:24622
};

// JPL mean satellite elements, simplified orbital planes and phases.
for (const [key, name, km, radius, mass, period, e, tilt, phase, color] of [
    ['io', 'Ио', 421800, 1821.49, 8.93e22, 1.769, .004, 0, 20, 0xffcb63],
    ['europa', 'Европа', 671100, 1560.8, 4.798e22, 3.551, .009, .5, 136, 0xbf9b7a],
    ['ganymede', 'Ганимед', 1070400, 2631.2, 1.482e23, 7.1556, .001, .2, 284, 0x97877c],
    ['callisto', 'Каллисто', 1882700, 2410.3, 1.076e23, 16.69, .007, .3, 207, 0x787571]
]) {
    meanRadiiKm[key] = radius;
    planetData[key] = {
        name, parent:'jupiter', mass, color, radius:radius/1274, period, rotationPeriod:period,
        distance:km*1000/METERS_PER_PIXEL, inclination:3.13+tilt, eccentricity:e, phase
    };
}

const DEFAULT_DATE = '2025-01-01';
let startDate, startTimeMs;

function trueAnomalyAt(meanDegrees, e) {
    const m = meanDegrees % 360 * Math.PI/180;
    let E = m;
    for (let i=0; i<8; i++) E -= (E - e*Math.sin(E) - m)/(1 - e*Math.cos(E));
    return Math.atan2(Math.sqrt(1-e*e)*Math.sin(E), Math.cos(E)-e)*180/Math.PI;
}

function validDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const ms = Date.parse(date + 'T00:00:00+07:00');
    if (!Number.isFinite(ms) || date < '1800-01-02' || date > '2050-12-31' ||
        new Date(ms+7*3600000).toISOString().slice(0,10) !== date) return false;
    return true;
}

function setEpoch(date) {
    if (!validDate(date)) return false;
    const ms = Date.parse(date+'T00:00:00+07:00');
    startDate = date;
    startTimeMs = ms;
    const days = (ms - Date.UTC(2000,0,1,12))/86400000;
    for (const [key, row] of Object.entries(elements)) {
        const [a,e,i,L,p,node] = row.slice(0,6).map((v,j) => v + row[j+6]*days/36525);
        Object.assign(planetData[key], {
            distance:a*AU, eccentricity:e, inclination:i, ascendingNode:node,
            periapsisArgument:p-node, trueAnomaly:trueAnomalyAt(L-p,e)
        });
    }
    const moon = planetData.moon;
    moon.ascendingNode = (125.08 - .0529538*days)%360;
    moon.periapsisArgument = (318.15 + .1643573*days)%360;
    moon.trueAnomaly = trueAnomalyAt(134.963 + 13.064993*days, moon.eccentricity);
    for (const d of Object.values(planetData)) {
        if (d.parent === 'jupiter') d.trueAnomaly = trueAnomalyAt(d.phase + days*360/d.period, d.eccentricity);
    }
    return true;
}
setEpoch(DEFAULT_DATE);
