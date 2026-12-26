function createStudyLayers(overlays, behindBodies) {
    const zone = new THREE.Group();
    const transparent = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
    function band(inner, outer, opacity) {
        const mesh = new THREE.Mesh(new THREE.RingGeometry(inner * AU, outer * AU, 256),
            new THREE.MeshBasicMaterial({ ...transparent, color: 0x54e5b4, opacity }));
        mesh.rotation.x = -Math.PI/2;
        zone.add(mesh);
    }
    band(.95, 1.67, .105);
    band(.95, .955, .6);
    band(1.665, 1.67, .6);
    overlays.add(zone);

    const sectors = new THREE.Group();
    for (const color of [0xff9958, 0x72d7ff]) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(66 * 3), 3));
        const indices = [];
        for (let i = 1; i <= 64; i++) indices.push(0, i, i + 1);
        geometry.setIndex(indices);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ ...transparent, color, opacity: .32 }));
        mesh.frustumCulled = false;
        const edge = new THREE.BufferGeometry();
        edge.setAttribute('position', geometry.attributes.position);
        const outline = new THREE.LineLoop(edge, new THREE.LineBasicMaterial({ ...transparent, color, opacity: .9 }));
        outline.frustumCulled = false;
        mesh.add(outline);
        sectors.add(mesh);
    }
    overlays.add(sectors);
    const readout = document.getElementById('areaReadout');
    const formats = new Map(['ru','en'].map(lang => [lang, new Intl.NumberFormat(lang, {maximumSignificantDigits:4})]));
    let lastSectorUpdate = -Infinity, lastSource, lastTrack, lastLanguage, lastTime;
    function updateLayers(view, target, factor, origin) {
        zone.visible = view.habitable && view.linear && currentStarCount === 1;
        if (zone.visible) {
            zone.position.copy(planets[0].position);
            zone.scale.setScalar(Math.sqrt(view.luminosity || 1));
        }
        const hide = !view.areas || !overlays.visible;
        if (readout.hidden !== hide) readout.hidden = hide;
        if (hide) {
            lastSource = null;
            sectors.visible = false;
            return;
        }
        const body = target.source;
        const now = performance.now();
        if (lastSource !== body || lastTrack !== tracks.get(body) || lastLanguage !== language || (lastTime !== currentTime && (now-lastSectorUpdate > 100 || isPaused))) {
            lastSectorUpdate = now;
            lastTime = currentTime;
            lastSource = body;
            lastTrack = tracks.get(body);
            lastLanguage = language;
            const result = equalAreaSectors(body);
            sectors.visible = !!result;
            if (result) {
                result.arcs.forEach((arc, i) => {
                    const attribute = sectors.children[i].geometry.attributes.position;
                    arc.forEach((p, j) => attribute.setXYZ(j + 1, p.x, p.y, p.z));
                    attribute.needsUpdate = true;
                });
                const area = result.area / AU ** 2;
                const unit = tr('а.е.') + '²';
                const format = formats.get(language);
                const text = 'Δt = ' + format.format(result.days) + ' ' + tr('сут') +
                    '  ·  S₁ = S₂ ≈ ' + format.format(area) + ' ' + unit;
                if (readout.textContent !== text) readout.textContent = text;
            } else {
                readout.textContent = tr('Выберите тело с замкнутой орбитой при n = 2.');
            }
        }
        sectors.position.copy(origin);
        sectors.scale.setScalar(factor);
    }

    function updateTrack(b, enabled, active, factor, origin) {
        if (!enabled) {
            if (b.track) b.track.visible = false;
            return;
        }
        const track = tracks.get(b.source);
        if (!b.track) {
            const geometry = new THREE.BufferGeometry();
            const position = new THREE.BufferAttribute(new Float32Array(3 * (TRACK_POINTS + 1)), 3);
            geometry.setAttribute('position', position.setUsage(THREE.DynamicDrawUsage));
            const colors = new Float32Array(position.array.length);
            for (let i=0; i<=TRACK_POINTS; i++) colors.fill(.05+.95*(i/TRACK_POINTS)**2, i*3, i*3+3);
            geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            b.track = new THREE.Line(geometry, new THREE.LineBasicMaterial({
                vertexColors: true, transparent: true, depthWrite: false
            }));
            b.track.material.onBeforeCompile = behindBodies;
            b.track.frustumCulled = false;
            overlays.add(b.track);
        }
        const line = b.track;
        line.visible = true;
        line.material.color.setHex(active ? 0xffbc72 : 0x82dcff);
        line.material.opacity = active ? 1 : .75;
        const pos = line.geometry.attributes.position;
        const n = Math.min(track.count, TRACK_POINTS);
        const changed = line.samples !== track.count || line.history !== track;
        if (changed) {
            const first = (track.count - n) % TRACK_POINTS;
            const offset = (TRACK_POINTS - n) * 3;
            pos.array.set(track.points.subarray(first * 3, (first + n) * 3), offset);
            if (first) pos.array.set(track.points.subarray(0, first * 3), (TRACK_POINTS - first) * 3);
            line.samples = track.count;
            line.history = track;
            line.geometry.setDrawRange(TRACK_POINTS - n, n + 1);
        }
        // Only the live endpoint moves between samples.
        pos.updateRange.offset = (changed ? TRACK_POINTS - n : TRACK_POINTS) * 3;
        pos.updateRange.count = (changed ? n + 1 : 1) * 3;
        const p = b.source.position, c = track.center?.position;
        pos.setXYZ(TRACK_POINTS, p.x-(c?.x ?? 0), p.y-(c?.y ?? 0), p.z-(c?.z ?? 0));
        pos.needsUpdate = true;
        if (c) line.position.copy(origin);
        else line.position.copy(origin).multiplyScalar(1 - factor);
        line.scale.setScalar(factor);
    }
    return {updateLayers, updateTrack};
}
