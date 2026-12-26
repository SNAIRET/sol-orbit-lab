// Atlas meshes use display coordinates. Physics uses model coordinates.
function createAtlasScene(chooseBody, onTextureProgress) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, powerPreference: 'high-performance'
  });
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
  const sizes = {
    sun:[55,0,0], mercury:[10,182,0], venus:[19,214,.07], earth:[24,296,.38],
    moon:[6.55,58,.035], mars:[15,376,.38], jupiter:[64,568,-.14], saturn:[55,705,.31],
    uranus:[30,817,1.37], neptune:[29,925,-.34]
  };
  const view = {
    mode:'system', selected:0, yaw:0, pitch:.34, zoom:1, panX:0, panY:0,
    rocks:true, linear:false, habitable:false, history:false, areas:false
  };
  const invalidate = invalidateScene;
  const textures = {};
  function textureSource(key) {
    return surfaceMaps[key === 'earth' ? 'earth_daymap' : key];
  }
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_, loaded, total) => onTextureProgress(loaded / total);
  const ready = new Promise((resolve, reject) => {
    manager.onLoad = resolve;
    manager.onError = () => reject(new Error(tr('Не удалось загрузить текстуры планет')));
  });
  const loader = new THREE.TextureLoader(manager);
  function map(key) {
    if (!textures[key]) {
      const texture = loader.load(textureSource(key), () => invalidate());
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      textures[key] = texture;
    }
    return textures[key];
  }

  const smallSphere = new THREE.SphereGeometry(1, 32, 20);
  const mediumSphere = new THREE.SphereGeometry(1, 56, 36);
  const sphere = new THREE.SphereGeometry(1, 128, 80);
  function globe(key) {
    return new THREE.Mesh(sphere, new THREE.ShaderMaterial({
      defines: { [key.toUpperCase()]: 1 },
      uniforms: {
        shadowMapRing: { value: key === 'saturn' ? map('saturn_ring_alpha') : null },
        surface: { value: map(key) },
        night: { value: key === 'earth' ? map('earth_nightmap') : null },
        clouds: { value: key === 'earth' ? map('earth_clouds') : null },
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
              float cloud = texture2D(clouds,tex).r;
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
    const [radius, a, tilt] = sizes[texture];
    const group = new THREE.Group();
    const mesh = globe(texture);
    group.add(mesh);
    if (key === 'saturn') group.add(saturnRing(mesh.material.uniforms.light));
    if (!a) group.add(corona());
    group.rotation.z = tilt;
    system.add(group);
    const label = document.createElement('button');
    label.tabIndex = -1;
    const button = document.createElement('button');
    button.id = key;
    const img = document.createElement('div');
    img.className = 'mini';
    img.style.backgroundImage = 'url('+textureSource(texture)+')';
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
  function catalog() {
    const labels = document.querySelector('#labels');
    const dock = document.querySelector('#objects');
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
      dock.append(b.button);
      labels.append(b.label);
      bodies.push(b);
    }
    updateNames();
    dock.style.setProperty('--count',bodies.length);
    invalidate();
  }

  function projectLine(b, key, line, factor, active) {
    if (!line || !line.visible || !overlays.visible) return;
    if (line.parent !== overlays) {
      overlays.add(line);
      line.material.depthWrite = false;
      if (key === 'orbit') line.material.onBeforeCompile = behindBodies;
    }
    line.scale.setScalar(factor);
    if (key === 'orbit') {
      line.material.color.setHex(active ? 0xff904b : 0xbec4d0);
      line.material.opacity = active ? .8 : .28;
    } else {
      line.material.scale = factor;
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
  let flight = null;
  function moveCamera(animate) {
    flight = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
      ? {from: system.position.clone(), start: performance.now()} : null;
    invalidate();
  }
  function orbitScale(body) {
    return !body.a || view.linear ? 1 : body.a/planetData[body.key].distance;
  }
  const origin = vector();
  function projectPosition(body, result) {
    const center = body.a ? orbitCenter(body.source) : body.source;
    origin.copy(center.position);
    if (body.data.parent && !view.linear) {
      const parent = cache.get(body.data.parent);
      const star = getNearestStar(parent.source);
      origin.sub(star.position).multiplyScalar(orbitScale(parent)).add(star.position);
    }
    result.copy(body.source.position).sub(center.position).multiplyScalar(orbitScale(body)).add(origin);
    return center;
  }
  function render() {
    const focus = view.mode === 'focus', top = view.mode === 'top';
    const tilt = top ? Math.PI/2 : view.pitch;
    system.rotation.set(tilt, view.yaw, focus || top ? 0 : .115,'ZXY');
    const base = top ? Math.min(width*.00049,Math.max(150,height-(mobile?295:175))*.00051)
      : Math.min(width/(mobile ? 1310 : 1440),height/840);
    const body = bodies[view.selected];
    const focusWidth = width*(mobile ? .84 : .54);
    const focusHeight = view.clean ? height*.82 : mobile ? Math.max(75,height-465) : height*.63;
    const radius = body.key === 'saturn' ? Math.min(focusWidth*.218,focusHeight*.39)
      : Math.min(focusWidth*.43,focusHeight*.48);
    scale = view.zoom*(focus ? Math.max(40,radius)/body.radius : base);
    system.scale.setScalar(scale);
    centerY = view.follow ? 0 : mobile ? (focus ? 150 : 85) : 12;
    if (view.clean) centerY = 0;
    system.position.set(focus && !mobile && !view.clean ? width*.16 : 0,centerY,0);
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
      const factor = orbitScale(b);
      const center = projectPosition(b,group.position);
      const star = data.parent ? getNearestStar(source) : center;
      if (active) study.updateLayers(view,b,factor,origin);
      if (focus) group.position.setScalar(0);
      else {
        if (data.predefinedOrbit?.visible) data.predefinedOrbit.position.copy(origin);
        if (data.dynamicOrbit?.visible) data.dynamicOrbit.position.copy(origin);
        study.updateTrack(b,view.history,active,factor,origin);
      }
      const earthPair = key === 'earth' || key === 'moon';
      const linearSize = earthPair ? Math.min(.68, Math.max(.005, 2.04 / view.zoom)) : .68;
      const size = focus ? b.radius : b.radius*planetSizeScale*(data.sizeScale ?? 1)*(view.linear ? linearSize : 1);
      const pixelRadius = size * scale * renderer.getPixelRatio();
      mesh.geometry = focus || pixelRadius > 90 ? sphere : pixelRadius > 24 ? mediumSphere : smallSphere;
      group.scale.setScalar(size);
      if (key === 'saturn') group.rotation.x = focus ? 0 : .45;
      if (!b.a) {
        const dwarf = currentStarType === 'redDwarf';
        mesh.material.uniforms.dwarf.value = dwarf;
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
      const light = mesh.material.uniforms.light.value;
      if (focus) {
        light.set(-.84,key === 'saturn' ? .09 : .44,.31).normalize();
      } else {
        v.copy(group.position).applyEuler(system.rotation);
        const x = width/2+system.position.x+v.x*scale, y = height/2-system.position.y-v.y*scale;
        b.screen.x = x;
        b.screen.y = y;
        b.screen.z = v.z;
        b.screen.r = size * scale;
        light.subVectors(star.position,source.position).applyEuler(system.rotation).normalize();
        light.set(light.x-.16,light.y+.43,.34+light.z*.28).normalize();
      }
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
    const taken = blockers.slice();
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
  return {bodies, view, canvas, catalog, updateNames, render, hit, invalidate, defaultPitch, ready, moveCamera, captureFrame};
}
