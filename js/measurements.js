const ENERGY_HISTORY_MAX = 720;
const ENERGY_SAMPLE_INTERVAL = 250;
const energyHistory = [];
let energyBaseline = null;
let energySampleAccumulator = 0;

function makeMeasurement(time, energy, momentum, baseline) {
    const delta = energy.total - baseline.total;
    // Use absolute drift when the baseline energy is close to zero.
    const scale = Math.abs(baseline.kinetic) + Math.abs(baseline.potential);
    const relativeError = Math.abs(baseline.total) <= 1e-12 * scale
        ? null : delta / Math.abs(baseline.total);
    return { time, ...energy, ...momentum, delta, relativeError };
}

function measureMotion(momentum) {
    const { metersPerPixel, secondsPerTimeUnit } = getSimulationUnitScales();
    const velocityUnit = metersPerPixel / secondsPerTimeUnit;
    const totalMass = planets.reduce((m, p) => m + getInertialMass(p.userData), 0);
    const drift = new THREE.Vector3(momentum.px, momentum.py, momentum.pz).divideScalar(totalMass * velocityUnit);
    const motion = {};
    for (const body of planets) {
        const d = body.userData;
        const center = d.parent ? orbitCenter(body) : d.distance && currentStarCount ? planets[0] : null;
        const relative = new THREE.Vector3().subVectors(d.velocity, center?.userData.velocity ?? drift);
        motion[d.key] = {
            reference: center?.userData.key ?? 'barycenter',
            distance: body.position.distanceTo(center?.position ?? centerOfMass) * metersPerPixel / 1000,
            speed: relative.length() * velocityUnit / 1000
        };
    }
    return motion;
}

function drawOrbitGraph(ctx, field) {
    const key = selectedPlanet?.userData.key;
    const latest = energyHistory.at(-1).motion[key];
    if (!latest) return;
    const reference = planets.find(p => p.userData.key === latest.reference);
    const relation = field === 'relation';
    const unit = tr(field !== 'distance' ? 'км/с' : 'км');
    const label = (field !== 'distance' ? 'v' : 'r') + ', ' + unit;
    getCachedElement('orbitReference').textContent = tr('Относительно') + ' · ' + tr(reference?.userData.name ?? 'Центр масс');
    getCachedElement('orbitObject').textContent = tr(selectedPlanet.userData.name);
    getCachedElement('orbitValue').textContent = Number(latest[relation ? 'speed' : field].toPrecision(6)) + ' ' + unit;
    drawMeasurements(ctx, field, label, '--energy-line', point => {
        const m = point.motion[key];
        if (m?.reference === latest.reference) return m[relation ? 'speed' : field];
    });
}

function sampleMeasurements() {
    if (energyHistory.at(-1)?.time === currentTime) return;
    const energy = calculateSystemEnergy();
    const momentum = calculateSystemMomentum();
    if (!Number.isFinite(energy.total) || !Number.isFinite(momentum?.magnitude)) return;
    energyBaseline ??= energy;
    const sample = makeMeasurement(currentTime, energy, momentum, energyBaseline);
    sample.motion = measureMotion(momentum);
    energyHistory.push(sample);
    if (energyHistory.length > ENERGY_HISTORY_MAX) energyHistory.shift();

    refreshGraph();
}

function recordEnergySample(deltaTime, force = false) {
    energySampleAccumulator += deltaTime;
    if (!force && energySampleAccumulator < ENERGY_SAMPLE_INTERVAL) return;
    energySampleAccumulator = force ? 0 : energySampleAccumulator % ENERGY_SAMPLE_INTERVAL;
    sampleMeasurements();
}

function restartMeasurements() {
    energyHistory.length = 0;
    energyBaseline = null;
    energySampleAccumulator = 0;
    sampleMeasurements();
    for (const id of ['energyKinetic', 'energyPotential', 'energyTotal']) getCachedElement(id).textContent = '—';
    setLocalizedText(getCachedElement('energyStatus'), () => tr('Вычисляет энергию всей системы.'));
}

function measurementsCsv(samples, key = selectedPlanet?.userData.key) {
    const rows = ['time_days,kinetic_J,potential_J,total_J,delta_J,relative_error,px_kg_m_s,py_kg_m_s,pz_kg_m_s,momentum_kg_m_s'];
    if (key) rows[0] += ',body,reference,distance_km,speed_km_s';
    for (const point of samples) {
        const motion = point.motion?.[key];
        const extra = key ? [key, motion?.reference, motion?.distance, motion?.speed] : [];
        rows.push([point.time, point.kinetic, point.potential, point.total, point.delta,
            point.relativeError, point.px, point.py, point.pz, point.magnitude, ...extra].join(','));
    }
    return rows.join('\r\n') + '\r\n';
}

function downloadMeasurements() {
    sampleMeasurements();
    if (!energyHistory.length) return;
    const csv = new Blob(['\uFEFF', measurementsCsv(energyHistory)], { type: 'text/csv;charset=utf-8' });
    downloadFile(csv, 'SOL-' + getSimulationDate().toISOString().replace(/[:.]/g, '-') + '.csv');
}

function downloadFile(blob, filename) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

let pinnedSeries = null;

function setupSeriesComparison() {
    const pin = getCachedElement('pinSeries'), unpin = getCachedElement('unpinSeries');
    pin.onclick = () => {
        sampleMeasurements();
        if (energyHistory.length<2) return labNotice(tr('Нужно минимум два измерения'));
        pinnedSeries = {
            label: getCachedElement('saveName').value.trim() || tr('Опыт')+' · '+startDate,
            samples: energyHistory.slice()
        };
        unpin.hidden = false;
        labNotice(tr('Закреплено')+' · '+pinnedSeries.label);
        refreshGraph();
    };
    unpin.onclick = () => {
        pinnedSeries = null;
        unpin.hidden = true;
        refreshGraph();
    };
}

function drawMeasurements(ctx, field, label, lineColor, valueOf = point => point[field]) {
    const canvas = ctx.canvas;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height || !energyHistory.length) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
    if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const palette = getComputedStyle(canvas);
    const ink = palette.getPropertyValue('--plot-ink');
    const grid = palette.getPropertyValue('--plot-grid');
    ctx.fillStyle = palette.getPropertyValue('--plot-bg');
    ctx.fillRect(0, 0, width, height);
    const relation = field === 'relation';
    const lines = [];
    const legend = getCachedElement('plotLegend');
    const body = selectedPlanet?.userData.key;
    const zero = ['relativeError','delta','magnitude','px','py','pz','both'].includes(field);
    let min = zero ? 0 : Infinity, max = zero ? 0 : -Infinity;
    let first = Infinity, last = -Infinity;
    function addSeries(samples, pinned) {
        for (const metric of field === 'both' ? ['kinetic','potential'] : [field]) {
            const second = metric === 'potential' && field === 'both';
            const channel = second ? '--momentum-line' : lineColor;
            const color = palette.getPropertyValue(pinned ? (second ? '--pin-alt' : '--pin-line') : channel).trim();
            const prefix = field === 'both' ? (metric === 'kinetic' ? 'K · ' : 'U · ') : '';
            const name = prefix+(pinned ? pinnedSeries.label : tr('Текущий'));
            const points = [];
            for (const sample of samples) {
                const x = relation ? sample.motion[body]?.distance : sample.time-(pinnedSeries ? samples[0].time : 0);
                const y = field === 'both' ? sample[metric] : valueOf(sample);
                if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
                first = Math.min(first,x);
                last = Math.max(last,x);
                min = Math.min(min,y);
                max = Math.max(max,y);
                points.push([x,y]);
            }
            lines.push({color, pinned, name, points});
        }
    }
    addSeries(energyHistory,false);
    if (pinnedSeries) addSeries(pinnedSeries.samples,true);
    legend.hidden = lines.length < 2;
    if (!legend.hidden) {
        legend.replaceChildren(...lines.map(line => {
            const span = document.createElement('span');
            if (line.pinned) span.className = 'reference';
            span.style.setProperty('--stroke',line.color);
            span.textContent = line.points.length ? line.name : tr('Нет данных для этого тела');
            return span;
        }));
    }
    if (!Number.isFinite(first)) return;
    if (max === min) {
        const padding = Math.abs(max) * 0.01 || 1e-12;
        max += padding;
        min -= padding;
    }
    const digits = Math.min(14, Math.max(2,
        Math.ceil(Math.log10(Math.max(Math.abs(min), Math.abs(max)) / (max - min))) + 1));
    ctx.font = '11px Consolas, monospace';
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.fillText(label, 10, 16);
    const left = Math.min(width * 0.46, ctx.measureText(min.toExponential(digits)).width + 17);
    const right = width - 12;
    const top = 30;
    const bottom = height - 30;
    for (let i = 0; i <= 4; i++) {
        const y = top + (bottom - top) * i / 4;
        const value = max - i / 4 * (max - min);
        ctx.fillText(value === 0 ? '0' : value.toExponential(digits), 7, y + 4, left - 14);
        ctx.fillStyle = grid;
        ctx.fillRect(left, y, right - left, 1);
        ctx.fillStyle = ink;
    }
    ctx.fillStyle = ink;
    const seconds = !relation && last-first<.01;
    const xLabel = relation ? 'r, '+tr('км') : 't, '+tr(seconds ? 'с' : 'дн.');
    const precision = Math.min(13,Math.max(5,Math.ceil(Math.log10(Math.max(1,last)/(last-first || 1)))+2));
    const number = x => Number((seconds ? (x-first)*86400 : x).toPrecision(precision)).toString();
    const maxWidth = Math.max(12,(right-left-ctx.measureText(xLabel).width)/2-6);
    ctx.fillText(number(first),left,height-9,maxWidth);
    ctx.textAlign = 'center';
    ctx.fillText(xLabel,(left+right)/2,height-9);
    ctx.textAlign = 'right';
    if (last>first) ctx.fillText(number(last),right,height-9,maxWidth);
    for (const line of lines) {
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.pinned ? 2 : 1.6;
        ctx.setLineDash(line.pinned ? [5,4] : []);
        ctx.beginPath();
        for (const [r,v] of line.points) {
            const x = left + (r-first)/(last-first || 1)*(right-left);
            const y = top + (max-v)/(max-min)*(bottom-top);
            ctx.lineTo(x,y);
            if (line.points.length===1) ctx.arc(x,y,2,0,Math.PI*2);
        }
        ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = lines[0].color;
}
