'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const { addGate, addWire, syncIdCountersFromState, createEmptyState } = GC.engine;

  function buildSrLatch() {
    const s = createEmptyState();

    // Standard NOR SR-Latch: Q = NOR(R, Q'), Q' = NOR(Q, S)
    addGate(s, 'TOGGLE', 160, 140, { id: 'g_1', label: 'R (Reset)', toggleState: 0, value: 0, watch: true });
    addGate(s, 'TOGGLE', 160, 340, { id: 'g_2', label: 'S (Set)', toggleState: 0, value: 0, watch: true });
    addGate(s, 'NOR', 380, 160, { id: 'g_3', label: 'NOR_Q', value: 0, watch: false });
    addGate(s, 'NOR', 380, 320, { id: 'g_4', label: 'NOR_Qn', value: 1, watch: false });
    addGate(s, 'LED', 640, 160, { id: 'g_5', label: 'Q', value: 0, watch: true });
    addGate(s, 'LED', 640, 320, { id: 'g_6', label: "Q'", value: 1, watch: true });

    // Input wires
    addWire(s, 'g_1:out:0', 'g_3:in:0', { id: 'w_1', value: 0 });
    addWire(s, 'g_2:out:0', 'g_4:in:1', { id: 'w_2', value: 0 });

    // Cross-coupled feedback loop (safe because of double-buffered stepSimulation)
    addWire(s, 'g_3:out:0', 'g_4:in:0', { id: 'w_3', value: 0 });
    addWire(s, 'g_4:out:0', 'g_3:in:1', { id: 'w_4', value: 1 });

    // Output LEDs
    addWire(s, 'g_3:out:0', 'g_5:in:0', { id: 'w_5', value: 0 });
    addWire(s, 'g_4:out:0', 'g_6:in:0', { id: 'w_6', value: 1 });

    syncIdCountersFromState(s);
    return { name: 'SR-Latch (2-Gate NOR)', state: s };
  }

  function buildHalfAdder() {
    const s = createEmptyState();

    addGate(s, 'TOGGLE', 140, 160, { id: 'g_1', label: 'A', toggleState: 0, value: 0, watch: true });
    addGate(s, 'TOGGLE', 140, 300, { id: 'g_2', label: 'B', toggleState: 0, value: 0, watch: true });
    addGate(s, 'XOR', 380, 140, { id: 'g_3', label: 'XOR-1', value: 0, watch: false });
    addGate(s, 'AND', 380, 300, { id: 'g_4', label: 'AND-1', value: 0, watch: false });
    addGate(s, 'LED', 620, 140, { id: 'g_5', label: 'SUM', value: 0, watch: true });
    addGate(s, 'LED', 620, 300, { id: 'g_6', label: 'CARRY', value: 0, watch: true });

    addWire(s, 'g_1:out:0', 'g_3:in:0', { id: 'w_1', value: 0 });
    addWire(s, 'g_2:out:0', 'g_3:in:1', { id: 'w_2', value: 0 });
    addWire(s, 'g_1:out:0', 'g_4:in:0', { id: 'w_3', value: 0 });
    addWire(s, 'g_2:out:0', 'g_4:in:1', { id: 'w_4', value: 0 });
    addWire(s, 'g_3:out:0', 'g_5:in:0', { id: 'w_5', value: 0 });
    addWire(s, 'g_4:out:0', 'g_6:in:0', { id: 'w_6', value: 0 });

    syncIdCountersFromState(s);
    return { name: 'Half Adder', state: s };
  }

  function buildFullAdder() {
    const s = createEmptyState();

    addGate(s, 'TOGGLE', 100, 120, { id: 'g_1', label: 'A', toggleState: 1, value: 1, watch: true });
    addGate(s, 'TOGGLE', 100, 240, { id: 'g_2', label: 'B', toggleState: 1, value: 1, watch: true });
    addGate(s, 'TOGGLE', 100, 360, { id: 'g_3', label: 'Cin', toggleState: 0, value: 0, watch: true });

    addGate(s, 'XOR', 300, 140, { id: 'g_4', label: 'XOR-1', value: 0 });
    addGate(s, 'AND', 300, 320, { id: 'g_5', label: 'AND-1', value: 1 });
    addGate(s, 'XOR', 520, 140, { id: 'g_6', label: 'XOR-2', value: 0 });
    addGate(s, 'AND', 520, 260, { id: 'g_7', label: 'AND-2', value: 0 });
    addGate(s, 'OR', 720, 300, { id: 'g_8', label: 'OR-1', value: 1 });

    addGate(s, 'LED', 920, 140, { id: 'g_9', label: 'SUM', value: 0, watch: true });
    addGate(s, 'LED', 920, 300, { id: 'g_10', label: 'Cout', value: 1, watch: true });

    addWire(s, 'g_1:out:0', 'g_4:in:0', { id: 'w_1', value: 1 });
    addWire(s, 'g_2:out:0', 'g_4:in:1', { id: 'w_2', value: 1 });
    addWire(s, 'g_1:out:0', 'g_5:in:0', { id: 'w_3', value: 1 });
    addWire(s, 'g_2:out:0', 'g_5:in:1', { id: 'w_4', value: 1 });
    addWire(s, 'g_4:out:0', 'g_6:in:0', { id: 'w_5', value: 0 });
    addWire(s, 'g_3:out:0', 'g_6:in:1', { id: 'w_6', value: 0 });
    addWire(s, 'g_4:out:0', 'g_7:in:0', { id: 'w_7', value: 0 });
    addWire(s, 'g_3:out:0', 'g_7:in:1', { id: 'w_8', value: 0 });
    addWire(s, 'g_7:out:0', 'g_8:in:0', { id: 'w_9', value: 0 });
    addWire(s, 'g_5:out:0', 'g_8:in:1', { id: 'w_10', value: 1 });
    addWire(s, 'g_6:out:0', 'g_9:in:0', { id: 'w_11', value: 0 });
    addWire(s, 'g_8:out:0', 'g_10:in:0', { id: 'w_12', value: 1 });

    syncIdCountersFromState(s);
    return { name: 'Full Adder', state: s };
  }

  function buildClockOscillator() {
    const s = createEmptyState();

    // Top row: Programmable Clock -> Inverter -> Complementary LEDs
    addGate(s, 'CLOCK', 140, 120, { id: 'g_1', label: 'CLK', clockPeriod: 3, clockCounter: 0, value: 0, watch: true });
    addGate(s, 'NOT', 360, 120, { id: 'g_2', label: 'NOT-CLK', value: 1, watch: false });
    addGate(s, 'LED', 580, 120, { id: 'g_3', label: 'CLK_INV', value: 1, watch: true });
    addGate(s, 'LED', 580, 200, { id: 'g_4', label: 'CLK_OUT', value: 0, watch: true });

    addWire(s, 'g_1:out:0', 'g_2:in:0', { id: 'w_1', value: 0 });
    addWire(s, 'g_2:out:0', 'g_3:in:0', { id: 'w_2', value: 1 });
    addWire(s, 'g_1:out:0', 'g_4:in:0', { id: 'w_3', value: 0 });

    // Bottom row: Autonomous 3-NOT Ring Oscillator (odd feedback loop)
    addGate(s, 'NOT', 140, 320, { id: 'g_5', label: 'RING-1', value: 0, watch: false });
    addGate(s, 'NOT', 320, 320, { id: 'g_6', label: 'RING-2', value: 1, watch: false });
    addGate(s, 'NOT', 500, 320, { id: 'g_7', label: 'RING-3', value: 0, watch: false });
    addGate(s, 'LED', 700, 320, { id: 'g_8', label: 'RING_LED', value: 0, watch: true });

    addWire(s, 'g_5:out:0', 'g_6:in:0', { id: 'w_4', value: 0 });
    addWire(s, 'g_6:out:0', 'g_7:in:0', { id: 'w_5', value: 1 });
    addWire(s, 'g_7:out:0', 'g_5:in:0', { id: 'w_6', value: 0 });
    addWire(s, 'g_7:out:0', 'g_8:in:0', { id: 'w_7', value: 0 });

    syncIdCountersFromState(s);
    return { name: 'Clock Oscillator', state: s };
  }

  const PRESETS = {
    'sr-latch': buildSrLatch,
    'half-adder': buildHalfAdder,
    'full-adder': buildFullAdder,
    'clock-oscillator': buildClockOscillator
  };

  function loadPreset(presetKey) {
    const builder = PRESETS[presetKey];
    return builder ? builder() : null;
  }

  GC.presets = {
    PRESETS,
    loadPreset
  };
})(window.GateCraft);
