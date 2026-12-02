import {
  PRESETS,
  simulateWealth,
  estimateVolatility,
  formatCompactUSD,
  formatFullUSD,
  getReturnContext,
} from './math.js?v=20261202c';
import { WealthRenderer } from './renderer.js?v=20261202c';
import { sound } from './audio.js?v=20261202c';

// Core simulation parameters (mutable state)
const state = {
  salary: 85000,
  savingsRate: 20,
  returnRate: 8.0,
  startingBalance: 0,
  years: 30,
  // Advanced career & volatility parameters
  annualRaise: 0,
  promoBump: 0,
  promoEvery: 5,
  monteCarlo: false,
  mcSeed: 42,
  // UI state
  activePreset: 'builder',
  activeDeckTab: 'overview',
  baselineSim: null,
  baselineName: '',
  cinemaMode: false,
  isScrubbingReplay: false,
};

// Spring-animated displayed telemetry numbers for butter-smooth rolling counters
const kpiSpring = {
  total: { val: 0, target: 0 },
  contrib: { val: 0, target: 0 },
  growth: { val: 0, target: 0 },
  passive: { val: 0, target: 0 },
  multiplier: { val: 1, target: 1 },
  growthShare: { val: 0.5, target: 0.5 },
  initialized: false,
};

let tweenJob = null;

// DOM references
const els = {
  appShell: document.getElementById('appShell'),
  orbGold: document.getElementById('orbGold'),
  orbCyan: document.getElementById('orbCyan'),
  presetBar: document.getElementById('presetBar'),

  sliderSalary: document.getElementById('sliderSalary'),
  inputSalary: document.getElementById('inputSalary'),
  metaSalary: document.getElementById('metaSalary'),
  salaryChips: document.getElementById('salaryChips'),

  sliderSavings: document.getElementById('sliderSavings'),
  inputSavings: document.getElementById('inputSavings'),
  metaSavingsAmt: document.getElementById('metaSavingsAmt'),
  metaExpenses: document.getElementById('metaExpenses'),

  sliderReturn: document.getElementById('sliderReturn'),
  inputReturn: document.getElementById('inputReturn'),
  returnContext: document.getElementById('returnContext'),
  metaDoubling: document.getElementById('metaDoubling'),

  sliderStart: document.getElementById('sliderStart'),
  inputStart: document.getElementById('inputStart'),
  startChips: document.getElementById('startChips'),
  metaStartImpact: document.getElementById('metaStartImpact'),

  // Deck tabs & panes
  tabOverview: document.getElementById('tabOverview'),
  tabAdvanced: document.getElementById('tabAdvanced'),
  advActiveDot: document.getElementById('advActiveDot'),
  paneOverview: document.getElementById('paneOverview'),
  paneAdvanced: document.getElementById('paneAdvanced'),

  // Advanced controls
  sliderRaise: document.getElementById('sliderRaise'),
  valRaise: document.getElementById('valRaise'),
  metaFinalSalary: document.getElementById('metaFinalSalary'),
  sliderPromo: document.getElementById('sliderPromo'),
  valPromo: document.getElementById('valPromo'),
  promoCadence: document.getElementById('promoCadence'),
  mcVolSub: document.getElementById('mcVolSub'),
  toggleMcSide: document.getElementById('toggleMcSide'),
  btnReshuffleSide: document.getElementById('btnReshuffleSide'),

  // Overview stats
  growthRatioText: document.getElementById('growthRatioText'),
  ratioContrib: document.getElementById('ratioContrib'),
  ratioGrowth: document.getElementById('ratioGrowth'),
  pctContrib: document.getElementById('pctContrib'),
  pctGrowth: document.getElementById('pctGrowth'),

  msCrossover: document.getElementById('msCrossover'),
  msCrossoverDesc: document.getElementById('msCrossoverDesc'),
  msFreedom: document.getElementById('msFreedom'),
  msFreedomDesc: document.getElementById('msFreedomDesc'),

  // Telemetry header
  horizonNum: document.getElementById('horizonNum'),
  deltaBadge: document.getElementById('deltaBadge'),
  mcRangeBadge: document.getElementById('mcRangeBadge'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiContrib: document.getElementById('kpiContrib'),
  kpiGrowth: document.getElementById('kpiGrowth'),
  kpiMultiplier: document.getElementById('kpiMultiplier'),
  kpiPassive: document.getElementById('kpiPassive'),

  // Studio actions & toolbar
  btnBaseline: document.getElementById('btnBaseline'),
  baselineLabel: document.getElementById('baselineLabel'),
  legendBaseline: document.getElementById('legendBaseline'),
  legendBaselineText: document.getElementById('legendBaselineText'),
  btnClearBaseline: document.getElementById('btnClearBaseline'),
  legendMc: document.getElementById('legendMc'),

  btnMonteCarlo: document.getElementById('btnMonteCarlo'),
  mcToolbarSigma: document.getElementById('mcToolbarSigma'),
  btnReshuffle: document.getElementById('btnReshuffle'),

  btnPlay: document.getElementById('btnPlay'),
  playLabel: document.getElementById('playLabel'),
  btnSound: document.getElementById('btnSound'),
  soundIconOff: document.getElementById('soundIconOff'),
  soundIconOn: document.getElementById('soundIconOn'),
  btnCinema: document.getElementById('btnCinema'),

  viewTrajectory: document.getElementById('viewTrajectory'),
  viewCashflow: document.getElementById('viewCashflow'),
  horizonBtns: document.querySelectorAll('.hor-btn'),

  // Canvas & Hover tooltip
  canvas: document.getElementById('wealthCanvas'),
  canvasContainer: document.getElementById('canvasContainer'),
  hoverTooltip: document.getElementById('hoverTooltip'),
  ttYear: document.getElementById('ttYear'),
  ttShare: document.getElementById('ttShare'),
  ttTotal: document.getElementById('ttTotal'),
  ttContrib: document.getElementById('ttContrib'),
  ttGrowth: document.getElementById('ttGrowth'),
  ttSalaryRow: document.getElementById('ttSalaryRow'),
  ttSalary: document.getElementById('ttSalary'),
  ttAnnualGrowth: document.getElementById('ttAnnualGrowth'),
  ttPassive: document.getElementById('ttPassive'),
  ttMcBlock: document.getElementById('ttMcBlock'),
  ttMcP90: document.getElementById('ttMcP90'),
  ttMcP50: document.getElementById('ttMcP50'),
  ttMcP10: document.getElementById('ttMcP10'),
  ttBaselineRow: document.getElementById('ttBaselineRow'),
  ttBaselineDelta: document.getElementById('ttBaselineDelta'),
};

let currentSim = simulateWealth(state);

const renderer = new WealthRenderer(els.canvas, els.canvasContainer, {
  onHoverUpdate: updateHoverTooltip,
  onPlayStateChange: (playing) => {
    state.isScrubbingReplay = playing;
    els.playLabel.textContent = playing ? 'Playing…' : 'Replay';
    if (!playing) {
      els.horizonNum.textContent = String(state.years);
      syncSimulation(false);
    }
  },
  onRevealTick: (sample, currentYear) => {
    if (!sample) return;
    els.horizonNum.textContent = currentYear < 1 ? '1' : String(Math.min(state.years, Math.round(currentYear)));
    kpiSpring.total.target = sample.balance;
    kpiSpring.contrib.target = sample.contributed;
    kpiSpring.growth.target = sample.growth;
    kpiSpring.passive.target = sample.passiveIncome4Pct;
    kpiSpring.multiplier.target = sample.contributed > 0 ? sample.balance / sample.contributed : 1;
    kpiSpring.growthShare.target = sample.balance > 0 ? sample.growth / sample.balance : 0;
  },
  onMilestoneCross: (kind) => {
    if (kind === 'crossover') sound.playChime(440, 0.35);
    if (kind === '1m') sound.playChime(587.33, 0.45);
    if (kind === 'fi') sound.playChime(659.25, 0.6);
  },
});

function renderPresets() {
  els.presetBar.innerHTML = '';
  PRESETS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.className = 'preset-pill' + (state.activePreset === p.id ? ' active' : '');
    btn.dataset.presetId = p.id;
    btn.title = `${p.subtitle} — Press ${idx + 1}`;
    btn.innerHTML = `<span>${p.name}</span>`;
    btn.addEventListener('click', () => applyPreset(p));
    els.presetBar.appendChild(btn);
  });
}

function updatePresetHighlight() {
  const pills = els.presetBar.querySelectorAll('.preset-pill');
  pills.forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.presetId === state.activePreset);
  });
}

function applyPreset(preset) {
  state.activePreset = preset.id;
  updatePresetHighlight();
  sound.playChime(392, 0.3);

  if (renderer.isPlaying) renderer.stopReplay();
  if (tweenJob) cancelAnimationFrame(tweenJob);

  const start = {
    salary: state.salary,
    savingsRate: state.savingsRate,
    returnRate: state.returnRate,
  };
  const target = {
    salary: preset.salary,
    savingsRate: preset.savingsRate,
    returnRate: preset.returnRate,
  };
  const duration = 620;
  const t0 = performance.now();

  const step = (now) => {
    const raw = Math.min(1, (now - t0) / duration);
    const ease = 1 - Math.pow(1 - raw, 4);

    state.salary = Math.round((start.salary + (target.salary - start.salary) * ease) / 500) * 500;
    state.savingsRate = Math.round(start.savingsRate + (target.savingsRate - start.savingsRate) * ease);
    state.returnRate = Math.round((start.returnRate + (target.returnRate - start.returnRate) * ease) * 4) / 4;

    if (raw >= 1) {
      state.salary = target.salary;
      state.savingsRate = target.savingsRate;
      state.returnRate = target.returnRate;
      tweenJob = null;
    }

    syncInputsFromState();
    syncSimulation(false);

    if (raw < 1) {
      tweenJob = requestAnimationFrame(step);
    }
  };
  tweenJob = requestAnimationFrame(step);
}

function paintSliderTrack(slider, colorA, colorB) {
  const min = parseFloat(slider.min);
  const max = parseFloat(slider.max);
  const val = parseFloat(slider.value);
  const pct = ((val - min) / (max - min)) * 100;
  slider.style.background = `linear-gradient(90deg, ${colorA} 0%, ${colorB} ${pct}%, rgba(255,255,255,0.085) ${pct}%)`;
}

function syncInputsFromState() {
  els.sliderSalary.value = state.salary;
  if (document.activeElement !== els.inputSalary) {
    els.inputSalary.value = Math.round(state.salary).toLocaleString('en-US');
  }
  paintSliderTrack(els.sliderSalary, '#2563eb', '#60a5fa');

  els.sliderSavings.value = state.savingsRate;
  if (document.activeElement !== els.inputSavings) {
    els.inputSavings.value = String(Math.round(state.savingsRate));
  }
  paintSliderTrack(els.sliderSavings, '#0284c7', '#38bdf8');

  els.sliderReturn.value = state.returnRate;
  if (document.activeElement !== els.inputReturn) {
    els.inputReturn.value = state.returnRate.toFixed(state.returnRate % 1 === 0 ? 1 : 2);
  }
  paintSliderTrack(els.sliderReturn, '#d97706', '#fcd34d');

  els.sliderStart.value = Math.min(500000, state.startingBalance);
  if (document.activeElement !== els.inputStart) {
    els.inputStart.value = Math.round(state.startingBalance).toLocaleString('en-US');
  }
  paintSliderTrack(els.sliderStart, '#059669', '#34d399');

  els.startChips.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.val) === state.startingBalance);
  });

  // Advanced sliders & switches
  els.sliderRaise.value = state.annualRaise;
  els.valRaise.textContent = `${state.annualRaise.toFixed(1)}%`;
  paintSliderTrack(els.sliderRaise, '#059669', '#34d399');

  els.sliderPromo.value = state.promoBump;
  els.valPromo.textContent = `+${state.promoBump}%`;
  paintSliderTrack(els.sliderPromo, '#7c3aed', '#c4b5fd');

  els.promoCadence.querySelectorAll('.cad-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.every) === state.promoEvery);
  });

  // Monte Carlo switches
  els.toggleMcSide.classList.toggle('on', state.monteCarlo);
  els.toggleMcSide.setAttribute('aria-checked', String(state.monteCarlo));
  els.btnMonteCarlo.classList.toggle('active', state.monteCarlo);
  els.btnReshuffle.style.display = state.monteCarlo ? 'grid' : 'none';
  els.legendMc.style.display = state.monteCarlo ? 'inline-flex' : 'none';

  // Active dot on Advanced tab whenever any advanced feature is enabled
  const hasAdvanced = state.annualRaise > 0 || state.promoBump > 0 || state.monteCarlo;
  els.advActiveDot.style.display = hasAdvanced ? 'inline-block' : 'none';

  // Salary chips & horizon buttons
  els.salaryChips.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.val) === state.salary);
  });
  els.horizonBtns.forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.years) === state.years);
  });
}

function syncSimulation(snap = false) {
  currentSim = simulateWealth(state);
  renderer.setSimulation(currentSim, snap);

  const hasCareerGrowth = state.annualRaise > 0 || state.promoBump > 0;
  if (hasCareerGrowth) {
    els.metaSalary.textContent = `→ ${formatCompactUSD(currentSim.finalSalary, 0)} by Yr ${state.years}`;
    els.metaSalary.style.color = '#6ee7b7';
    els.metaFinalSalary.style.display = 'inline-block';
    els.metaFinalSalary.textContent = `Yr ${state.years}: ${formatCompactUSD(currentSim.finalSalary, 0)}`;
  } else {
    els.metaSalary.textContent = `${formatFullUSD(state.salary / 12)} / mo`;
    els.metaSalary.style.color = '';
    els.metaFinalSalary.style.display = 'none';
  }

  els.metaSavingsAmt.textContent = `${formatCompactUSD(currentSim.annualContribution, 1)}/yr · ${formatFullUSD(currentSim.monthlyContribution)}/mo`;
  els.metaExpenses.textContent = hasCareerGrowth
    ? `Starts at ${formatCompactUSD(currentSim.annualExpenses, 1)}/yr`
    : `Lives on ${formatCompactUSD(currentSim.annualExpenses, 1)}/yr`;

  els.returnContext.textContent = getReturnContext(state.returnRate);
  if (state.returnRate > 0.1) {
    const doubleYrs = (72 / state.returnRate).toFixed(1);
    els.metaDoubling.textContent = `Doubles every ${doubleYrs} yrs`;
  } else {
    els.metaDoubling.textContent = 'No compounding';
  }

  // Starting Balance solo compounding callout
  if (state.startingBalance > 0) {
    const seedFinal = state.startingBalance * Math.pow(1 + state.returnRate / 100 / 12, state.years * 12);
    els.metaStartImpact.textContent = `Grows to ${formatCompactUSD(seedFinal, 1)} alone`;
    els.metaStartImpact.style.color = '#6ee7b7';
  } else {
    els.metaStartImpact.textContent = 'Starting from scratch';
    els.metaStartImpact.style.color = '';
  }

  // Live implied volatility readouts (scales directly with return rate!)
  const sigma = estimateVolatility(state.returnRate);
  els.mcToolbarSigma.textContent = `σ ${sigma.toFixed(0)}%`;
  els.mcVolSub.textContent = `Implied σ = ${sigma.toFixed(1)}% (scales w/ return)`;

  // Narrative milestones
  if (currentSim.crossoverYear !== null) {
    els.msCrossover.textContent = `Year ${currentSim.crossoverYear.toFixed(1)}`;
    els.msCrossoverDesc.textContent = 'Returns outpace savings';
  } else {
    els.msCrossover.textContent = 'Not reached';
    els.msCrossoverDesc.textContent = state.returnRate <= 0 ? 'Requires positive return' : `Beyond ${state.years} years`;
  }

  if (currentSim.fiYear !== null) {
    if (currentSim.fiYear === 0) {
      els.msFreedom.textContent = 'Already Free';
      els.msFreedomDesc.textContent = `4% covers ${formatCompactUSD(currentSim.annualExpenses, 1)}/yr`;
    } else {
      els.msFreedom.textContent = `Year ${currentSim.fiYear.toFixed(1)}`;
      const yrIdx = Math.min(state.years, Math.max(1, Math.round(currentSim.fiYear)));
      const expAtFi = currentSim.points[yrIdx] ? currentSim.points[yrIdx].annualExpenses : currentSim.annualExpenses;
      els.msFreedomDesc.textContent = `Covers ${formatCompactUSD(expAtFi, 1)}/yr`;
    }
  } else if (currentSim.projectedFiYear !== null) {
    els.msFreedom.textContent = `Year ${currentSim.projectedFiYear.toFixed(0)}`;
    els.msFreedomDesc.textContent = `Target ${formatCompactUSD(currentSim.fiTarget, 1)}`;
  } else {
    els.msFreedom.textContent = '85+ yrs';
    els.msFreedomDesc.textContent = `Target ${formatCompactUSD(currentSim.fiTarget, 1)}`;
  }

  if (!state.isScrubbingReplay) {
    els.horizonNum.textContent = String(state.years);
  }
  updateBaselineDeltaBadge();
  updateMcRangeBadge();

  if (!state.isScrubbingReplay) {
    kpiSpring.total.target = currentSim.final.balance;
    kpiSpring.contrib.target = currentSim.final.contributed;
    kpiSpring.growth.target = currentSim.final.growth;
    kpiSpring.passive.target = currentSim.final.passiveIncome4Pct;
    kpiSpring.multiplier.target = currentSim.multiplier;
    kpiSpring.growthShare.target = currentSim.final.growthShare;

    if (snap || !kpiSpring.initialized) {
      kpiSpring.total.val = kpiSpring.total.target;
      kpiSpring.contrib.val = kpiSpring.contrib.target;
      kpiSpring.growth.val = kpiSpring.growth.target;
      kpiSpring.passive.val = kpiSpring.passive.target;
      kpiSpring.multiplier.val = kpiSpring.multiplier.target;
      kpiSpring.growthShare.val = kpiSpring.growthShare.target;
      kpiSpring.initialized = true;
      renderKpiDom();
    }
  }

  const gs = currentSim.final.growthShare;
  els.orbGold.style.opacity = String((0.14 + gs * 0.24).toFixed(3));
  els.orbGold.style.transform = `scale(${(0.88 + gs * 0.28).toFixed(3)})`;
  els.orbCyan.style.opacity = String((0.18 + (1 - gs) * 0.16).toFixed(3));
}

function updateMcRangeBadge() {
  if (!state.monteCarlo || !currentSim.mc) {
    els.mcRangeBadge.style.display = 'none';
    return;
  }
  const { p10, p90 } = currentSim.mc.final;
  els.mcRangeBadge.style.display = 'inline-flex';
  els.mcRangeBadge.textContent = `P10 ${formatCompactUSD(p10, 1)} — P90 ${formatCompactUSD(p90, 1)} · σ ${currentSim.volatility.toFixed(1)}%`;
}

function updateBaselineDeltaBadge() {
  if (!state.baselineSim) {
    els.deltaBadge.style.display = 'none';
    return;
  }

  const baseVal = state.baselineSim.final.balance;
  const diff = currentSim.final.balance - baseVal;
  const pct = baseVal > 0 ? (diff / baseVal) * 100 : 0;

  els.deltaBadge.style.display = 'inline-flex';
  if (Math.abs(diff) < 500) {
    els.deltaBadge.className = 'delta-badge neutral';
    els.deltaBadge.textContent = 'Matches Baseline';
  } else if (diff > 0) {
    els.deltaBadge.className = 'delta-badge positive';
    els.deltaBadge.textContent = `+${formatCompactUSD(diff, 2)} (+${pct.toFixed(0)}%) vs Baseline`;
  } else {
    els.deltaBadge.className = 'delta-badge negative';
    els.deltaBadge.textContent = `${formatCompactUSD(diff, 2)} (${pct.toFixed(0)}%) vs Baseline`;
  }
}

function renderKpiDom() {
  els.kpiTotal.textContent = formatFullUSD(kpiSpring.total.val);
  els.kpiContrib.textContent = formatFullUSD(kpiSpring.contrib.val);
  els.kpiGrowth.textContent = formatFullUSD(kpiSpring.growth.val);
  els.kpiMultiplier.textContent = `${kpiSpring.multiplier.val.toFixed(1)}×`;
  els.kpiPassive.innerHTML = `${formatFullUSD(kpiSpring.passive.val)}<small>/yr</small>`;

  const gPct = Math.max(0, Math.min(100, kpiSpring.growthShare.val * 100));
  const cPct = 100 - gPct;
  els.ratioContrib.style.width = `${cPct.toFixed(2)}%`;
  els.ratioGrowth.style.width = `${gPct.toFixed(2)}%`;
  els.pctContrib.textContent = `${Math.round(cPct)}%`;
  els.pctGrowth.textContent = `${Math.round(gPct)}%`;
  els.growthRatioText.textContent = `${Math.round(gPct)}% compounding`;
}

let lastKpiTick = performance.now();
function kpiLoop(now) {
  const dt = Math.min(0.05, (now - lastKpiTick) / 1000);
  lastKpiTick = now;

  const rate = 1 - Math.exp(-16 * dt);
  let dirty = false;

  for (const key of ['total', 'contrib', 'growth', 'passive', 'multiplier', 'growthShare']) {
    const item = kpiSpring[key];
    const diff = item.target - item.val;
    const snapTol = key === 'growthShare' || key === 'multiplier' ? 0.001 : Math.max(1.5, Math.abs(item.target) * 0.00015);
    if (Math.abs(diff) > snapTol) {
      item.val += diff * rate;
      dirty = true;
    } else if (item.val !== item.target) {
      item.val = item.target;
      dirty = true;
    }
  }

  if (dirty) renderKpiDom();
  requestAnimationFrame(kpiLoop);
}

function updateHoverTooltip(info) {
  if (!info.visible) {
    els.hoverTooltip.classList.remove('visible');
    return;
  }

  const { sample, baselineSample, hasCareerGrowth, x, y, width, height } = info;
  els.hoverTooltip.classList.add('visible');

  const yrDisplay = sample.year < 0.25 ? 'Start' : `Year ${Math.round(sample.year)}`;
  const gPct = sample.balance > 0 ? Math.round((sample.growth / sample.balance) * 100) : 0;

  els.ttYear.textContent = yrDisplay;
  els.ttShare.textContent = `${gPct}% compounding`;
  els.ttTotal.textContent = formatFullUSD(sample.balance);
  els.ttContrib.textContent = formatFullUSD(sample.contributed);
  els.ttGrowth.textContent = formatFullUSD(sample.growth);
  els.ttAnnualGrowth.textContent = `+${formatCompactUSD(sample.annualGrowth, 1)}/yr`;
  els.ttPassive.textContent = `${formatCompactUSD(sample.passiveIncome4Pct, 1)}/yr`;

  if (hasCareerGrowth) {
    els.ttSalaryRow.style.display = 'flex';
    els.ttSalary.textContent = `${formatCompactUSD(sample.salary, 1)}/yr`;
  } else {
    els.ttSalaryRow.style.display = 'none';
  }

  if (sample.mc) {
    els.ttMcBlock.style.display = 'block';
    els.ttMcP90.textContent = formatCompactUSD(sample.mc.p90, 2);
    els.ttMcP50.textContent = formatCompactUSD(sample.mc.p50, 2);
    els.ttMcP10.textContent = formatCompactUSD(sample.mc.p10, 2);
  } else {
    els.ttMcBlock.style.display = 'none';
  }

  if (baselineSample) {
    const diff = sample.balance - baselineSample.balance;
    els.ttBaselineRow.style.display = 'flex';
    const sign = diff >= 0 ? '+' : '';
    els.ttBaselineDelta.textContent = `${sign}${formatCompactUSD(diff, 2)}`;
    els.ttBaselineDelta.style.color = diff >= 0 ? '#6ee7b7' : '#fda4af';
  } else {
    els.ttBaselineRow.style.display = 'none';
  }

  const ttW = els.hoverTooltip.offsetWidth || 248;
  const ttH = els.hoverTooltip.offsetHeight || (186 + (sample.mc ? 72 : 0) + (hasCareerGrowth ? 22 : 0) + (baselineSample ? 24 : 0));
  const offset = width < 600 ? 12 : 22;
  let tx = x + offset;
  if (tx + ttW > width - 10) {
    tx = x - ttW - offset;
  }
  tx = Math.max(8, Math.min(width - ttW - 8, tx));

  let ty = Math.min(y - ttH * 0.42, height - ttH - 10);
  ty = Math.max(8, ty);

  els.hoverTooltip.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
}

function setDeckTab(tab) {
  state.activeDeckTab = tab;
  const isAdv = tab === 'advanced';
  els.tabOverview.classList.toggle('active', !isAdv);
  els.tabOverview.setAttribute('aria-selected', String(!isAdv));
  els.tabAdvanced.classList.toggle('active', isAdv);
  els.tabAdvanced.setAttribute('aria-selected', String(isAdv));
  els.paneOverview.classList.toggle('active', !isAdv);
  els.paneAdvanced.classList.toggle('active', isAdv);
}

function toggleMonteCarlo() {
  state.monteCarlo = !state.monteCarlo;
  if (state.monteCarlo && renderer.viewMode !== 'trajectory') {
    setViewMode('trajectory');
  }
  sound.playChime(state.monteCarlo ? 523.25 : 349.23, 0.3);
  syncInputsFromState();
  syncSimulation(false);
}

function reshuffleMonteCarlo() {
  if (!state.monteCarlo) {
    state.monteCarlo = true;
    if (renderer.viewMode !== 'trajectory') setViewMode('trajectory');
  }
  state.mcSeed = (state.mcSeed + 7919) % 1_000_000;
  sound.playTick(0.8);
  syncInputsFromState();
  syncSimulation(false);
}

function toggleBaseline() {
  if (state.baselineSim) clearBaseline();
  else pinBaseline();
}

function pinBaseline() {
  state.baselineSim = simulateWealth(state);
  const startPrefix = state.startingBalance > 0 ? `${formatCompactUSD(state.startingBalance, 0)} + ` : '';
  const sLabel = `${startPrefix}${formatCompactUSD(state.salary, 0)} · ${state.savingsRate}% · ${state.returnRate}%`;
  state.baselineName = sLabel;

  renderer.setBaseline(state.baselineSim);
  els.btnBaseline.classList.add('baseline-active');
  els.baselineLabel.textContent = 'Baseline Pinned';
  els.legendBaseline.style.display = 'inline-flex';
  els.legendBaselineText.textContent = `Baseline (${sLabel})`;
  updateBaselineDeltaBadge();
  sound.playChime(523.25, 0.32);
}

function clearBaseline() {
  state.baselineSim = null;
  state.baselineName = '';
  renderer.setBaseline(null);
  els.btnBaseline.classList.remove('baseline-active');
  els.baselineLabel.textContent = 'Pin Baseline';
  els.legendBaseline.style.display = 'none';
  updateBaselineDeltaBadge();
}

function setViewMode(mode) {
  renderer.setViewMode(mode);
  els.viewTrajectory.classList.toggle('active', mode === 'trajectory');
  els.viewTrajectory.setAttribute('aria-selected', String(mode === 'trajectory'));
  els.viewCashflow.classList.toggle('active', mode === 'cashflow');
  els.viewCashflow.setAttribute('aria-selected', String(mode === 'cashflow'));
}

function toggleCinemaMode() {
  state.cinemaMode = !state.cinemaMode;
  els.appShell.classList.toggle('cinema-mode', state.cinemaMode);
  els.btnCinema.classList.toggle('active', state.cinemaMode);
}

function onManualParamChange(clearPreset = true) {
  if (tweenJob) {
    cancelAnimationFrame(tweenJob);
    tweenJob = null;
  }
  if (renderer.isPlaying) renderer.stopReplay();
  if (clearPreset) {
    state.activePreset = null;
    updatePresetHighlight();
  }
  syncInputsFromState();
  syncSimulation(false);
}

// Primary parameter sliders
els.sliderSalary.addEventListener('input', (e) => {
  state.salary = Number(e.target.value);
  sound.playTick((state.salary - 25000) / (500000 - 25000));
  onManualParamChange(true);
});

els.sliderSavings.addEventListener('input', (e) => {
  state.savingsRate = Number(e.target.value);
  sound.playTick((state.savingsRate - 1) / 79);
  onManualParamChange(true);
});

els.sliderReturn.addEventListener('input', (e) => {
  state.returnRate = Number(e.target.value);
  sound.playTick(state.returnRate / 15);
  onManualParamChange(true);
});

els.sliderStart.addEventListener('input', (e) => {
  state.startingBalance = Number(e.target.value);
  sound.playTick(state.startingBalance / 500000);
  onManualParamChange(false);
});

const applyStartInput = (rawVal, finalize = false) => {
  const cleaned = rawVal.replace(/[^0-9.]/g, '');
  if (cleaned === '') {
    if (finalize) {
      state.startingBalance = 0;
      onManualParamChange(false);
    }
    return;
  }
  const num = Number(cleaned);
  if (!Number.isNaN(num) && num >= 0) {
    state.startingBalance = Math.max(0, Math.min(50_000_000, Math.round(num)));
    onManualParamChange(false);
  } else if (finalize) {
    syncInputsFromState();
  }
};

els.inputStart.addEventListener('input', (e) => applyStartInput(e.target.value, false));
els.inputStart.addEventListener('change', (e) => applyStartInput(e.target.value, true));
els.inputStart.addEventListener('blur', () => syncInputsFromState());

els.startChips.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  state.startingBalance = Number(btn.dataset.val);
  sound.playTick(state.startingBalance / 500000);
  onManualParamChange(false);
});

// Advanced career sliders
els.sliderRaise.addEventListener('input', (e) => {
  state.annualRaise = Number(e.target.value);
  sound.playTick(state.annualRaise / 10);
  onManualParamChange(false);
});

els.sliderPromo.addEventListener('input', (e) => {
  state.promoBump = Number(e.target.value);
  sound.playTick(state.promoBump / 35);
  onManualParamChange(false);
});

els.promoCadence.addEventListener('click', (e) => {
  const btn = e.target.closest('.cad-btn');
  if (!btn) return;
  state.promoEvery = Number(btn.dataset.every);
  if (state.promoBump === 0) {
    // Helpful touch: clicking a promotion cadence while bump is 0 activates a realistic +15% promo!
    state.promoBump = 15;
  }
  sound.playTick(0.6);
  onManualParamChange(false);
});

// Deck tabs
els.tabOverview.addEventListener('click', () => setDeckTab('overview'));
els.tabAdvanced.addEventListener('click', () => setDeckTab('advanced'));

// Monte Carlo triggers
els.btnMonteCarlo.addEventListener('click', toggleMonteCarlo);
els.toggleMcSide.addEventListener('click', toggleMonteCarlo);
els.btnReshuffle.addEventListener('click', reshuffleMonteCarlo);
els.btnReshuffleSide.addEventListener('click', reshuffleMonteCarlo);

// Direct numeric editing (updates live as you type—great for mobile keypads—and formats on blur)
const applySalaryInput = (rawVal, finalize = false) => {
  const cleaned = rawVal.replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  if (cleaned !== '' && !Number.isNaN(num) && num > 0) {
    state.salary = Math.max(10000, Math.min(2000000, Math.round(num)));
    onManualParamChange(true);
  } else if (finalize) {
    syncInputsFromState();
  }
};
els.inputSalary.addEventListener('input', (e) => applySalaryInput(e.target.value, false));
els.inputSalary.addEventListener('change', (e) => applySalaryInput(e.target.value, true));
els.inputSalary.addEventListener('blur', () => syncInputsFromState());

const applySavingsInput = (rawVal, finalize = false) => {
  const cleaned = rawVal.replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  if (cleaned !== '' && !Number.isNaN(num)) {
    state.savingsRate = Math.max(1, Math.min(90, Math.round(num)));
    onManualParamChange(true);
  } else if (finalize) {
    syncInputsFromState();
  }
};
els.inputSavings.addEventListener('input', (e) => applySavingsInput(e.target.value, false));
els.inputSavings.addEventListener('change', (e) => applySavingsInput(e.target.value, true));
els.inputSavings.addEventListener('blur', () => syncInputsFromState());

const applyReturnInput = (rawVal, finalize = false) => {
  const cleaned = rawVal.replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  if (cleaned !== '' && !Number.isNaN(num)) {
    state.returnRate = Math.max(0, Math.min(20, Math.round(num * 4) / 4));
    onManualParamChange(true);
  } else if (finalize) {
    syncInputsFromState();
  }
};
els.inputReturn.addEventListener('input', (e) => applyReturnInput(e.target.value, false));
els.inputReturn.addEventListener('change', (e) => applyReturnInput(e.target.value, true));
els.inputReturn.addEventListener('blur', () => syncInputsFromState());

[els.inputSalary, els.inputSavings, els.inputReturn, els.inputStart].forEach((inp) => {
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') inp.blur();
  });
});

els.salaryChips.addEventListener('click', (e) => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  state.salary = Number(btn.dataset.val);
  sound.playTick(0.5);
  onManualParamChange(true);
});

els.horizonBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.years = Number(btn.dataset.years);
    if (renderer.isPlaying) renderer.stopReplay();
    syncInputsFromState();
    syncSimulation(false);
    sound.playTick(0.7);
  });
});

els.btnBaseline.addEventListener('click', toggleBaseline);
els.btnClearBaseline.addEventListener('click', clearBaseline);
els.btnPlay.addEventListener('click', () => {
  if (renderer.isPlaying) renderer.stopReplay();
  else renderer.startReplay();
});
els.btnSound.addEventListener('click', () => {
  const enabled = sound.toggle();
  els.btnSound.classList.toggle('active', enabled);
  els.soundIconOff.style.display = enabled ? 'none' : 'block';
  els.soundIconOn.style.display = enabled ? 'block' : 'none';
});
els.btnCinema.addEventListener('click', toggleCinemaMode);

els.viewTrajectory.addEventListener('click', () => setViewMode('trajectory'));
els.viewCashflow.addEventListener('click', () => setViewMode('cashflow'));

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key.toLowerCase();
  if (key >= '1' && key <= '5') {
    const idx = Number(key) - 1;
    if (PRESETS[idx]) applyPreset(PRESETS[idx]);
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (renderer.isPlaying) renderer.stopReplay();
    else renderer.startReplay();
  } else if (key === 'b') {
    toggleBaseline();
  } else if (key === 'm') {
    toggleMonteCarlo();
  } else if (key === 'r') {
    reshuffleMonteCarlo();
  } else if (key === 'v') {
    setViewMode(renderer.viewMode === 'trajectory' ? 'cashflow' : 'trajectory');
  } else if (key === 'c') {
    toggleCinemaMode();
  } else if (key === 's') {
    els.btnSound.click();
  }
});

// Boot
renderPresets();
syncInputsFromState();
syncSimulation(true);
requestAnimationFrame(kpiLoop);

setTimeout(() => {
  renderer.startReplay();
}, 260);
