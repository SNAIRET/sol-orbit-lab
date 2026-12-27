const findBody = key => planets.find(body => body.userData.key === key);

// Collinear roots in units of the current separation, with the primary at x=0.
function lagrangePoints(a, b) {
    if (!a || !b || a === b || window.DISTANCE_EXPONENT !== 2) return [];
    const m1 = getInertialMass(a.userData), m2 = getInertialMass(b.userData);
    const g1 = a.userData.gravityScale ?? 1, g2 = b.userData.gravityScale ?? 1;
    if (!m1 || !m2 || !g1 || !g2) return [];
    // Unit-gravity test particle in a frame rotating at the pair's circular frequency.
    const mu = m2/(m1+m2);
    const pullA = m1/(m1+m2)/g2, pullB = mu/g1;
    const delta = b.position.clone().sub(a.position);
    const normal = delta.clone().cross(new THREE.Vector3().subVectors(b.userData.velocity, a.userData.velocity));
    if (!normal.lengthSq()) return [];
    function root(lo, hi) {
        for (let i=0; i<55; i++) {
            const x = (lo+hi)/2;
            const f = x-mu-pullA*Math.sign(x)/x**2-pullB*Math.sign(x-1)/(x-1)**2;
            if (f > 0) hi=x;
            else lo=x;
        }
        return a.position.clone().addScaledVector(delta, (lo+hi)/2);
    }
    const limit = 1 + Math.cbrt(pullA + pullB);
    const points = [root(0,1), root(1,1+limit), root(-limit,0)];
    const r1 = Math.cbrt(1/g2), r2 = Math.cbrt(1/g1);
    if (r1+r2 <= 1 || Math.abs(r1-r2) >= 1) return points;
    const x = (1+r1*r1-r2*r2)/2;
    const mid = a.position.clone().addScaledVector(delta, x);
    const side = normal.normalize().cross(delta).multiplyScalar(Math.sqrt(Math.max(0, r1*r1-x*x)));
    return [...points, mid.clone().add(side), mid.sub(side)];
}

function zoneBounds(luminosity) {
    const scale = Math.sqrt(luminosity);
    return [.95*scale, 1.67*scale];
}

// Project the two shadow cones onto the plane through the receiver.
function eclipseGeometry(star, blocker, receiver) {
    if (!star || !blocker || !receiver) return null;
    const axis = blocker.position.clone().sub(star.position);
    const length = axis.length();
    if (!length) return null;
    axis.divideScalar(length);
    const offset = receiver.position.clone().sub(blocker.position);
    const along = offset.dot(axis);
    if (along <= 0) return null;
    const r = physicalRadiusKm(receiver.userData);
    offset.addScaledVector(axis,-along).multiplyScalar(METERS_PER_PIXEL/1000/r);
    const source = physicalRadiusKm(star.userData), occulting = physicalRadiusKm(blocker.userData);
    const inner = (occulting-(source-occulting)*along/length)/r;
    const outer = (occulting+(source+occulting)*along/length)/r;
    const separation = offset.length();
    if (separation >= outer+1) return null;
    const solar = receiver.userData.key === 'earth';
    const kind = solar
        ? separation >= 1 + Math.abs(inner) ? 'Частичное' : inner < 0 ? 'Кольцеобразное' : 'Полное'
        : inner <= 0 || separation >= inner+1 ? 'Полутеневое' : separation+1 <= inner ? 'Полное' : 'Частичное';
    return {axis, offset, inner, outer, solar, kind, receiver};
}

function setupAlignment(key, earth) {
    const moon = findBody('moon'), sun = findBody('sun');
    const radial = earth.position.clone().sub(sun.position).normalize();
    const tangent = new THREE.Vector3().crossVectors(radial, new THREE.Vector3(0,1,0)).normalize();
    const sign = key === 'lunar' ? 1 : -1;
    if (key === 'impact') radial.copy(tangent);
    moon.userData.contactScale = key === 'impact';
    const distance = (key === 'impact' ? 30000 : 360000)*1000/METERS_PER_PIXEL;
    moon.position.copy(earth.position).addScaledVector(radial, sign*distance);
    const speed = key === 'impact' ? 0 : Math.sqrt(getOrbitalMu(earth.userData, moon.userData).mu/distance);
    const v = tangent.multiplyScalar(sign*speed).add(earth.userData.velocity);
    moon.userData.velocity.set(v.x,v.y,v.z);
    initPhysics();
    recomputePlanetPeriods();
}

let collisionTimer;
function announceCollision(a,b) {
    const notice = getCachedElement('collisionNotice');
    const message = tr('Слияние') + ' · ' + tr(a) + ' + ' + tr(b);
    const recent = notice.hidden ? [] : notice.textContent.split('\n').slice(-2);
    notice.textContent = [...recent, message].join('\n');
    notice.hidden = false;
    clearTimeout(collisionTimer);
    collisionTimer = setTimeout(() => notice.hidden = true, 5000);
}

function fillBodies(select, value, skip, empty) {
    const options = planets.filter(p => p !== skip).map(({userData:d}) => new Option(tr(d.name),d.key));
    if (empty) options.unshift(new Option(tr(empty),''));
    select.replaceChildren(...options);
    if (options.some(option => option.value === value)) select.value = value;
}

function updateFacts() {
    const select = getCachedElement('compareBody');
    if (select.dataset.selected !== selectedPlanet.userData.key) {
        fillBodies(select,select.value,selectedPlanet,'Без сравнения');
        select.dataset.selected = selectedPlanet.userData.key;
    }
    const data = [selectedPlanet,findBody(select.value)].filter(Boolean).map(p => p.userData);
    const values = data.map(bodyFacts);
    const table = getCachedElement('facts');
    table.replaceChildren();
    const add = (label,items) => {
        const row = table.insertRow();
        for (const item of [label,...items]) row.insertCell().textContent = item;
    };
    add('',data.map(d => tr(d.name)));
    for (const [key,label,unit] of [['radius','Радиус','км'],['mass','Масса','кг'],
        ['density','Плотность','г/см³'],['gravity','Ускорение g','м/с²']]) {
        add(tr(label)+', '+tr(unit), values.map(v => key==='mass' ? v.mass.toExponential(2)
            : v[key].toLocaleString(language,{maximumSignificantDigits:5})));
    }
}

function refreshStudyControls() {
    const $ = getCachedElement;
    const first = $('primary'), second = $('secondary');
    fillBodies(first,first.value || 'sun');
    fillBodies(second,second.value || 'earth',findBody(first.value));
    $('compareBody').dataset.selected = '';
    updateFacts();
    for (const id of ['starTypeSun','starTypeRedDwarf','applyKepler','luminosity']) $(id).disabled = !currentStarCount;
    for (let i=1; i<=3; i++) $('starCount'+i).classList.toggle('active',currentStarCount===i);
    $('starDistanceControl').style.display = currentStarCount>1 ? 'block':'none';
    updateStudyLayers();
}

function luminosityValue() {
    const input = getCachedElement('luminosity');
    return input.value && input.validity.valid ? +input.value : currentStarType === 'sun' ? 1 : .003;
}

function updateStudyLayers() {
    const $ = getCachedElement;
    const view = atlasUI.view;
    view.luminosity = luminosityValue();
    $('zoneControls').hidden = !view.habitable;
    $('zoneRange').textContent = zoneBounds(view.luminosity).map(n=>+n.toPrecision(4)).join('–')+' '+tr('а.е.');
    const disabled = planets.length<2 || window.DISTANCE_EXPONENT !== 2;
    $('lagrange').disabled = disabled;
    if (disabled || !view.linear) view.lagrange = $('lagrange').checked = false;
    $('pairControls').hidden = !view.lagrange;
    view.pair = [findBody($('primary').value),findBody($('secondary').value)];
    invalidateScene();
}

function setupStudy() {
    const $ = getCachedElement;
    $('compareBody').onchange = updateFacts;
    $('luminosity').oninput = updateStudyLayers;
    $('luminosity').onchange = () => {
        $('luminosity').value = luminosityValue();
        updateStudyLayers();
    };
    $('primary').onchange = refreshStudyControls;
    $('secondary').onchange = updateStudyLayers;
    $('framePair').onclick = () => atlasUI.framePair();
    $('dateForm').onsubmit = event => {
        event.preventDefault();
        if (!setEpoch($('startDate').value)) return;
        startPaused();
        resetSimulation();
        saveView();
    };
    $('openKeys').onclick = () => $('keys').showModal();
    $('closeKeys').onclick = () => $('keys').close();
    $('keys').onclick = event => {
        const r = $('keys').getBoundingClientRect();
        if (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom) $('keys').close();
    };
    document.addEventListener('languagechange',refreshStudyControls);
    refreshStudyControls();
    setupTips();
}

function setupTips() {
    const tip = document.createElement('div');
    tip.id = 'tip';
    tip.setAttribute('role','tooltip');
    tip.hidden = true;
    document.body.append(tip);
    let target, timer, originalTitle;
    const hide = () => {
        clearTimeout(timer);
        tip.hidden = true;
        if (originalTitle && target && !target.title) target.title = originalTitle;
        target = null;
        originalTitle = '';
    };
    const show = event => {
        if (event.pointerType === 'touch') return;
        const el = event.target.closest('button,select,input,label,[title],.tooltip-icon');
        if (!el || el === target || el.closest('#objects,#labels,dialog')) return;
        hide();
        target = el;
        originalTitle = el.title;
        if (originalTitle) el.removeAttribute('title');
        timer = setTimeout(() => {
            if (!el.isConnected || !el.getClientRects().length) return;
            const key = el.dataset.tip || el.control?.dataset.tip;
            const label = (key && tr(key)) || el.title || originalTitle || el.getAttribute('aria-label') || el.labels?.[0]?.textContent ||
                el.closest('.control-section')?.querySelector('.control-label')?.textContent || el.textContent;
            if (!label?.trim()) return;
            tip.textContent = label.trim();
            tip.hidden = false;
            const r = el.getBoundingClientRect();
            tip.style.left = Math.max(6,Math.min(innerWidth-tip.offsetWidth-6, r.left+(r.width-tip.offsetWidth)/2))+'px';
            tip.style.top = (r.top>tip.offsetHeight+14 ? r.top-tip.offsetHeight-8 : r.bottom+8)+'px';
        },400);
    };
    document.addEventListener('pointerover',show);
    document.addEventListener('pointerout',e => {
        if (target && !target.contains(e.relatedTarget)) hide();
    });
    document.addEventListener('focusin',e => { if (e.target.matches(':focus-visible')) show(e); });
    for (const event of ['focusout','pointerdown','keydown']) document.addEventListener(event,hide,true);
    document.addEventListener('scroll',() => {
        if (!tip.hidden || !target?.matches(':hover,:focus-visible')) hide();
    },true);
}
