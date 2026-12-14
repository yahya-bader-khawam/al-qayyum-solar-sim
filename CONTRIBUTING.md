# Contributing & Peer Verification

Thank you for auditing, testing, or improving **Al-Qayyum // Solar Sustenance Simulator**.

This project is open-source so anyone watching the companion video can independently inspect every physical constant, orbital integrator, energy-balance equation, and Clausius–Clapeyron phase curve—zero black boxes.

## Verifying the Physics Locally

```bash
npm install
npm test        # Runs all 6 Vitest physics & purity invariants in tests/physics.test.ts
npm run build   # Type-checks TypeScript and builds the production Vite bundle
npm run dev     # Launches the interactive 3D simulator at http://localhost:5173
```

## Architecture Boundaries

- **`src/physics/`** — Pure, deterministic TypeScript physics modules (`constants.ts`, `orbit.ts`, `climate.ts`, `atmosphere.ts`, `engine.ts`). **Must remain 100% free of DOM, React, or Three.js imports** so every equation is independently testable in Node/Vitest.
- **`src/scene/`** — React Three Fiber / Three.js / custom GLSL 3D visualization consuming `stateRef` directly inside `useFrame` (avoiding React re-render flicker).
- **`src/components/`** — Isolated `16:9` non-interactive Broadcast Stage HUD + external `350px` Director Console.
- **`public/textures/` & `public/fonts/`** — 100% offline public-domain NASA textures and SIL OFL fonts (zero runtime CDN dependencies).

## Pull Request Guidelines

1. Keep `src/physics/` strictly pure (verified by `tests/physics.test.ts`).
2. Document any change to physical parameters or climate parameterizations in `README.md` along with literature references.
3. Ensure `npm test` and `npm run build` both pass with zero errors before opening a pull request.
