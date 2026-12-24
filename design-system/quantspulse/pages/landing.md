# Landing page (overrides MASTER.md for `/` only)

Owner's brief (27 Nov 2026): a landing page that feels as smooth and alive as Groww's, with 3D depth and motion, that
never looks AI-generated. Studied: Groww (one short headline + one CTA per section, a moving illustrated hero, real
product cards that animate in, a dark "terminal" band), INDmoney (an animated chart line beside the headline, trust
numbers, 3D-shaded icons), 21st.dev fintech heroes (layered product cards that tilt with the pointer).

## What we take
- **Short copy.** One headline and at most one line under it per section. Numbers do the talking.
- **Real product pieces, not decoration.** Every moving thing is a piece of the app: a signal card, candles with their
  signals, a chart drawing itself, the extension's bar on a broker chart. No abstract blobs, particles or gradients.
- **The hero is one evening after the close** (ADR-076): NSE names drift past, a rule picks one and says why, the
  way out is typed, the closed trade comes back as a notice. Examples are marked; still with reduce motion; a Pause
  button. Cards elsewhere tilt on hover (`Tilt`).
- **One dark band** (the extension on a broker chart), as Groww uses for its terminal.

## Motion (replaces MASTER's 150–200 ms for this page)
- Entrances 500–700 ms, `cubic-bezier(0.16, 1, 0.3, 1)`; scroll-linked effects use CSS `animation-timeline: view()`
  (no JS on scroll). Pointer tilt writes transforms straight to the element (no React re-render), eased with rAF.
- Numbers may count up once when they come into view (marketing only; the app still swaps numbers, never tweens).
- Transforms and opacity only; nothing animates layout. Text is readable in the first frame.
- `prefers-reduced-motion`: every animation off, the final state shown.
- Budget: no animation library, no WebGL; one product video (ADR-101), fetched only when reached; the page stays prerendered.
- Phones: tighter sections (`py-14`), trust points and "Read more" cards two to a row.

## Still true from MASTER
Zen Linen tokens, Playfair for headlines, mono for numbers, gain/loss never colour-only, coral never on P&L, no
gradients, glass or glow. Soft neutral shadows are allowed on the hero cards only, for depth.
Copy must be true: examples are marked and promise no return; no indicator is drawn or named (ADR-097); rule names
are the brand names only (ADR-067).
