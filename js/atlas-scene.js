async function prepareAtlasGraphics() {
  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, powerPreference: 'high-performance'
  });
  const textures = {};
  const icons = {};
  const thumbnail = document.createElement('canvas');
  thumbnail.width = 160;
  thumbnail.height = 80;
  const ctx = thumbnail.getContext('2d', {willReadFrequently:true});
  ctx.imageSmoothingQuality = 'high';
  // Upload one map per frame while the model initializes.
  for (const [name, src] of Object.entries(surfaceMaps)) {
    const key = name === 'earth_daymap' ? 'earth' : name;
    const image = new Image();
    image.src = src;
    try {
      await image.decode();
    } catch {
      throw new Error(tr('Не удалось загрузить текстуры планет'));
    }
    await new Promise(requestAnimationFrame);
    const texture = new THREE.Texture(image);
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    renderer.initTexture(texture);
    textures[key] = texture;
    if (planetData[key]) {
      ctx.drawImage(image, 0, 0, thumbnail.width, thumbnail.height);
      icons[key] = thumbnail.toDataURL();
    }
  }
  return {renderer, textures, icons};
}

const atlasSizes = {
  sun:[55,0,0], mercury:[10,182,0], venus:[19,214,.07], earth:[24,296,.38],
  moon:[6.55,58,.035], mars:[15,376,.38], jupiter:[64,568,-.14], saturn:[55,705,.31],
  io:[7,88,0], europa:[6.4,118,0], ganymede:[9,155,0], callisto:[8.2,200,0],
  uranus:[30,817,1.37], neptune:[29,925,-.34]
};

function atlasOrbitScale(data, linear) {
  if (linear || !data.distance) return 1;
  const parent = planetData[data.key]?.parent;
  if (parent && !data.parent) return atlasOrbitScale(planetData[parent], false);
  if (data.key === 'moon' && data.contactScale) {
    return atlasSizes.earth[0]*METERS_PER_PIXEL/1000/meanRadiiKm.earth;
  }
  return atlasSizes[data.key][1]/planetData[data.key].distance;
}

function atlasRadius(data, view) {
  const key = data.distance ? data.key : 'sun';
  const growth = data.mergedRadius ? data.mergedRadius/meanRadiiKm[data.distance ? key : currentStarType] : 1;
  const closePair = key === 'earth' || key === 'jupiter' || data.parent || view.lagrange;
  const linearSize = closePair ? Math.min(.68, Math.max(.0002, (view.lagrange ? .68 : 1.3)/view.zoom)) : .68;
  return atlasSizes[key][0]*growth*planetSizeScale*(data.sizeScale ?? 1)*(view.linear ? linearSize : 1);
}

function projectAtlasVector(out, value, center, factor, origin = center) {
  out.copy(value);
  if (center) out.sub(center);
  out.multiplyScalar(factor);
  if (origin) out.add(origin);
}

// Atlas meshes use display coordinates. Physics uses model coordinates.
function createAtlasScene(chooseBody, {renderer, textures, icons}) {
  const canvas = renderer.domElement;
  canvas.id = 'space';
  document.querySelector('#stars').after(canvas);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 16000);
  camera.position.z = 8000;
  const scene = new THREE.Scene();
  const system = new THREE.Group();
  scene.add(system);
  const tau = Math.PI * 2;
  const vector = (x, y, z) => new THREE.Vector3(x, y, z);
  const view = {
    mode:'system', selected:0, yaw:0, pitch:.34, zoom:1, panX:0, panY:0,
    rocks:true, visualCollisions:false, linear:false, habitable:false, history:false, areas:false
  };
  const invalidate = invalidateScene;
  function map(key) {
    const texture = textures[key];
    if (!texture) throw new Error(tr('Не удалось загрузить текстуры планет'));
    return texture;
  }

  const smallSphere = new THREE.SphereGeometry(1, 32, 20);
  const mediumSphere = new THREE.SphereGeometry(1, 56, 36);
  const sphere = new THREE.SphereGeometry(1, 128, 80);
  function globe(key) {
    return new THREE.Mesh(sphere, new THREE.ShaderMaterial({
      defines: ['sun','earth','jupiter','venus','saturn','neptune','moon'].includes(key)
        ? { [key.toUpperCase()]: 1 } : {},
      uniforms: {
        shadowMapRing: { value: key === 'saturn' ? map('saturn_ring_alpha') : null },
        surface: { value: map(key) },
        night: { value: key === 'earth' ? map('earth_nightmap') : null },
        clouds: { value: key === 'earth' ? map('earth_clouds') : null },
        cloudPhase: {value:0}, shadowOffset:{value:vector()}, shadowRadii:{value:new THREE.Vector2()},
        dwarf: {value: false}, light: { value: vector(0, 0, 1) }
      },
      vertexShader: `
        varying vec2 tex;
        varying vec3 n;
        varying vec3 axis;
        void main(){
          n = normalMatrix * normal;
          axis = normalize(normalMatrix[1]);
          tex = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 tex;
        varying vec3 n;
        varying vec3 axis;
        uniform sampler2D surface, night, clouds, shadowMapRing;
        uniform vec3 light;
        uniform float cloudPhase;
        uniform vec2 shadowRadii;
        uniform vec3 shadowOffset;
        uniform bool dwarf;
        void main(){
          vec3 N = normalize(n);
          vec3 albedo = texture2D(surface, tex).rgb;
          float edge = 1.-max(0., N.z);
          #ifdef SUN
            float hot = smoothstep(.09,.83,albedo.g);
            vec3 fire = mix(vec3(1.,.32,.055),vec3(1.,1.,.78),hot);
            if (dwarf) fire *= vec3(1.,.33,.26);
            gl_FragColor = vec4(fire + vec3(.09,.28,.13)*pow(edge,3.), 1.);
          #else
            float mu = dot(N,light);
            float lit = smoothstep(-.17, .06, mu);
            float rim = pow(edge, 2.8);
            vec3 air = albedo * .42;
            vec3 lights = vec3(0.);
            #ifdef EARTH
              float cloud = texture2D(clouds,vec2(tex.x+cloudPhase*(1.+.13*sin(11.*tex.y)),tex.y)).r;
              albedo = mix(albedo * vec3(.84,1.1,1.4),vec3(1.),cloud);
              air = vec3(.22,.61,1.35);
              lights = texture2D(night,tex).rgb*(1.-lit)*.95;
              lights += vec3(.2,.38,.56)*pow(max(dot(N,normalize(light+vec3(0.,0.,1.))),0.),46.);
            #endif
            #ifdef JUPITER
              albedo = (albedo-.45)*1.24+.46;
            #endif
            #ifdef VENUS
              albedo *= vec3(1.35,1.15,.97);
            #endif
            #ifdef SATURN
              albedo = (albedo-.52)*1.32+.56;

              float elevation = dot(light, axis);
              if (abs(elevation) > .001) {
                float d = -dot(N,axis)/elevation;
                float r = (length(N+d*light)-1.13)/1.21;
                if (d>0. && r>0. && r<1.) {
                  albedo *= 1.-.58*texture2D(shadowMapRing,vec2(r,.5)).a;
                }
              }
            #endif
            #ifdef NEPTUNE
              air = vec3(.26,.52,1.);
            #endif
            float diffuse = .065 + lit*(.11 + .90*sqrt(max(mu+.018,0.)));
            vec3 color = albedo * diffuse * vec3(1.06,1.,.96) + lights;
            color += air * rim * (.21+lit*1.12);
            color += vec3(.015,.017,.027)*(1.-lit);
            #if defined(EARTH) || defined(MOON)
            if (shadowRadii.y>0. && mu>0.) {
              float dist = length(N - light*mu + shadowOffset);
              float shadow = 1. - smoothstep(abs(shadowRadii.x),shadowRadii.y,dist);
              #ifdef MOON
                color = mix(color, color*vec3(.52,.09,.038), shadow);
              #else
                color *= 1.-shadow*(shadowRadii.x<0. ? .79 : .97);
              #endif
            }
            #endif
            gl_FragColor = vec4(color, 1.);
          #endif
        }`
    }));
  }

  function saturnRing(light) {
    const geometry = new THREE.RingGeometry(1.13, 2.34, 256);
    geometry.rotateX(-Math.PI / 2);
    return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { rings: {value: map('saturn_ring_alpha')}, light },
      vertexShader: `
        varying vec3 p;
        varying vec3 local;
        void main() {
          p = mat3(modelViewMatrix) * position / length(modelViewMatrix[0].xyz);
          local = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D rings;
        uniform vec3 light;
        varying vec3 p;
        varying vec3 local;
        void main(){
          float r = (length(local)-1.13)/1.21;
          vec4 band = texture2D(rings,vec2(r,.5));
          float shade = smoothstep(.95,1.04,length(p-light*min(0.,dot(p,light))));
          vec3 color = mix(band.rgb, vec3(.96,.84,.66), .36)*(.18+.88*shade);
          gl_FragColor = vec4(color, min(1., band.a*1.3));
        }`
    }));
  }

  function corona() {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const ctx = c.getContext('2d');
    const gradient = ctx.createRadialGradient(512,512,0,512,512,512);
    for (const [offset,color] of [
      [0,'#ffe69c'], [.124,'#ffbd51'], [.13,'#ff8526bf'], [.145,'#ff7e2099'],
      [.18,'#ff6a164f'], [.28,'#f3631724'], [.53,'#ff691414'], [1,'#fa571300']
    ]) gradient.addColorStop(offset,color);
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,1024,1024);
    halo.material.map = new THREE.CanvasTexture(c);
    halo.scale.setScalar(16);
    halo.position.z = -.01;
    return halo;
  }

  const bodies = [];
  const cache = new Map();

  // Bias the grid and reference lines behind the planet discs.
  function behindBodies(shader) {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n gl_Position.z = .999 * gl_Position.w;');
  }
  gridHelper.material.onBeforeCompile = behindBodies;
  gridHelper.material.depthWrite = false;
  const overlays = new THREE.Group();
  overlays.add(gridHelper, centerOfMassMarker);
  system.add(overlays);
  const study = createStudyLayers(overlays, behindBodies);
  function createBody(key) {
    const texture = key.startsWith('star') ? 'sun' : key;
    const [radius, a, tilt] = atlasSizes[texture];
    const group = new THREE.Group();
    const mesh = globe(texture);
    group.add(mesh);
    if (key === 'saturn') group.add(saturnRing(mesh.material.uniforms.light));
    if (!a) {
      group.add(corona());
      mesh.add(prominences(randomSequence(374 + key.length)));
    }
    group.rotation.z = tilt;
    system.add(group);
    const label = document.createElement('button');
    label.tabIndex = -1;
    const button = document.createElement('button');
    button.id = key;
    const img = document.createElement('div');
    img.className = 'mini';
    img.style.backgroundImage = 'url('+icons[texture]+')';
    button.append(img);
    const b = {key, mesh, group, radius, a, label, button, screen: {x:0, y:0, z:0, r:0}};
    label.onclick = button.onclick = () => chooseBody(b.source);
    return b;
  }
  function updateNames() {
    for (const b of bodies) {
      const name = tr(b.data.name);
      b.label.textContent = name;
      b.button.setAttribute('aria-label', name);
    }
  }
  const dock = document.querySelector('#objects');
  let openFamily, closeTimer;
  function closeSatellites(restoreFocus = false) {
    clearTimeout(closeTimer);
    if (!openFamily) return false;
    const [planet, menu] = openFamily.children;
    if (restoreFocus) planet.focus({preventScroll:true});
    planet.setAttribute('aria-expanded','false');
    menu.hidePopover();
    openFamily = null;
    return true;
  }
  function showSatellites(family) {
    clearTimeout(closeTimer);
    if (family === openFamily) return;
    closeSatellites();
    openFamily = family;
    const [planet, menu] = family.children;
    planet.setAttribute('aria-expanded','true');
    menu.showPopover();
    const horizontal = getComputedStyle(dock).flexDirection === 'row';
    const r = planet.getBoundingClientRect();
    const x = horizontal ? r.left+(r.width-menu.offsetWidth)/2 : r.right+12;
    const edge = horizontal && view.mode!=='focus' ? document.querySelector('article').getBoundingClientRect().top : r.top;
    const y = horizontal ? edge-menu.offsetHeight-12 : r.top+(r.height-menu.offsetHeight)/2;
    menu.style.left = Math.max(6, Math.min(innerWidth-menu.offsetWidth-6,x))+'px';
    menu.style.top = Math.max(6, Math.min(innerHeight-menu.offsetHeight-6,y))+'px';
  }
  function familyGroup(parent, moons) {
    const family = document.createElement('div');
    family.className = 'family';
    const menu = document.createElement('div');
    menu.id = parent.id+'-satellites';
    menu.className = 'satellites glass';
    menu.popover = 'manual';
    menu.setAttribute('role','group');
    menu.setAttribute('aria-labelledby',parent.id);
    parent.setAttribute('aria-expanded','false');
    parent.setAttribute('aria-controls',menu.id);
    menu.append(...moons);
    family.append(parent,menu);
    family.onpointerenter = e => {
      if (e.pointerType === 'mouse') showSatellites(family);
    };
    family.onpointerleave = e => {
      if (e.pointerType === 'mouse' && !family.matches(':has(:focus-visible)')) {
        closeTimer = setTimeout(() => closeSatellites(),240);
      }
    };
    family.onfocusin = e => {
      if (e.target.matches(':focus-visible')) showSatellites(family);
    };
    family.onfocusout = e => {
      if (!family.contains(e.relatedTarget) && openFamily === family) closeSatellites();
    };
    family.onclick = e => {
      if (menu.contains(e.target)) closeSatellites(e.detail===0);
      else if (e.pointerType==='touch' && openFamily===family) closeSatellites();
      else showSatellites(family);
    };
    return family;
  }
  document.addEventListener('pointerdown',e => {
    if (openFamily && !openFamily.contains(e.target)) closeSatellites();
  },true);
  window.addEventListener('resize',() => closeSatellites());
  dock.onscroll = () => closeSatellites();
  function catalog() {
    closeSatellites();
    const labels = document.querySelector('#labels');
    dock.replaceChildren();
    labels.replaceChildren();
    for (const b of bodies) {
      b.group.visible = false;
      if (b.track) b.track.visible = false;
    }
    bodies.length = 0;
    for (const source of planets) {
      const data = source.userData;
      if (!cache.has(data.key)) cache.set(data.key,createBody(data.key));
      const b = cache.get(data.key);
      Object.assign(b,{data, source});
      b.button.classList.toggle('dwarf',!b.a && currentStarType === 'redDwarf');
      labels.append(b.label);
      bodies.push(b);
    }
    for (const b of bodies) {
      if (b.data.parent) continue;
      const moons = bodies.filter(m => m.data.parent === b.key).map(m => m.button);
      dock.append(moons.length ? familyGroup(b.button,moons) : b.button);
    }
    updateNames();
    dock.style.setProperty('--count',dock.childElementCount);
    invalidate();
  }

  function projectLine(b, key, line, factor, active) {
    if (!line || !line.visible || !overlays.visible) return;
    if (line.parent !== overlays) {
      overlays.add(line);
      line.material.depthWrite = false;
      line.material.onBeforeCompile = behindBodies;
    }
    line.scale.setScalar(factor);
    if (key === 'orbit') {
      line.material.color.setHex(active ? 0xff904b : 0xbec4d0);
      line.material.opacity = active ? .8 : .28;
    } else {
      line.material.color.setHex(active ? 0x7ce1ff : b.data.color);
    }
  }

  function randomSequence(seed) {
    return () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0)/4294967296);
  }
  const belt = new THREE.Group();
  const random = randomSequence(19);
  for (const [count,size,opacity] of [[4400,1,.48],[750,1.6,.7],[120,2.4,.82]]) {
    const positions = [], colors = [];
    for (let i=0; i<count; ++i) {
      const t = random()*tau;
      const r = 459 + (random()+random()+random()-1.5)*52;
      positions.push(r*Math.cos(t), (random()+random()-1)*16, r*Math.sin(t));
      const bright = .28+random()*.72;
      const warm = random();
      colors.push(bright,bright*(.55+.38*warm),bright*(.29+.64*warm));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
    belt.add(new THREE.Points(geo, new THREE.PointsMaterial({
      size, vertexColors: true, transparent: true, opacity, depthWrite: false, sizeAttenuation: false
    })));
  }
  system.add(belt);
  function drawStars(w,h,dpr) {
    const canvas = document.querySelector('#stars');
    canvas.width = w*dpr;
    canvas.height = h*dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr,dpr);
    const rand = randomSequence(302);
    ctx.save();
    ctx.translate(w/2,h*.48);
    ctx.rotate(-.29);
    const span = Math.hypot(w,h);
    for (let i=0;i<span*9;i++) {
      const x = (rand()-.5)*span;
      const y = (rand()+rand()+rand()-1.5)*h*.15 + Math.sin(x/133)*27;
      ctx.fillStyle = x<0 ? '#ffb78a' : '#c6d6ff';
      ctx.globalAlpha = .018 + .2*Math.pow(rand(),4);
      ctx.fillRect(x,y,rand()*1.4,rand()*1.4);
    }
    ctx.restore();
    for (let i=0; i<w*h/330; ++i) {
      const x = rand()*w, y = rand()*h, size = .28+Math.pow(rand(),8)*1.02;
      ctx.fillStyle = rand()>.8 ? '#ffdcb2' : '#e6ebff';
      ctx.globalAlpha = .14+Math.pow(rand(),3)*.78;
      if (size>1.19) {
        ctx.shadowBlur = 9;
        ctx.shadowColor = ctx.fillStyle;
      }
      ctx.beginPath();
      ctx.arc(x,y,size,0,tau);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  let width, height, mobile, scale, centerY, blockers;
  function resize() {
    width = canvas.parentElement.clientWidth;
    height = canvas.parentElement.clientHeight;
    blockers = null;
    const oldPitch = defaultPitch();
    mobile = matchMedia('(max-width:800px), (max-aspect-ratio:1/1)').matches &&
      !matchMedia('(max-height:590px) and (orientation:landscape)').matches;
    if (view.mode === 'system' && view.pitch === oldPitch) view.pitch = defaultPitch();
    const dpr = Math.min(2, devicePixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width,height);
    Object.assign(camera, {left:-width/2,right:width/2,top:height/2,bottom:-height/2});
    camera.updateProjectionMatrix();
    drawStars(width,height,dpr);
    invalidate();
  }
  window.addEventListener('resize', resize);
  resize();

  const v = new THREE.Vector3();
  let flight = null, approachStart, plasmaTime = 0, previousRender = performance.now();
  function approach() {
    const s = bodies[view.selected].screen;
    if (!s.r || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    approachStart = {time:performance.now(),x:s.x-width/2,y:height/2-s.y,r:s.r};
    invalidate();
  }
  function moveCamera(animate) {
    approachStart = null;
    flight = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
      ? {from: system.position.clone(), start: performance.now()} : null;
    invalidate();
  }
  const origin = vector(), zero = vector();
  const markers = getCachedElement('lagrangeLabels');
  const eclipseNotice = getCachedElement('eclipseNotice');
  for (let i=1;i<=5;i++) {
    const point = document.createElement('span');
    const name = document.createElement('b');
    name.textContent = 'L'+i;
    point.append(name);
    markers.append(point);
  }
  const markerBounds = [];
  function drawLagrange() {
    const enabled = view.lagrange && view.linear && !view.clean && view.mode !== 'focus';
    const points = enabled ? lagrangePoints(...view.pair) : [];
    markers.hidden = !points.length;
    if (points.length) {
      for (let i = 3; i < 5; i++) markers.children[i].hidden = i >= points.length;
    }
    const used = [];
    markerBounds.length = 0;
    const close = points[0] && points[0].distanceTo(points[1])*scale<45;
    points.forEach((p,i) => {
      p.applyEuler(system.rotation).multiplyScalar(scale).add(system.position);
      const el = markers.children[i];
      const x = width/2+p.x, y = height/2-p.y;
      el.style.left = x+'px';
      el.style.top = y+'px';
      const dx = close && i<2 ? (i ? 24 : -24) : 0;
      let dy = close && i<2 ? -25 : 13;
      while (used.some(([a,b])=>Math.abs(a-x-dx)<21 && Math.abs(b-y-dy)<16)) dy+=17;
      used.push([x+dx,y+dy]);
      el.style.setProperty('--dx',dx+'px');
      el.style.setProperty('--dy',dy+'px');
      markerBounds.push({left:x+dx-10,right:x+dx+10,top:y+dy-9,bottom:y+dy+9});
    });
  }
  function detectEclipse() {
    const sun = findBody('sun'), earth = findBody('earth'), moon = findBody('moon');
    const result = eclipseGeometry(sun,moon,earth) || eclipseGeometry(sun,earth,moon);
    eclipseNotice.hidden = !result;
    if (result) {
      const text = tr(result.solar ? 'Солнечное затмение' : 'Лунное затмение') + ' · ' + tr(result.kind);
      if (eclipseNotice.textContent !== text) eclipseNotice.textContent = text;
    }
    return result;
  }
  function projectPosition(body, result) {
    const center = body.a ? orbitCenter(body.source) : body.source;
    origin.copy(center?.position || zero);
    if (body.data.parent && !view.linear) {
      const parent = cache.get(body.data.parent);
      const star = getNearestStar(parent.source);
      const anchor = star?.position || zero;
      origin.sub(anchor).multiplyScalar(atlasOrbitScale(parent.data, view.linear)).add(anchor);
    }
    projectAtlasVector(result, body.source.position, center?.position, atlasOrbitScale(body.data, view.linear), origin);
    return center;
  }
  function render() {
    const now = performance.now();
    if (!isPaused) plasmaTime += Math.min(now-previousRender,100)/1000;
    previousRender = now;
    const focus = view.mode === 'focus', top = view.mode === 'top';
    const tilt = top ? Math.PI/2 : view.pitch;
    system.rotation.set(tilt, view.yaw, focus || top ? 0 : .115,'ZXY');
    const base = top ? Math.min(width*.00049,Math.max(150,height-(mobile?295:175))*.00051)
      : Math.min(width/(mobile ? 1310 : 1440),height/840);
    const body = bodies[view.selected];
    const focusWidth = width*(mobile ? .84 : .54);
    const focusHeight = view.clean ? height*.82 : mobile ? Math.max(75,height-488) : height*.63;
    const radius = body.key === 'saturn' ? Math.min(focusWidth*.218,focusHeight*.39)
      : Math.min(focusWidth*.43,focusHeight*.48);
    scale = view.zoom*(focus ? Math.max(40,radius)/body.radius : base);
    centerY = view.follow ? 0 : mobile ? (focus ? 163 : 85) : 12;
    if (view.clean) centerY = 0;
    system.position.set(focus && !mobile && !view.clean ? width*.16 : 0,centerY,0);
    if (focus && approachStart) {
      const t = Math.min(1, (performance.now()-approachStart.time)/740);
      const progress = t*t*(3-2*t);
      system.position.x += (approachStart.x-system.position.x)*(1-progress);
      system.position.y += (approachStart.y-system.position.y)*(1-progress);
      const initial = Math.max(.01,approachStart.r/body.radius);
      scale = initial*(scale/initial)**progress;
      if (t<1) invalidate();
      else approachStart = null;
    }
    system.scale.setScalar(scale);
    if (view.follow) {
      projectPosition(body,v);
      v.applyEuler(system.rotation).multiplyScalar(scale);
      system.position.sub(v);
    }
    if (flight) {
      const t = Math.min(1, (performance.now() - flight.start) / 560);
      system.position.lerp(flight.from, 1 - t*t*(3 - 2*t));
      if (t < 1) invalidate();
      else flight = null;
    }
    system.position.x += view.panX;
    system.position.y -= view.panY;
    drawLagrange();
    const eclipse = detectEclipse();
    centerOfMassMarker.scale.setScalar(Math.max(1,2/scale));
    overlays.visible = !focus;
    belt.visible = !focus && view.rocks && currentStarCount === 1;
    belt.rotation.y = -currentTime*tau/1640;
    belt.position.copy(planets[0].position);
    belt.scale.setScalar(view.linear ? AU*2.7/459 : 1);
    const names = showLabels && !focus && !view.clean;
    for (const [i,b] of bodies.entries()) {
      const {key, data, mesh, group, label, source} = b;
      const active = i === view.selected;
      if (!names && !label.hidden) label.hidden = true;
      group.visible = !focus || active;
      if (!group.visible) continue;
      const factor = atlasOrbitScale(data, view.linear);
      const center = projectPosition(b,group.position);
      const star = data.parent ? getNearestStar(source) : center;
      if (active) study.updateLayers(view,b,factor,origin);
      if (focus) group.position.setScalar(0);
      else {
        if (data.predefinedOrbit?.visible) data.predefinedOrbit.position.copy(origin);
        if (data.dynamicOrbit?.visible) data.dynamicOrbit.position.copy(origin);
        study.updateTrack(b,view.history,active,factor,origin);
      }
      const size = focus ? b.radius : atlasRadius(data, view);
      const pixelRadius = size * scale * renderer.getPixelRatio();
      mesh.geometry = focus || pixelRadius > 90 ? sphere : pixelRadius > 24 ? mediumSphere : smallSphere;
      group.scale.setScalar(size);
      if (key === 'saturn') group.rotation.x = focus ? 0 : .45;
      if (!b.a) {
        const dwarf = currentStarType === 'redDwarf';
        mesh.material.uniforms.dwarf.value = dwarf;
        const loops = mesh.children[0];
        loops.visible = pixelRadius>10;
        loops.material.uniforms.phase.value = plasmaTime;
        loops.material.uniforms.tint.value.setHex(dwarf ? 0xff3018 : 0xff993c);
        group.children[1].material.color.setHex(dwarf ? 0xff4840 : 0xffffff);
      }
      projectLine(b,'orbit',data.predefinedOrbit,factor,active);
      projectLine(b,'trail',data.dynamicOrbit,factor,active);
      for (const arrow of [velocityArrowMap.get(source),forceArrowMap.get(source)]) {
        if (!arrow) continue;
        if (arrow.parent !== overlays) {
          overlays.add(arrow);
          for (const part of arrow.children) {
            part.material.depthTest = part.material.depthWrite = false;
            part.material.transparent = true;
            part.renderOrder = 4;
          }
          arrow.scale.setScalar(3);
        }
        arrow.position.copy(group.position);
      }
      mesh.rotation.y = -1.6+source.rotation.y;
      const uniforms = mesh.material.uniforms;
      const light = uniforms.light.value;
      if (key === 'earth') uniforms.cloudPhase.value = (currentTime*.078)%1;
      if (focus) {
        light.set(-.84,key === 'saturn' ? .09 : .44,.31).normalize();
      } else {
        v.copy(group.position).applyEuler(system.rotation);
        const x = width/2+system.position.x+v.x*scale, y = height/2-system.position.y-v.y*scale;
        b.screen.x = x;
        b.screen.y = y;
        b.screen.z = v.z;
        b.screen.r = size * scale;
        if (star) light.subVectors(star.position,source.position).applyEuler(system.rotation).normalize();
        else light.set(-.45,.3,.65);
        light.set(light.x-.16,light.y+.43,.34+light.z*.28).normalize();
      }
      if (eclipse?.receiver === source) {
        const direction = eclipse.axis.clone().negate().applyEuler(system.rotation);
        if (focus) light.set(-.26,.18,1).normalize();
        const rotation = new THREE.Quaternion().setFromUnitVectors(direction, light);
        uniforms.shadowOffset.value.copy(eclipse.offset).applyEuler(system.rotation).applyQuaternion(rotation);
        uniforms.shadowRadii.value.set(eclipse.inner,eclipse.outer);
      } else uniforms.shadowRadii.value.set(0,0);
    }
    if (names) layoutLabels();
    renderer.render(scene, camera);
  }
  const panels = ['.brand','.modes','.utilities','#objects','article','.transport','.zoom',
    '#controlPanel','#planetEditorPanel','#orbitInfoPanel','#about','#areaReadout'].map(s => document.querySelector(s));
  const observer = new ResizeObserver(() => { blockers = null; invalidate() });
  panels.forEach(el => observer.observe(el));
  let currentFont;
  function layoutLabels() {
    if (!blockers) blockers = panels.map(el => el.getBoundingClientRect());
    const font = (mobile ? 10 : 12)*labelSizeScale/3;
    if (font !== currentFont) {
      document.querySelector('#labels').style.setProperty('--size',font+'px');
      currentFont = font;
    }
    const taken = blockers.concat(markerBounds);
    for (const b of bodies) {
      const {x,y,r} = b.screen;
      taken.push({left:x-r, right:x+r, top:y-r, bottom:y+r});
    }
    for (let i=0; i<bodies.length; i++) {
      const b = bodies[(i+view.selected)%bodies.length];
      const {x,y,r} = b.screen;
      if (b.data.parent && view.linear && b.source !== selectedPlanet) {
        const parent = cache.get(b.data.parent).screen;
        if (Math.hypot(x-parent.x, y-parent.y) < parent.r + r + 6) {
          b.label.hidden = true;
          continue;
        }
      }
      const w = b.label.textContent.length*font*.33+9;
      const space = r*(b.key === 'saturn'? (view.mode === 'top' ? 2.35 : 1.37) : 1) + (mobile?0:5);
      let visible = false;
      for (const pos of [y+space, y-space-28]) {
        if (pos<0 || pos+28>height || x-w<0 || x+w>width) continue;
        if (taken.some(t => x+w>t.left && x-w<t.right && pos+24>t.top && pos+4<t.bottom)) continue;
        b.label.style.left = x+'px';
        b.label.style.top = pos+'px';
        visible = true;
        taken.push({left:x-w,right:x+w,top:pos,bottom:pos+28});
        break;
      }
      if (b.label.hidden === visible) b.label.hidden = !visible;
    }
  }
  function hit(x,y) {
    if (view.mode === 'focus') return -1;
    let found = -1, z = -Infinity;
    bodies.forEach(({screen:s, data}, i) => {
      if (view.linear && data.parent) {
        const parent = cache.get(data.parent).screen;
        if (Math.hypot(s.x-parent.x, s.y-parent.y) < parent.r + s.r) return;
      }
      if (s.z>z && Math.hypot(x-s.x,y-s.y)<Math.max(13,s.r)) {
        z = s.z;
        found = i;
      }
    });
    return found;
  }
  function defaultPitch() { return mobile ? .76 : .353 }
  function captureFrame() {
    const image = document.createElement('canvas');
    image.width = canvas.width;
    image.height = canvas.height;
    const ctx = image.getContext('2d');
    ctx.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
    ctx.fillRect(0, 0, image.width, image.height);
    const stars = document.getElementById('stars');
    if (!stars.hidden) ctx.drawImage(stars, 0, 0);
    renderer.render(scene, camera);
    ctx.drawImage(canvas, 0, 0);
    return new Promise(resolve => image.toBlob(resolve, 'image/png'));
  }
  async function compile() {
    for (const body of bodies) {
      await new Promise(requestAnimationFrame);
      renderer.compile(body.group, camera);
    }
  }
  return {compile, bodies, view, closeSatellites, canvas, catalog, updateNames, render, hit, invalidate, defaultPitch, moveCamera, approach, captureFrame};
}

// A bundle of curved field lines anchored in the rotating star's local coordinates.
function prominences(random) {
  const geometry = new THREE.BufferGeometry();
  const positions = [], tangents = [], params = [], indices = [];
  const segments = 48;
  const count = 23;
  for (let i=0; i<count; i++) {
    const y = 1 - 2*(i+.5)/count;
    const lon = i*2.39996 + random()*.32;
    const radius = Math.sqrt(1-y*y);
    const normal = new THREE.Vector3(radius*Math.cos(lon),y,radius*Math.sin(lon));
    const across = new THREE.Vector3(-Math.sin(lon),0,Math.cos(lon))
      .applyAxisAngle(normal,random()*Math.PI);
    const along = normal.clone().cross(across);
    const height = .027+.14*random()**2;
    const span = height*(.42+.61*random());
    const lean = (random()-.5)*height*1.4;
    const phase = random()*Math.PI*2;
    for (let strand=0; strand<9; strand++) {
      const glow = strand===0;
      const offset = glow ? 0 : random()-.5;
      const spread = glow ? 0 : random()-.5;
      const width = glow ? .045 : .003+random()*.009;
      const base = positions.length/3;
      const arc = [];
      for (let k=0; k<=segments; k++) {
        const t = k/segments;
        const angle = Math.PI*t;
        const lift = Math.sin(angle);
        const twist = phase+angle*2.4+offset*1.8;
        const lateral = offset*Math.cos(twist)-spread*Math.sin(twist);
        const depth = offset*Math.sin(twist)+spread*Math.cos(twist);
        const direction = normal.clone()
          .addScaledVector(across, -span*Math.cos(angle)+lift*(lean+lateral*.044))
          .addScaledVector(along, depth*.033+lift*.032*Math.sin(twist)).normalize();
        const h = height*lift*(1+.61*offset+.18*Math.sin(twist+.6)+.034*Math.sin(4*twist))-.007;
        arc.push(direction.multiplyScalar(1+h));
      }
      for (let k=0; k<=segments; k++) {
        const tangent = arc[Math.min(k+1,segments)].clone().sub(arc[Math.max(0,k-1)]).normalize();
        for (const side of [-1,1]) {
          positions.push(...arc[k].toArray());
          tangents.push(...tangent.toArray());
          params.push(side*width,k/segments,phase+offset,glow ? .25 : .29);
        }
        if (k<segments) {
          const n = base+k*2;
          indices.push(n,n+1,n+2,n+2,n+1,n+3);
        }
      }
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('direction',new THREE.Float32BufferAttribute(tangents,3));
  geometry.setAttribute('strand',new THREE.Float32BufferAttribute(params,4));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    transparent:true, side:THREE.DoubleSide, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms:{phase:{value:0},tint:{value:new THREE.Color(0xff993c)}},
    vertexShader:`
      attribute vec3 direction;
      attribute vec4 strand;
      uniform float phase;
      varying vec3 plasma;
      void main(){
        float t = strand.y;
        float seed = strand.z;
        float wave = sin(3.14159*t);
        float breath = sin(phase*.71+seed)+.36*sin(phase*1.6+seed+7.*t);
        vec3 p = position*(1.+wave*.014*breath);
        vec4 eye = modelViewMatrix*vec4(p,1.);
        vec3 tangent = mat3(modelViewMatrix)*direction;
        vec2 perp = normalize(vec2(-tangent.y,tangent.x)+vec2(.000001));
        float scale = length(modelViewMatrix[0].xyz);
        eye.xy += perp*strand.x*scale*(1.18-.35*wave);
        float fade = smoothstep(.77,1.0,length((mat3(modelViewMatrix)*p).xy)/scale);
        plasma = vec3(sign(strand.x),strand.w*mix(.07,1.,fade),seed+t*8.);
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec3 plasma;
      uniform float phase;
      uniform vec3 tint;
      void main(){
        float core = exp(-4.*plasma.x*plasma.x);
        float pulse = .73+.19*sin(plasma.z-2.1*phase)+.08*cos(5.*plasma.z+phase);
        gl_FragColor = vec4(tint*vec3(1.,.74,.56),core*pulse*plasma.y);
      }`
  });
  return new THREE.Mesh(geometry,material);
}
