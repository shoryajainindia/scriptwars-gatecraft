'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const { BOARD_WIDTH, BOARD_HEIGHT, GRID_SIZE, COMPONENT_SPECS } = GC.constants;

  function snapToGrid(value) {
    return Math.round(value / GRID_SIZE) * GRID_SIZE;
  }

  function clampGatePosition(type, x, y) {
    const spec = COMPONENT_SPECS[type];
    const maxX = BOARD_WIDTH - spec.width - GRID_SIZE;
    const maxY = BOARD_HEIGHT - spec.height - GRID_SIZE;
    return {
      x: Math.max(GRID_SIZE, Math.min(maxX, snapToGrid(x))),
      y: Math.max(GRID_SIZE, Math.min(maxY, snapToGrid(y)))
    };
  }

  function makePinIds(gateId, spec) {
    const inputPinIds = [];
    const outputPinIds = [];
    for (let i = 0; i < spec.inputCount; i++) {
      inputPinIds.push(`${gateId}:in:${i}`);
    }
    for (let i = 0; i < spec.outputCount; i++) {
      outputPinIds.push(`${gateId}:out:${i}`);
    }
    return { inputPinIds, outputPinIds };
  }

  function createEmptyState() {
    return {
      gates: new Map(),           // gateId -> Gate
      wires: new Map(),           // wireId -> Wire
      inputPinToWireId: new Map(),// toPinId -> wireId (enforces single driver per input pin)
      tick: 0,
      nextGateSeq: 1,
      nextWireSeq: 1,
      labelCounters: {}           // component type -> number for readable labels
    };
  }

  /**
   * Synchronize monotonic ID counters against all currently loaded gates/wires
   * so newly created entities can never collide with imported JSON IDs.
   */
  function syncIdCountersFromState(state) {
    let maxGate = 0;
    let maxWire = 0;
    const labelMax = {};

    for (const gate of state.gates.values()) {
      const match = /^g_(\d+)$/.exec(gate.id);
      if (match) {
        maxGate = Math.max(maxGate, Number(match[1]));
      }
      const labelMatch = new RegExp(`^${gate.type}-(\\d+)$`).exec(gate.label || '');
      if (labelMatch) {
        labelMax[gate.type] = Math.max(labelMax[gate.type] || 0, Number(labelMatch[1]));
      }
    }

    for (const wire of state.wires.values()) {
      const match = /^w_(\d+)$/.exec(wire.id);
      if (match) {
        maxWire = Math.max(maxWire, Number(match[1]));
      }
    }

    state.nextGateSeq = maxGate + 1;
    state.nextWireSeq = maxWire + 1;
    state.labelCounters = labelMax;
  }

  function allocateGateId(state) {
    let candidate = `g_${state.nextGateSeq}`;
    while (state.gates.has(candidate)) {
      state.nextGateSeq += 1;
      candidate = `g_${state.nextGateSeq}`;
    }
    state.nextGateSeq += 1;
    return candidate;
  }

  function allocateWireId(state) {
    let candidate = `w_${state.nextWireSeq}`;
    while (state.wires.has(candidate)) {
      state.nextWireSeq += 1;
      candidate = `w_${state.nextWireSeq}`;
    }
    state.nextWireSeq += 1;
    return candidate;
  }

  function allocateLabel(state, type) {
    const spec = COMPONENT_SPECS[type];
    const next = (state.labelCounters[type] || 0) + 1;
    state.labelCounters[type] = next;
    return `${spec.shortLabel}-${next}`;
  }

  /**
   * Pure boolean evaluation for a single gate given its input bit array.
   */
  function evaluateGate(type, inputs, gate) {
    switch (type) {
      case 'TOGGLE':
        return gate && gate.toggleState ? 1 : 0;
      case 'CLOCK':
        return gate && gate.nextClockValue ? 1 : 0;
      case 'LED':
        return inputs[0] ? 1 : 0;
      case 'AND':
        return inputs[0] && inputs[1] ? 1 : 0;
      case 'OR':
        return inputs[0] || inputs[1] ? 1 : 0;
      case 'NOT':
        return inputs[0] ? 0 : 1;
      case 'XOR':
        return (inputs[0] ? 1 : 0) ^ (inputs[1] ? 1 : 0);
      case 'NOR':
        return inputs[0] || inputs[1] ? 0 : 1;
      case 'NAND':
        return inputs[0] && inputs[1] ? 0 : 1;
      default:
        return 0;
    }
  }

  /**
   * Copies a gate's newly committed output value onto every outgoing wire
   * driven by that gate.
   */
  function propagateFromGate(gateId, outputVal, wires) {
    for (const wire of wires.values()) {
      if (wire.fromGateId === gateId) {
        wire.value = outputVal ? 1 : 0;
      }
    }
  }

  /**
   * Double-buffered discrete tick evaluation loop.
   *
   * Phase 1 (Read & Compute):
   *   Every gate reads inputs strictly from the PREVIOUS tick's wire values
   *   via `inputPinToWireId`. No gate or wire is mutated during this phase.
   *   Results are written into the temporary `nextStates` buffer Map.
   *
   * Phase 2 (Commit & Propagate):
   *   Once every gate's next value is computed, commit `nextStates` to each
   *   gate's `value` and propagate onto outgoing wires atomically.
   *
   * This prevents infinite recursion on feedback circuits (SR-Latch, ring
   * oscillators, self-inverted NOT gate) and eliminates update-order bugs.
   */
  function stepSimulation(gates, wires, inputPinToWireId) {
    const nextStates = new Map();       // gateId -> 0 | 1
    const nextClockMeta = new Map();    // gateId -> { counter, value }

    // Phase 1: compute next output for every gate from frozen wire states
    for (const gate of gates.values()) {
      if (gate.type === 'CLOCK') {
        const period = Math.max(1, Math.floor(gate.clockPeriod || 4));
        let counter = (gate.clockCounter || 0) + 1;
        let nextVal = gate.value ? 1 : 0;
        if (counter >= period) {
          counter = 0;
          nextVal = nextVal ? 0 : 1;
        }
        nextClockMeta.set(gate.id, { counter, value: nextVal });
        nextStates.set(gate.id, nextVal);
        continue;
      }

      if (gate.type === 'TOGGLE') {
        nextStates.set(gate.id, gate.toggleState ? 1 : 0);
        continue;
      }

      const inputs = gate.inputPinIds.map((pinId) => {
        const wireId = inputPinToWireId.get(pinId);
        return wireId ? (wires.get(wireId)?.value ?? 0) : 0;
      });

      nextStates.set(gate.id, evaluateGate(gate.type, inputs, gate));
    }

    // Phase 2: atomically commit buffered outputs and push onto outgoing wires
    for (const [gateId, outputVal] of nextStates) {
      const gate = gates.get(gateId);
      if (!gate) continue;
      gate.value = outputVal;

      const clk = nextClockMeta.get(gateId);
      if (clk) {
        gate.clockCounter = clk.counter;
      }

      if (gate.outputPinIds.length > 0) {
        propagateFromGate(gateId, outputVal, wires);
      }
    }

    return nextStates;
  }

  function advanceTick(state) {
    stepSimulation(state.gates, state.wires, state.inputPinToWireId);
    state.tick += 1;
    return state.tick;
  }

  function addGate(state, type, x, y, options) {
    const spec = COMPONENT_SPECS[type];
    if (!spec) {
      throw new Error(`Unsupported component type: ${type}`);
    }
    const opts = options || {};
    const id = opts.id || allocateGateId(state);
    const pos = clampGatePosition(type, x, y);
    const { inputPinIds, outputPinIds } = makePinIds(id, spec);

    const gate = {
      id,
      type,
      label: typeof opts.label === 'string' && opts.label.trim() ? opts.label.trim() : allocateLabel(state, type),
      x: pos.x,
      y: pos.y,
      inputPinIds,
      outputPinIds,
      value: opts.value ? 1 : 0,
      toggleState: opts.toggleState ? 1 : 0,
      clockPeriod: Math.max(1, Math.min(32, Math.floor(opts.clockPeriod || 4))),
      clockCounter: Math.max(0, Math.floor(opts.clockCounter || 0)),
      watch: typeof opts.watch === 'boolean' ? opts.watch : spec.defaultWatch
    };

    state.gates.set(id, gate);
    return gate;
  }

  function addWire(state, fromPinId, toPinId, options) {
    const opts = options || {};
    const fromParsed = parsePinId(fromPinId);
    const toParsed = parsePinId(toPinId);
    if (!fromParsed || !toParsed) return { ok: false, reason: 'Invalid pin reference.' };
    if (fromParsed.direction !== 'out' || toParsed.direction !== 'in') {
      return { ok: false, reason: 'Connect an output pin (right) to an input pin (left).' };
    }

    const fromGate = state.gates.get(fromParsed.gateId);
    const toGate = state.gates.get(toParsed.gateId);
    if (!fromGate || !toGate) return { ok: false, reason: 'Connected gate does not exist.' };
    if (!fromGate.outputPinIds.includes(fromPinId) || !toGate.inputPinIds.includes(toPinId)) {
      return { ok: false, reason: 'Pin index out of bounds.' };
    }

    // Check if identical wire already exists
    const existingWireId = state.inputPinToWireId.get(toPinId);
    if (existingWireId) {
      const existing = state.wires.get(existingWireId);
      if (existing && existing.fromPinId === fromPinId) {
        return { ok: false, reason: 'Wire already exists.' };
      }
      // Replace previous driver on this input pin cleanly
      deleteWire(state, existingWireId);
    }

    const id = opts.id || allocateWireId(state);
    const wire = {
      id,
      fromGateId: fromGate.id,
      fromPinId,
      toGateId: toGate.id,
      toPinId,
      value: typeof opts.value === 'number' ? (opts.value ? 1 : 0) : (fromGate.value ? 1 : 0)
    };

    state.wires.set(id, wire);
    state.inputPinToWireId.set(toPinId, id);
    return { ok: true, wire, replaced: Boolean(existingWireId) };
  }

  function deleteWire(state, wireId) {
    const wire = state.wires.get(wireId);
    if (!wire) return null;
    if (state.inputPinToWireId.get(wire.toPinId) === wireId) {
      state.inputPinToWireId.delete(wire.toPinId);
    }
    state.wires.delete(wireId);
    return wire;
  }

  /**
   * Deletes a gate and cleanly removes every attached wire (incoming and outgoing)
   * from both `wires` and `inputPinToWireId` so zero dangling references remain.
   */
  function deleteGate(state, gateId) {
    const gate = state.gates.get(gateId);
    if (!gate) return { gate: null, removedWireIds: [] };

    const removedWireIds = [];
    for (const [wireId, wire] of state.wires) {
      if (wire.fromGateId === gateId || wire.toGateId === gateId) {
        removedWireIds.push(wireId);
      }
    }

    for (const wireId of removedWireIds) {
      deleteWire(state, wireId);
    }

    // Belt-and-suspenders: scrub any stray input-pin map entries belonging to this gate
    for (const pinId of gate.inputPinIds) {
      state.inputPinToWireId.delete(pinId);
    }

    state.gates.delete(gateId);
    return { gate, removedWireIds };
  }

  function parsePinId(pinId) {
    if (typeof pinId !== 'string') return null;
    const match = /^(.+):(in|out):(\d+)$/.exec(pinId);
    if (!match) return null;
    return {
      gateId: match[1],
      direction: match[2],
      index: Number(match[3])
    };
  }

  function getPinPosition(gate, pinId) {
    const spec = COMPONENT_SPECS[gate.type];
    const parsed = parsePinId(pinId);
    if (!spec || !parsed) return { x: gate.x, y: gate.y };
    const list = parsed.direction === 'in' ? spec.inputOffsets : spec.outputOffsets;
    const offset = list[parsed.index] || { x: 0, y: 0 };
    return {
      x: gate.x + offset.x,
      y: gate.y + offset.y
    };
  }

  function snapshotState(state) {
    return {
      tick: state.tick,
      nextGateSeq: state.nextGateSeq,
      nextWireSeq: state.nextWireSeq,
      labelCounters: Object.assign({}, state.labelCounters),
      gates: Array.from(state.gates.values(), (g) => ({
        id: g.id,
        type: g.type,
        label: g.label,
        x: g.x,
        y: g.y,
        inputPinIds: g.inputPinIds.slice(),
        outputPinIds: g.outputPinIds.slice(),
        value: g.value ? 1 : 0,
        toggleState: g.toggleState ? 1 : 0,
        clockPeriod: g.clockPeriod,
        clockCounter: g.clockCounter,
        watch: Boolean(g.watch)
      })),
      wires: Array.from(state.wires.values(), (w) => ({
        id: w.id,
        fromGateId: w.fromGateId,
        fromPinId: w.fromPinId,
        toGateId: w.toGateId,
        toPinId: w.toPinId,
        value: w.value ? 1 : 0
      }))
    };
  }

  function restoreSnapshot(state, snap) {
    state.gates.clear();
    state.wires.clear();
    state.inputPinToWireId.clear();

    for (const g of snap.gates) {
      state.gates.set(g.id, {
        id: g.id,
        type: g.type,
        label: g.label,
        x: g.x,
        y: g.y,
        inputPinIds: g.inputPinIds.slice(),
        outputPinIds: g.outputPinIds.slice(),
        value: g.value ? 1 : 0,
        toggleState: g.toggleState ? 1 : 0,
        clockPeriod: g.clockPeriod,
        clockCounter: g.clockCounter,
        watch: Boolean(g.watch)
      });
    }

    for (const w of snap.wires) {
      state.wires.set(w.id, {
        id: w.id,
        fromGateId: w.fromGateId,
        fromPinId: w.fromPinId,
        toGateId: w.toGateId,
        toPinId: w.toPinId,
        value: w.value ? 1 : 0
      });
      state.inputPinToWireId.set(w.toPinId, w.id);
    }

    state.tick = snap.tick || 0;
    syncIdCountersFromState(state);
    if (snap.nextGateSeq > state.nextGateSeq) state.nextGateSeq = snap.nextGateSeq;
    if (snap.nextWireSeq > state.nextWireSeq) state.nextWireSeq = snap.nextWireSeq;
  }

  GC.engine = {
    snapToGrid,
    clampGatePosition,
    createEmptyState,
    syncIdCountersFromState,
    allocateGateId,
    allocateWireId,
    evaluateGate,
    propagateFromGate,
    stepSimulation,
    advanceTick,
    addGate,
    addWire,
    deleteWire,
    deleteGate,
    parsePinId,
    getPinPosition,
    snapshotState,
    restoreSnapshot
  };
})(window.GateCraft);
