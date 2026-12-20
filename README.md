# GateCraft — Digital Logic Simulator (Pure Vanilla JS)

**[Live Demo → shoryajainindia.github.io/scriptwars-gatecraft](https://shoryajainindia.github.io/scriptwars-gatecraft/)**

A fixed-grid digital logic circuit simulator built with **100% Pure Vanilla HTML, CSS, and JavaScript**—zero frameworks, zero external libraries, zero network requests, and zero build steps.

> **Script Wars 2026 · Task #05 (`GATECRAFT.JS`)**

## Features

### Core Checkpoints
- **Fixed-Grid DOM + SVG Workspace:** `1600×960` workspace snapped to a `20px` grid with zoom (`50%`–`150%` + Fit), drag-and-drop placement from the palette, pointer-captured node dragging, and click-to-wire live preview cables.
- **Full Component Set:** `Toggle Input`, `Clock Pulse`, `LED Output`, `AND`, `OR`, `NOT`, `XOR`, `NOR`, and `NAND` with crisp ANSI/IEC-style SVG symbols and distinct **HIGH (`1`, electric green + thicker stroke)** vs **LOW (`0`, slate)** visual states on wires, pins, and LEDs.
- **Feedback-Safe Double-Buffered Tick Engine:** Discrete tick loop with **Play / Pause**, **Single-Step**, **Reset**, and adjustable **Speed (`1–30 Hz`)**. Safely simulates cross-coupled SR-Latches, 3-NOT Ring Oscillators, and even 1-gate `NOT` self-feedback loops with zero recursion or call-stack overflows.
- **Clean Graph Deletion:** Clicking any wire deletes it immediately (generous `14px` SVG hit path). Deleting a gate removes every attached incoming and outgoing wire from both state and DOM with zero dangling references.
- **One-Click Demo Presets:** `SR-Latch (2-Gate NOR)`, `Half Adder`, `Full Adder`, and `Clock Oscillator`.
- **Persistence & JSON I/O:** Automatic debounced `localStorage` persistence plus validated **Export / Import JSON** with collision-proof ID counter synchronization.

### Optional Bonus Features Implemented
1. **Clock Pulse Component (`CLOCK`)** with configurable half-period (`1–16 ticks`) in the inspector.
2. **Branching Undo / Redo Stack** (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`, up to 60 snapshots) covering placement, dragging, wiring, toggles, renames, deletions, clears, and preset loads.
3. **Live Square-Wave Timing Diagram** (HiDPI `<canvas>` oscilloscope) plotting the last 64 ticks for all watched inputs, clocks, LEDs, and any custom-probed gate, with hover crosshair tick readout.

---

## Architecture

| File | Responsibility |
| :--- | :--- |
| `index.html` | Semantic dark-mode IDE layout, toolbar, fixed-grid SVG+DOM stage, timing drawer, inspector, confirm modal |
| `styles.css` | CSS custom properties theme, HIGH/LOW signal indicators, accessible focus states, responsive breakpoints |
| `js/constants.js` | Board dimensions (`1600×960`), `GRID_SIZE = 20`, component pin specs, SVG icons, truth tables, storage schema version |
| `js/engine.js` | Double-buffered `stepSimulation`, `evaluateGate`, `propagateFromGate`, gate/wire CRUD, `inputPinToWireId` single-driver index, collision-safe ID allocation |
| `js/presets.js` | Pre-wired verified layouts for SR-Latch, Half Adder, Full Adder, and Clock Oscillator |
| `js/history.js` | Branching Undo/Redo stack (`undoStack` / `redoStack`) |
| `js/storage.js` | Schema-validated JSON export/import and `localStorage` auto-save/restore |
| `js/timing.js` | HiDPI `<canvas>` digital waveform recorder and hover inspector |
| `js/app.js` | DOM/SVG synchronization (`gateEls` / `wireEls` maps), pointer drag, click-to-wire preview, keyboard shortcuts, `requestAnimationFrame` loop |

---

## Double-Buffered Simulation Loop & JSON Schema

### Simulation Loop (`js/engine.js`)
Every tick executes in two strict phases so gate evaluation never depends on `Map` insertion order or recursion:

1. **Read & Compute Phase:** Every gate reads its inputs solely from the *previous* tick's wire values (looked up in `O(1)` via `inputPinToWireId.get(pinId)` → `wires.get(wireId)?.value ?? 0`). The next output bit (`0` or `1`) is stored in a temporary `nextStates` `Map`. Clock counters are staged in `nextClockMeta`.
2. **Commit & Propagate Phase:** After all gates are evaluated, every entry `[gateId, outputVal]` in `nextStates` commits to `gate.value` and calls `propagateFromGate(gateId, outputVal, wires)` to update every outgoing wire atomically.

### JSON Export Schema (`schemaVersion: 1`)
```json
{
  "app": "GateCraft",
  "schemaVersion": 1,
  "savedAt": "2026-12-20T05:30:00.000Z",
  "tick": 0,
  "nextGateSeq": 7,
  "nextWireSeq": 7,
  "gates": [
    {
      "id": "g_1",
      "type": "TOGGLE",
      "label": "R (Reset)",
      "x": 160,
      "y": 140,
      "value": 0,
      "toggleState": 0,
      "clockPeriod": 4,
      "clockCounter": 0,
      "watch": true
    }
  ],
  "wires": [
    {
      "id": "w_1",
      "fromGateId": "g_1",
      "fromPinId": "g_1:out:0",
      "toGateId": "g_3",
      "toPinId": "g_3:in:0",
      "value": 0
    }
  ]
}
```

On import, `deserializeCircuit(raw)` validates structure, unique IDs, supported gate types, finite coordinates (clamped/snapped inside board bounds), valid pin directions/indices, and single-driver constraints per input pin before replacing live state. Invalid files leave the active workspace completely untouched.

---

## Answers to Technical README Questions

### Question 01 — Two-Tick Walkthrough of `stepSimulation` on an SR-Latch (and Why Double-Buffering Matters)

In `js/engine.js`, the default **SR-Latch (2-Gate NOR)** preset wires:
- `g_1` (`R`, `TOGGLE`) → `w_1` → `g_3:in:0` (`NOR_Q`)
- `g_2` (`S`, `TOGGLE`) → `w_2` → `g_4:in:1` (`NOR_Qn`)
- `g_3` (`NOR_Q`) → `w_3` → `g_4:in:0` (`NOR_Qn`) and `w_5` → `g_5:in:0` (`LED Q`)
- `g_4` (`NOR_Qn`) → `w_4` → `g_3:in:1` (`NOR_Q`) and `w_6` → `g_6:in:0` (`LED Q'`)

Assume we start in the stable **Reset** state:
- `g_1.toggleState = 0`, `g_2.toggleState = 0`
- `g_3.value = 0` (`Q`), `g_4.value = 1` (`Q'`)
- Wires: `w_1=0, w_2=0, w_3=0, w_4=1, w_5=0, w_6=1`

Now the user clicks **`S` (`g_2`)**, setting `g_2.toggleState = 1` (wire `w_2` is still `0` until the next tick runs):

#### Tick 1 (`stepSimulation(gates, wires, inputPinToWireId)`)
- **Phase 1 (read from frozen `wires`, write only into `nextStates`):**
  - `g_1` (`TOGGLE`): reads `g_1.toggleState` → `nextStates.set('g_1', 0)`
  - `g_2` (`TOGGLE`): reads `g_2.toggleState` → `nextStates.set('g_2', 1)`
  - `g_3` (`NOR_Q`): reads `[w_1.value, w_4.value]` = `[0, 1]` → `evaluateGate('NOR', [0, 1])` = `0` → `nextStates.set('g_3', 0)`
  - `g_4` (`NOR_Qn`): reads `[w_3.value, w_2.value]` = `[0, 0]` → `evaluateGate('NOR', [0, 0])` = `1` → `nextStates.set('g_4', 1)`
  - `g_5` (`LED Q`): reads `[w_5.value]` = `[0]` → `nextStates.set('g_5', 0)`
  - `g_6` (`LED Q'`): reads `[w_6.value]` = `[1]` → `nextStates.set('g_6', 1)`
- **Phase 2 (commit `nextStates` and call `propagateFromGate`):**
  - `g_2.value = 1` → sets `w_2.value = 1` (the `S=1` signal has now reached `NOR_Qn`'s input pin).
  - All other gates and wires remain at `Q=0, Q'=1`.

#### Tick 2 (`stepSimulation(gates, wires, inputPinToWireId)`)
- **Phase 1 (read from Tick 1's committed `wires` into a fresh `nextStates`):**
  - `g_1` → `0`, `g_2` → `1`
  - `g_3` (`NOR_Q`): reads `[w_1.value, w_4.value]` = `[0, 1]` → `0` → `nextStates.set('g_3', 0)`
  - `g_4` (`NOR_Qn`): reads `[w_3.value, w_2.value]` = `[0, 1]` → `evaluateGate('NOR', [0, 1])` = `0` → `nextStates.set('g_4', 0)`
  - `g_5` (`LED Q`): reads `[w_5.value]` = `[0]` → `0`
  - `g_6` (`LED Q'`): reads `[w_6.value]` = `[1]` → `1`
- **Phase 2 (commit & propagate):**
  - `g_4.value` flips `1 → 0` → `propagateFromGate('g_4', 0, wires)` sets **`w_4.value = 0`** and **`w_6.value = 0`**.
  - On Tick 3, `g_3` reads `[0, 0]` and latches `Q = 1` (`LED Q` lights on Tick 4).

#### What Would Break Without the `nextStates` Buffer
If `stepSimulation` called `propagateFromGate` directly inside the first loop instead of buffering in `nextStates`:
1. **Evaluation-order corruption (non-determinism):** Suppose both `S` and `R` drop from `1 → 0` at the same tick (releasing the forbidden SR-Latch input state). With double buffering, both `NOR` gates read `[0, 0]` simultaneously and symmetrically toggle `0,0 → 1,1 → 0,0`. Without a buffer, whichever gate sits earlier in the `gates` `Map` (`g_3`) evaluates first, immediately overwrites `w_3.value = 1`, and forces `g_4` to read `[1, 0]` instead of `[0, 0]`—silently breaking synchronous behavior and making circuit output depend on creation order.
2. **Same-tick combinational race-through:** A signal from `g_1` could ripple through `g_3 → g_4 → g_6` in a single tick when `g_1` precedes `g_3` precedes `g_4`, yet take 3 separate ticks when placed in reverse order—breaking discrete timing diagrams and clock-synchronous logic.
3. *(And replacing the tick loop with recursive `getOutput()` calls crashes immediately with `RangeError: Maximum call stack size exceeded` on the `g_3 ↔ g_4` cycle.)*

---

### Question 02 — Full Gate Deletion Cleanup & Preventing ID Collisions After JSON Import

#### Deleting a Gate With 3 Attached Wires
When deleting a gate (e.g., `g_3` with 3 connected wires), cleanup executes across **state**, **timing history**, and **DOM/SVG** in `js/engine.js` and `js/app.js`:

1. **State Cleanup (`engine.deleteGate(state, gateId)`):**
   - Iterates `state.wires` and collects every wire ID where `wire.fromGateId === gateId || wire.toGateId === gateId` (all 3 attached wire IDs, both incoming and outgoing).
   - For each collected `wireId`, calls `deleteWire(state, wireId)`, which:
     - removes `wire.toPinId` from `state.inputPinToWireId` (only if it still points to `wireId`), so neighboring gates' input pins revert cleanly to open (`0`), and
     - deletes `wireId` from `state.wires`.
   - Runs a defensive pass deleting every `pinId` in `gate.inputPinIds` from `state.inputPinToWireId`.
   - Deletes `gateId` from `state.gates`.
2. **Interaction & Timing State Cleanup (`app.js` `handleDeleteGate`):**
   - Clears `selectedGateId` if it matched `gateId`.
   - Clears `pendingWire` (and hides `#wire-preview`) if an in-progress wire originated from `gateId`.
   - Calls `timing.pruneGate(gateId, state)` to strip that gate's channel values from every historical sample in the timing diagram.
3. **DOM & SVG Cleanup (`app.js` `renderAll`):**
   - Iterates `gateEls` (`Map<gateId, HTMLElement>`): removes the deleted gate's `<div class="gate-node">` via `node.remove()` and deletes its key from `gateEls`.
   - Iterates `wireEls` (`Map<wireId, SVGGElement>`): removes all 3 deleted wire `<g class="wire-group">` elements from `#wires-group` via `group.remove()` and deletes their keys from `wireEls`.
   - Re-renders the Inspector (returning to Idle), updates Undo/Redo button state, updates footer gate/wire counters, and schedules a debounced `localStorage` save.

#### Preventing ID Collisions After Importing a Saved JSON File
1. **Counter Synchronization (`engine.syncIdCountersFromState(state)`):** Called inside `deserializeCircuit(raw)` (and `restoreSnapshot`), it scans **every** imported gate ID matching `/^g_(\d+)$/` and every wire ID matching `/^w_(\d+)$/`, finds the maximum numeric suffix (`maxGate`, `maxWire`), and sets `state.nextGateSeq = maxGate + 1` and `state.nextWireSeq = maxWire + 1`. It also takes `Math.max(...)` with any `nextGateSeq` / `nextWireSeq` saved in the JSON header, and syncs `labelCounters` so display labels don't collide either.
2. **Collision-Check Loop (`allocateGateId` / `allocateWireId`):** When a new gate or wire is later placed, the allocator verifies uniqueness in a loop:
   ```js
   let candidate = `g_${state.nextGateSeq}`;
   while (state.gates.has(candidate)) {
     state.nextGateSeq += 1;
     candidate = `g_${state.nextGateSeq}`;
   }
   state.nextGateSeq += 1;
   return candidate;
   ```
   Even if a user manually edits an imported JSON file to contain non-sequential or custom IDs (e.g., `g_1`, `g_99`, `custom_alu`), the next placed gate safely allocates `g_100` without ever overwriting an existing gate.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause simulation |
| `S` or `.` | Single-Step one tick |
| `1`–`9` | Place component near viewport center |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` / `Ctrl+Shift+Z` | Redo |
| `Delete` / `Backspace` | Delete selected gate or wire |
| `Escape` | Cancel pending wire / deselect / close modal |

---

## Screenshots / Demo

![GateCraft — SR-Latch Preset (Purple · Black · White Theme)](./screenshots/preview.png)

*Live capture from `https://shoryajainindia.github.io/scriptwars-gatecraft/` showing the SR-Latch set to `Q = 1, Q' = 0` at Tick 4 with illuminated energized cables and the live Logic Analyzer timing diagram.*

> **Try it live:** Toggle `S`/`R` switches, hit **Play** or **Step**, click **3D View** (`V`) to orbit the extruded PCB slab, or switch between **Purple · Black · White**, **Burgundy · Black**, and **Light** themes in the top toolbar.

---

## Local Run & Deployment

- **Local:** Open `index.html` directly in any modern browser (classic deferred scripts work on both `file://` and `http(s)://`), or run any static file server (e.g., `npx serve .` or `python -m http.server`).
- **Deploy:** Push this folder to a public GitHub repository and enable **GitHub Pages** (root branch), or import directly into **Vercel** / **Netlify** / **Cloudflare Pages** with no build command and output directory `.`.
