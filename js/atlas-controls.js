function setupAtlas(graphics) {
  const $ = selector => document.querySelector(selector);
  const atlas = createAtlasScene(chooseBody, graphics);
  const {bodies,view,canvas,invalidate} = atlas;
  const control = $('#controlPanel');
  const drawer = $('#drawerHeader');
  const icons = {
    film: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4"/>',
    camera: '<path d="M3 9a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>',
    eyeOff: '<path d="M3 3l18 18M10 5.5Q17 4 22 12l-3 4M5 8l-3 4q6 9 14 5.7M9 10q-2 5 4 5"/>',
    return: '<path d="M3 12h18M11 4l-8 8 8 8"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
    upload: '<path d="M12 15V3M7 8l5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
    tracking: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
    flask: '<path d="M9 3h6m-5 0v7l-6 9a1.4 1.4 0 0 0 1 2h14a1.4 1.4 0 0 0 1-2l-6-9V3M7 15h10"/>',
    stats: '<path d="M4 4v16h16M9 15v-4m5 4V5m5 10V8"/>',
    sliders:'<path d="M3 7h8m4 0h6M3 17h3m4 0h11"/><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    atom: '<ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(45 12 12)"/><ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-45 12 12)"/>',
    orbit: '<circle cx="12" cy="12" r="7"/><path d="M5 11C-7 23 10 20 19 13S21 4 17 6"/>',
    top: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".9" fill="currentColor"/>',
    focus: '<path d="M3 8V5Q3 3 5 3H8M16 3H19Q21 3 21 5V8M21 16V19Q21 21 19 21H16M8 21H5Q3 21 3 19V16"/><circle cx="12" cy="12" r="4"/>',
    layers: '<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
    more: '<g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></g>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
    moon: '<path d="M20.8 14.1A9 9 0 0 1 9.9 3.2a8.6 8.6 0 1 0 10.9 10.9Z"/>',
    expand: '<path d="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15"/>',
    shrink: '<path d="M9 4V9H4M20 9H15V4M15 20V15H20M4 15H9V20"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M11 11h1v5m-1 0h2M12 7.5v.2" stroke-width="2"/>',
    plus: '<path d="M5 12H19M12 5V19"/>',
    minus: '<path d="M5 12H19"/>',
    reset: '<path d="M4 10a8 8 0 1 1 .7 6M4 4v6h6"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    arrow: '<path d="M6 18 18 6M6 6h12v12"/>',
    play: '<path fill="currentColor" d="M7 4.5 19 12 7 19.5z"/>',
    pause: '<g fill="currentColor" stroke="none"><rect x="6" y="4" width="4.3" height="16" rx="1.4"/><rect x="13.7" y="4" width="4.3" height="16" rx="1.4"/></g>',
    back: '<path fill="currentColor" d="M11 6 3 12 11 18zM20 6 12 12 20 18z"/>',
    forward: '<path fill="currentColor" d="M4 6 12 12 4 18zM13 6 21 12 13 18z"/>'
  };
  function icon(name) {
    return '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" fill="none">'+icons[name]+'</svg>';
  }
  function setIcon(button,name,title) {
    title = tr(title);
    button.title = title;
    button.setAttribute('aria-label',title);
    button.innerHTML = icon(name);
  }
  document.querySelectorAll('[data-icon]').forEach(el => {
    if (el.title || el.textContent) el.setAttribute('aria-label',el.title || el.textContent);
    el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon));
  });

  const orbitPanel = $('#orbitInfoPanel');
  function closeControlPanel() {
    if (activeGraph) showGraph(null);
    control.classList.add('hidden');
  }
  $('#closeControlPanel').onclick = closeControlPanel;
  $('#closeOrbitInfo').onclick = () => orbitPanel.classList.add('hidden');
  function showOrbitInfo() {
    orbitPanel.classList.remove('hidden');
    updateHUD(true);
  }
  function hideDrawers() {
    closeControlPanel();
    closePlanetEditor();
    orbitPanel.classList.add('hidden');
    $('#about').hidden = true;
  }
  function showPage(page, toggle = false) {
    const close = toggle && !control.classList.contains('hidden') && control.dataset.page === page;
    hideDrawers();
    if (close) return;
    control.dataset.page = page;
    control.classList.remove('hidden');
    control.scrollTop = 0;
    drawer.querySelectorAll('button[data-page]').forEach(el =>
      el.setAttribute('aria-pressed',el.dataset.page === page));
  }
  document.querySelectorAll('button[data-page]').forEach(el => {
    el.onclick = () => showPage(el.dataset.page,!drawer.contains(el));
  });
  $('#details').onclick = () => {
    const open = $('#orbitInfoPanel').classList.contains('hidden');
    hideDrawers();
    if (open) showOrbitInfo();
  };
  $('#editTarget').onclick = () => {
    const open = $('#planetEditorPanel').classList.contains('hidden');
    hideDrawers();
    if (open) openPlanetEditor(selectedPlanet);
  };
  $('[data-popup=about]').onclick = () => {
    const open = $('#about').hidden;
    hideDrawers();
    $('#about').hidden = !open;
  };
  function syncLayers() {
    const unavailable = currentStarCount !== 1;
    $('#habitable').disabled = unavailable;
    if (unavailable || !view.linear) view.habitable = $('#habitable').checked = false;
    if (atlasUI) updateStudyLayers();
  }
  for (const layer of ['linear','rocks','history','areas','habitable','lagrange']) {
    $('#'+layer).onchange = e => {
      view[layer] = e.target.checked;
      if (view[layer] && view.mode === 'focus') mode('top');
      if ((layer === 'habitable' || layer === 'lagrange') && view[layer] && !view.linear) {
        view.linear = $('#linear').checked = true;
        reset();
      }
      if (layer === 'linear') reset();
      syncLayers();
      invalidate();
    };
  }
  $('#visualCollisions').onchange = e => {
    view.visualCollisions = e.target.checked;
  };
  $('#skybox').onchange = e => {
    $('#stars').hidden = !e.target.checked;
    invalidate();
  };
  const themeButton = $('#themeToggle');
  function updateThemeButton() {
    if (document.body.classList.contains('theme-light')) {
      setIcon(themeButton,'moon','Включить тёмную тему');
    } else {
      setIcon(themeButton,'sun','Включить светлую тему');
    }
  }
  themeButton.onclick = () => {
    applyTheme(document.body.classList.contains('theme-light') ? 'theme-dark' : 'theme-light');
    updateThemeButton();
    refreshGraph();
  };
  updateThemeButton();

  $('#full').hidden = !document.fullscreenEnabled;
  $('#full').onclick = () => document.fullscreenElement
    ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  document.onfullscreenchange = () => document.fullscreenElement
    ? setIcon($('#full'),'shrink','Выйти из полноэкранного режима')
    : setIcon($('#full'),'expand','Во весь экран');

  const types = ['Жёлтый карлик','Планета земной группы','Газовый гигант','Ледяной гигант'];
  const format = value => value.toLocaleString(language === 'en' ? 'en-US' : 'ru-RU',{maximumFractionDigits:2});
  const maxSpeed = Number($('#timeSpeed').max);
  const speeds = [1,5,10,25,50,100,250,500,1000,2500,5000,maxSpeed];
  function changeSpeed(increase) {
    if (realTimeMode) $('#realTimeBtn').click();
    const speed = increase ? speeds.find(v=>v>timeSpeed) : speeds.findLast(v=>v<timeSpeed);
    if (speed) {
      setInputValue('timeSpeed',speed);
      $('#timeSpeed').dispatchEvent(new Event('change'));
    }
    sync();
  }
  $('#slower').onclick = () => changeSpeed(false);
  $('#faster').onclick = () => changeSpeed(true);
  $('#play').onclick = () => {
    if (!simulationActive) $('#stopSimulationBtn').click();
    else $('#pauseBtn').click();
    sync();
  };
  let lastTarget, lastLanguage, lastStats, lastPlay, lastStatsTime = 0;
  function sync() {
    if (lastTarget !== selectedPlanet || language !== lastLanguage) {
      if (lastTarget !== selectedPlanet && view.mode === 'focus') reset();
      lastTarget = selectedPlanet;
      lastLanguage = language;
      lastStats = null;
      for (const b of bodies) {
        b.button.setAttribute('aria-pressed',b.source === selectedPlanet);
        b.label.setAttribute('aria-pressed',b.source === selectedPlanet);
      }
      view.selected = planets.indexOf(selectedPlanet);
      const key = selectedPlanet.userData.key;
      $('#type').textContent = tr(!selectedPlanet.userData.distance
        ? (currentStarType === 'redDwarf' ? 'Красный карлик' : types[0]) : selectedPlanet.userData.parent ? (key === 'moon' ? 'Спутник Земли' : 'Спутник Юпитера')
        : types[['jupiter','saturn'].includes(key) ? 2 : ['uranus','neptune'].includes(key) ? 3 : 1]);
      if (activeGraph === 'orbitGraphPanel') refreshGraph();
      $('article h1').textContent = tr(selectedPlanet.userData.name);
    }
    const play = !simulationActive ? 'Запустить симуляцию' : isPaused ? 'Продолжить' : 'Пауза';
    if (play !== lastPlay) {
      setIcon($('#play'),isPaused ? 'play':'pause',play);
      lastPlay = play;
    }
    const text = realTimeMode ? '1:1' : timeSpeed+'×';
    if ($('#speedMenu span').textContent !== text) $('#speedMenu span').textContent = text;
    const slower = $('#slower'), faster = $('#faster');
    const min = realTimeMode || timeSpeed <= 1, max = !realTimeMode && timeSpeed >= maxSpeed;
    if (slower.disabled !== min) slower.disabled = min;
    if (faster.disabled !== max) faster.disabled = max;
    const day = tr('День')+' '+(Math.floor(currentTime)+1);
    if ($('#day').textContent !== day) $('#day').textContent = day;
    if (view.mode !== 'focus') return;
    if (!isPaused && performance.now()-lastStatsTime < 100 && lastStats) return;
    lastStatsTime = performance.now();
    const data = selectedPlanet.userData;
    const facts = bodyFacts(data);
    const [mass,power] = getInertialMass(data).toExponential(2).split('e+');
    const days = getCurrentPeriodDays(selectedPlanet,calculateOrbitEllipse(selectedPlanet));
    const stats = [
      ...(data.distance ? [
        ['Заданная полуось',data.parent ? format(data.distance*METERS_PER_PIXEL/1000)+' '+tr('км') : distanceUnit === 'KM' ? format(data.distance/AU*ASTRONOMICAL_UNIT_METERS/1e9)+' '+tr('млн км') : format(data.distance/AU)+' '+tr('а.е.')],
        ['Период обращения',Number.isFinite(days) && days>0 ? format(days)+' '+tr('сут') : '—']
      ] : []),
      ['Период вращения',format(Math.abs(data.rotationPeriod)*24)+' '+tr('ч')],
      ['Радиус',format(facts.radius)+' '+tr('км')],
      ['Плотность',format(facts.density)+' '+tr('г/см³')],
      ['Ускорение g',format(facts.gravity)+' '+tr('м/с²')],
      ['Масса',format(Number(mass))+' × 10<sup>'+power+'</sup> '+tr('кг')]
    ].map(([name,value]) => '<dt>'+tr(name)+'</dt><dd>'+value+'</dd>').join('');
    if (lastStats !== stats) $('article dl').innerHTML = lastStats = stats;
  }
  document.addEventListener('languagechange', () => {
    updateThemeButton();
    document.onfullscreenchange();
    for (const el of document.querySelectorAll('[data-mode]')) {
      el.setAttribute('aria-label', el.textContent);
    }
    const name = tr(selectedPlanet.userData.name);
    $('#selectedTarget').textContent = $('#planetEditorTitle').textContent = name;
    atlas.updateNames();
    lastPlay = lastStats = null;
    sync();
  });
  function catalog() {
    atlas.catalog();
    syncLayers();
    lastTarget = null;
    sync();
  }
  function setFollow(enabled) {
    view.follow = enabled;
    view.panX = view.panY = 0;
    $('#followTarget').setAttribute('aria-pressed', enabled);
    atlas.moveCamera(enabled);
  }
  function chooseBody(planet) {
    selectPlanet(planet);
    setFollow(view.mode !== 'focus');
  }
  function select(index) {
    chooseBody(planets[(index+planets.length)%planets.length]);
  }
  selectedPlanet = planets.find(p=>p.userData.key === 'saturn');
  catalog();
  selectPlanet(selectedPlanet);
  function zoom(value) {
    view.zoom = Math.max(.015,Math.min(value, view.mode === 'focus' ? 3 : view.linear ? 650 : 40));
    invalidate();
  }
  function reset() {
    view.pitch = view.mode === 'focus' ? .27 : atlas.defaultPitch();
    view.yaw = view.mode === 'focus' ? 0 : -1.36;
    setFollow(false);
    zoom(1);
  }
  function mode(name) {
    view.mode = name;
    lastStats = null;
    document.body.classList.toggle('focus',name === 'focus');
    document.querySelectorAll('[data-mode]').forEach(button =>
      button.setAttribute('aria-pressed',button.dataset.mode === name));
    reset();
    if (name !== 'focus' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('#space').animate([{opacity:.35},{opacity:1}],{duration:220,easing:'ease-out'});
    }
  }
  function changeMode(name) {
    const fly = name === 'focus' && view.mode !== 'focus';
    hideDrawers();
    mode(name);
    if (fly) atlas.approach();
    saveView();
  }
  document.querySelectorAll('[data-mode]').forEach(b => {
    b.onclick = () => changeMode(b.dataset.mode);
  });
  $('#inspect').onclick = () => changeMode('focus');
  $('#in').onclick = () => zoom(view.zoom*1.25);
  $('#out').onclick = () => zoom(view.zoom/1.25);
  $('#home').onclick = reset;
  $('#followTarget').onclick = () => setFollow(!view.follow);
  const frameTools = $('#frameTools');
  let idleTimer, cameraTime, savedAngles;
  function revealTools() {
    if (!view.clean) return;
    frameTools.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!frameTools.matches(':hover,:focus-visible') && !frameTools.querySelector(':focus-visible')) {
        frameTools.classList.add('idle');
      }
    }, 2300);
  }
  function toggleFlight(active) {
    if (active) {
      savedAngles = {yaw:view.yaw, pitch:view.pitch};
      cameraTime = performance.now();
    } else if (savedAngles) {
      Object.assign(view, savedAngles);
      savedAngles = null;
    }
    $('#orbitCamera').setAttribute('aria-pressed', active);
    invalidate();
  }
  function setClean(enabled, cinematic = false) {
    hideDrawers();
    atlas.closeSatellites();
    view.clean = enabled;
    document.body.classList.toggle('clean',enabled);
    frameTools.hidden = !enabled;
    toggleFlight(cinematic);
    clearTimeout(idleTimer);
    if (enabled) revealTools();
    invalidate();
  }
  async function snapshot() {
    const image = await atlas.captureFrame();
    if (image) downloadFile(image, 'SOL-' + selectedPlanet.userData.key + '-' + (Math.floor(currentTime)+1) + '.png');
    else labNotice(tr('Не удалось сохранить снимок.'));
  }
  $('#snapshot').onclick = $('#takeFrame').onclick = snapshot;
  $('#cinema').onclick = () => setClean(true, true);
  $('#hideUI').onclick = () => setClean(true);
  $('#leaveFrame').onclick = () => setClean(false);
  $('#orbitCamera').onclick = () => toggleFlight(!savedAngles);
  document.addEventListener('pointermove',revealTools);
  document.addEventListener('pointerdown',revealTools);
  frameTools.addEventListener('focusin',revealTools);
  frameTools.addEventListener('pointerleave',revealTools);
  canvas.onwheel = e => {
    e.preventDefault();
    zoom(view.zoom*Math.exp(-e.deltaY*.0012));
  };
  const pointers = new Map();
  let start, dragged;
  function distance() {
    const [a,b] = pointers.values();
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  }
  canvas.oncontextmenu = e => e.preventDefault();
  canvas.onpointerdown = e => {
    if (!$('#about').hidden) $('#about').hidden = true;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,e);
    start = e;
    dragged = pointers.size>1;
  };
  canvas.onpointermove = e => {
    const last = pointers.get(e.pointerId);
    if (!last) {
      canvas.style.cursor = atlas.hit(e.clientX,e.clientY)>=0 ? 'pointer' : 'grab';
      return;
    }
    canvas.style.cursor = 'grabbing';
    const before = pointers.size === 2 ? distance() : 0;
    pointers.set(e.pointerId,e);
    if (before) {
      view.panX += (e.clientX-last.clientX)/2;
      view.panY += (e.clientY-last.clientY)/2;
      zoom(view.zoom*distance()/before);
    } else {
      if (Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>4) dragged = true;
      if (!dragged) return;
      if (start.button === 2 || e.shiftKey) {
        view.panX += e.clientX-last.clientX;
        view.panY += e.clientY-last.clientY;
        invalidate();
        return;
      }
      view.yaw += (e.clientX-last.clientX)*.007;
      view.pitch = Math.max(-1.56, Math.min(1.56,view.pitch+(e.clientY-last.clientY)*.006));
      invalidate();
    }
  };
  canvas.onpointercancel = e => pointers.delete(e.pointerId);
  canvas.onpointerup = e => {
    pointers.delete(e.pointerId);
    canvas.style.cursor = 'grab';
  };
  let firstPick;
  canvas.onclick = e => {
    if (dragged || view.clean) return;
    if (e.detail === 2 && firstPick === selectedPlanet) {
      changeMode('focus');
      return;
    }
    const index = atlas.hit(e.clientX,e.clientY);
    firstPick = bodies[index]?.source;
    if (firstPick) chooseBody(firstPick);
  };
  document.addEventListener('keydown',e => {
    if (document.getElementById('loadingScreen') || $('#keys').open) return;
    if (e.key === 'Escape' && atlas.closeSatellites(!!e.target.closest('#objects'))) return;
    if (e.key === '?' && !e.target.closest('input,select,textarea')) {
      e.preventDefault();
      $('#keys').showModal();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Escape' && view.clean) return setClean(false);
    if (!e.target.closest('input,select,textarea') && !e.repeat) {
      if (e.code === 'KeyH') return setClean(!view.clean);
      if (e.code === 'KeyC') {
        if (view.clean && !savedAngles) return toggleFlight(true);
        return setClean(!view.clean, !view.clean);
      }
      if (e.code === 'KeyP') return snapshot();
    }
    if (e.key === 'Escape') {
      if (activeGraph) return showGraph(null);
      if (!control.classList.contains('hidden') || !$('#about').hidden ||
          !$('#planetEditorPanel').classList.contains('hidden') || !$('#orbitInfoPanel').classList.contains('hidden')) hideDrawers();
      else changeMode('system');
      return;
    }
    if (e.target.closest('input,select,textarea')) return;
    if (e.code === 'Space' && e.target.closest('#objects button:focus-visible')) return;
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      $('#play').click();
    }
    if (e.key === 'ArrowLeft') select(view.selected-1);
    if (e.key === 'ArrowRight') {
      if (isPaused) advanceOneStep();
      else select(view.selected+1);
    }
  },true);
  function startExperiment(key) {
    hideDrawers();
    view.linear = $('#linear').checked = !['moon','jovian'].includes(key);
    view.lagrange = $('#lagrange').checked = false;
    view.habitable = $('#habitable').checked = false;
    syncLayers();
    if (key === 'binary' || key === 'triple') {
      mode('top');
      zoom(2.9);
      return;
    }
    if (key === 'solar' || key === 'lunar') {
      chooseBody(findBody(key === 'solar' ? 'earth' : 'moon'));
      mode('focus');
      return;
    }
    if (key === 'impact' || key === 'jovian') {
      mode('top');
      chooseBody(findBody(key === 'impact' ? 'earth' : 'jupiter'));
      if (key === 'impact') {
        view.linear = $('#linear').checked = false;
        const offset = findBody('moon').position.clone().sub(selectedPlanet.position);
        view.yaw = Math.atan2(offset.z,offset.x);
        zoom(6.4);
      } else zoom(3.4);
      atlas.moveCamera(false);
      return;
    }
    if (key === 'moon') {
      mode('top');
      chooseBody(planets.find(p => p.userData.key === 'earth'));
      zoom(8.5);
      return;
    }
    if (key === 'kepler') {
      mode('top');
      view.yaw = -.2;
      zoom(2.45);
      return;
    }
    mode('system');
    view.pitch = .68;
    view.yaw = -1.12;
    zoom(.59);
    if (innerWidth > 1100) {
      showOrbitInfo();
      zoom(.78);
    }
  }
  function render() {
    if (savedAngles) {
      const now = performance.now();
      view.yaw += Math.min(now - cameraTime, 80) * .000095;
      cameraTime = now;
      invalidate();
    }
    sync();
    atlas.render();
  }
  $('#resetBtn').addEventListener('click', () => {
    for (const id of ['linear','areas','history']) $('#'+id).checked = view[id] = false;
    syncLayers();
    reset();
  });
  reset();
  function restoreCamera(camera) {
    mode(camera.mode);
    view.follow = camera.follow && camera.mode !== 'focus';
    $('#followTarget').setAttribute('aria-pressed',view.follow);
    for (const id of ['pitch','yaw','panX','panY']) view[id] = camera[id];
    zoom(camera.zoom);
  }
  function framePair() {
    const [a,b] = view.pair;
    if (!a || !b) return;
    hideDrawers();
    mode('top');
    chooseBody(a);
    atlas.moveCamera(false);
    const base = Math.min(innerWidth*.00049,Math.max(150,innerHeight-295)*.00051);
    zoom(.29*Math.min(innerWidth,innerHeight)/(base*a.position.distanceTo(b.position)));
    saveView();
  }
  return {compile:atlas.compile, sync, mode, framePair, catalog, render, startExperiment, restoreCamera, view};
}
