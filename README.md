# WealthSim

**Live Demo:** [barrydeen.github.io/wealthsim](https://barrydeen.github.io/wealthsim/)

An interactive, spring-animated web studio for visualizing how **salary**, **savings rate**, **investment returns**, **career raises**, **promotions**, and **real market volatility** compound over time.

Built with zero runtime dependencies using native ES modules, Canvas 2D spring physics, and Web Audio sound design—crafted for clear financial storytelling, presentations, and YouTube videos.

![WealthSim Trajectory View](docs/preview-trajectory.png)

## Features

- **Core Parameters**: Tactile sliders and direct click-to-type numeric inputs for **Annual Salary**, **Savings Rate**, **Rate of Return**, and **Starting Balance** (with live solo-compounding impact), plus `10Y / 20Y / 30Y / 40Y` horizons.
- **Spring-Physics Motion**: Every curve, Y-axis grid scale, stacked bar, ratio bar, and KPI readout interpolates smoothly at 60/120fps via damped spring physics.
- **Wealth Trajectory & Annual Snowball Views**:
  - **Wealth Trajectory**: Stacked luminous area chart separating *Contributions* from *Compound Growth*, with automatic **Tipping Point**, **$1M / $5M**, and **Financial Freedom (4% Rule)** beacons.
  - **Annual Snowball**: Year-by-year bar chart comparing your annual contributions against annual investment returns, overlaid with your annual salary curve.
- **Ghost Baseline Comparison**: Pin any scenario as a dashed violet baseline (`B`) and drag sliders or switch personas to reveal the live dollar and percentage delta ribbon.
- **Advanced Career Growth**:
  - **Annual Raises (`0%–10%`)**: Compounds salary annually and updates contributions and ending salary targets.
  - **Periodic Big Promotions (`+0%–+35%` every `3Y / 5Y / 7Y`)**: Adds promotion jumps marked directly along the trajectory and stepped salary line.
- **Monte Carlo Volatility Simulator**:
  - Models **360 monthly Geometric Brownian Motion paths** whose annualized volatility ($\sigma$) scales realistically with your expected Rate of Return.
  - Visualizes **P10–P90** and **P25–P75** probability cones, the **P50 median** (showing volatility drag), and 18 individual market trajectories.
  - Deterministic seeding keeps slider scrubbing silky smooth; press `R` anytime to reshuffle market futures.
- **Presentation Ready**: 1-click motorized scenario presets (`1`–`5`), animated time-lapse replay (`Space`), optional subtle Web Audio feedback (`S`), and **Cinema Mode** (`C`) for clean 16:9 screen recording.

![WealthSim Monte Carlo & Career Growth](docs/preview-montecarlo.png)

## Quick Start

WealthSim is a zero-build static web app using native ES modules. Serve the directory with any local HTTP server:

```bash
git clone https://github.com/barrydeen/wealthsim.git
cd wealthsim

# Option 1: Python (built-in)
python3 -m http.server 8080

# Option 2: Node / npm
npm start
```

Then open [http://localhost:8080](http://localhost:8080) in your browser.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `1` – `5` | Smoothly animate to a curated saver preset |
| `Space` | Replay animated growth timeline from Year 0 |
| `B` | Pin or clear Ghost Baseline comparison |
| `M` | Toggle Monte Carlo volatility simulation |
| `R` | Reshuffle Monte Carlo market paths |
| `V` | Switch between *Wealth Trajectory* and *Annual Snowball* |
| `C` | Toggle Cinema Mode (clean recording frame) |
| `S` | Toggle subtle Web Audio sound effects |

## Simulation Model

- **Compounding**: Contributions are invested monthly (`annualSalary * savingsRate / 12`) and compounded monthly.
- **Tipping Point**: The exact fractional year where annual investment returns exceed annual contributions.
- **Financial Freedom (4% Rule)**: The year portfolio balance reaches `25×` annual living expenses (`annualSalary * (1 - savingsRate)`).
- **Monte Carlo**: Monthly log-normal returns drawn via Box-Muller with drift $(\mu - \tfrac{1}{2}\sigma^2)\Delta t$ and volatility $\sigma\sqrt{\Delta t}$, where implied volatility $\sigma$ rises smoothly with expected return $\mu$ (from ~1% for cash to ~15% for broad equities and 24%+ for aggressive growth).

## Project Structure

```text
wealthsim/
├── index.html     # Studio layout, controls, and hover inspector
├── styles.css     # Editorial dark theme, custom sliders, and Cinema Mode
├── math.js        # Compounding engine, career raises, promotions, Monte Carlo
├── renderer.js    # High-DPI Canvas 2D spring-animated visualization engine
├── app.js         # State management, preset choreography, keyboard shortcuts
├── audio.js       # Optional Web Audio tactile feedback synthesizer
└── docs/          # Preview screenshots
```

## License

[MIT](LICENSE)
