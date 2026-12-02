/**
 * Pure financial simulation engine for wealth compounding over time.
 * Supports:
 * - Monthly paycheck compounding
 * - Annual salary raises (compounding yearly)
 * - Periodic big raises / promotions (every N years)
 * - Monte Carlo log-normal volatility simulation where volatility scales
 *   realistically with expected Rate of Return.
 */

export const PRESETS = [
  {
    id: 'average',
    name: 'Average Saver',
    subtitle: 'Typical path',
    salary: 65000,
    savingsRate: 8,
    returnRate: 5,
    years: 30,
  },
  {
    id: 'builder',
    name: 'Index Builder',
    subtitle: 'Balanced compounding',
    salary: 85000,
    savingsRate: 20,
    returnRate: 8,
    years: 30,
  },
  {
    id: 'high-earner',
    name: 'High Earner, Low Saver',
    subtitle: 'Lifestyle creep',
    salary: 250000,
    savingsRate: 5,
    returnRate: 7,
    years: 30,
  },
  {
    id: 'super-saver',
    name: 'Modest Earner, Super Saver',
    subtitle: 'High savings leverage',
    salary: 70000,
    savingsRate: 45,
    returnRate: 8.5,
    years: 30,
  },
  {
    id: 'rocket',
    name: 'Compound Rocket',
    subtitle: 'Max velocity',
    salary: 120000,
    savingsRate: 35,
    returnRate: 10,
    years: 30,
  },
];

/**
 * Deterministic fast PRNG (Mulberry32) so slider scrubbing morphs the same
 * market realizations smoothly without noisy flicker.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Estimate realistic annualized volatility (std dev in %) as a smooth function
 * of expected annual rate of return (%).
 *  - 0–2% (Cash/T-bills):   ~0.4% – 1.5%
 *  - 4–5% (Bonds/Balanced): ~5.5% – 7.5%
 *  - 8%   (S&P 500 real):   ~15.5%
 *  - 10%  (US Equities):    ~19.5%
 *  - 12–15% (Concentrated): ~24% – 33%
 */
export function estimateVolatility(returnRate) {
  if (returnRate <= 0.25) return 0.3;
  // Smooth convex ramp anchored to real historical asset-class risk/return Frontier
  const r = Math.max(0, returnRate);
  const sigma = 0.4 + 0.95 * r + 0.115 * r * r - 0.002 * r * r * r;
  return Math.max(0.3, Math.min(42, sigma));
}

/**
 * Build per-year salary schedule accounting for annual raises and periodic promotions.
 */
export function buildSalarySchedule({
  salary,
  years,
  annualRaise = 0,
  promoBump = 0,
  promoEvery = 5,
}) {
  const schedule = [];
  let currentSalary = salary;

  for (let y = 1; y <= years; y++) {
    let isPromotion = false;
    if (y > 1) {
      if (annualRaise > 0) {
        currentSalary *= 1 + annualRaise / 100;
      }
      if (promoBump > 0 && promoEvery > 0 && (y - 1) % promoEvery === 0) {
        currentSalary *= 1 + promoBump / 100;
        isPromotion = true;
      }
    }
    schedule.push({
      year: y,
      salary: currentSalary,
      isPromotion,
    });
  }
  return schedule;
}

/**
 * Compute full deterministic wealth trajectory (plus optional Monte Carlo).
 */
export function simulateWealth({
  salary,
  savingsRate,
  returnRate,
  years,
  startingBalance = 0,
  annualRaise = 0,
  promoBump = 0,
  promoEvery = 5,
  monteCarlo = false,
  mcSeed = 42,
}) {
  const salarySchedule = buildSalarySchedule({
    salary,
    years,
    annualRaise,
    promoBump,
    promoEvery,
  });

  const monthlyRate = returnRate / 100 / 12;
  const points = [];
  const promotionYears = [];

  const seedBalance = Math.max(0, startingBalance || 0);
  let balance = seedBalance;
  let totalContributed = seedBalance;

  let crossoverYear = null;
  const initialExpenses0 = salary * (1 - savingsRate / 100);
  const initialFiTarget0 = initialExpenses0 > 0 ? initialExpenses0 * 25 : 0;
  let fiYear = initialFiTarget0 > 0 && seedBalance >= initialFiTarget0 ? 0 : null;
  let salaryMatchYear = null;

  const milestoneTargets = [100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];
  const milestones = {};

  points.push({
    year: 0,
    salary,
    balance: seedBalance,
    contributed: seedBalance,
    growth: 0,
    annualContribution: 0,
    annualGrowth: 0,
    annualExpenses: initialExpenses0,
    passiveIncome4Pct: seedBalance * 0.04,
    growthShare: 0,
    isPromotion: false,
  });

  for (let y = 1; y <= years; y++) {
    const yearInfo = salarySchedule[y - 1];
    const yearSalary = yearInfo.salary;
    const annualContribution = yearSalary * (savingsRate / 100);
    const monthlyContribution = annualContribution / 12;
    const annualExpenses = yearSalary - annualContribution;
    const fiTargetThisYear = annualExpenses > 0 ? annualExpenses * 25 : 0;

    if (yearInfo.isPromotion) {
      promotionYears.push(y);
    }

    let yearGrowth = 0;

    for (let m = 0; m < 12; m++) {
      const prevBal = balance;
      const monthInterest = (balance + monthlyContribution) * monthlyRate;
      balance += monthlyContribution + monthInterest;
      totalContributed += monthlyContribution;
      yearGrowth += monthInterest;

      if (fiYear === null && fiTargetThisYear > 0 && balance >= fiTargetThisYear && prevBal < fiTargetThisYear) {
        const frac = (fiTargetThisYear - prevBal) / Math.max(balance - prevBal, 1e-6);
        fiYear = y - 1 + (m + frac) / 12;
      }

      for (const target of milestoneTargets) {
        if (milestones[target] === undefined && balance >= target && prevBal < target) {
          const frac = (target - prevBal) / Math.max(balance - prevBal, 1e-6);
          milestones[target] = y - 1 + (m + frac) / 12;
        }
      }
    }

    const totalGrowth = Math.max(0, balance - totalContributed);
    const growthShare = balance > 0 ? totalGrowth / balance : 0;

    if (crossoverYear === null && annualContribution > 0 && yearGrowth >= annualContribution) {
      const prevAnnualGrowth = points[y - 1].annualGrowth;
      const denom = yearGrowth - prevAnnualGrowth;
      const frac = denom > 0 ? Math.min(1, Math.max(0, (annualContribution - prevAnnualGrowth) / denom)) : 1;
      crossoverYear = y - 1 + frac;
    }

    if (salaryMatchYear === null && yearSalary > 0 && yearGrowth >= yearSalary) {
      const prevAnnualGrowth = points[y - 1].annualGrowth;
      const denom = yearGrowth - prevAnnualGrowth;
      const frac = denom > 0 ? Math.min(1, Math.max(0, (yearSalary - prevAnnualGrowth) / denom)) : 1;
      salaryMatchYear = y - 1 + frac;
    }

    points.push({
      year: y,
      salary: yearSalary,
      balance,
      contributed: totalContributed,
      growth: totalGrowth,
      annualContribution,
      annualGrowth: Math.max(0, yearGrowth),
      annualExpenses,
      passiveIncome4Pct: balance * 0.04,
      growthShare,
      isPromotion: yearInfo.isPromotion,
    });
  }

  // Uncapped FI projection beyond horizon (up to 85 yrs) using final salary growth
  const lastYearSalary = salarySchedule[salarySchedule.length - 1].salary;
  const lastAnnualContrib = lastYearSalary * (savingsRate / 100);
  const lastAnnualExpenses = lastYearSalary - lastAnnualContrib;
  const finalFiTarget = lastAnnualExpenses > 0 ? lastAnnualExpenses * 25 : 0;

  let projectedFiYear = fiYear;
  if (projectedFiYear === null && finalFiTarget > 0 && lastAnnualContrib > 0) {
    let b = balance;
    let curSal = lastYearSalary;
    for (let y = years + 1; y <= 85; y++) {
      if (annualRaise > 0) curSal *= 1 + annualRaise / 100;
      if (promoBump > 0 && promoEvery > 0 && (y - 1) % promoEvery === 0) {
        curSal *= 1 + promoBump / 100;
      }
      const mContrib = (curSal * (savingsRate / 100)) / 12;
      const targetFi = curSal * (1 - savingsRate / 100) * 25;
      for (let m = 0; m < 12; m++) {
        const prev = b;
        b += mContrib + (b + mContrib) * monthlyRate;
        if (b >= targetFi) {
          const frac = (targetFi - prev) / Math.max(b - prev, 1e-6);
          projectedFiYear = y - 1 + (m + frac) / 12;
          break;
        }
      }
      if (projectedFiYear !== null) break;
    }
  }

  const final = points[points.length - 1];
  const multiplier = final.contributed > 0 ? final.balance / final.contributed : 1;
  const initialAnnualContribution = salary * (savingsRate / 100);
  const initialExpenses = salary - initialAnnualContribution;

  const volatility = estimateVolatility(returnRate);
  let mc = null;
  if (monteCarlo) {
    mc = runMonteCarlo({
      salarySchedule,
      savingsRate,
      returnRate,
      volatility,
      years,
      startingBalance: seedBalance,
      seed: mcSeed,
      numPaths: 360,
      sampleCount: 18,
    });
  }

  return {
    params: {
      salary,
      savingsRate,
      returnRate,
      years,
      startingBalance: seedBalance,
      annualRaise,
      promoBump,
      promoEvery,
      monteCarlo,
      mcSeed,
    },
    annualContribution: initialAnnualContribution,
    monthlyContribution: initialAnnualContribution / 12,
    annualExpenses: initialExpenses,
    finalSalary: lastYearSalary,
    fiTarget: finalFiTarget,
    points,
    promotionYears,
    final,
    multiplier,
    crossoverYear,
    fiYear,
    projectedFiYear,
    salaryMatchYear,
    milestones,
    volatility,
    mc,
  };
}

/**
 * Run fast log-normal monthly Monte Carlo simulation (Geometric Brownian Motion).
 * Returns percentile envelopes (P10, P25, P50, P75, P90) at each year,
 * plus 18 individual realistic sample trajectories for visual plotting.
 */
export function runMonteCarlo({
  salarySchedule,
  savingsRate,
  returnRate,
  volatility,
  years,
  startingBalance = 0,
  seed = 42,
  numPaths = 360,
  sampleCount = 18,
}) {
  const rng = mulberry32(seed * 2654435761 + 1013904223);

  // Box-Muller normal generator
  let spare = null;
  const randNormal = () => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return v;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    spare = mag * Math.sin(2.0 * Math.PI * v);
    return mag * Math.cos(2.0 * Math.PI * v);
  };

  const dt = 1 / 12;
  const mu = returnRate / 100;
  const sigma = volatility / 100;
  // Geometric Brownian Motion log-drift so arithmetic mean return equals mu
  const drift = (mu - 0.5 * sigma * sigma) * dt;
  const volStep = sigma * Math.sqrt(dt);

  // Store balances per year across all paths for exact percentile extraction
  const yearBuckets = Array.from({ length: years + 1 }, () => new Float64Array(numPaths));
  const samplePaths = [];
  const sampleStep = Math.max(1, Math.floor(numPaths / sampleCount));

  let fiSuccessCount = 0;
  const lastYearSalary = salarySchedule[salarySchedule.length - 1].salary;
  const finalFiTarget = lastYearSalary * (1 - savingsRate / 100) * 25;

  for (let p = 0; p < numPaths; p++) {
    let bal = startingBalance;
    const keepSample = p % sampleStep === 0 && samplePaths.length < sampleCount;
    const pathArr = keepSample ? new Float64Array(years + 1) : null;

    yearBuckets[0][p] = startingBalance;
    if (pathArr) pathArr[0] = startingBalance;

    for (let y = 1; y <= years; y++) {
      const mContrib = (salarySchedule[y - 1].salary * (savingsRate / 100)) / 12;
      for (let m = 0; m < 12; m++) {
        const z = randNormal();
        const factor = Math.exp(drift + volStep * z);
        bal = (bal + mContrib) * factor;
      }
      yearBuckets[y][p] = bal;
      if (pathArr) pathArr[y] = bal;
    }

    if (finalFiTarget > 0 && bal >= finalFiTarget) {
      fiSuccessCount++;
    }
    if (pathArr) samplePaths.push(pathArr);
  }

  // Extract percentiles at each year
  const p10 = new Float64Array(years + 1);
  const p25 = new Float64Array(years + 1);
  const p50 = new Float64Array(years + 1);
  const p75 = new Float64Array(years + 1);
  const p90 = new Float64Array(years + 1);

  const percentile = (sorted, q) => {
    const idx = q * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.min(sorted.length - 1, lo + 1);
    const t = idx - lo;
    return sorted[lo] + (sorted[hi] - sorted[lo]) * t;
  };

  for (let y = 0; y <= years; y++) {
    const sorted = yearBuckets[y].sort();
    p10[y] = percentile(sorted, 0.10);
    p25[y] = percentile(sorted, 0.25);
    p50[y] = percentile(sorted, 0.50);
    p75[y] = percentile(sorted, 0.75);
    p90[y] = percentile(sorted, 0.90);
  }

  return {
    volatility,
    numPaths,
    p10,
    p25,
    p50,
    p75,
    p90,
    samplePaths,
    fiSuccessRate: numPaths > 0 ? fiSuccessCount / numPaths : 0,
    final: {
      p10: p10[years],
      p25: p25[years],
      p50: p50[years],
      p75: p75[years],
      p90: p90[years],
    },
  };
}

/**
 * Interpolate a simulation point at any fractional year (0 .. years).
 */
export function sampleSimulationAt(sim, fractionalYear) {
  const maxY = sim.points.length - 1;
  const clamped = Math.max(0, Math.min(maxY, fractionalYear));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxY, i0 + 1);
  const t = clamped - i0;
  const p0 = sim.points[i0];
  const p1 = sim.points[i1];

  const res = {
    year: clamped,
    salary: p0.salary + (p1.salary - p0.salary) * t,
    balance: p0.balance + (p1.balance - p0.balance) * t,
    contributed: p0.contributed + (p1.contributed - p0.contributed) * t,
    growth: p0.growth + (p1.growth - p0.growth) * t,
    annualContribution: p0.annualContribution + (p1.annualContribution - p0.annualContribution) * t,
    annualGrowth: p0.annualGrowth + (p1.annualGrowth - p0.annualGrowth) * t,
    passiveIncome4Pct: p0.passiveIncome4Pct + (p1.passiveIncome4Pct - p0.passiveIncome4Pct) * t,
    mc: null,
  };

  if (sim.mc) {
    const lerpArr = (arr) => arr[i0] + (arr[i1] - arr[i0]) * t;
    res.mc = {
      p10: lerpArr(sim.mc.p10),
      p25: lerpArr(sim.mc.p25),
      p50: lerpArr(sim.mc.p50),
      p75: lerpArr(sim.mc.p75),
      p90: lerpArr(sim.mc.p90),
    };
  }

  return res;
}

export function formatCompactUSD(value, decimals = 1) {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toFixed(decimals)}B`;
  }
  if (abs >= 1_000_000) {
    const d = abs >= 10_000_000 ? 1 : 2;
    return `${sign}$${(abs / 1_000_000).toFixed(decimals === 0 ? 0 : d)}M`;
  }
  if (abs >= 1_000) {
    const d = abs >= 100_000 ? 0 : 1;
    return `${sign}$${(abs / 1_000).toFixed(d)}K`;
  }
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

export function formatFullUSD(value) {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 100_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

export function getReturnContext(rate) {
  if (rate <= 1.5) return 'Checking / Cash';
  if (rate <= 4.25) return 'High-Yield / Bonds';
  if (rate <= 6.25) return 'Conservative Mix';
  if (rate <= 8.5) return 'S&P 500 (Inflation-Adj.)';
  if (rate <= 10.5) return 'Historical Equities';
  return 'Aggressive Growth';
}

export function computeNiceTicks(maxVal, targetTicks = 5) {
  if (maxVal <= 0) return { step: 25000, ticks: [0, 25000, 50000, 75000, 100000] };
  const rawStep = maxVal / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceNorm;
  if (norm <= 1.2) niceNorm = 1;
  else if (norm <= 2.4) niceNorm = 2;
  else if (norm <= 3.0) niceNorm = 2.5;
  else if (norm <= 5.5) niceNorm = 5;
  else niceNorm = 10;

  const step = niceNorm * mag;
  const ticks = [];
  for (let v = 0; v <= maxVal * 1.02; v += step) {
    ticks.push(v);
  }
  return { step, ticks };
}
