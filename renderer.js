import { computeNiceTicks, formatCompactUSD, sampleSimulationAt } from './math.js?v=20261202c';

const CURVE_SAMPLES = 96;

/**
 * High-DPI Canvas 2D Spring-Animated Financial Visualization Engine.
 * Supports:
 * - "trajectory": Stacked luminous area chart (Contributions + Compound Growth)
 * - "cashflow": Annual Snowball bar chart (Annual Contribution vs Annual Investment Return)
 * - Ghost baseline comparison with difference ribbon
 * - Monte Carlo Volatility Fan (P10–P90, P25–P75, P50 Median, + 18 individual market paths)
 * - Career Growth visualization (rising/stepped salary line + promotion markers)
 * - Smooth spring-interpolated Y-axis scaling and curve morphing
 * - Ambient upward compounding micro-particles
 * - Non-overlapping narrative milestone beacons ($1M, Tipping Point, Financial Freedom)
 */
export class WealthRenderer {
  constructor(canvas, container, callbacks = {}) {
    this.canvas = canvas;
    this.container = container;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.viewMode = 'trajectory'; // 'trajectory' | 'cashflow'
    this.sim = null;
    this.baselineSim = null;

    // Spring-interpolated curve arrays (normalized 0..1 across time horizon)
    this.dispTotal = new Float64Array(CURVE_SAMPLES + 1);
    this.dispContrib = new Float64Array(CURVE_SAMPLES + 1);
    this.velTotal = new Float64Array(CURVE_SAMPLES + 1);
    this.velContrib = new Float64Array(CURVE_SAMPLES + 1);

    this.targetTotal = new Float64Array(CURVE_SAMPLES + 1);
    this.targetContrib = new Float64Array(CURVE_SAMPLES + 1);

    // Spring-interpolated Monte Carlo percentile envelopes
    this.mcAlpha = 0;
    this.dispP10 = new Float64Array(CURVE_SAMPLES + 1);
    this.dispP25 = new Float64Array(CURVE_SAMPLES + 1);
    this.dispP50 = new Float64Array(CURVE_SAMPLES + 1);
    this.dispP75 = new Float64Array(CURVE_SAMPLES + 1);
    this.dispP90 = new Float64Array(CURVE_SAMPLES + 1);

    this.targetP10 = new Float64Array(CURVE_SAMPLES + 1);
    this.targetP25 = new Float64Array(CURVE_SAMPLES + 1);
    this.targetP50 = new Float64Array(CURVE_SAMPLES + 1);
    this.targetP75 = new Float64Array(CURVE_SAMPLES + 1);
    this.targetP90 = new Float64Array(CURVE_SAMPLES + 1);

    // Annual snowball bar arrays (up to 40 years)
    this.dispAnnualContrib = new Float64Array(41);
    this.dispAnnualGrowth = new Float64Array(41);
    this.dispAnnualSalary = new Float64Array(41);
    this.velAnnualContrib = new Float64Array(41);
    this.velAnnualGrowth = new Float64Array(41);
    this.velAnnualSalary = new Float64Array(41);

    // Spring-interpolated Y max
    this.dispMaxY = 1_000_000;
    this.velMaxY = 0;
    this.targetMaxY = 1_000_000;

    // Hover state
    this.hoverActive = false;
    this.hoverNormX = 0.5;
    this.smoothHoverNormX = 0.5;
    this.hoverAlpha = 0;

    // Time-lapse playback state
    this.isPlaying = false;
    this.revealProgress = 1;
    this.playStartTime = 0;
    this.playDuration = 3400;
    this.firedMilestones = new Set();

    // Ambient golden sparks
    this.particles = Array.from({ length: 34 }, () => this._createParticle(true));

    this.time = 0;
    this.lastFrameTime = performance.now();
    this.initialized = false;

    this._bindResize();
    this._bindPointer();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _createParticle(randomY = false) {
    return {
      u: 0.14 + Math.random() * 0.84,
      v: randomY ? Math.random() : 0.02 + Math.random() * 0.18,
      speed: 0.055 + Math.random() * 0.085,
      size: 1.1 + Math.random() * 1.9,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.25 + Math.random() * 0.55,
    };
  }

  _bindResize() {
    const updateSize = () => {
      const rect = this.container.getBoundingClientRect();
      this.width = Math.max(240, rect.width);
      this.height = Math.max(130, rect.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
    };
    updateSize();
    this._resizeObserver = new ResizeObserver(updateSize);
    this._resizeObserver.observe(this.container);
  }

  _bindPointer() {
    const updateFromEvent = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const pad = this._getPadding();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const plotW = this.width - pad.left - pad.right;

      if (x >= pad.left - 16 && x <= pad.left + plotW + 16 && y >= pad.top - 10 && y <= this.height - pad.bottom + 14) {
        this.hoverActive = true;
        this.hoverNormX = Math.max(0, Math.min(1, (x - pad.left) / plotW));
      } else {
        this.hoverActive = false;
      }
    };

    const onLeave = () => {
      this.hoverActive = false;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') updateFromEvent(e);
    });
    this.canvas.addEventListener('pointermove', updateFromEvent);
    this.canvas.addEventListener('pointerleave', onLeave);

    // Dismiss touch tooltip if user taps anywhere outside the canvas
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && e.target !== this.canvas && this.hoverActive) {
        this.hoverActive = false;
      }
    });
  }

  _isCompact() {
    return this.width < 600;
  }

  _getPadding() {
    if (this._isCompact()) {
      return {
        top: 22,
        right: 64,
        bottom: 28,
        left: 48,
      };
    }
    return {
      top: 38,
      right: 92,
      bottom: 42,
      left: 72,
    };
  }

  setViewMode(mode) {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    this._recomputeTargetMaxY();
    this.velMaxY *= 0.2;
  }

  setBaseline(baselineSim) {
    this.baselineSim = baselineSim;
    this._recomputeTargetMaxY();
  }

  setSimulation(sim, snap = false) {
    const hadMc = Boolean(this.sim && this.sim.mc);
    this.sim = sim;
    const years = sim.params.years;

    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      const u = i / CURVE_SAMPLES;
      const sample = sampleSimulationAt(sim, u * years);
      this.targetTotal[i] = sample.balance;
      this.targetContrib[i] = sample.contributed;

      if (sample.mc) {
        this.targetP10[i] = sample.mc.p10;
        this.targetP25[i] = sample.mc.p25;
        this.targetP50[i] = sample.mc.p50;
        this.targetP75[i] = sample.mc.p75;
        this.targetP90[i] = sample.mc.p90;
      } else {
        this.targetP10[i] = sample.balance;
        this.targetP25[i] = sample.balance;
        this.targetP50[i] = sample.balance;
        this.targetP75[i] = sample.balance;
        this.targetP90[i] = sample.balance;
      }

      if (snap || !this.initialized) {
        this.dispTotal[i] = sample.balance;
        this.dispContrib[i] = sample.contributed;
        this.velTotal[i] = 0;
        this.velContrib[i] = 0;
        this.dispP10[i] = this.targetP10[i];
        this.dispP25[i] = this.targetP25[i];
        this.dispP50[i] = this.targetP50[i];
        this.dispP75[i] = this.targetP75[i];
        this.dispP90[i] = this.targetP90[i];
      } else if (sample.mc && !hadMc) {
        // Bloom out smoothly from the deterministic curve when first turning Monte Carlo ON!
        this.dispP10[i] = this.dispTotal[i];
        this.dispP25[i] = this.dispTotal[i];
        this.dispP50[i] = this.dispTotal[i];
        this.dispP75[i] = this.dispTotal[i];
        this.dispP90[i] = this.dispTotal[i];
      }
    }

    if (snap || !this.initialized) {
      for (let y = 0; y <= 40; y++) {
        const pt = sim.points[Math.min(y, years)];
        this.dispAnnualContrib[y] = pt ? pt.annualContribution : 0;
        this.dispAnnualGrowth[y] = pt ? pt.annualGrowth : 0;
        this.dispAnnualSalary[y] = pt ? pt.salary : sim.params.salary;
        this.velAnnualContrib[y] = 0;
        this.velAnnualGrowth[y] = 0;
        this.velAnnualSalary[y] = 0;
      }
    }

    this._recomputeTargetMaxY();

    if (snap || !this.initialized) {
      this.dispMaxY = this.targetMaxY;
      this.velMaxY = 0;
      this.initialized = true;
    }
  }

  _recomputeTargetMaxY() {
    if (!this.sim) return;

    if (this.viewMode === 'trajectory') {
      let peak = this.sim.final.balance;
      if (this.sim.mc) {
        // Scale cleanly to fit the P90 lucky bull-market envelope
        peak = Math.max(peak, this.sim.mc.final.p90 * 1.04);
      }
      if (this.baselineSim) {
        const bSample = sampleSimulationAt(
          this.baselineSim,
          Math.min(this.sim.params.years, this.baselineSim.params.years)
        );
        peak = Math.max(peak, bSample.balance, this.baselineSim.final.balance);
      }
      this.targetMaxY = Math.max(50_000, peak * 1.13);
    } else {
      const finalPt = this.sim.final;
      let peak = Math.max(
        finalPt.annualContribution + finalPt.annualGrowth,
        this.sim.finalSalary * 1.12
      );
      if (this.baselineSim) {
        const bLast = this.baselineSim.final;
        peak = Math.max(peak, bLast.annualContribution + bLast.annualGrowth);
      }
      this.targetMaxY = Math.max(25_000, peak * 1.16);
    }
  }

  startReplay() {
    this.isPlaying = true;
    this.revealProgress = 0.001;
    this.playStartTime = performance.now();
    this.firedMilestones.clear();
    if (this.callbacks.onPlayStateChange) this.callbacks.onPlayStateChange(true);
  }

  stopReplay() {
    this.isPlaying = false;
    this.revealProgress = 1;
    if (this.callbacks.onPlayStateChange) this.callbacks.onPlayStateChange(false);
  }

  _stepSpring(curr, target, vel, stiffness, damping, dt) {
    const force = (target - curr) * stiffness;
    const nextVel = (vel + force * dt) * Math.exp(-damping * dt);
    const nextVal = curr + nextVel * dt;
    return [nextVal, nextVel];
  }

  _loop(now) {
    const rawDt = (now - this.lastFrameTime) / 1000;
    const dt = Math.min(0.04, Math.max(0.001, rawDt));
    this.lastFrameTime = now;
    this.time += dt;

    if (this.sim) {
      this._updatePhysics(dt, now);
      this._render();
    }

    requestAnimationFrame(this._loop);
  }

  _updatePhysics(dt, now) {
    const stiffness = 135;
    const damping = 16.5;
    const mcLerp = 1 - Math.exp(-11 * dt);

    for (let i = 0; i <= CURVE_SAMPLES; i++) {
      [this.dispTotal[i], this.velTotal[i]] = this._stepSpring(
        this.dispTotal[i],
        this.targetTotal[i],
        this.velTotal[i],
        stiffness,
        damping,
        dt
      );
      [this.dispContrib[i], this.velContrib[i]] = this._stepSpring(
        this.dispContrib[i],
        this.targetContrib[i],
        this.velContrib[i],
        stiffness,
        damping,
        dt
      );

      // Smooth exponential bloom for Monte Carlo envelopes
      this.dispP10[i] += (this.targetP10[i] - this.dispP10[i]) * mcLerp;
      this.dispP25[i] += (this.targetP25[i] - this.dispP25[i]) * mcLerp;
      this.dispP50[i] += (this.targetP50[i] - this.dispP50[i]) * mcLerp;
      this.dispP75[i] += (this.targetP75[i] - this.dispP75[i]) * mcLerp;
      this.dispP90[i] += (this.targetP90[i] - this.dispP90[i]) * mcLerp;
    }

    const targetMcAlpha = this.sim.mc ? 1 : 0;
    this.mcAlpha += (targetMcAlpha - this.mcAlpha) * Math.min(1, dt * 9);

    const years = this.sim.params.years;
    for (let y = 1; y <= years; y++) {
      const pt = this.sim.points[y];
      [this.dispAnnualContrib[y], this.velAnnualContrib[y]] = this._stepSpring(
        this.dispAnnualContrib[y],
        pt.annualContribution,
        this.velAnnualContrib[y],
        125,
        15.5,
        dt
      );
      [this.dispAnnualGrowth[y], this.velAnnualGrowth[y]] = this._stepSpring(
        this.dispAnnualGrowth[y],
        pt.annualGrowth,
        this.velAnnualGrowth[y],
        125,
        15.5,
        dt
      );
      [this.dispAnnualSalary[y], this.velAnnualSalary[y]] = this._stepSpring(
        this.dispAnnualSalary[y],
        pt.salary,
        this.velAnnualSalary[y],
        125,
        15.5,
        dt
      );
    }

    [this.dispMaxY, this.velMaxY] = this._stepSpring(
      this.dispMaxY,
      this.targetMaxY,
      this.velMaxY,
      95,
      14.5,
      dt
    );
    if (this.dispMaxY < 10_000) this.dispMaxY = 10_000;

    // Smooth hover tracking
    const hoverTargetAlpha = this.hoverActive && !this.isPlaying ? 1 : 0;
    this.hoverAlpha += (hoverTargetAlpha - this.hoverAlpha) * Math.min(1, dt * 16);
    this.smoothHoverNormX += (this.hoverNormX - this.smoothHoverNormX) * Math.min(1, dt * 20);

    // Time-Lapse reveal
    if (this.isPlaying) {
      const elapsed = now - this.playStartTime;
      const t = Math.min(1, elapsed / this.playDuration);
      this.revealProgress = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const currentYear = this.revealProgress * years;
      if (this.callbacks.onRevealTick) {
        this.callbacks.onRevealTick(sampleSimulationAt(this.sim, currentYear), currentYear);
      }

      if (this.callbacks.onMilestoneCross) {
        if (this.sim.crossoverYear && currentYear >= this.sim.crossoverYear && !this.firedMilestones.has('crossover')) {
          this.firedMilestones.add('crossover');
          this.callbacks.onMilestoneCross('crossover');
        }
        if (this.sim.milestones[1_000_000] && currentYear >= this.sim.milestones[1_000_000] && !this.firedMilestones.has('1m')) {
          this.firedMilestones.add('1m');
          this.callbacks.onMilestoneCross('1m');
        }
        if (this.sim.fiYear && currentYear >= this.sim.fiYear && !this.firedMilestones.has('fi')) {
          this.firedMilestones.add('fi');
          this.callbacks.onMilestoneCross('fi');
        }
      }

      if (t >= 1) {
        this.isPlaying = false;
        this.revealProgress = 1;
        if (this.callbacks.onPlayStateChange) this.callbacks.onPlayStateChange(false);
        if (this.callbacks.onRevealTick) this.callbacks.onRevealTick(null, years);
      }
    }

    // Ambient golden compounding sparks
    const growthShare = this.sim.final.growthShare || 0;
    const speedBoost = 0.65 + growthShare * 1.15;
    for (const p of this.particles) {
      p.v += p.speed * speedBoost * dt;
      if (p.v > 0.96) {
        p.v = 0.03;
        p.u = 0.12 + Math.random() * 0.86;
        p.phase = Math.random() * Math.PI * 2;
      }
    }

    // Hover inspector update
    if (this.callbacks.onHoverUpdate) {
      if (this.hoverAlpha > 0.03) {
        const pad = this._getPadding();
        const plotW = this.width - pad.left - pad.right;
        const px = pad.left + this.smoothHoverNormX * plotW;
        const yearFloat = this.smoothHoverNormX * years;
        const sample = sampleSimulationAt(this.sim, yearFloat);
        let baselineSample = null;
        if (this.baselineSim) {
          baselineSample = sampleSimulationAt(
            this.baselineSim,
            Math.min(yearFloat, this.baselineSim.params.years)
          );
        }
        this.callbacks.onHoverUpdate({
          visible: true,
          alpha: this.hoverAlpha,
          x: px,
          y: this._valToY(sample.balance),
          width: this.width,
          height: this.height,
          sample,
          baselineSample,
          hasCareerGrowth: this.sim.params.annualRaise > 0 || this.sim.params.promoBump > 0,
        });
      } else {
        this.callbacks.onHoverUpdate({ visible: false });
      }
    }
  }

  _valToY(val) {
    const pad = this._getPadding();
    const plotH = this.height - pad.top - pad.bottom;
    const ratio = val / Math.max(1, this.dispMaxY);
    return pad.top + plotH * (1 - ratio);
  }

  _yearToX(year) {
    const pad = this._getPadding();
    const plotW = this.width - pad.left - pad.right;
    const years = this.sim ? this.sim.params.years : 30;
    return pad.left + (year / years) * plotW;
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.width, this.height);

    this._drawGridAndAxes(ctx);

    if (this.viewMode === 'trajectory') {
      this._drawTrajectoryView(ctx);
    } else {
      this._drawCashflowView(ctx);
    }

    ctx.restore();
  }

  _drawGridAndAxes(ctx) {
    const compact = this._isCompact();
    const pad = this._getPadding();
    const plotW = this.width - pad.left - pad.right;
    const plotH = this.height - pad.top - pad.bottom;
    const baseY = pad.top + plotH;

    const { ticks } = computeNiceTicks(this.dispMaxY, compact ? 4 : 5);
    ctx.font = compact ? '500 9.5px "JetBrains Mono", monospace' : '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (const tickVal of ticks) {
      const y = this._valToY(tickVal);
      if (y < pad.top - 8 || y > baseY + 2) continue;

      const edgeFade = Math.min(1, Math.max(0, (y - (pad.top - 6)) / 24));

      ctx.strokeStyle = tickVal === 0
        ? 'rgba(255, 255, 255, 0.14)'
        : `rgba(255, 255, 255, ${0.055 * edgeFade})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, Math.round(y) + 0.5);
      ctx.lineTo(pad.left + plotW, Math.round(y) + 0.5);
      ctx.stroke();

      ctx.fillStyle = `rgba(148, 163, 184, ${0.78 * edgeFade})`;
      ctx.fillText(tickVal === 0 ? '$0' : formatCompactUSD(tickVal, compact ? 0 : 1), pad.left - (compact ? 7 : 12), y);
    }

    const years = this.sim.params.years;
    const xStep = compact ? (years <= 10 ? 2 : years <= 20 ? 5 : 10) : (years <= 10 ? 2 : 5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = compact ? '500 9.5px "JetBrains Mono", monospace' : '500 11px "JetBrains Mono", monospace';

    if (this.viewMode === 'cashflow') {
      const slotW = plotW / years;
      for (let yr = 1; yr <= years; yr++) {
        if (yr !== 1 && yr % xStep !== 0 && yr !== years) continue;
        const x = pad.left + (yr - 0.5) * slotW;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, baseY);
        ctx.lineTo(Math.round(x) + 0.5, baseY + 4);
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.fillText(`Yr ${yr}`, x, baseY + (compact ? 7 : 11));
      }
    } else {
      for (let yr = 0; yr <= years; yr += xStep) {
        const x = this._yearToX(yr);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, baseY);
        ctx.lineTo(Math.round(x) + 0.5, baseY + 4);
        ctx.stroke();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.fillText(yr === 0 ? (compact ? '0' : 'Start') : `Yr ${yr}`, x, baseY + (compact ? 7 : 11));
      }
    }
  }

  _drawTrajectoryView(ctx) {
    const pad = this._getPadding();
    const plotW = this.width - pad.left - pad.right;
    const plotH = this.height - pad.top - pad.bottom;
    const baseY = pad.top + plotH;
    const years = this.sim.params.years;

    const maxIdxFloat = this.revealProgress * CURVE_SAMPLES;
    const maxIdx = Math.max(1, Math.min(CURVE_SAMPLES, Math.floor(maxIdxFloat)));
    const frac = maxIdxFloat - Math.floor(maxIdxFloat);

    const getTip = (arr) => {
      if (maxIdx >= CURVE_SAMPLES) return { x: pad.left + plotW, val: arr[CURVE_SAMPLES] };
      const i0 = Math.floor(maxIdxFloat);
      const i1 = Math.min(CURVE_SAMPLES, i0 + 1);
      const val = arr[i0] + (arr[i1] - arr[i0]) * frac;
      const x = pad.left + (maxIdxFloat / CURVE_SAMPLES) * plotW;
      return { x, val };
    };

    const tipTotal = getTip(this.dispTotal);
    const tipContrib = getTip(this.dispContrib);

    // 1. MONTE CARLO VOLATILITY FAN & REALISTIC SPAGHETTI PATHS (if active)
    if (this.mcAlpha > 0.015) {
      this._drawMonteCarloLayer(ctx, pad, plotW, baseY, years, maxIdx, maxIdxFloat, getTip);
    }

    // 2. GHOST BASELINE COMPARISON (if pinned)
    if (this.baselineSim) {
      this._drawBaselineGhost(ctx, pad, plotW, baseY, years, maxIdxFloat, tipTotal);
    }

    // 3. COMPOUND GROWTH BAND (soften slightly when Monte Carlo fan is active so paths shine)
    const bandDim = 1 - this.mcAlpha * 0.42;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispTotal[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipTotal.x, this._valToY(tipTotal.val));
      ctx.lineTo(tipContrib.x, this._valToY(tipContrib.val));
    }
    for (let i = maxIdx; i >= 0; i--) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispContrib[i]);
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    const growthGrad = ctx.createLinearGradient(0, pad.top, 0, baseY);
    growthGrad.addColorStop(0, `rgba(252, 211, 77, ${0.42 * bandDim})`);
    growthGrad.addColorStop(0.45, `rgba(245, 158, 11, ${0.22 * bandDim})`);
    growthGrad.addColorStop(1, `rgba(180, 83, 9, ${0.05 * bandDim})`);
    ctx.fillStyle = growthGrad;
    ctx.fill();

    // Ambient golden micro-sparks clipped strictly inside the compound growth band
    if (this.sim.params.returnRate > 0.25) {
      ctx.clip();
      for (const p of this.particles) {
        if (p.u > this.revealProgress) continue;
        const sIdx = p.u * CURVE_SAMPLES;
        const i0 = Math.floor(sIdx);
        const i1 = Math.min(CURVE_SAMPLES, i0 + 1);
        const t = sIdx - i0;
        const totVal = this.dispTotal[i0] + (this.dispTotal[i1] - this.dispTotal[i0]) * t;
        const conVal = this.dispContrib[i0] + (this.dispContrib[i1] - this.dispContrib[i0]) * t;
        const bandHeightPx = this._valToY(conVal) - this._valToY(totVal);
        if (bandHeightPx < 18) continue;

        const px = pad.left + p.u * plotW + Math.sin(this.time * 1.4 + p.phase) * 5;
        const py = this._valToY(conVal) - p.v * bandHeightPx;
        const lifeAlpha = Math.sin(p.v * Math.PI) * p.alpha * 0.6 * bandDim;

        ctx.fillStyle = `rgba(254, 240, 138, ${lifeAlpha})`;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 4. CONTRIBUTIONS BAND (bottom cyan layer)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pad.left, baseY);
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispContrib[i]);
      ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipContrib.x, this._valToY(tipContrib.val));
    }
    ctx.lineTo(tipContrib.x, baseY);
    ctx.closePath();

    const contribGrad = ctx.createLinearGradient(0, this._valToY(this.dispContrib[CURVE_SAMPLES]), 0, baseY);
    contribGrad.addColorStop(0, 'rgba(56, 189, 248, 0.30)');
    contribGrad.addColorStop(1, 'rgba(2, 132, 199, 0.03)');
    ctx.fillStyle = contribGrad;
    ctx.fill();
    ctx.restore();

    // 5. CONTRIBUTIONS SEAM STROKE + PROMOTION STEP DIAMONDS
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispContrib[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipContrib.x, this._valToY(tipContrib.val));
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();

    // Draw promotion markers along the Contributions curve when promotions are enabled
    if (this.sim.promotionYears && this.sim.promotionYears.length > 0) {
      this._drawPromotionMarkers(ctx, years, baseY);
    }

    // 6. LUMINOUS TOTAL WEALTH CURVE (Expected Path)
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispTotal[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipTotal.x, this._valToY(tipTotal.val));
    }

    const lineGrad = ctx.createLinearGradient(pad.left, baseY, pad.left + plotW, pad.top);
    lineGrad.addColorStop(0, '#38BDF8');
    lineGrad.addColorStop(0.35, '#F59E0B');
    lineGrad.addColorStop(1, '#FEF08A');

    ctx.shadowColor = 'rgba(251, 191, 36, 0.55)';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 7. MILESTONE BEACONS (Tipping Point, $1M+, Financial Freedom)
    this._drawMilestones(ctx, pad, baseY, years);

    // 8. PULSING ENDPOINT BEACON + RIGHT-MARGIN VALUE TAGS (Smart non-overlapping!)
    const tipY = this._valToY(tipTotal.val);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.4);

    ctx.save();
    ctx.beginPath();
    ctx.arc(tipTotal.x, tipY, 7 + pulse * 5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(252, 211, 77, ${0.22 - pulse * 0.14})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(tipTotal.x, tipY, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF08A';
    ctx.shadowColor = '#F59E0B';
    ctx.shadowBlur = 12;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(tipTotal.x, tipY, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();

    // Draw right-margin endpoint tags (Main, Contributions, + P90 / P10 if Monte Carlo active)
    this._drawRightMarginLabels(ctx, pad, baseY, tipTotal, tipContrib);

    // 9. TIME-LAPSE SWEEP BEAM
    if (this.isPlaying && this.revealProgress < 0.995) {
      ctx.save();
      const beamGrad = ctx.createLinearGradient(0, pad.top, 0, baseY);
      beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.05)');
      beamGrad.addColorStop(0.5, 'rgba(252, 211, 77, 0.45)');
      beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0.15)');
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tipTotal.x, pad.top);
      ctx.lineTo(tipTotal.x, baseY);
      ctx.stroke();
      ctx.restore();
    }

    // 10. INTERACTIVE HOVER LASER CROSSHAIR
    if (this.hoverAlpha > 0.02) {
      this._drawHoverCrosshair(ctx, pad, plotW, baseY);
    }
  }

  _drawMonteCarloLayer(ctx, pad, plotW, baseY, years, maxIdx, maxIdxFloat, getTip) {
    const a = this.mcAlpha;
    const tipP90 = getTip(this.dispP90);
    const tipP75 = getTip(this.dispP75);
    const tipP50 = getTip(this.dispP50);
    const tipP25 = getTip(this.dispP25);
    const tipP10 = getTip(this.dispP10);

    ctx.save();
    ctx.globalAlpha = a;

    // A. Outer P10–P90 Volatility Cone
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP90[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipP90.x, this._valToY(tipP90.val));
      ctx.lineTo(tipP10.x, this._valToY(tipP10.val));
    }
    for (let i = maxIdx; i >= 0; i--) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP10[i]);
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    const outerGrad = ctx.createLinearGradient(0, pad.top, 0, baseY);
    outerGrad.addColorStop(0, 'rgba(52, 211, 153, 0.14)');
    outerGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.11)');
    outerGrad.addColorStop(1, 'rgba(251, 113, 133, 0.13)');
    ctx.fillStyle = outerGrad;
    ctx.fill();

    // B. Inner P25–P75 Core Interquartile Band
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP75[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) {
      ctx.lineTo(tipP75.x, this._valToY(tipP75.val));
      ctx.lineTo(tipP25.x, this._valToY(tipP25.val));
    }
    for (let i = maxIdx; i >= 0; i--) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP25[i]);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(251, 191, 36, 0.11)';
    ctx.fill();

    // C. 18 Gossamer Realistic Individual Market Trajectories ("Spaghetti" paths)
    if (this.sim.mc && this.sim.mc.samplePaths) {
      const paths = this.sim.mc.samplePaths;
      const medianFinal = this.sim.mc.final.p50;
      const revealedYears = this.revealProgress * years;

      // Clip paths strictly inside plot area so extreme outliers never bleed outside
      ctx.save();
      ctx.beginPath();
      ctx.rect(pad.left, pad.top - 8, plotW + 2, baseY - pad.top + 10);
      ctx.clip();

      for (let p = 0; p < paths.length; p++) {
        const arr = paths[p];
        const endVal = arr[years];
        ctx.beginPath();
        const maxYr = Math.min(years, Math.floor(revealedYears));
        for (let y = 0; y <= maxYr; y++) {
          const x = this._yearToX(y);
          const py = this._valToY(arr[y]);
          if (y === 0) ctx.moveTo(x, py);
          else ctx.lineTo(x, py);
        }
        if (maxYr < years && revealedYears > maxYr) {
          const t = revealedYears - maxYr;
          const interpVal = arr[maxYr] + (arr[maxYr + 1] - arr[maxYr]) * t;
          ctx.lineTo(this._yearToX(revealedYears), this._valToY(interpVal));
        }

        // Subtly tint bull paths emerald-gold and bear paths rose-coral
        if (endVal >= medianFinal * 1.35) {
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.26)';
        } else if (endVal <= medianFinal * 0.65) {
          ctx.strokeStyle = 'rgba(251, 113, 133, 0.28)';
        } else {
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.20)';
        }
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      ctx.restore();
    }

    // D. P90 (Lucky Bull) Top Frontier Line
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP90[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) ctx.lineTo(tipP90.x, this._valToY(tipP90.val));
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.stroke();

    // E. P10 (Unlucky Bear) Bottom Frontier Line
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP10[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) ctx.lineTo(tipP10.x, this._valToY(tipP10.val));
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.stroke();

    // F. P50 Median Line (subtle dashed white-gold to illustrate volatility drag vs smooth average)
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispP50[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (maxIdx < CURVE_SAMPLES) ctx.lineTo(tipP50.x, this._valToY(tipP50.val));
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawPromotionMarkers(ctx, years, baseY) {
    const revealedYear = this.revealProgress * years;
    ctx.save();

    // Pick a promotion marker with comfortable vertical clearance above the X-axis to carry the label
    const visiblePromos = this.sim.promotionYears.filter((yr) => yr <= revealedYear);
    let labelYr = null;
    for (let i = visiblePromos.length - 1; i >= 0; i--) {
      const yr = visiblePromos[i];
      const pt = this.sim.points[yr];
      if (!pt) continue;
      const py = this._valToY(pt.contributed);
      if (baseY - py >= 34 && yr <= years - 3) {
        labelYr = yr;
        break;
      }
    }
    if (labelYr === null && visiblePromos.length > 0) {
      labelYr = visiblePromos[visiblePromos.length - 1];
    }

    visiblePromos.forEach((yr) => {
      const pt = this.sim.points[yr];
      if (!pt) return;
      const x = this._yearToX(yr);
      const y = this._valToY(pt.contributed);

      // Luminous violet diamond marker on the Contributions seam
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#C4B5FD';
      ctx.shadowColor = 'rgba(167, 139, 250, 0.75)';
      ctx.shadowBlur = 8;
      ctx.fillRect(-3.4, -3.4, 6.8, 6.8);
      ctx.restore();

      if (yr === labelYr && !this._isCompact()) {
        const tag = `↑ +${this.sim.params.promoBump}% promo`;
        ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
        const tw = ctx.measureText(tag).width;
        const bx = x - tw / 2 - 6;
        // Place neatly inside the cyan band below the seam when room permits, never touching the X-axis
        const by = baseY - y >= 34 ? y + 10 : Math.min(baseY - 24, y - 28);

        this._roundRect(ctx, bx, by, tw + 12, 19, 6);
        ctx.fillStyle = 'rgba(15, 18, 32, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#DDD6FE';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, x, by + 10);
      }
    });

    ctx.restore();
  }

  _drawRightMarginLabels(ctx, pad, baseY, tipTotal, tipContrib) {
    const compact = this._isCompact();
    ctx.save();
    const labelX = Math.min(this.width - (compact ? 56 : 82), tipTotal.x + (compact ? 8 : 11));
    const placedY = [];

    const tryPlaceY = (desiredY, minGap = compact ? 20 : 24) => {
      let y = Math.max(pad.top + 8, Math.min(baseY - 10, desiredY));
      for (const py of placedY) {
        if (Math.abs(y - py) < minGap) {
          y = y >= py ? py + minGap : py - minGap;
        }
      }
      y = Math.max(pad.top + 6, Math.min(baseY - 8, y));
      placedY.push(y);
      return y;
    };

    // 1. Primary Expected Wealth pill (always highest priority)
    const endLabel = formatCompactUSD(tipTotal.val, compact ? 1 : 2);
    ctx.font = compact ? '700 10px "JetBrains Mono", monospace' : '700 11.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const mainY = tryPlaceY(this._valToY(tipTotal.val));
    const tw = ctx.measureText(endLabel).width;

    this._roundRect(ctx, labelX - 4, mainY - (compact ? 9.5 : 11.5), tw + 8, compact ? 19 : 23, 6);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(252, 211, 77, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#FEF08A';
    ctx.fillText(endLabel, labelX, mainY + 0.5);

    // 2. Monte Carlo P90 & P10 tags when active
    if (this.mcAlpha > 0.25 && this.revealProgress > 0.85) {
      ctx.save();
      ctx.globalAlpha = this.mcAlpha;
      ctx.font = compact ? '600 9px "JetBrains Mono", monospace' : '600 10.5px "JetBrains Mono", monospace';

      const p90Val = this.dispP90[CURVE_SAMPLES];
      const p90Y = tryPlaceY(this._valToY(p90Val), compact ? 18 : 22);
      ctx.fillStyle = '#6EE7B7';
      ctx.fillText(compact ? formatCompactUSD(p90Val, 1) : `P90 ${formatCompactUSD(p90Val, 1)}`, labelX - 1, p90Y);

      const p10Val = this.dispP10[CURVE_SAMPLES];
      const p10Y = tryPlaceY(this._valToY(p10Val), compact ? 18 : 22);
      ctx.fillStyle = '#FDA4AF';
      ctx.fillText(compact ? formatCompactUSD(p10Val, 1) : `P10 ${formatCompactUSD(p10Val, 1)}`, labelX - 1, p10Y);
      ctx.restore();
    }

    // 3. Contributions label (cyan) if room permits
    if (this.revealProgress > 0.92) {
      const rawCY = this._valToY(tipContrib.val);
      const tooClose = placedY.some((py) => Math.abs(rawCY - py) < (compact ? 17 : 20));
      if (!tooClose) {
        ctx.font = compact ? '600 9px "JetBrains Mono", monospace' : '600 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.fillText(formatCompactUSD(tipContrib.val, compact ? 0 : 1), labelX, rawCY);
      }
    }

    ctx.restore();
  }

  _drawBaselineGhost(ctx, pad, plotW, baseY, years, maxIdxFloat, tipTotal) {
    const bYears = this.baselineSim.params.years;
    const maxIdx = Math.max(1, Math.min(CURVE_SAMPLES, Math.floor(maxIdxFloat)));

    const getBaselineAtIdx = (idx) => {
      const yr = (idx / CURVE_SAMPLES) * years;
      return sampleSimulationAt(this.baselineSim, Math.min(yr, bYears)).balance;
    };

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(this.dispTotal[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = maxIdx; i >= 0; i--) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(getBaselineAtIdx(i));
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    const endBase = getBaselineAtIdx(CURVE_SAMPLES);
    const isHigher = this.dispTotal[CURVE_SAMPLES] >= endBase;
    ctx.fillStyle = isHigher ? 'rgba(167, 139, 250, 0.11)' : 'rgba(251, 113, 133, 0.11)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i <= maxIdx; i++) {
      const x = pad.left + (i / CURVE_SAMPLES) * plotW;
      const y = this._valToY(getBaselineAtIdx(i));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.shadowColor = 'rgba(167, 139, 250, 0.45)';
    ctx.shadowBlur = 10;
    ctx.stroke();

    const bEndY = this._valToY(getBaselineAtIdx(maxIdx));
    const bEndX = pad.left + (maxIdx / CURVE_SAMPLES) * plotW;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(bEndX, bEndY, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#C4B5FD';
    ctx.fill();

    if (this.revealProgress > 0.9 && Math.abs(bEndY - this._valToY(tipTotal.val)) > 26 && this.mcAlpha < 0.3) {
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#C4B5FD';
      ctx.fillText(formatCompactUSD(endBase, 2), Math.min(this.width - 80, bEndX + 11), bEndY);
    }
    ctx.restore();
  }

  _drawMilestones(ctx, pad, baseY, years) {
    const plotW = this.width - pad.left - pad.right;
    const revealedYear = this.revealProgress * years;
    const items = [];

    if (this.sim.fiYear !== null && this.sim.fiYear <= revealedYear && this.sim.fiYear >= 1) {
      const sample = sampleSimulationAt(this.sim, this.sim.fiYear);
      items.push({
        type: 'fi',
        year: this.sim.fiYear,
        x: this._yearToX(this.sim.fiYear),
        y: this._valToY(sample.balance),
        label: `Freedom · Yr ${this.sim.fiYear.toFixed(1)}`,
        color: '#34D399',
        bg: 'rgba(16, 185, 129, 0.16)',
        border: 'rgba(52, 211, 153, 0.5)',
        priority: 3,
      });
    }

    if (this.sim.crossoverYear !== null && this.sim.crossoverYear <= revealedYear && this.sim.crossoverYear >= 1.5 && this.sim.crossoverYear <= years - 1) {
      const sample = sampleSimulationAt(this.sim, this.sim.crossoverYear);
      items.push({
        type: 'crossover',
        year: this.sim.crossoverYear,
        x: this._yearToX(this.sim.crossoverYear),
        y: this._valToY(sample.balance),
        label: `Tipping Point · Yr ${Math.round(this.sim.crossoverYear)}`,
        color: '#FCD34D',
        bg: 'rgba(245, 158, 11, 0.16)',
        border: 'rgba(252, 211, 77, 0.45)',
        priority: 2,
      });
    }

    const headlineTarget = this.sim.final.balance >= 14_000_000 ? 5_000_000 : 1_000_000;
    const msYear = this.sim.milestones[headlineTarget];
    if (msYear !== undefined && msYear <= revealedYear && msYear >= 1.5 && msYear <= years - 0.8) {
      const sample = sampleSimulationAt(this.sim, msYear);
      items.push({
        type: 'dollar',
        year: msYear,
        x: this._yearToX(msYear),
        y: this._valToY(sample.balance),
        label: `${headlineTarget === 5_000_000 ? '$5M' : '$1M'} · Yr ${msYear.toFixed(1)}`,
        color: '#F8FAFC',
        bg: 'rgba(255, 255, 255, 0.11)',
        border: 'rgba(255, 255, 255, 0.32)',
        priority: 1,
      });
    }

    items.sort((a, b) => b.priority - a.priority);

    const compact = this._isCompact();
    const placedBoxes = [];
    ctx.save();
    ctx.font = compact ? '600 9.5px "Plus Jakarta Sans", sans-serif' : '600 11px "Plus Jakarta Sans", sans-serif';

    for (const item of items) {
      if (item.type === 'fi') {
        ctx.save();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(item.x, item.y + 6);
        ctx.lineTo(item.x, baseY);
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(item.x, item.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.shadowColor = item.color;
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(item.x, item.y, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#07090E';
      ctx.fill();

      const tw = ctx.measureText(item.label).width;
      const pillW = tw + 16;
      const pillH = 22;

      const candidates = [
        { bx: item.x - pillW / 2, by: item.y - 34 },
        { bx: item.x - pillW - 10, by: item.y - 26 },
        { bx: item.x + 10, by: item.y - 34 },
        { bx: item.x - pillW / 2, by: item.y - 62 },
        { bx: item.x - pillW / 2, by: item.y + 16 },
      ];

      let chosen = null;
      for (const c of candidates) {
        const clampedX = Math.max(pad.left + 4, Math.min(pad.left + plotW - pillW - 4, c.bx));
        const clampedY = Math.max(pad.top + 2, Math.min(baseY - pillH - 6, c.by));
        const box = { x: clampedX, y: clampedY, w: pillW, h: pillH };

        const overlaps = placedBoxes.some(
          (b) =>
            box.x < b.x + b.w + 8 &&
            box.x + box.w + 8 > b.x &&
            box.y < b.y + b.h + 6 &&
            box.y + box.h + 6 > b.y
        );
        if (!overlaps) {
          chosen = box;
          break;
        }
      }

      if (chosen) {
        const stemStartY = chosen.y < item.y ? chosen.y + chosen.h : chosen.y;
        const stemBlocked = placedBoxes.some(
          (b) =>
            item.x >= b.x - 4 &&
            item.x <= b.x + b.w + 4 &&
            b.y >= Math.min(stemStartY, item.y) &&
            b.y + b.h <= Math.max(stemStartY, item.y)
        );
        placedBoxes.push(chosen);

        if (!stemBlocked) {
          ctx.strokeStyle = item.border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(item.x, chosen.y < item.y ? item.y - 5 : item.y + 5);
          ctx.lineTo(chosen.x + chosen.w / 2, stemStartY);
          ctx.stroke();
        }

        this._roundRect(ctx, chosen.x, chosen.y, chosen.w, chosen.h, 7);
        ctx.fillStyle = 'rgba(10, 14, 24, 0.88)';
        ctx.fill();
        ctx.fillStyle = item.bg;
        ctx.fill();
        ctx.strokeStyle = item.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = item.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.label, chosen.x + chosen.w / 2, chosen.y + chosen.h / 2 + 0.5);
      }
    }
    ctx.restore();
  }

  _drawHoverCrosshair(ctx, pad, plotW, baseY) {
    const years = this.sim.params.years;
    const yearFloat = this.smoothHoverNormX * years;
    const x = pad.left + this.smoothHoverNormX * plotW;

    const sample = sampleSimulationAt(this.sim, yearFloat);
    const yTotal = this._valToY(sample.balance);
    const yContrib = this._valToY(sample.contributed);

    ctx.save();
    ctx.globalAlpha = this.hoverAlpha;

    const grad = ctx.createLinearGradient(0, pad.top, 0, baseY);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, baseY);
    ctx.stroke();

    // Monte Carlo P90 & P10 vertical range nodes on crosshair
    if (sample.mc && this.mcAlpha > 0.2) {
      const y90 = this._valToY(sample.mc.p90);
      const y10 = this._valToY(sample.mc.p10);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.35)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y90);
      ctx.lineTo(x, y10);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y90, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#34D399';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y10, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#FB7185';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(x, yContrib, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, yContrib, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#07090E';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, yTotal, 9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(252, 211, 77, 0.25)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, yTotal, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF08A';
    ctx.shadowColor = '#F59E0B';
    ctx.shadowBlur = 12;
    ctx.fill();

    if (this.baselineSim) {
      const bSample = sampleSimulationAt(this.baselineSim, Math.min(yearFloat, this.baselineSim.params.years));
      const yBase = this._valToY(bSample.balance);
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(x, yBase, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#C4B5FD';
      ctx.fill();
    }

    ctx.restore();
  }

  _drawCashflowView(ctx) {
    const pad = this._getPadding();
    const plotW = this.width - pad.left - pad.right;
    const plotH = this.height - pad.top - pad.bottom;
    const baseY = pad.top + plotH;
    const years = this.sim.params.years;

    const slotW = plotW / years;
    const barW = Math.max(4, Math.min(26, slotW * 0.64));
    const hoveredYear = this.hoverAlpha > 0.05 ? Math.max(1, Math.min(years, Math.round(this.smoothHoverNormX * years))) : -1;

    const hasCareerGrowth = this.sim.params.annualRaise > 0 || this.sim.params.promoBump > 0;
    const firstSalaryY = this._valToY(this.dispAnnualSalary[1] || this.sim.params.salary);

    // Draw stacked animated bars (Contributions bottom cyan + Annual Compound Return top gold)
    for (let y = 1; y <= years; y++) {
      const barReveal = Math.max(0, Math.min(1, (this.revealProgress * years - (y - 1)) * 1.4));
      if (barReveal <= 0) continue;

      const cx = pad.left + (y - 0.5) * slotW;
      const x = cx - barW / 2;

      const cVal = this.dispAnnualContrib[y] * barReveal;
      const gVal = this.dispAnnualGrowth[y] * barReveal;

      const yContribTop = this._valToY(cVal);
      const yTotalTop = this._valToY(cVal + gVal);
      const hContrib = Math.max(0, baseY - yContribTop);
      const hGrowth = Math.max(0, yContribTop - yTotalTop);

      const isHovered = y === hoveredYear;
      const isPromo = this.sim.points[y] && this.sim.points[y].isPromotion;

      if (hContrib > 0.5) {
        const cGrad = ctx.createLinearGradient(0, yContribTop, 0, baseY);
        cGrad.addColorStop(0, isHovered ? '#7DD3FC' : isPromo ? '#A78BFA' : '#38BDF8');
        cGrad.addColorStop(1, isPromo ? 'rgba(109, 40, 217, 0.55)' : 'rgba(2, 132, 199, 0.55)');
        ctx.fillStyle = cGrad;
        this._roundRect(ctx, x, yContribTop, barW, hContrib, hGrowth > 2 ? 2 : 5);
        ctx.fill();
      }

      if (hGrowth > 0.5) {
        const gGrad = ctx.createLinearGradient(0, yTotalTop, 0, yContribTop);
        gGrad.addColorStop(0, isHovered ? '#FEF08A' : '#FCD34D');
        gGrad.addColorStop(1, '#D97706');
        ctx.save();
        if (isHovered) {
          ctx.shadowColor = 'rgba(252, 211, 77, 0.55)';
          ctx.shadowBlur = 14;
        }
        ctx.fillStyle = gGrad;
        this._roundRect(ctx, x, yTotalTop, barW, Math.max(1, hGrowth - 1.5), 5);
        ctx.fill();
        ctx.restore();
      }
    }

    // Draw Annual Salary reference curve (flat when constant, stepped/rising when raises/promotions active!)
    ctx.save();
    ctx.beginPath();
    for (let y = 1; y <= years; y++) {
      const cx = pad.left + (y - 0.5) * slotW;
      const sy = this._valToY(this.dispAnnualSalary[y]);
      if (y === 1) ctx.moveTo(pad.left, sy);
      ctx.lineTo(cx, sy);
      if (y === years) ctx.lineTo(pad.left + plotW, sy);
    }
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (firstSalaryY >= pad.top && firstSalaryY <= baseY - 12) {
      const tag = hasCareerGrowth
        ? `Salary (${formatCompactUSD(this.sim.params.salary, 0)} → ${formatCompactUSD(this.sim.finalSalary, 0)})`
        : `Annual Salary (${formatCompactUSD(this.sim.params.salary, 0)})`;
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(tag).width;
      const badgeY = Math.max(pad.top + 4, firstSalaryY - 24);
      this._roundRect(ctx, pad.left + 10, badgeY, tw + 14, 20, 6);
      ctx.fillStyle = 'rgba(13, 18, 30, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.48)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#93C5FD';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, pad.left + 17, badgeY + 10.5);
    }
    ctx.restore();

    // Highlight Tipping Point year marker in Cashflow view
    if (this.sim.crossoverYear && this.sim.crossoverYear <= years * this.revealProgress) {
      const cy = Math.min(years, Math.max(1, Math.round(this.sim.crossoverYear)));
      const cx = pad.left + (cy - 0.5) * slotW;
      const topY = this._valToY(this.dispAnnualContrib[cy] + this.dispAnnualGrowth[cy]);

      ctx.save();
      const label = `Returns beat savings (Yr ${cy})`;
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(label).width;
      const bx = Math.max(pad.left + 8, Math.min(pad.left + plotW - tw - 20, cx - tw / 2 - 8));
      let by = Math.max(pad.top + 4, topY - 40);

      if (bx < pad.left + 210 && Math.abs(by - (firstSalaryY - 24)) < 32) {
        by = Math.max(pad.top + 4, firstSalaryY - 54);
      }

      ctx.strokeStyle = 'rgba(252, 211, 77, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, topY - 4);
      ctx.lineTo(cx, by + 22);
      ctx.stroke();

      this._roundRect(ctx, bx, by, tw + 16, 22, 7);
      ctx.fillStyle = 'rgba(13, 18, 30, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.5)';
      ctx.stroke();

      ctx.fillStyle = '#FCD34D';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 8, by + 11.5);
      ctx.restore();
    }

    // Final-year annual snowball callout on the right margin
    if (this.revealProgress > 0.92) {
      const compact = this._isCompact();
      const finalGrowth = this.dispAnnualGrowth[years];
      const finalContrib = this.dispAnnualContrib[years];
      const topY = this._valToY(finalContrib + finalGrowth);
      const labelX = pad.left + plotW + (compact ? 6 : 10);

      ctx.save();
      const gTag = compact ? `+${formatCompactUSD(finalGrowth, 0)}` : `+${formatCompactUSD(finalGrowth, 0)}/yr`;
      ctx.font = compact ? '700 9.5px "JetBrains Mono", monospace' : '700 11.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(gTag).width;
      const clampedY = Math.max(pad.top + 12, Math.min(baseY - 24, topY + 10));

      this._roundRect(ctx, labelX - 3, clampedY - (compact ? 9.5 : 12), tw + 8, compact ? 19 : 24, 6);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#FEF08A';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(gTag, labelX + 1, clampedY + 0.5);

      const cY = this._valToY(finalContrib * 0.5);
      if (Math.abs(cY - clampedY) > 22) {
        ctx.font = compact ? '600 9px "JetBrains Mono", monospace' : '600 10.5px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.fillText(compact ? formatCompactUSD(finalContrib, 0) : `${formatCompactUSD(finalContrib, 0)}/yr`, labelX, cY);
      }
      ctx.restore();
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
