'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const BOARD_WIDTH = 1600;
  const BOARD_HEIGHT = 960;
  const GRID_SIZE = 20;
  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = 'gatecraft.v1.circuit';
  const MAX_TIMING_SAMPLES = 64;

  /**
   * Pin coordinates are relative to the gate node's top-left corner.
   * All dimensions are multiples of GRID_SIZE (20px) so wires align
   * symmetrically on grid lines when nodes are snapped.
   */
  const COMPONENT_SPECS = {
    TOGGLE: {
      type: 'TOGGLE',
      category: 'Inputs',
      name: 'Toggle Input',
      shortLabel: 'IN',
      desc: 'Click switch for 0 / 1',
      shortcut: '1',
      width: 100,
      height: 60,
      inputCount: 0,
      outputCount: 1,
      inputOffsets: [],
      outputOffsets: [{ x: 100, y: 40, label: 'OUT' }],
      defaultWatch: true,
      svg: '<rect x="5" y="10" width="26" height="12" rx="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="16" r="3" fill="currentColor"/>'
    },
    CLOCK: {
      type: 'CLOCK',
      category: 'Inputs',
      name: 'Clock Pulse',
      shortLabel: 'CLK',
      desc: 'Auto-oscillating source',
      shortcut: '2',
      width: 100,
      height: 60,
      inputCount: 0,
      outputCount: 1,
      inputOffsets: [],
      outputOffsets: [{ x: 100, y: 40, label: 'CLK' }],
      defaultWatch: true,
      svg: '<path d="M3 22h5V10h7v12h7V10h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    LED: {
      type: 'LED',
      category: 'Outputs',
      name: 'LED Output',
      shortLabel: 'LED',
      desc: 'Visual signal indicator',
      shortcut: '3',
      width: 100,
      height: 60,
      inputCount: 1,
      outputCount: 0,
      inputOffsets: [{ x: 0, y: 40, label: 'IN' }],
      outputOffsets: [],
      defaultWatch: true,
      svg: '<circle cx="18" cy="16" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="16" r="3" fill="currentColor"/>'
    },
    AND: {
      type: 'AND',
      category: 'Logic Gates',
      name: 'AND',
      shortLabel: 'AND',
      desc: '1 when all inputs are 1',
      shortcut: '4',
      width: 120,
      height: 80,
      inputCount: 2,
      outputCount: 1,
      inputOffsets: [
        { x: 0, y: 20, label: 'A' },
        { x: 0, y: 60, label: 'B' }
      ],
      outputOffsets: [{ x: 120, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M4 10h6M4 22h6M10 6h10a10 10 0 0 1 0 20H10V6zM30 16h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    OR: {
      type: 'OR',
      category: 'Logic Gates',
      name: 'OR',
      shortLabel: 'OR',
      desc: '1 when any input is 1',
      shortcut: '5',
      width: 120,
      height: 80,
      inputCount: 2,
      outputCount: 1,
      inputOffsets: [
        { x: 0, y: 20, label: 'A' },
        { x: 0, y: 60, label: 'B' }
      ],
      outputOffsets: [{ x: 120, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M4 10h7M4 22h7M9 6c4 6 4 14 0 20h7c6 0 11-4 14-10-3-6-8-10-14-10H9zM30 16h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    NOT: {
      type: 'NOT',
      category: 'Logic Gates',
      name: 'NOT',
      shortLabel: 'NOT',
      desc: 'Inverts input signal',
      shortcut: '6',
      width: 100,
      height: 60,
      inputCount: 1,
      outputCount: 1,
      inputOffsets: [{ x: 0, y: 40, label: 'A' }],
      outputOffsets: [{ x: 100, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M3 16h6M9 7l15 9-15 9V7zM30 16h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="27" cy="16" r="2.7" fill="none" stroke="currentColor" stroke-width="2"/>'
    },
    XOR: {
      type: 'XOR',
      category: 'Logic Gates',
      name: 'XOR',
      shortLabel: 'XOR',
      desc: '1 when inputs differ',
      shortcut: '7',
      width: 120,
      height: 80,
      inputCount: 2,
      outputCount: 1,
      inputOffsets: [
        { x: 0, y: 20, label: 'A' },
        { x: 0, y: 60, label: 'B' }
      ],
      outputOffsets: [{ x: 120, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M2 10h7M2 22h7M7 6c4 6 4 14 0 20M11 6c4 6 4 14 0 20h6c6 0 10-4 13-10-3-6-7-10-13-10h-6zM30 16h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
    },
    NOR: {
      type: 'NOR',
      category: 'Logic Gates',
      name: 'NOR',
      shortLabel: 'NOR',
      desc: 'Inverted OR (SR-Latch)',
      shortcut: '8',
      width: 120,
      height: 80,
      inputCount: 2,
      outputCount: 1,
      inputOffsets: [
        { x: 0, y: 20, label: 'A' },
        { x: 0, y: 60, label: 'B' }
      ],
      outputOffsets: [{ x: 120, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M3 10h6M3 22h6M7 6c4 6 4 14 0 20h6c5 0 9-4 12-10-3-6-7-10-12-10H7zM31 16h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="28" cy="16" r="2.7" fill="none" stroke="currentColor" stroke-width="2"/>'
    },
    NAND: {
      type: 'NAND',
      category: 'Logic Gates',
      name: 'NAND',
      shortLabel: 'NAND',
      desc: 'Inverted AND gate',
      shortcut: '9',
      width: 120,
      height: 80,
      inputCount: 2,
      outputCount: 1,
      inputOffsets: [
        { x: 0, y: 20, label: 'A' },
        { x: 0, y: 60, label: 'B' }
      ],
      outputOffsets: [{ x: 120, y: 40, label: 'Y' }],
      defaultWatch: false,
      svg: '<path d="M3 10h5M3 22h5M8 6h9a10 10 0 0 1 0 20H8V6zM32 16h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="29.5" cy="16" r="2.7" fill="none" stroke="currentColor" stroke-width="2"/>'
    }
  };

  const COMPONENT_ORDER = ['TOGGLE', 'CLOCK', 'LED', 'AND', 'OR', 'NOT', 'XOR', 'NOR', 'NAND'];

  const TRACE_COLORS = [
    '#059669',
    '#2563eb',
    '#d97706',
    '#7c3aed',
    '#e11d48',
    '#0d9488',
    '#ea580c',
    '#4f46e5'
  ];

  const TRUTH_TABLES = {
    AND: { cols: ['A', 'B', 'Y'], rows: [[0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 1]] },
    OR: { cols: ['A', 'B', 'Y'], rows: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]] },
    NOT: { cols: ['A', 'Y'], rows: [[0, 1], [1, 0]] },
    XOR: { cols: ['A', 'B', 'Y'], rows: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]] },
    NOR: { cols: ['A', 'B', 'Y'], rows: [[0, 0, 1], [0, 1, 0], [1, 0, 0], [1, 1, 0]] },
    NAND: { cols: ['A', 'B', 'Y'], rows: [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 0]] }
  };

  GC.constants = {
    BOARD_WIDTH,
    BOARD_HEIGHT,
    GRID_SIZE,
    SCHEMA_VERSION,
    STORAGE_KEY,
    MAX_TIMING_SAMPLES,
    COMPONENT_SPECS,
    COMPONENT_ORDER,
    TRACE_COLORS,
    TRUTH_TABLES
  };
})(window.GateCraft);
