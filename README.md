# AL-QAYYUM // Solar Sustenance Simulator

An interactive, open-source 3D astrophysical and planetary-climate simulation built to study **relativistic causal delay**, **radiative thermal collapse**, **human energy scale** (`20 TW` vs `121,500 TW`), and the **−8% Snowball Earth tipping point**—paired with analytical reflection (*Tafakkur*) on Allah's Name **Al-Qayyum** (*The Self-Subsisting Sustainer of All Existence*).

> **Companion Video:** *I Simulated How Allah Sustains Us (Killed My Anxiety)* — `[YouTube Link Coming Soon]`  
> **Support Independent Research & Open-Source Tools:** `[Ko-fi Support Link Coming Soon]`

## Visual Preview

| Test 1 — Relativistic Causal Wave (`08m 19s`) | Test 2 — All Human Capacity (`20 TW` → `+3.3 °C`) |
| :---: | :---: |
| ![Test 1 Causal Wave & Helical Orbit](docs/screenshots/01_orbit_wave.png) | ![Test 2 Human 20 TW Ignition](docs/screenshots/02_human_20tw.png) |

| Test 3 — `-8%` Snowball Earth (`92%` → `−50.2 °C`) | Mode 4 — Al-Qayyum Baseline & Surah Al-Qasas (`28:71`) |
| :---: | :---: |
| ![Test 3 Snowball Earth Albedo Mirror](docs/screenshots/03_snowball_92.png) | ![Al-Qayyum Mode Restoration](docs/screenshots/04_alqayyum_mode.png) |

---

## Analytical Reflection (*Tafakkur*)

Modern anxiety often grows from an illusion of fragility—or the opposite illusion that human engineering holds the world together. Physics reveals a humbling, grounding reality: every single second, Earth absorbs roughly **121,500 terawatts** of finely tuned solar energy while held in an exact gravitational orbit at `29.78 km/s`. All human civilization combined—every power plant, engine, server, and reactor on Earth—generates roughly **20 terawatts** (`0.016%` of absorbed solar sustenance).

Even a seemingly modest **8% drop** in solar output (`92%` of baseline) crosses Earth's ice-albedo bifurcation point and locks the entire biosphere into a global **Snowball Earth** (`−50.2 °C`). And in a hypothetical zero-solar-flux thought experiment, after the exact **8 minutes and 19 seconds** (`499.0 s`) required for the causal wavefront to traverse 1 AU at the speed of light, Earth detaches onto a straight tangential trajectory, loses its atmosphere to cryogenic condensation, and settles near **−237.4 °C** (`35.7 K`). Turning on all `20 TW` of human energy raises that frozen floor by only **`+3.3 °C`**.

In Islamic theology, this uninterrupted maintenance of cosmic constants, energy flux, and orbital balance points directly to **Al-Qayyum (القَيُّوم)**—the One who is completely self-subsisting and by whose continuous sustaining command every atom, orbit, and breath persists:

> **Surah Al-Qasas (28:71)**  
> قُلْ أَرَأَيْتُمْ إِن جَعَلَ اللَّهُ عَلَيْكُمُ اللَّيْلَ سَرْمَدًا إِلَىٰ يَوْمِ الْقِيَامَةِ مَنْ إِلَٰهٌ غَيْرُ اللَّهِ يَأْتِيكُم بِضِيَاءٍ ۖ أَفَلَا تَسْمَعُونَ  
> *"Say, 'Have you considered: if Allah should make for you the night continuous until the Day of Resurrection, what deity other than Allah could bring you light? Then will you not hear?'"*

> **Surah Fatir (35:41)**  
> إِنَّ اللَّهَ يُمْسِكُ السَّمَاوَاتِ وَالْأَرْضَ أَن تَزُولَا ۚ وَلَئِن زَالَتَا إِنْ أَمْسَكَهُمَا مِنْ أَحَدٍ مِّن بَعْدِهِ ۚ إِنَّهُ كَانَ حَلِيمًا غَفُورًا  
> *"Indeed, Allah holds the heavens and the earth, lest they cease. And if they should cease, no one could hold them [in place] after Him. Indeed, He is Forbearing and Forgiving."*

---

## Peer-Verifiable Physics Model (`src/physics/`)

The simulation core (`src/physics/`) is implemented in pure, deterministic TypeScript with **zero DOM or Three.js dependencies**, enabling direct verification via Vitest (`tests/physics.test.ts`).

### Fundamental Constants (`src/physics/constants.ts`)

| Symbol | Quantity | Value |
| --- | --- | --- |
| $G$ | Gravitational constant | $6.67430 \times 10^{-11}\ \text{m}^3\,\text{kg}^{-1}\,\text{s}^{-2}$ |
| $M_\odot$ | Solar mass | $1.98847 \times 10^{30}\ \text{kg}$ |
| $r_0$ | Mean Earth–Sun distance ($1\ \text{AU}$) | $1.4959787 \times 10^{11}\ \text{m}$ |
| $v_0$ | Mean orbital speed | $29{,}784.7\ \text{m/s}$ |
| $c$ | Speed of light in vacuum | $2.99792458 \times 10^{8}\ \text{m/s}$ |
| $`t_c = r_0 / c`$ | Light / causal transit time | $499.0048\ \text{s}$ (`08m 19s`) |
| $R_E$ | Mean Earth radius | $6.371 \times 10^{6}\ \text{m}$ |
| $`A_E = 4\pi R_E^2`$ | Earth surface area | $5.10064 \times 10^{14}\ \text{m}^2$ |
| $S_0$ | Total Solar Irradiance (1 AU) | $1{,}361\ \text{W/m}^2$ |
| $\sigma$ | Stefan–Boltzmann constant | $5.670374 \times 10^{-8}\ \text{W m}^{-2}\,\text{K}^{-4}$ |
| $`f_{\text{ocean}},\ f_{\text{land}}`$ | Planetary surface fractions | $0.71,\ 0.29$ |
| $P_{\text{geo}}$ | Global geothermal flux ($47\ \text{TW} / A_E$) | $0.092145\ \text{W/m}^2$ |
| $P_{\text{human}}$ | Global human primary power ($20\ \text{TW} / A_E$) | $0.039211\ \text{W/m}^2$ |

---

### Module A: Velocity Verlet Orbit & Relativistic Causal Wavefront (`src/physics/orbit.ts`)

When a zero-solar-flux scenario begins at $t_{\text{event}}$, a spherical causal wavefront expands outward from the origin at the speed of light:

```math
R_{\text{wave}}(\Delta t) = c \cdot \Delta t, \qquad \text{causalProgress} = \frac{R_{\text{wave}}}{r_0}
```

Earth's heliocentric position $\vec{r}(t)$ and velocity $\vec{v}(t)$ are integrated with symplectic **Velocity Verlet** stepping (with exact event-splitting across the causal horizon $R_{\text{wave}} = \|\vec{r}\|$):

```math
\vec{a}(t) = \begin{cases} -\dfrac{G M_\odot}{\|\vec{r}\|^3}\,\vec{r}, & R_{\text{wave}} < \|\vec{r}\| \quad (\text{gravitationally bound}) \\[10pt] \vec{0}, & R_{\text{wave}} \ge \|\vec{r}\| \quad (\text{unbound tangential drift at } v_0 \approx 29.78\ \text{km/s}) \end{cases}
```

Likewise, the local effective solar fraction $f_{\text{eff}}(t)$ remains at its prior value until the exact crossing at $`t_c = r_0 / c \approx 499.0\ \text{s}`$ (`08m 19s`), when both local solar flux and central gravitational acceleration drop to zero simultaneously.

---

### Module B: Radiative Climate, Ice-Albedo Feedback & Coupled Ocean/Land Ice Growth (`src/physics/climate.ts`)

The climate solver tracks three coupled state variables—global mean surface temperature $T_s(t)$ (baseline $288.15\ \text{K} = +15.0\ ^\circ\text{C}$), upper ocean mixed-layer temperature $T_o(t)$ (baseline $288.15\ \text{K}$), and sea-ice lid thickness $h_{\text{ice}}(t)$ (baseline $0\ \text{m}$):

#### 1. Surface Energy Balance (Stefan–Boltzmann + Coupled $0.71 / 0.29$ Ocean/Land Budget)

```math
C_s \frac{dT_s}{dt} = \frac{f_{\text{eff}}\, S_0 \bigl(1 - \alpha(T_s)\bigr)}{4} + f_{\text{ocean}}\, F_{\text{ocean/cond}} + f_{\text{land}}\, P_{\text{geo}} + m_{\text{human}}\, P_{\text{human}} - \varepsilon_{\text{eff}}(T_s)\,\sigma\, T_s^4
```

- $C_s = 1.5 \times 10^7\ \text{J m}^{-2}\,\text{K}^{-1}$ (effective land + atmospheric boundary-layer heat capacity)
- $C_o = 4.0 \times 10^8\ \text{J m}^{-2}\,\text{K}^{-1}$ (active upper ocean mixed layer)
- Area-weighted geothermal conservation ensures that in cryogenic steady state ($`F_{\text{cond}} \to P_{\text{geo}}`$), total internal heat input equals exact $`f_{\text{ocean}} P_{\text{geo}} + f_{\text{land}} P_{\text{geo}} = 1.00 \cdot P_{\text{geo}}`$ (`47 TW`).

#### 2. Cubic Smoothstep Ice-Albedo Feedback $\alpha(T_s)$

With warm threshold $T_{\text{warm}} = 283.5\ \text{K}$ and fully glaciated threshold $T_{\text{cold}} = 255.0\ \text{K}$:

```math
u = \operatorname{clamp}\!\left(\frac{T_{\text{warm}} - T_s}{T_{\text{warm}} - T_{\text{cold}}},\; 0,\; 1\right), \qquad \alpha(T_s) = 0.30 + 0.32\,\bigl(3u^2 - 2u^3\bigr)
```

This yields exact $\alpha = 0.30$ at $288.15\ \text{K}$, preserves a stable warm branch at $93\%$ solar output (`−7%`), crosses the runaway ice-albedo bifurcation at $92\%$ solar output (`−8%`), and saturates at $\alpha = 0.62$ on the Snowball Earth branch (`−50.2 °C`).

#### 3. Piecewise Smooth Effective Emissivity $`\varepsilon_{\text{eff}}(T_s)`$

As cooling dries out atmospheric water vapor and subsequently precipitates greenhouse and bulk gases, effective infrared emissivity rises smoothly from Earth's greenhouse baseline ($0.6095$) toward a bare blackbody ($1.00$):

```math
\varepsilon_{\text{eff}}(T_s) = \begin{cases} 0.6095, & T_s \ge 288.15\ \text{K} \\ \operatorname{smoothstep}(0.6095 \to 0.85), & 223\ \text{K} \le T_s < 288.15\ \text{K} \\ 0.85, & 195\ \text{K} \le T_s < 223\ \text{K} \\ \operatorname{smoothstep}(0.85 \to 1.00), & 90\ \text{K} \le T_s < 195\ \text{K} \\ 1.00, & T_s < 90\ \text{K} \end{cases}
```

#### 4. Open-Ocean Coupling, Stefan Sea-Ice Growth & Frost Insulation

- **Open ocean ($`T_s \ge T_{\text{freeze}} = 271.3\ \text{K}`$):**

  ```math
  F_{\text{ocean}} = \gamma_{\text{open}}(T_o - T_s), \qquad C_o \frac{dT_o}{dt} = P_{\text{geo}} - F_{\text{ocean}}, \qquad \gamma_{\text{open}} = 15\ \text{W m}^{-2}\,\text{K}^{-1}
  ```

- **Frozen ocean ($`T_s < T_{\text{freeze}} = 271.3\ \text{K}`$):** Sea ice thickens via Stefan's conductive growth law ($k_{\text{ice}} = 2.2\ \text{W m}^{-1}\,\text{K}^{-1}$, $\rho_{\text{ice}} = 917\ \text{kg/m}^3$, $L_f = 3.34 \times 10^5\ \text{J/kg}$, $h_{\min} = 0.05\ \text{m}$) combined with a physically parameterized snow and cryogenic atmospheric-frost thermal resistance blanket:

  ```math
  \frac{dh_{\text{ice}}}{dt} = \frac{F_{\text{cond}} - P_{\text{geo}}}{\rho_{\text{ice}} L_f}
  ```

  Over centuries (`~500–1,000 years`), conductive flux through the thickening ice-and-frost layer decays smoothly toward $P_{\text{geo}}$ without stiff ODE instability, converging to the exact geothermal radiative floor:

  ```math
  T_{\text{eq,0}} = \left(\frac{P_{\text{geo}}}{\sigma}\right)^{1/4} \approx 35.70\ \text{K} \approx -237.45\ ^\circ\text{C}
  ```

  Adding $20\ \text{TW}$ of human primary power ($1\times$) shifts the equilibrium to:

  ```math
  T_{\text{eq,1x}} = \left(\frac{P_{\text{geo}} + P_{\text{human}}}{\sigma}\right)^{1/4} \approx 39.01\ \text{K} \approx -234.14\ ^\circ\text{C} \qquad (\Delta T \approx +3.31\ ^\circ\text{C})
  ```

---

### Module C: Clausius–Clapeyron Atmospheric Condensation (`src/physics/atmosphere.ts`)

Partial pressures of nitrogen ($\text{N}_2$) and oxygen ($\text{O}_2$) are governed by the Clausius–Clapeyron saturation vapor pressure relation ($R = 8.3145\ \text{J mol}^{-1}\,\text{K}^{-1}$):

```math
P_i(T_s) = \min\!\left(P_{i,0},\; \exp\!\left[-\frac{\Delta H_{\text{vap},i}}{R}\left(\frac{1}{T_s} - \frac{1}{T_{\text{boil},i}}\right)\right]\right)
```

| Component | Baseline $P_{i,0}$ | Boiling Point $T_{\text{boil}}$ | Enthalpy $\Delta H_{\text{vap}}$ |
| --- | --- | --- | --- |
| $\text{N}_2$ | $0.78\ \text{atm}$ | $77.36\ \text{K}$ | $5{,}577\ \text{J/mol}$ |
| $\text{O}_2$ | $0.21\ \text{atm}$ | $90.19\ \text{K}$ | $6{,}820\ \text{J/mol}$ |
| Trace ($\text{Ar}$, etc.) | $0.01 \cdot \operatorname{clamp}((T_s - 80)/10,\; 0,\; 1)\ \text{atm}$ | — | — |

Total pressure $`P_{\text{atm}} = P_{\text{N}_2} + P_{\text{O}_2} + P_{\text{trace}}`$ classifies the atmospheric phase:
- **`BREATHABLE`**: $P_{\text{atm}} > 0.85\ \text{atm}$
- **`LIQUID AIR RAIN`**: $0.15 < P_{\text{atm}} \le 0.85\ \text{atm}$
- **`AIR SNOWOUT`**: $0.005 < P_{\text{atm}} \le 0.15\ \text{atm}$
- **`FROZEN VACUUM`**: $P_{\text{atm}} \le 0.005\ \text{atm}$

---

### Verified Calibration Invariants (`tests/physics.test.ts`)

| # | Invariant | Target Benchmark |
| --- | --- | --- |
| 1 | **Causal Horizon** (`zero_solar`) | Bound at $t = 498\ \text{s}$; unbound, zero acceleration, linear tangent at $t = 500\ \text{s}$ ($499.0 \pm 1\ \text{s}$) |
| 2 | **Baseline Stability** (`solarOutput = 1.00`, 100 yrs) | $288.15 \pm 0.5\ \text{K}$ (`+15.0 °C`), $1.00 \pm 0.01\ \text{atm}$, `~121,500 TW` absorbed |
| 3 | **Test 1 Cryogenic Convergence** (`zero_solar`, `0x` human) | `−237.4 ± 0.5 °C` (`35.7 K`), `pressureAtm < 0.001 atm` (`FROZEN VACUUM`) |
| 4 | **Test 2 Human Capacity Delta** (`zero_solar`, `1x = 20 TW`) | `−234.1 ± 0.5 °C` ($\Delta T = +3.3 \pm 0.2\ ^\circ\text{C}$) |
| 5 | **Test 3 Snowball Earth Bifurcation** (`92%` vs `93%`) | `0.92` (`−8%`) reaches `> 99%` ice & `−50.2 ± 1.5 °C`; `0.93` (`−7%`) remains warm |
| 6 | **Purity & High-Adab Audit** | Zero `three`/DOM imports in `src/physics/`; strict High-Adab terminology across codebase |

---

## Scientific Caveats

To keep the physics transparent and peer-auditable, four important modeling boundaries should be noted:

1. **General Relativity Spacetime Curvature vs. Newtonian Causal-Shell Approximation:**  
   In General Relativity, local stress-energy conservation ($\nabla_\mu T^{\mu\nu} = 0$) prohibits a star's mass from vanishing instantaneously; physically realizable changes in mass-energy distribution propagate as gravitational waves in spacetime curvature at speed $c$. This simulator uses a Newtonian $1/r^2$ potential gated by an expanding relativistic light-cone shell ($R_{\text{wave}} = c\Delta t$) to demonstrate the exact `499.0 s` (`08m 19s`) causal transit delay cleanly as a pedagogical boundary-value thought experiment.
2. **Absorbed (`121,500 TW`) vs. Incident (`173,500 TW`) Solar Flux:**  
   At 1 AU ($S_0 = 1{,}361\ \text{W/m}^2$), Earth's cross-sectional disk intercepts $`\pi R_E^2 S_0 \approx 173{,}500\ \text{TW}`$ of top-of-atmosphere sunlight. At Earth's baseline planetary Bond albedo ($\alpha_0 = 0.30$), roughly $30\%$ is reflected directly back to space and $`(1 - 0.30)\,\pi R_E^2 S_0 \approx \mathbf{121{,}500\ \text{TW}}`$ is absorbed to power the climate system, hydrological cycle, and biosphere. Comparing human primary power (`~20 TW`, a generous upper bound on global 2020s consumption) against absorbed solar sustenance gives the `0.016%` ratio displayed in the telemetry HUD.
3. **Geothermal Heat Flux (`47 TW`):**  
   Earth's internal radiogenic and primordial heat flux totals roughly `47 TW` globally ($\approx 0.0921\ \text{W/m}^2$ averaged over $A_E$). While negligible next to `121,500 TW` of absorbed sunlight, it is over twice total human energy consumption and establishes Earth's bare radiative equilibrium floor near `35.7 K` (`−237.4 °C`) once sunlight ceases.
4. **The Continental Cold-Trap Effect:**  
   In a zero-solar scenario, Earth's `29%` continental land area lacks the massive thermal reservoir of the deep oceans and cools rapidly below the condensation points of $\text{O}_2$ (`90.2 K`) and $\text{N}_2$ (`77.4 K`). Those frigid continental surfaces act as planetary **cold traps** that condense and freeze out the global atmosphere onto the surface over centuries—even while deep ocean water remains liquid beneath kilometer-thick insulating sea ice warmed from below by geothermal vents. Our 0D/1D coupled model represents this insulating frost-and-ice blanket explicitly so global surface temperature and atmospheric collapse reflect the real long-term cold-trap equilibrium.

---

## Local NASA Public-Domain Textures (100% Offline)

All planetary textures are bundled locally inside `public/textures/` with **zero runtime CDN or external network requests**:

- `public/textures/earth_day.jpg` — NASA Visible Earth *Blue Marble Next Generation* (`4096×2048`, Public Domain)
- `public/textures/earth_night.jpg` — NASA Earth Observatory *Black Marble* city lights (`4096×2048`, Public Domain)
- `public/textures/earth_clouds.jpg` — NASA global cloud cover map (`4096×2048`, Public Domain)
- `public/textures/earth_bump.jpg` — Earth surface topography heightmap (`4096×2048`, Public Domain)
- `public/textures/earth_normal.jpg` — Earth surface topography normal map (`2048×1024`, Public Domain)
- `public/textures/earth_specular.jpg` — Ocean/land specular reflectivity mask (`2048×1024`, Public Domain)

Typography (`IBM Plex Serif`, `IBM Plex Sans`, `IBM Plex Mono`, `Amiri Quran`) is also bundled locally in `public/fonts/` under the SIL Open Font License (OFL).

---

## Offline Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Launch the local interactive 3D simulator (100% offline)
npm run dev

# 3. Run the 6 automated physics & purity verification suites
npm test

# 4. Type-check and build the production bundle
npm run build
```

---

## Controls, Broadcast Studio & Keyboard Shortcuts

The interface separates a **strict, title-free `16:9` Broadcast Recording Stage** following a **"Max One Widget Per Test"** rule (>85% open cosmic frame, zero clickable controls, and zero telemetry cards during Beat 5) from the **external `350px` Director & Script Console** on the right featuring an off-air live telemetry strip and focused **5-Beat YouTube Script Sequencer**—so OBS/QuickTime captures stay clean and mobile-legible.

| Key / Control | Action |
| --- | --- |
| `1` | **Camera 1 — Orbital Wide:** Galilean-accurate moving Sun (`~230 km/s`) + `60.2°`-tilted helical corkscrew Earth orbit (`~5.3:1` Sun-to-Earth proportion), 2.2s volumetric solar dissolve, expanding causal wavefront (`08m 19s`), and dead-straight inertial deep-space peel-off |
| `2` | **Camera 2 — Earth Hero Close-Up:** 3/4 terminator framing for freeze-out (`Week 2 -> Year 1 -70 °C -> -237.4 °C`), Rayleigh atmosphere fade, and `20 TW` amber thermal hubs (`+3.3 °C ONLY` single bottom widget) |
| `3` | **Camera 3 — Precision Dial View:** Centered Earth with right-side sunlight & progressive bouncing golden albedo mirror rays (`100% -> 92%`), paired with the unified Top-Left RK4 live solver terminal & Ice Mirror progress card |
| `4` | **Camera 4 — Al-Qayyum Mode:** Restores `100%` solar sustenance, melts ice back to sunlit Blue Marble + blue Rayleigh rim in the upper frame, clears all telemetry, and presents the large mobile-readable Arabic **Surah Al-Qasas (28:71)** glass card (`سُورَةُ القَصَص · ٧١`) |
| `F` | **Fullscreen 16:9 Capture Mode:** Hides the external Director Sidebar completely and centers a clean full-viewport `16:9` Broadcast Stage |
| `H` / `O` | **On-Air Overlay Cycle:** Toggles/cycles On-Air overlays between `BROADCAST`, `MINIMAL`, and `CLEAN` (pure 3D clean plate) |
| `Shift + H` | **Toggle Telemetry Cards:** Quick show/hide of corner telemetry overlays |
| `Space` | **Play / Pause** simulation clock |
| `R` | **Replay Active Script Beat** from its exact starting physical state |
| `←` / `→` | **Step Previous / Next Beat** across the 5-beat YouTube Script Sequencer (`hook_wave` -> `freeze_out` -> `human_capacity` -> `precision_margin` -> `al_qayyum`) |
| **Time Scrubber & Auto-Pace** | Auto-Paced narrative time-warping or manual logarithmic presets: `1x` · `60x` · `1 Day/s` · `1 Yr/s` · `100 Yr/s` · `1,000 Yr/s` |

---

## License

Released under the **MIT License** for open scientific verification, education, and reflection. Planetary textures are courtesy of **NASA Visible Earth / Earth Observatory** (Public Domain).
