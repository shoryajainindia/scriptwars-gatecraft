'use strict';

(function (GC) {
  const {
    BOARD_WIDTH,
    BOARD_HEIGHT,
    GRID_SIZE,
    COMPONENT_SPECS,
    COMPONENT_ORDER,
    TRUTH_TABLES
  } = GC.constants;
  const {
    createEmptyState,
    advanceTick,
    addGate,
    addWire,
    deleteWire,
    deleteGate,
    clampGatePosition,
    getPinPosition,
    snapshotState,
    restoreSnapshot
  } = GC.engine;
  const { loadPreset } = GC.presets;
  const { createHistory } = GC.history;
  const {
    deserializeCircuit,
    saveToLocalStorage,
    loadFromLocalStorage,
    downloadCircuitJson
  } = GC.storage;
  const { createTimingDiagram } = GC.timing;

  // DOM References
  const el = {
    presetSelect: document.getElementById('preset-select'),
    btnLoadPreset: document.getElementById('btn-load-preset'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    btnStep: document.getElementById('btn-step'),
    btnResetTicks: document.getElementById('btn-reset-ticks'),
    speedSlider: document.getElementById('speed-slider'),
    speedOutput: document.getElementById('speed-output'),
    btnView3D: document.getElementById('btn-view-3d'),
    btnExit3D: document.getElementById('btn-exit-3d'),
    btnUndo: document.getElementById('btn-undo'),
    btnRedo: document.getElementById('btn-redo'),
    btnTimingToggle: document.getElementById('btn-timing-toggle'),
    btnExportJson: document.getElementById('btn-export-json'),
    btnImportJson: document.getElementById('btn-import-json'),
    fileImportInput: document.getElementById('file-import-input'),
    btnClear: document.getElementById('btn-clear'),

    paletteList: document.getElementById('palette-list'),
    stageViewport: document.getElementById('stage-viewport'),
    boardStage: document.getElementById('board-stage'),
    boardScaleWrap: document.getElementById('board-scale-wrap'),
    board: document.getElementById('board'),
    wiresGroup: document.getElementById('wires-group'),
    wirePreview: document.getElementById('wire-preview'),
    gateLayer: document.getElementById('gate-layer'),

    wiringBanner: document.getElementById('wiring-banner'),
    wiringBannerText: document.getElementById('wiring-banner-text'),
    orbitBanner: document.getElementById('orbit-banner'),
    btnCancelWire: document.getElementById('btn-cancel-wire'),

    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomReset: document.getElementById('btn-zoom-reset'),
    btnZoomIn: document.getElementById('btn-zoom-in'),
    btnZoomFit: document.getElementById('btn-zoom-fit'),

    timingDrawer: document.getElementById('timing-drawer'),
    timingCanvas: document.getElementById('timing-canvas'),
    timingEmpty: document.getElementById('timing-empty'),
    timingReadout: document.getElementById('timing-hover-readout'),
    btnTimingClear: document.getElementById('btn-timing-clear'),

    inspectorBadge: document.getElementById('inspector-badge'),
    inspectorContent: document.getElementById('inspector-content'),

    statusSimDot: document.getElementById('status-sim-dot'),
    statusSimText: document.getElementById('status-sim-text'),
    statusTick: document.getElementById('status-tick'),
    statusGates: document.getElementById('status-gates'),
    statusWires: document.getElementById('status-wires'),
    statusStorage: document.getElementById('status-storage'),

    toastRegion: document.getElementById('toast-region'),
    confirmModal: document.getElementById('confirm-modal'),
    btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    btnConfirmOk: document.getElementById('btn-confirm-ok')
  };

  // Application State
  let state = createEmptyState();
  const history = createHistory(60);
  const timing = createTimingDiagram(el.timingCanvas, el.timingEmpty, el.timingReadout);

  const gateEls = new Map();
  const wireEls = new Map();

  let selectedGateId = null;
  let selectedWireId = null;
  let pendingWire = null;
  let dragSession = null;
  let orbitSession = null;
  let placeOffsetStep = 0;

  let isRunning = false;
  let is3dMode = false;
  let camRx = 42;
  let camRz = -20;
  let camScale = 0.78;
  let camTx = 0;
  let camTy = 0;

  let tickRateHz = Number(el.speedSlider.value) || 6;
  let rafId = null;
  let lastFrameTime = 0;
  let tickAccumulatorMs = 0;
  let zoom = 1;
  let autosaveTimer = null;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ==================== Helpers ==================== */

  function showToast(message, type) {
    const node = document.createElement('div');
    node.className = `toast ${type || 'info'}`;
    node.textContent = message;
    el.toastRegion.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transform = 'translateY(4px)';
      setTimeout(() => node.remove(), 180);
    }, 2600);
  }

  function clientToBoard(clientX, clientY) {
    const rect = el.board.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / zoom,
      y: (clientY - rect.top) / zoom
    };
  }

  function computeWirePath(x1, y1, x2, y2) {
    const dx = x2 - x1;
    if (dx >= 20) {
      const offset = Math.max(40, Math.min(160, dx * 0.5));
      return `M ${x1} ${y1} C ${x1 + offset} ${y1}, ${x2 - offset} ${y2}, ${x2} ${y2}`;
    }
    const sidePad = 36;
    const dy = Math.abs(y2 - y1);
    const routeY = dy < 30 ? y1 - 58 : (y1 + y2) / 2;
    const midX = (x1 + x2) / 2;
    return [
      `M ${x1} ${y1}`,
      `C ${x1 + sidePad} ${y1}, ${x1 + sidePad} ${routeY}, ${midX} ${routeY}`,
      `C ${x2 - sidePad} ${routeY}, ${x2 - sidePad} ${y2}, ${x2} ${y2}`
    ].join(' ');
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    el.statusStorage.textContent = 'Saving…';
    autosaveTimer = setTimeout(() => {
      const ok = saveToLocalStorage(state);
      el.statusStorage.textContent = ok ? 'Saved locally' : 'Save failed';
    }, 150);
  }

  function updateHistoryButtons() {
    const info = history.status();
    el.btnUndo.disabled = !info.canUndo;
    el.btnRedo.disabled = !info.canRedo;
  }

  function updateStatusBar() {
    document.body.classList.toggle('is-running', isRunning);
    el.statusSimDot.className = `status-dot ${isRunning ? 'running' : 'paused'}`;
    el.statusSimText.textContent = isRunning ? 'RUNNING' : 'PAUSED';
    el.statusTick.textContent = String(state.tick);
    el.statusGates.textContent = String(state.gates.size);
    el.statusWires.textContent = String(state.wires.size);

    el.btnPlayPause.setAttribute('aria-pressed', String(isRunning));
    el.btnPlayPause.setAttribute('aria-label', isRunning ? 'Pause simulation' : 'Play simulation');
    el.btnPlayPause.querySelector('.btn-icon').textContent = isRunning ? '⏸' : '▶';
    el.btnPlayPause.querySelector('.btn-label').textContent = isRunning ? 'Pause' : 'Play';
  }

  /* ==================== 3D Bench Orbit Camera ==================== */

  function applyCameraVars() {
    el.boardStage.style.setProperty('--cam-rx', `${camRx}deg`);
    el.boardStage.style.setProperty('--cam-rz', `${camRz}deg`);
    el.boardStage.style.setProperty('--cam-scale', String(camScale));
    el.boardStage.style.setProperty('--cam-tx', `${camTx}px`);
    el.boardStage.style.setProperty('--cam-ty', `${camTy}px`);
  }

  function compute3dFocus() {
    if (state.gates.size === 0) {
      camTx = 0;
      camTy = 0;
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const g of state.gates.values()) {
      const spec = COMPONENT_SPECS[g.type];
      minX = Math.min(minX, g.x);
      minY = Math.min(minY, g.y);
      maxX = Math.max(maxX, g.x + spec.width);
      maxY = Math.max(maxY, g.y + spec.height);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    camTx = Math.round(BOARD_WIDTH / 2 - cx);
    camTy = Math.round(BOARD_HEIGHT / 2 - cy);

    const vpW = el.stageViewport.clientWidth || 900;
    const vpH = el.stageViewport.clientHeight || 500;
    const contentW = Math.max(480, maxX - minX + 220);
    const contentH = Math.max(320, maxY - minY + 220);
    camScale = Math.max(0.42, Math.min(0.84, Math.min(vpW / (contentW * 1.15), vpH / (contentH * 1.35))));
  }

  function set3dMode(enable, silent) {
    is3dMode = Boolean(enable);
    el.stageViewport.classList.toggle('is-3d', is3dMode);
    el.btnView3D.setAttribute('aria-pressed', String(is3dMode));
    el.orbitBanner.hidden = !is3dMode;

    if (is3dMode) {
      pendingWire = null;
      el.stageViewport.scrollTo(0, 0);
      // Clear any lingering 2D inline zoom transform/dimensions before entering 3D camera
      el.board.style.removeProperty('transform');
      el.board.style.removeProperty('transform-origin');
      el.boardScaleWrap.style.removeProperty('width');
      el.boardScaleWrap.style.removeProperty('height');
      zoom = 1;
      el.btnZoomReset.textContent = '100%';
      camRx = 42;
      camRz = -18;
      compute3dFocus();
      applyCameraVars();
      if (!silent) {
        showToast('3D Bench active — drag background to orbit, flip switches live!', 'info');
      }
    } else {
      el.stageViewport.classList.remove('is-orbiting');
      el.boardStage.style.removeProperty('--cam-rx');
      el.boardStage.style.removeProperty('--cam-rz');
      el.boardStage.style.removeProperty('--cam-scale');
      el.boardStage.style.removeProperty('--cam-tx');
      el.boardStage.style.removeProperty('--cam-ty');
      fitCircuitToView(false);
    }
    updateWiringBanner();
  }

  /* ==================== Zoom & Camera Fit ==================== */

  function setZoom(nextZoom) {
    zoom = Math.max(0.5, Math.min(1.5, Math.round(nextZoom * 100) / 100));
    if (is3dMode) {
      camScale = Math.max(0.45, Math.min(1.2, zoom * 0.85));
      applyCameraVars();
      el.btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
      return;
    }
    el.board.style.transform = `scale(${zoom})`;
    el.board.style.transformOrigin = '0 0';
    el.boardScaleWrap.style.width = `${Math.round(BOARD_WIDTH * zoom)}px`;
    el.boardScaleWrap.style.height = `${Math.round(BOARD_HEIGHT * zoom)}px`;
    el.btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
  }

  function fitCircuitToView(allowScaleUp) {
    if (is3dMode) {
      camRx = 42;
      camRz = -18;
      applyCameraVars();
      return;
    }
    const vpW = el.stageViewport.clientWidth;
    const vpH = el.stageViewport.clientHeight;
    if (vpW <= 0 || vpH <= 0) return;

    if (state.gates.size === 0) {
      setZoom(1);
      el.stageViewport.scrollTo(0, 0);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const gate of state.gates.values()) {
      const spec = COMPONENT_SPECS[gate.type];
      minX = Math.min(minX, gate.x);
      minY = Math.min(minY, gate.y);
      maxX = Math.max(maxX, gate.x + spec.width);
      maxY = Math.max(maxY, gate.y + spec.height);
    }

    const pad = 74;
    const contentW = Math.max(200, maxX - minX + pad * 2);
    const contentH = Math.max(160, maxY - minY + pad * 2);
    const maxScale = allowScaleUp ? 1.15 : 0.96;
    const targetZoom = Math.min(maxScale, Math.max(0.55, Math.min(vpW / contentW, vpH / contentH)));
    setZoom(targetZoom);

    const centerX = ((minX + maxX) / 2) * zoom;
    const centerY = ((minY + maxY) / 2) * zoom;
    el.stageViewport.scrollTo({
      left: Math.max(0, centerX - vpW / 2),
      top: Math.max(0, centerY - vpH / 2),
      behavior: 'auto'
    });
  }

  /* ==================== Palette ==================== */

  function buildPalette() {
    const categories = ['Inputs', 'Outputs', 'Logic Gates'];
    el.paletteList.textContent = '';

    for (const category of categories) {
      const section = document.createElement('div');
      const heading = document.createElement('div');
      heading.className = 'palette-group-label';
      heading.textContent = category;
      section.appendChild(heading);

      const grid = document.createElement('div');
      grid.className = 'palette-grid';

      for (const type of COMPONENT_ORDER) {
        const spec = COMPONENT_SPECS[type];
        if (spec.category !== category) continue;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'palette-item';
        btn.draggable = true;
        btn.dataset.type = type;
        btn.title = `Click or drag to place ${spec.name} (shortcut ${spec.shortcut})`;

        const iconWrap = document.createElement('span');
        iconWrap.className = 'palette-icon';
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 36 32');
        svg.setAttribute('width', '30');
        svg.setAttribute('height', '22');
        svg.setAttribute('aria-hidden', 'true');
        svg.innerHTML = spec.svg;
        iconWrap.appendChild(svg);

        const meta = document.createElement('span');
        meta.className = 'palette-meta';
        const name = document.createElement('span');
        name.className = 'palette-name';
        name.textContent = spec.name;
        const desc = document.createElement('span');
        desc.className = 'palette-desc';
        desc.textContent = spec.desc;
        meta.append(name, desc);

        const keyBadge = document.createElement('span');
        keyBadge.className = 'palette-key';
        keyBadge.textContent = spec.shortcut;

        btn.append(iconWrap, meta, keyBadge);

        btn.addEventListener('click', () => {
          if (is3dMode) set3dMode(false, true);
          placeComponentNearViewportCenter(type);
        });
        btn.addEventListener('dragstart', (event) => {
          if (is3dMode) set3dMode(false, true);
          event.dataTransfer.setData('text/plain', type);
          event.dataTransfer.effectAllowed = 'copy';
        });

        grid.appendChild(btn);
      }

      section.appendChild(grid);
      el.paletteList.appendChild(section);
    }
  }

  /* ==================== Gate & Multi-Layer Wire DOM Sync ==================== */

  function createGateElement(gate) {
    const spec = COMPONENT_SPECS[gate.type];
    const node = document.createElement('div');
    node.className = 'gate-node';
    node.dataset.gateId = gate.id;
    node.dataset.gateType = gate.type;
    node.style.width = `${spec.width}px`;
    node.style.height = `${spec.height}px`;

    const header = document.createElement('div');
    header.className = 'gate-header';
    const label = document.createElement('span');
    label.className = 'gate-label';
    label.textContent = gate.label;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'gate-del-btn';
    delBtn.title = `Delete ${gate.label} (and attached wires)`;
    delBtn.setAttribute('aria-label', `Delete ${gate.label}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      handleDeleteGate(gate.id);
    });
    delBtn.addEventListener('pointerdown', (event) => event.stopPropagation());

    header.append(label, delBtn);
    node.appendChild(header);

    const body = document.createElement('div');
    body.className = 'gate-body';

    if (gate.type === 'TOGGLE') {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'toggle-switch';
      sw.setAttribute('aria-label', `Toggle ${gate.label}`);
      const thumb = document.createElement('span');
      thumb.className = 'switch-thumb';
      const bit = document.createElement('span');
      bit.className = 'switch-bit';
      const pendingDot = document.createElement('span');
      pendingDot.className = 'pending-dot';
      pendingDot.title = 'Queued change applies on next simulation tick';
      pendingDot.hidden = true;
      sw.append(thumb, bit, pendingDot);
      sw.addEventListener('pointerdown', (event) => event.stopPropagation());
      sw.addEventListener('click', (event) => {
        event.stopPropagation();
        handleToggleSwitch(gate.id);
      });
      body.appendChild(sw);
    } else if (gate.type === 'LED') {
      const lamp = document.createElement('div');
      lamp.className = 'led-lamp';
      lamp.setAttribute('role', 'status');
      lamp.textContent = '0';
      body.appendChild(lamp);
    } else if (gate.type === 'CLOCK') {
      const chip = document.createElement('span');
      chip.className = 'clock-chip';
      const pill = document.createElement('span');
      pill.className = 'gate-value-pill';
      pill.textContent = '0';
      body.append(chip, pill);
    } else {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.classList.add('gate-svg');
      svg.setAttribute('viewBox', '0 0 36 32');
      svg.setAttribute('width', '42');
      svg.setAttribute('height', '32');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = spec.svg;
      const pill = document.createElement('span');
      pill.className = 'gate-value-pill';
      pill.textContent = '0';
      body.append(svg, pill);
    }

    node.appendChild(body);

    gate.inputPinIds.forEach((pinId, idx) => {
      const off = spec.inputOffsets[idx];
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'pin pin-in';
      pinBtn.dataset.pinId = pinId;
      pinBtn.dataset.gateId = gate.id;
      pinBtn.dataset.direction = 'in';
      pinBtn.style.left = `${off.x}px`;
      pinBtn.style.top = `${off.y}px`;
      pinBtn.title = `${gate.label} input ${off.label}`;
      pinBtn.setAttribute('aria-label', `${gate.label} input ${off.label}`);
      pinBtn.addEventListener('pointerdown', (event) => event.stopPropagation());
      pinBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        handlePinClick(gate.id, pinId, 'in');
      });
      node.appendChild(pinBtn);

      if (spec.inputCount > 1) {
        const tag = document.createElement('span');
        tag.className = 'pin-tag in';
        tag.style.top = `${off.y}px`;
        tag.textContent = off.label;
        node.appendChild(tag);
      }
    });

    gate.outputPinIds.forEach((pinId, idx) => {
      const off = spec.outputOffsets[idx];
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'pin pin-out';
      pinBtn.dataset.pinId = pinId;
      pinBtn.dataset.gateId = gate.id;
      pinBtn.dataset.direction = 'out';
      pinBtn.style.left = `${off.x}px`;
      pinBtn.style.top = `${off.y}px`;
      pinBtn.title = `${gate.label} output ${off.label} — click to wire`;
      pinBtn.setAttribute('aria-label', `${gate.label} output ${off.label}`);
      pinBtn.addEventListener('pointerdown', (event) => event.stopPropagation());
      pinBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        handlePinClick(gate.id, pinId, 'out');
      });
      node.appendChild(pinBtn);
    });

    node.addEventListener('pointerdown', (event) => startGateDrag(event, gate.id));
    node.addEventListener('pointermove', handleGateDragMove);
    node.addEventListener('pointerup', endGateDrag);
    node.addEventListener('pointercancel', endGateDrag);

    return node;
  }

  function updateGateElement(gate, node) {
    node.style.left = `${gate.x}px`;
    node.style.top = `${gate.y}px`;
    node.classList.toggle('is-high', Boolean(gate.value));
    node.classList.toggle('is-selected', gate.id === selectedGateId);

    const labelEl = node.querySelector('.gate-label');
    if (labelEl && labelEl.textContent !== gate.label) {
      labelEl.textContent = gate.label;
    }

    const delBtn = node.querySelector('.gate-del-btn');
    if (delBtn) {
      delBtn.title = `Delete ${gate.label} (and attached wires)`;
      delBtn.setAttribute('aria-label', `Delete ${gate.label}`);
    }

    if (gate.type === 'TOGGLE') {
      const sw = node.querySelector('.toggle-switch');
      sw.setAttribute('aria-label', `Toggle ${gate.label}`);
      sw.classList.toggle('is-on', Boolean(gate.toggleState));
      sw.setAttribute('aria-pressed', String(Boolean(gate.toggleState)));
      sw.querySelector('.switch-bit').textContent = String(gate.toggleState ? 1 : 0);
      sw.querySelector('.pending-dot').hidden = gate.toggleState === gate.value;
    } else if (gate.type === 'LED') {
      node.querySelector('.led-lamp').textContent = String(gate.value ? 1 : 0);
    } else if (gate.type === 'CLOCK') {
      node.querySelector('.clock-chip').textContent = `P${gate.clockPeriod}`;
      node.querySelector('.gate-value-pill').textContent = String(gate.value ? 1 : 0);
    } else {
      node.querySelector('.gate-value-pill').textContent = String(gate.value ? 1 : 0);
    }

    for (const pinId of gate.inputPinIds) {
      const pinBtn = node.querySelector(`.pin[data-pin-id="${CSS.escape(pinId)}"]`);
      if (!pinBtn) continue;
      const wireId = state.inputPinToWireId.get(pinId);
      const val = wireId ? (state.wires.get(wireId)?.value ?? 0) : 0;
      pinBtn.classList.toggle('is-high', Boolean(val));
      pinBtn.classList.toggle('is-valid-target', Boolean(pendingWire));
    }

    for (const pinId of gate.outputPinIds) {
      const pinBtn = node.querySelector(`.pin[data-pin-id="${CSS.escape(pinId)}"]`);
      if (!pinBtn) continue;
      pinBtn.classList.toggle('is-high', Boolean(gate.value));
      pinBtn.classList.toggle('is-pending', Boolean(pendingWire && pendingWire.fromPinId === pinId));
    }
  }

  function createWireElement(wire) {
    const group = document.createElementNS(SVG_NS, 'g');
    group.classList.add('wire-group');
    group.dataset.wireId = wire.id;

    const hit = document.createElementNS(SVG_NS, 'path');
    hit.classList.add('wire-hit');
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = 'Click to delete cable';
    hit.appendChild(title);

    const shadow = document.createElementNS(SVG_NS, 'path');
    shadow.classList.add('wire-shadow');

    const jacket = document.createElementNS(SVG_NS, 'path');
    jacket.classList.add('wire-jacket');

    const core = document.createElementNS(SVG_NS, 'path');
    core.classList.add('wire-core');

    const spec = document.createElementNS(SVG_NS, 'path');
    spec.classList.add('wire-spec');

    const pulse = document.createElementNS(SVG_NS, 'path');
    pulse.classList.add('wire-pulse');

    group.append(hit, shadow, jacket, core, spec, pulse);

    hit.addEventListener('click', (event) => {
      event.stopPropagation();
      handleDeleteWire(wire.id);
    });

    return group;
  }

  function updateWireElement(wire, group) {
    const fromGate = state.gates.get(wire.fromGateId);
    const toGate = state.gates.get(wire.toGateId);
    if (!fromGate || !toGate) return;

    const start = getPinPosition(fromGate, wire.fromPinId);
    const end = getPinPosition(toGate, wire.toPinId);
    const d = computeWirePath(start.x, start.y, end.x, end.y);

    const paths = group.querySelectorAll('path');
    for (const p of paths) {
      p.setAttribute('d', d);
    }

    group.classList.toggle('is-high', Boolean(wire.value));
    group.classList.toggle('is-selected', wire.id === selectedWireId);
  }

  function renderAll() {
    for (const [gateId, node] of gateEls) {
      const current = state.gates.get(gateId);
      if (!current || node.dataset.gateType !== current.type) {
        node.remove();
        gateEls.delete(gateId);
      }
    }
    for (const gate of state.gates.values()) {
      let node = gateEls.get(gate.id);
      if (!node) {
        node = createGateElement(gate);
        gateEls.set(gate.id, node);
        el.gateLayer.appendChild(node);
      }
      updateGateElement(gate, node);
    }

    for (const [wireId, group] of wireEls) {
      if (!state.wires.has(wireId)) {
        group.remove();
        wireEls.delete(wireId);
      }
    }
    for (const wire of state.wires.values()) {
      let group = wireEls.get(wire.id);
      if (!group) {
        group = createWireElement(wire);
        wireEls.set(wire.id, group);
        el.wiresGroup.appendChild(group);
      }
      updateWireElement(wire, group);
    }

    updateWiringBanner();
    renderInspector();
    updateHistoryButtons();
    updateStatusBar();
  }

  function updateWiringBanner() {
    if (!pendingWire) {
      el.wiringBanner.hidden = true;
      el.wirePreview.hidden = true;
      return;
    }
    const fromGate = state.gates.get(pendingWire.fromGateId);
    el.wiringBannerText.textContent = `Wiring from ${fromGate ? fromGate.label : pendingWire.fromGateId} — click any input pin`;
    el.wiringBanner.hidden = false;
  }

  /* ==================== Inspector (with Live Active Truth-Table Row) ==================== */

  function renderInspector() {
    el.inspectorContent.textContent = '';

    const gate = selectedGateId ? state.gates.get(selectedGateId) : null;
    if (!gate) {
      el.inspectorBadge.textContent = 'Idle';
      const card = document.createElement('div');
      card.className = 'guide-card';
      const title = document.createElement('h3');
      title.textContent = 'Quick Start';
      const list = document.createElement('ol');
      [
        'Toggle R / S switches on the SR-Latch board.',
        'Click Play (or Step) to watch photons flow tick by tick.',
        'Hit 3D View to inspect the tilted PCB slab and orbit around it.',
        'Select any gate to inspect live pins, truth tables, and waveform probes.'
      ].forEach((text) => {
        const li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
      });
      card.append(title, list);

      const archCard = document.createElement('div');
      archCard.className = 'guide-card';
      const archTitle = document.createElement('h3');
      archTitle.textContent = 'Double-Buffered Core';
      const archBody = document.createElement('p');
      archBody.style.margin = '0';
      archBody.textContent = 'Every gate evaluates against frozen previous-tick wires into a temporary nextStates Map, then commits atomically. Feedback loops never overflow the call stack.';
      archCard.append(archTitle, archBody);

      el.inspectorContent.append(card, archCard);
      return;
    }

    const spec = COMPONENT_SPECS[gate.type];
    el.inspectorBadge.textContent = gate.type;

    const idSec = document.createElement('div');
    idSec.className = 'inspector-section';
    const lbl = document.createElement('label');
    lbl.className = 'field-label';
    lbl.htmlFor = 'inspector-label-input';
    lbl.textContent = 'Component Label';
    const input = document.createElement('input');
    input.id = 'inspector-label-input';
    input.type = 'text';
    input.maxLength = 24;
    input.className = 'field-input';
    input.value = gate.label;
    input.addEventListener('change', () => {
      const next = input.value.trim() || spec.shortLabel;
      if (next !== gate.label) {
        history.push(snapshotState(state));
        gate.label = next;
        timing.syncChannels(state);
        scheduleAutosave();
        renderAll();
      }
    });
    idSec.append(lbl, input);

    const metaSec = document.createElement('div');
    metaSec.className = 'inspector-section';
    const kv = document.createElement('div');
    kv.className = 'kv-grid';
    [
      ['ID', gate.id, false],
      ['Grid Pos', `(${gate.x}, ${gate.y})`, false],
      ['Output', gate.value ? 'HIGH (1)' : 'LOW (0)', Boolean(gate.value)]
    ].forEach(([k, v, isHigh]) => {
      const kEl = document.createElement('span');
      kEl.className = 'kv-key';
      kEl.textContent = k;
      const vEl = document.createElement('span');
      vEl.className = `kv-val${isHigh ? ' high' : ''}`;
      vEl.textContent = v;
      kv.append(kEl, vEl);
    });
    metaSec.appendChild(kv);

    const watchLabel = document.createElement('label');
    watchLabel.className = 'checkbox-row';
    const watchCb = document.createElement('input');
    watchCb.type = 'checkbox';
    watchCb.checked = Boolean(gate.watch);
    watchCb.addEventListener('change', () => {
      gate.watch = watchCb.checked;
      timing.syncChannels(state);
      scheduleAutosave();
    });
    const watchSpan = document.createElement('span');
    watchSpan.textContent = 'Plot in Logic Analyzer';
    watchLabel.append(watchCb, watchSpan);
    metaSec.appendChild(watchLabel);

    el.inspectorContent.append(idSec, metaSec);

    if (gate.type === 'CLOCK') {
      const clkSec = document.createElement('div');
      clkSec.className = 'inspector-section';
      const clkLabel = document.createElement('label');
      clkLabel.className = 'field-label';
      clkLabel.htmlFor = 'inspector-clock-period';
      clkLabel.textContent = `Half-Period (${gate.clockPeriod} ticks)`;
      const clkRange = document.createElement('input');
      clkRange.id = 'inspector-clock-period';
      clkRange.type = 'range';
      clkRange.min = '1';
      clkRange.max = '16';
      clkRange.value = String(gate.clockPeriod);
      clkRange.addEventListener('input', () => {
        gate.clockPeriod = Number(clkRange.value);
        gate.clockCounter = Math.min(gate.clockCounter, gate.clockPeriod - 1);
        clkLabel.textContent = `Half-Period (${gate.clockPeriod} ticks)`;
        const node = gateEls.get(gate.id);
        if (node) updateGateElement(gate, node);
        scheduleAutosave();
      });
      clkSec.append(clkLabel, clkRange);
      el.inspectorContent.appendChild(clkSec);
    }

    const currentInputBits = gate.inputPinIds.map((pinId) => {
      const wireId = state.inputPinToWireId.get(pinId);
      return wireId ? (state.wires.get(wireId)?.value ?? 0) : 0;
    });

    if (gate.inputPinIds.length > 0 || gate.outputPinIds.length > 0) {
      const pinSec = document.createElement('div');
      pinSec.className = 'inspector-section';
      const pinHeading = document.createElement('div');
      pinHeading.className = 'field-label';
      pinHeading.textContent = 'Live Pin States';
      const pinList = document.createElement('div');
      pinList.className = 'pin-list';

      gate.inputPinIds.forEach((pinId, idx) => {
        const wireId = state.inputPinToWireId.get(pinId);
        const val = currentInputBits[idx];
        const row = document.createElement('div');
        row.className = 'pin-row';
        const name = document.createElement('span');
        name.textContent = `IN ${spec.inputOffsets[idx].label}`;
        const pill = document.createElement('span');
        pill.className = `pin-pill${val ? ' high' : ''}`;
        pill.textContent = wireId ? String(val) : '0 (open)';
        row.append(name, pill);
        pinList.appendChild(row);
      });

      gate.outputPinIds.forEach((pinId, idx) => {
        const row = document.createElement('div');
        row.className = 'pin-row';
        const name = document.createElement('span');
        name.textContent = `OUT ${spec.outputOffsets[idx].label}`;
        const pill = document.createElement('span');
        pill.className = `pin-pill${gate.value ? ' high' : ''}`;
        pill.textContent = String(gate.value ? 1 : 0);
        row.append(name, pill);
        pinList.appendChild(row);
      });

      pinSec.append(pinHeading, pinList);
      el.inspectorContent.appendChild(pinSec);
    }

    const tt = TRUTH_TABLES[gate.type];
    if (tt) {
      const ttSec = document.createElement('div');
      ttSec.className = 'inspector-section';
      const ttHeading = document.createElement('div');
      ttHeading.className = 'field-label';
      ttHeading.textContent = `${gate.type} Truth Table (live row)`;
      const table = document.createElement('table');
      table.className = 'truth-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      tt.cols.forEach((c) => {
        const th = document.createElement('th');
        th.textContent = c;
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      const tbody = document.createElement('tbody');
      tt.rows.forEach((r) => {
        const tr = document.createElement('tr');
        const matches = currentInputBits.every((bit, idx) => bit === r[idx]);
        if (matches) tr.className = 'is-active';
        r.forEach((bit, idx) => {
          const td = document.createElement('td');
          td.textContent = String(bit);
          if (idx === r.length - 1 && bit === 1) {
            td.className = 'val-high';
          }
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.append(thead, tbody);
      ttSec.append(ttHeading, table);
      el.inspectorContent.appendChild(ttSec);
    }

    const actionSec = document.createElement('div');
    actionSec.className = 'inspector-section';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger';
    delBtn.textContent = `Delete ${gate.label}`;
    delBtn.addEventListener('click', () => handleDeleteGate(gate.id));
    actionSec.appendChild(delBtn);
    el.inspectorContent.appendChild(actionSec);
  }

  /* ==================== Interactions ==================== */

  function placeComponentAt(type, boardX, boardY) {
    history.push(snapshotState(state));
    const spec = COMPONENT_SPECS[type];
    const gate = addGate(state, type, boardX - spec.width / 2, boardY - spec.height / 2);
    selectedGateId = gate.id;
    selectedWireId = null;
    timing.syncChannels(state);
    scheduleAutosave();
    renderAll();
    showToast(`Placed ${gate.label} (${gate.id})`, 'info');
  }

  function placeComponentNearViewportCenter(type) {
    const vp = el.stageViewport;
    const cx = (vp.scrollLeft + vp.clientWidth / 2) / zoom;
    const cy = (vp.scrollTop + vp.clientHeight / 2) / zoom;
    const stagger = (placeOffsetStep % 5) * GRID_SIZE;
    placeOffsetStep += 1;
    placeComponentAt(type, cx + stagger - 40, cy + stagger - 40);
  }

  function handleToggleSwitch(gateId) {
    const gate = state.gates.get(gateId);
    if (!gate || gate.type !== 'TOGGLE') return;
    history.push(snapshotState(state));
    gate.toggleState = gate.toggleState ? 0 : 1;
    selectedGateId = gate.id;
    scheduleAutosave();
    renderAll();
  }

  function handlePinClick(gateId, pinId, direction) {
    if (is3dMode) {
      set3dMode(false, true);
      showToast('Switched to 2D Edit for accurate wiring.', 'info');
    }
    if (!pendingWire) {
      if (direction === 'out') {
        pendingWire = { fromGateId: gateId, fromPinId: pinId };
        selectedWireId = null;
        renderAll();
      } else {
        showToast('Select an output pin (right side) first, then click an input pin.', 'info');
      }
      return;
    }

    if (direction === 'out') {
      pendingWire = pendingWire.fromPinId === pinId ? null : { fromGateId: gateId, fromPinId: pinId };
      renderAll();
      return;
    }

    const snapBefore = snapshotState(state);
    const result = addWire(state, pendingWire.fromPinId, pinId);
    pendingWire = null;
    if (!result.ok) {
      showToast(result.reason, 'error');
      renderAll();
      return;
    }
    history.push(snapBefore);
    scheduleAutosave();
    renderAll();
    showToast(result.replaced ? 'Replaced input cable.' : `Connected wire ${result.wire.id}.`, 'success');
  }

  function handleDeleteWire(wireId) {
    if (!state.wires.has(wireId)) return;
    history.push(snapshotState(state));
    deleteWire(state, wireId);
    if (selectedWireId === wireId) selectedWireId = null;
    scheduleAutosave();
    renderAll();
    showToast(`Deleted wire ${wireId}.`, 'info');
  }

  function handleDeleteGate(gateId) {
    const gate = state.gates.get(gateId);
    if (!gate) return;
    history.push(snapshotState(state));
    const { removedWireIds } = deleteGate(state, gateId);
    if (selectedGateId === gateId) selectedGateId = null;
    if (pendingWire && pendingWire.fromGateId === gateId) pendingWire = null;
    timing.pruneGate(gateId, state);
    scheduleAutosave();
    renderAll();
    const wireMsg = removedWireIds.length > 0
      ? ` and ${removedWireIds.length} attached wire${removedWireIds.length === 1 ? '' : 's'}`
      : '';
    showToast(`Deleted ${gate.label}${wireMsg}.`, 'info');
  }

  function startGateDrag(event, gateId) {
    if (event.button !== 0) return;
    const gate = state.gates.get(gateId);
    if (!gate) return;

    selectedGateId = gateId;
    selectedWireId = null;
    if (is3dMode) {
      renderAll();
      return;
    }

    const pt = clientToBoard(event.clientX, event.clientY);
    dragSession = {
      gateId,
      pointerId: event.pointerId,
      startX: pt.x,
      startY: pt.y,
      originX: gate.x,
      originY: gate.y,
      snapshotBefore: snapshotState(state),
      moved: false
    };

    const node = gateEls.get(gateId);
    if (node) {
      node.setPointerCapture(event.pointerId);
      node.classList.add('is-dragging');
    }
    renderAll();
  }

  function handleGateDragMove(event) {
    if (!dragSession || dragSession.pointerId !== event.pointerId) return;
    const gate = state.gates.get(dragSession.gateId);
    if (!gate) return;

    const pt = clientToBoard(event.clientX, event.clientY);
    const nextPos = clampGatePosition(
      gate.type,
      dragSession.originX + (pt.x - dragSession.startX),
      dragSession.originY + (pt.y - dragSession.startY)
    );

    if (nextPos.x !== gate.x || nextPos.y !== gate.y) {
      dragSession.moved = true;
      gate.x = nextPos.x;
      gate.y = nextPos.y;
      const node = gateEls.get(gate.id);
      if (node) updateGateElement(gate, node);
      for (const wire of state.wires.values()) {
        if (wire.fromGateId === gate.id || wire.toGateId === gate.id) {
          const wg = wireEls.get(wire.id);
          if (wg) updateWireElement(wire, wg);
        }
      }
    }
  }

  function endGateDrag(event) {
    if (!dragSession || dragSession.pointerId !== event.pointerId) return;
    const node = gateEls.get(dragSession.gateId);
    if (node) {
      node.classList.remove('is-dragging');
      if (node.hasPointerCapture(event.pointerId)) {
        node.releasePointerCapture(event.pointerId);
      }
    }
    if (dragSession.moved) {
      history.push(dragSession.snapshotBefore);
      scheduleAutosave();
      updateHistoryButtons();
      renderInspector();
    }
    dragSession = null;
  }

  /* ==================== Simulation Loop ==================== */

  function performSingleStep() {
    advanceTick(state);
    timing.record(state);
    renderAll();
    scheduleAutosave();
  }

  function animationLoop(now) {
    if (!isRunning) {
      rafId = null;
      return;
    }
    if (lastFrameTime === 0) lastFrameTime = now;
    const deltaMs = Math.min(250, now - lastFrameTime);
    lastFrameTime = now;
    tickAccumulatorMs += deltaMs;

    const intervalMs = 1000 / tickRateHz;
    let stepped = false;
    let guard = 0;
    while (tickAccumulatorMs >= intervalMs && guard < 4) {
      tickAccumulatorMs -= intervalMs;
      advanceTick(state);
      timing.record(state);
      stepped = true;
      guard += 1;
    }

    if (stepped) {
      for (const gate of state.gates.values()) {
        const node = gateEls.get(gate.id);
        if (node) updateGateElement(gate, node);
      }
      for (const wire of state.wires.values()) {
        const wg = wireEls.get(wire.id);
        if (wg) updateWireElement(wire, wg);
      }
      const activeEl = document.activeElement;
      const editingInspector = activeEl && el.inspectorContent.contains(activeEl) && activeEl.tagName === 'INPUT';
      if (selectedGateId && !editingInspector) renderInspector();
      updateStatusBar();
    }

    rafId = requestAnimationFrame(animationLoop);
  }

  function setRunning(nextRunning) {
    isRunning = Boolean(nextRunning);
    if (isRunning) {
      lastFrameTime = 0;
      tickAccumulatorMs = 0;
      if (rafId === null) {
        rafId = requestAnimationFrame(animationLoop);
      }
    } else {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      scheduleAutosave();
    }
    updateStatusBar();
  }

  /* ==================== History, Presets, Import/Export ==================== */

  function applyState(nextState, opts) {
    const options = opts || {};
    state = nextState;
    selectedGateId = null;
    selectedWireId = null;
    pendingWire = null;

    // Hard reset cached DOM/SVG node maps so reused IDs with different types never collide
    el.gateLayer.textContent = '';
    el.wiresGroup.textContent = '';
    gateEls.clear();
    wireEls.clear();

    if (options.clearHistory) {
      history.clear();
    }
    renderAll();
    timing.reset(state);
    scheduleAutosave();
    if (options.fit) {
      fitCircuitToView(false);
    } else if (is3dMode) {
      compute3dFocus();
      applyCameraVars();
    }
  }

  function handleUndo() {
    const prev = history.undo(snapshotState(state));
    if (!prev) return;
    pendingWire = null;
    restoreSnapshot(state, prev);
    selectedGateId = selectedGateId && state.gates.has(selectedGateId) ? selectedGateId : null;
    selectedWireId = null;
    timing.syncChannels(state);
    renderAll();
    scheduleAutosave();
    showToast('Undid last action.', 'info');
  }

  function handleRedo() {
    const next = history.redo(snapshotState(state));
    if (!next) return;
    pendingWire = null;
    restoreSnapshot(state, next);
    selectedGateId = selectedGateId && state.gates.has(selectedGateId) ? selectedGateId : null;
    selectedWireId = null;
    timing.syncChannels(state);
    renderAll();
    scheduleAutosave();
    showToast('Redid action.', 'info');
  }

  function handleLoadPreset(presetKey) {
    const preset = loadPreset(presetKey);
    if (!preset) return;
    setRunning(false);
    history.push(snapshotState(state));
    applyState(preset.state, { fit: !is3dMode });
    showToast(`Loaded preset: ${preset.name}`, 'success');
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const res = deserializeCircuit(parsed);
        if (!res.ok) {
          showToast(`Import failed: ${res.error}`, 'error');
          return;
        }
        setRunning(false);
        history.push(snapshotState(state));
        applyState(res.state, { fit: !is3dMode });
        const gCount = res.state.gates.size;
        const wCount = res.state.wires.size;
        showToast(
          `Imported ${gCount} gate${gCount === 1 ? '' : 's'} & ${wCount} wire${wCount === 1 ? '' : 's'} (next ID: g_${res.state.nextGateSeq}).`,
          'success'
        );
      } catch {
        showToast('Import failed: file is not valid JSON.', 'error');
      } finally {
        el.fileImportInput.value = '';
      }
    };
    reader.onerror = () => {
      showToast('Could not read the selected file.', 'error');
      el.fileImportInput.value = '';
    };
    reader.readAsText(file);
  }

  /* ==================== Event Binding ==================== */

  function bindEvents() {
    el.btnLoadPreset.addEventListener('click', () => handleLoadPreset(el.presetSelect.value));
    el.btnPlayPause.addEventListener('click', () => setRunning(!isRunning));
    el.btnStep.addEventListener('click', () => {
      setRunning(false);
      performSingleStep();
    });
    el.btnResetTicks.addEventListener('click', () => {
      state.tick = 0;
      timing.reset(state);
      updateStatusBar();
      scheduleAutosave();
      showToast('Reset tick counter and timing trace.', 'info');
    });

    el.speedSlider.addEventListener('input', () => {
      tickRateHz = Math.max(1, Math.min(30, Number(el.speedSlider.value) || 6));
      el.speedOutput.textContent = `${tickRateHz} Hz`;
    });

    el.btnView3D.addEventListener('click', () => set3dMode(!is3dMode));
    el.btnExit3D.addEventListener('click', () => set3dMode(false));

    el.btnUndo.addEventListener('click', handleUndo);
    el.btnRedo.addEventListener('click', handleRedo);

    el.btnTimingToggle.addEventListener('click', () => {
      const collapsed = el.timingDrawer.classList.toggle('is-collapsed');
      el.btnTimingToggle.setAttribute('aria-pressed', String(!collapsed));
      if (!collapsed) timing.syncChannels(state);
    });
    el.btnTimingClear.addEventListener('click', () => timing.reset(state));

    el.btnExportJson.addEventListener('click', () => {
      downloadCircuitJson(state);
      showToast('Exported circuit JSON file.', 'success');
    });

    el.btnImportJson.addEventListener('click', () => el.fileImportInput.click());
    el.fileImportInput.addEventListener('change', () => {
      const file = el.fileImportInput.files && el.fileImportInput.files[0];
      handleImportFile(file);
    });

    el.btnClear.addEventListener('click', () => {
      if (state.gates.size === 0 && state.wires.size === 0) return;
      el.confirmModal.hidden = false;
      el.btnConfirmCancel.focus();
    });
    el.btnConfirmCancel.addEventListener('click', () => {
      el.confirmModal.hidden = true;
    });
    el.btnConfirmOk.addEventListener('click', () => {
      el.confirmModal.hidden = true;
      setRunning(false);
      history.push(snapshotState(state));
      applyState(createEmptyState(), { fit: false });
      showToast('Workspace cleared. Press Ctrl+Z to undo.', 'info');
    });
    el.confirmModal.addEventListener('click', (event) => {
      if (event.target === el.confirmModal) el.confirmModal.hidden = true;
    });

    el.btnZoomOut.addEventListener('click', () => setZoom(zoom - 0.1));
    el.btnZoomIn.addEventListener('click', () => setZoom(zoom + 0.1));
    el.btnZoomReset.addEventListener('click', () => setZoom(1));
    el.btnZoomFit.addEventListener('click', () => fitCircuitToView(true));

    el.btnCancelWire.addEventListener('click', () => {
      pendingWire = null;
      renderAll();
    });

    // Interactive 3D Orbit Camera (drag empty viewport/board in 3D mode)
    el.stageViewport.addEventListener('pointerdown', (event) => {
      if (!is3dMode || event.button !== 0) return;
      if (event.target.closest('.gate-node') || event.target.closest('.canvas-hud')) return;
      orbitSession = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originRx: camRx,
        originRz: camRz
      };
      el.stageViewport.setPointerCapture(event.pointerId);
      el.stageViewport.classList.add('is-orbiting');
    });

    el.stageViewport.addEventListener('pointermove', (event) => {
      if (!orbitSession || orbitSession.pointerId !== event.pointerId) return;
      const dx = event.clientX - orbitSession.startX;
      const dy = event.clientY - orbitSession.startY;
      camRz = Math.max(-55, Math.min(55, orbitSession.originRz + dx * 0.25));
      camRx = Math.max(12, Math.min(68, orbitSession.originRx - dy * 0.22));
      applyCameraVars();
    });

    const endOrbit = (event) => {
      if (!orbitSession || orbitSession.pointerId !== event.pointerId) return;
      if (el.stageViewport.hasPointerCapture(event.pointerId)) {
        el.stageViewport.releasePointerCapture(event.pointerId);
      }
      el.stageViewport.classList.remove('is-orbiting');
      orbitSession = null;
    };
    el.stageViewport.addEventListener('pointerup', endOrbit);
    el.stageViewport.addEventListener('pointercancel', endOrbit);

    el.board.addEventListener('pointermove', (event) => {
      if (!pendingWire || is3dMode) return;
      const fromGate = state.gates.get(pendingWire.fromGateId);
      if (!fromGate) {
        pendingWire = null;
        renderAll();
        return;
      }
      const start = getPinPosition(fromGate, pendingWire.fromPinId);
      const pt = clientToBoard(event.clientX, event.clientY);
      el.wirePreview.setAttribute('d', computeWirePath(start.x, start.y, pt.x, pt.y));
      el.wirePreview.hidden = false;
    });

    el.board.addEventListener('pointerdown', (event) => {
      if (is3dMode) return;
      if (event.target === el.board || event.target.id === 'wire-layer') {
        selectedGateId = null;
        selectedWireId = null;
        pendingWire = null;
        renderAll();
      }
    });

    el.board.addEventListener('contextmenu', (event) => {
      if (pendingWire) {
        event.preventDefault();
        pendingWire = null;
        renderAll();
      }
    });

    el.stageViewport.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      el.stageViewport.classList.add('drag-over');
    });
    el.stageViewport.addEventListener('dragleave', () => {
      el.stageViewport.classList.remove('drag-over');
    });
    el.stageViewport.addEventListener('drop', (event) => {
      event.preventDefault();
      el.stageViewport.classList.remove('drag-over');
      const type = event.dataTransfer.getData('text/plain');
      if (!COMPONENT_SPECS[type]) return;
      if (is3dMode) set3dMode(false, true);
      const pt = clientToBoard(event.clientX, event.clientY);
      placeComponentAt(type, pt.x, pt.y);
    });

    document.addEventListener('keydown', (event) => {
      const target = event.target;
      const isEditing = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );

      if (event.key === 'Escape') {
        if (!el.confirmModal.hidden) {
          el.confirmModal.hidden = true;
          return;
        }
        if (pendingWire || selectedGateId || selectedWireId) {
          pendingWire = null;
          selectedGateId = null;
          selectedWireId = null;
          renderAll();
        } else if (is3dMode) {
          set3dMode(false);
        }
        return;
      }

      if (isEditing) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        handleRedo();
        return;
      }

      if (event.key === ' ') {
        event.preventDefault();
        setRunning(!isRunning);
        return;
      }

      if (event.key.toLowerCase() === 's' || event.key === '.') {
        event.preventDefault();
        setRunning(false);
        performSingleStep();
        return;
      }

      if (event.key.toLowerCase() === 'v') {
        event.preventDefault();
        set3dMode(!is3dMode);
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedGateId) {
          event.preventDefault();
          handleDeleteGate(selectedGateId);
        } else if (selectedWireId) {
          event.preventDefault();
          handleDeleteWire(selectedWireId);
        }
        return;
      }

      const num = Number(event.key);
      if (num >= 1 && num <= COMPONENT_ORDER.length && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (is3dMode) set3dMode(false, true);
        placeComponentNearViewportCenter(COMPONENT_ORDER[num - 1]);
      }
    });

    window.addEventListener('resize', () => {
      if (!el.timingDrawer.classList.contains('is-collapsed')) {
        timing.render();
      }
    });
  }

  /* ==================== Bootstrap ==================== */

  function init() {
    buildPalette();
    bindEvents();
    setZoom(1);

    const saved = loadFromLocalStorage();
    if (saved && saved.gates.size > 0) {
      applyState(saved, { clearHistory: true, fit: true });
      el.statusStorage.textContent = 'Restored from localStorage';
    } else {
      const preset = loadPreset('sr-latch');
      applyState(preset.state, { clearHistory: true, fit: true });
      el.statusStorage.textContent = 'Loaded default SR-Latch';
    }

    GC.debug = {
      getState: () => state,
      getSelectedGateId: () => selectedGateId,
      step: () => {
        setRunning(false);
        performSingleStep();
      },
      loadPreset: (key) => handleLoadPreset(key),
      toggle3D: (on) => set3dMode(typeof on === 'boolean' ? on : !is3dMode),
      serialize: () => GC.storage.serializeCircuit(state),
      importObject: (obj) => {
        const res = deserializeCircuit(obj);
        if (res.ok) {
          setRunning(false);
          applyState(res.state, { fit: !is3dMode });
        }
        return res;
      },
      placeGate: (type, x, y) => {
        const g = addGate(state, type, x, y);
        renderAll();
        return g;
      },
      deleteGate: (id) => handleDeleteGate(id),
      isRunning: () => isRunning,
      is3D: () => is3dMode
    };
  }

  init();
})(window.GateCraft);
