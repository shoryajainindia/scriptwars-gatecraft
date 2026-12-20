'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const { SCHEMA_VERSION, STORAGE_KEY, COMPONENT_SPECS } = GC.constants;
  const {
    createEmptyState,
    clampGatePosition,
    syncIdCountersFromState,
    parsePinId
  } = GC.engine;

  /**
   * Serializes the live simulation graph into a versioned JSON-ready object.
   */
  function serializeCircuit(state) {
    return {
      app: 'GateCraft',
      schemaVersion: SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      tick: state.tick,
      nextGateSeq: state.nextGateSeq,
      nextWireSeq: state.nextWireSeq,
      gates: Array.from(state.gates.values(), (g) => ({
        id: g.id,
        type: g.type,
        label: g.label,
        x: g.x,
        y: g.y,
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

  /**
   * Validates and hydrates a circuit JSON payload into a brand-new state object.
   * Never mutates the active board on error.
   */
  function deserializeCircuit(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Invalid JSON structure: expected a circuit object.' };
    }
    if (!Array.isArray(raw.gates) || !Array.isArray(raw.wires)) {
      return { ok: false, error: 'Invalid circuit JSON: missing "gates" or "wires" arrays.' };
    }

    const nextState = createEmptyState();
    const seenGateIds = new Set();
    const seenWireIds = new Set();

    for (let i = 0; i < raw.gates.length; i++) {
      const item = raw.gates[i];
      if (!item || typeof item !== 'object') {
        return { ok: false, error: `Invalid gate entry at index ${i}.` };
      }
      if (typeof item.id !== 'string' || !item.id.trim()) {
        return { ok: false, error: `Gate at index ${i} is missing a valid string "id".` };
      }
      if (seenGateIds.has(item.id)) {
        return { ok: false, error: `Duplicate gate ID "${item.id}" in JSON.` };
      }
      const spec = COMPONENT_SPECS[item.type];
      if (!spec) {
        return { ok: false, error: `Unsupported gate type "${item.type}" on gate "${item.id}".` };
      }
      if (typeof item.x !== 'number' || !Number.isFinite(item.x) || typeof item.y !== 'number' || !Number.isFinite(item.y)) {
        return { ok: false, error: `Gate "${item.id}" has invalid coordinates.` };
      }

      const pos = clampGatePosition(item.type, item.x, item.y);
      const inputPinIds = Array.from({ length: spec.inputCount }, (_, idx) => `${item.id}:in:${idx}`);
      const outputPinIds = Array.from({ length: spec.outputCount }, (_, idx) => `${item.id}:out:${idx}`);

      const gate = {
        id: item.id,
        type: item.type,
        label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 24) : spec.shortLabel,
        x: pos.x,
        y: pos.y,
        inputPinIds,
        outputPinIds,
        value: item.value ? 1 : 0,
        toggleState: item.toggleState ? 1 : 0,
        clockPeriod: Math.max(1, Math.min(32, Math.floor(Number(item.clockPeriod) || 4))),
        clockCounter: Math.max(0, Math.floor(Number(item.clockCounter) || 0)),
        watch: typeof item.watch === 'boolean' ? item.watch : spec.defaultWatch
      };

      seenGateIds.add(gate.id);
      nextState.gates.set(gate.id, gate);
    }

    for (let i = 0; i < raw.wires.length; i++) {
      const item = raw.wires[i];
      if (!item || typeof item !== 'object') {
        return { ok: false, error: `Invalid wire entry at index ${i}.` };
      }
      if (typeof item.id !== 'string' || !item.id.trim()) {
        return { ok: false, error: `Wire at index ${i} is missing a valid string "id".` };
      }
      if (seenWireIds.has(item.id)) {
        return { ok: false, error: `Duplicate wire ID "${item.id}" in JSON.` };
      }
      const fromParsed = parsePinId(item.fromPinId);
      const toParsed = parsePinId(item.toPinId);
      if (!fromParsed || !toParsed || fromParsed.direction !== 'out' || toParsed.direction !== 'in') {
        return { ok: false, error: `Wire "${item.id}" has invalid pin references.` };
      }

      const fromGate = nextState.gates.get(fromParsed.gateId);
      const toGate = nextState.gates.get(toParsed.gateId);
      if (!fromGate || !toGate) {
        return { ok: false, error: `Wire "${item.id}" references a missing gate.` };
      }
      if (!fromGate.outputPinIds.includes(item.fromPinId) || !toGate.inputPinIds.includes(item.toPinId)) {
        return { ok: false, error: `Wire "${item.id}" references a nonexistent pin.` };
      }
      if (nextState.inputPinToWireId.has(item.toPinId)) {
        // Ignore conflicting duplicate drivers gracefully while warning? Better: reject invalid schema.
        return { ok: false, error: `Multiple wires target input pin "${item.toPinId}".` };
      }

      const wire = {
        id: item.id,
        fromGateId: fromGate.id,
        fromPinId: item.fromPinId,
        toGateId: toGate.id,
        toPinId: item.toPinId,
        value: item.value ? 1 : 0
      };

      seenWireIds.add(wire.id);
      nextState.wires.set(wire.id, wire);
      nextState.inputPinToWireId.set(wire.toPinId, wire.id);
    }

    nextState.tick = typeof raw.tick === 'number' && Number.isFinite(raw.tick) && raw.tick >= 0
      ? Math.floor(raw.tick)
      : 0;

    // Crucial: recompute monotonic ID counters from every imported ID to prevent collisions.
    syncIdCountersFromState(nextState);
    if (typeof raw.nextGateSeq === 'number' && Number.isFinite(raw.nextGateSeq)) {
      nextState.nextGateSeq = Math.max(nextState.nextGateSeq, Math.floor(raw.nextGateSeq));
    }
    if (typeof raw.nextWireSeq === 'number' && Number.isFinite(raw.nextWireSeq)) {
      nextState.nextWireSeq = Math.max(nextState.nextWireSeq, Math.floor(raw.nextWireSeq));
    }

    return { ok: true, state: nextState };
  }

  function saveToLocalStorage(state) {
    try {
      const payload = serializeCircuit(state);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function loadFromLocalStorage() {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      if (!text) return null;
      const parsed = JSON.parse(text);
      const res = deserializeCircuit(parsed);
      return res.ok ? res.state : null;
    } catch {
      return null;
    }
  }

  function downloadCircuitJson(state, filename) {
    const payload = serializeCircuit(state);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename || `gatecraft-circuit-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return payload;
  }

  GC.storage = {
    serializeCircuit,
    deserializeCircuit,
    saveToLocalStorage,
    loadFromLocalStorage,
    downloadCircuitJson
  };
})(window.GateCraft);
