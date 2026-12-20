'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const { MAX_TIMING_SAMPLES, TRACE_COLORS } = GC.constants;

  const SCOPE_THEMES = {
    purple: {
      gutterBg: 'rgba(13, 10, 22, 0.96)',
      plotBg: 'rgba(8, 7, 14, 0.92)',
      gridMinor: 'rgba(168, 85, 247, 0.11)',
      gridMajor: 'rgba(233, 229, 248, 0.14)',
      divider: 'rgba(168, 85, 247, 0.34)',
      tickText: '#b8aed4',
      railLow: 'rgba(233, 229, 248, 0.2)',
      railHigh: 'rgba(168, 85, 247, 0.16)',
      labelText: '#ffffff',
      bitHigh: '#e9d5ff',
      bitLow: '#7e729e',
      fillTopAlpha: 0.26,
      fillBotAlpha: 0.03,
      haloAlpha: 0.34,
      headCore: '#ffffff',
      crosshair: 'rgba(233, 213, 255, 0.85)',
      beadRing: '#0c0a14',
      traces: ['#c084fc', '#f8fafc', '#818cf8', '#e879f9', '#a78bfa', '#38bdf8']
    },
    burgundy: {
      gutterBg: 'rgba(20, 9, 14, 0.96)',
      plotBg: 'rgba(10, 5, 7, 0.92)',
      gridMinor: 'rgba(190, 18, 60, 0.12)',
      gridMajor: 'rgba(242, 207, 216, 0.13)',
      divider: 'rgba(190, 18, 60, 0.36)',
      tickText: '#c89ca8',
      railLow: 'rgba(242, 207, 216, 0.2)',
      railHigh: 'rgba(244, 63, 94, 0.15)',
      labelText: '#fff1f2',
      bitHigh: '#fda4af',
      bitLow: '#8f6270',
      fillTopAlpha: 0.26,
      fillBotAlpha: 0.03,
      haloAlpha: 0.34,
      headCore: '#fff1f2',
      crosshair: 'rgba(253, 164, 175, 0.85)',
      beadRing: '#12070c',
      traces: ['#fb7185', '#fde2e8', '#f59e0b', '#e11d48', '#f472b6', '#fda4af']
    },
    light: {
      gutterBg: 'rgba(241, 245, 249, 0.92)',
      plotBg: 'rgba(255, 255, 255, 0.55)',
      gridMinor: 'rgba(148, 163, 184, 0.22)',
      gridMajor: 'rgba(71, 85, 105, 0.2)',
      divider: 'rgba(100, 116, 139, 0.34)',
      tickText: '#475569',
      railLow: 'rgba(100, 116, 139, 0.28)',
      railHigh: 'rgba(148, 163, 184, 0.14)',
      labelText: '#0f172a',
      bitHigh: '#047857',
      bitLow: '#64748b',
      fillTopAlpha: 0.2,
      fillBotAlpha: 0.02,
      haloAlpha: 0.22,
      headCore: '#ffffff',
      crosshair: 'rgba(37, 99, 235, 0.85)',
      beadRing: '#ffffff',
      traces: TRACE_COLORS
    }
  };

  function getScopeTheme() {
    const key = document.documentElement.dataset.theme;
    return SCOPE_THEMES[key] || SCOPE_THEMES.purple;
  }

  /**
   * HiDPI Canvas phosphor Logic-Analyzer oscilloscope.
   * Renders multi-pass glowing square waves with translucent HIGH plateau fills,
   * crisp graticule lines, and a laser hover crosshair readout.
   */
  function createTimingDiagram(canvas, emptyEl, readoutEl) {
    const ctx = canvas.getContext('2d');
    let samples = []; // Array<{ tick: number, values: Map<gateId, 0|1> }>
    let hoverIndex = -1;
    let lastGates = [];

    function reset(state) {
      samples = [];
      hoverIndex = -1;
      if (state) {
        record(state);
      } else {
        render([]);
      }
    }

    function record(state) {
      const values = new Map();
      for (const gate of state.gates.values()) {
        if (gate.watch) {
          values.set(gate.id, gate.value ? 1 : 0);
        }
      }
      samples.push({ tick: state.tick, values });
      if (samples.length > MAX_TIMING_SAMPLES) {
        samples.shift();
      }
      lastGates = getWatchedGates(state);
      render(lastGates);
    }

    function pruneGate(gateId, state) {
      for (const s of samples) {
        s.values.delete(gateId);
      }
      lastGates = getWatchedGates(state);
      render(lastGates);
    }

    function getWatchedGates(state) {
      return Array.from(state.gates.values()).filter((g) => g.watch);
    }

    function syncChannels(state) {
      lastGates = getWatchedGates(state);
      render(lastGates);
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { width: rect.width, height: rect.height };
    }

    function hexToRgba(hex, alpha) {
      const clean = hex.replace('#', '');
      const num = parseInt(clean, 16);
      const r = (num >> 16) & 255;
      const g = (num >> 8) & 255;
      const b = num & 255;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    function render(watchedGates) {
      const dims = resize();
      if (!dims) return;
      const { width, height } = dims;
      const gates = watchedGates || lastGates;

      ctx.clearRect(0, 0, width, height);

      if (gates.length === 0) {
        emptyEl.hidden = false;
        readoutEl.textContent = 'No watched signals';
        return;
      }
      emptyEl.hidden = true;

      const labelWidth = 104;
      const rightPad = 16;
      const topPad = 10;
      const bottomPad = 19;
      const plotW = Math.max(40, width - labelWidth - rightPad);
      const plotH = Math.max(30, height - topPad - bottomPad);
      const rowCount = Math.min(gates.length, 6);
      const visibleGates = gates.slice(0, rowCount);
      const rowH = plotH / rowCount;
      const stepW = plotW / Math.max(1, MAX_TIMING_SAMPLES - 1);

      const theme = getScopeTheme();
      const tracePalette = theme.traces || TRACE_COLORS;

      // Theme-aware gutter & plot backdrop
      ctx.fillStyle = theme.gutterBg;
      ctx.fillRect(0, 0, labelWidth - 6, height);

      ctx.fillStyle = theme.plotBg;
      ctx.fillRect(labelWidth - 6, 0, width - labelWidth + 6, height);

      // Crisp graticule grid (minor + major ticks)
      ctx.strokeStyle = theme.gridMinor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < MAX_TIMING_SAMPLES; i += 4) {
        if (i % 8 === 0) continue;
        const x = Math.round(labelWidth + i * stepW) + 0.5;
        ctx.moveTo(x, topPad);
        ctx.lineTo(x, topPad + plotH);
      }
      ctx.stroke();

      ctx.strokeStyle = theme.gridMajor;
      ctx.beginPath();
      for (let i = 0; i < MAX_TIMING_SAMPLES; i += 8) {
        const x = Math.round(labelWidth + i * stepW) + 0.5;
        ctx.moveTo(x, topPad);
        ctx.lineTo(x, topPad + plotH);
      }
      ctx.stroke();

      // Label gutter divider
      ctx.strokeStyle = theme.divider;
      ctx.beginPath();
      ctx.moveTo(labelWidth - 6.5, 0);
      ctx.lineTo(labelWidth - 6.5, height);
      ctx.stroke();

      // Tick axis labels
      ctx.fillStyle = theme.tickText;
      ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (let i = 0; i < samples.length; i += 8) {
        const x = labelWidth + i * stepW;
        ctx.fillText(`T${samples[i].tick}`, x, height - 4);
      }

      // Draw each glowing square-wave channel
      visibleGates.forEach((gate, rowIdx) => {
        const color = tracePalette[rowIdx % tracePalette.length];
        const yTop = topPad + rowIdx * rowH;
        const yHigh = yTop + Math.max(4, rowH * 0.22);
        const yLow = yTop + rowH - Math.max(4, rowH * 0.22);
        const yMid = (yHigh + yLow) / 2;

        // Baseline rail
        ctx.strokeStyle = theme.railLow;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(labelWidth, Math.round(yLow) + 0.5);
        ctx.lineTo(labelWidth + plotW, Math.round(yLow) + 0.5);
        ctx.stroke();

        // Subtle HIGH guide rail
        ctx.strokeStyle = theme.railHigh;
        ctx.beginPath();
        ctx.moveTo(labelWidth, Math.round(yHigh) + 0.5);
        ctx.lineTo(labelWidth + plotW, Math.round(yHigh) + 0.5);
        ctx.stroke();

        // Channel pill dot + label + live bit
        const latestVal = samples.length > 0 ? (samples[samples.length - 1].values.get(gate.id) ?? gate.value) : gate.value;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(10, yMid, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = theme.labelText;
        ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const shortName = gate.label.length > 9 ? gate.label.slice(0, 9) : gate.label;
        ctx.fillText(shortName, 18, yMid);

        ctx.fillStyle = latestVal ? theme.bitHigh : theme.bitLow;
        ctx.textAlign = 'right';
        ctx.fillText(String(latestVal ? 1 : 0), labelWidth - 12, yMid);

        if (samples.length === 0) return;

        // Build coordinates
        const points = [];
        let prevY = null;
        for (let i = 0; i < samples.length; i++) {
          const val = samples[i].values.get(gate.id);
          const bit = val === undefined ? 0 : val;
          const x = labelWidth + i * stepW;
          const y = bit ? yHigh : yLow;
          if (i > 0 && prevY !== y) {
            points.push({ x, y: prevY });
          }
          points.push({ x, y });
          prevY = y;
        }
        if (samples.length === 1) {
          points.push({ x: labelWidth + stepW, y: prevY });
        }

        // Translucent fill beneath waveform
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0].x, yLow);
        for (const p of points) {
          ctx.lineTo(p.x, p.y);
        }
        ctx.lineTo(points[points.length - 1].x, yLow);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, yHigh, 0, yLow);
        grad.addColorStop(0, hexToRgba(color, theme.fillTopAlpha));
        grad.addColorStop(1, hexToRgba(color, theme.fillBotAlpha));
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        // Soft halo pass
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.strokeStyle = hexToRgba(color, theme.haloAlpha);
        ctx.lineWidth = 4.4;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Razor-sharp core trace
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.1;
        ctx.stroke();
        ctx.restore();

        // Live head bead with crisp center
        const lastPt = points[points.length - 1];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = theme.headCore;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      });

      // Crisp laser hover crosshair + readout beads
      if (hoverIndex >= 0 && hoverIndex < samples.length) {
        const hx = labelWidth + hoverIndex * stepW;
        ctx.strokeStyle = theme.crosshair;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, topPad);
        ctx.lineTo(hx, topPad + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        const sample = samples[hoverIndex];
        visibleGates.forEach((gate, rowIdx) => {
          const bit = sample.values.get(gate.id) ?? 0;
          const yTop = topPad + rowIdx * rowH;
          const yHigh = yTop + Math.max(4, rowH * 0.22);
          const yLow = yTop + rowH - Math.max(4, rowH * 0.22);
          const cy = bit ? yHigh : yLow;
          ctx.fillStyle = theme.beadRing;
          ctx.beginPath();
          ctx.arc(hx, cy, 4.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = tracePalette[rowIdx % tracePalette.length];
          ctx.beginPath();
          ctx.arc(hx, cy, 3.1, 0, Math.PI * 2);
          ctx.fill();
        });

        const summary = visibleGates
          .map((g) => `${g.label}=${sample.values.get(g.id) ?? 0}`)
          .join('  ');
        readoutEl.textContent = `Tick ${sample.tick}: ${summary}`;
      } else {
        readoutEl.textContent = 'Hover waveform to inspect tick';
      }
    }

    canvas.addEventListener('pointermove', (event) => {
      if (samples.length === 0) return;
      const rect = canvas.getBoundingClientRect();
      const labelWidth = 104;
      const rightPad = 16;
      const plotW = Math.max(40, rect.width - labelWidth - rightPad);
      const stepW = plotW / Math.max(1, MAX_TIMING_SAMPLES - 1);
      const localX = event.clientX - rect.left - labelWidth;
      if (localX < -4 || localX > plotW + 4) {
        hoverIndex = -1;
      } else {
        const idx = Math.round(localX / stepW);
        hoverIndex = Math.max(0, Math.min(samples.length - 1, idx));
      }
      render(lastGates);
    });

    canvas.addEventListener('pointerleave', () => {
      hoverIndex = -1;
      render(lastGates);
    });

    window.addEventListener('themechange', () => {
      render(lastGates);
    });

    return { reset, record, pruneGate, syncChannels, render };
  }

  GC.timing = { createTimingDiagram };
})(window.GateCraft);
