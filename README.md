# OW Setup Lab

Live: https://aitrupeace.github.io/ow-setup-lab/

A single-page tool for Overwatch players:

1. **Desk & chair calculator.** Enter height, weight, inseam, seated shoulder height and arm length (or let it estimate them from height). It works out seat height, desk height, armrest height, footrest (for fixed desks), monitor distance/height/tilt, keyboard and mouse distance from the desk edge, hand separation, the keyboard angle that keeps the mouse's 180° swing clear at your cm/360, mousepad size, and joint-angle checks. A three.js wireframe of your body re-poses live (3/4, side, behind and top views, with dimension callouts).
2. **Aim warmup.** A 2-minute routine (Track → Flick → Micro → Reflex, 30 s each) in a 3D arena whose camera turns exactly like Overwatch (0.0066° per count × sensitivity, 103° FOV), with raw-input pointer lock and personal bests.
3. **Reaction trainer.** Visual, go/no-go and audio modes, 10-try sessions, per-try chart and a history trend.

Stack: Vite + TypeScript + three.js, no framework. The build inlines everything into one `dist/index.html`.

```bash
npm install
npm run dev      # local dev server
npm run build    # type-check + single-file build in dist/
npm test         # prints the calculator's output for a few body types
```

Code map:

- `src/ergo/model.ts`: anthropometric model and layout solver (pure functions, cm and degrees)
- `src/ergo/scene.ts`: three.js wireframe rig, furniture and dimension labels
- `src/ergo/ui.ts`: calculator form, results cards
- `src/aim/aim.ts`: aim drills
- `src/reaction/reaction.ts`: reaction trainer

Deploys: every push to `main` runs `.github/workflows/pages.yml`, which builds and publishes `dist/` to the `gh-pages` branch served by GitHub Pages.
