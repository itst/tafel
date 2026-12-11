# Real-world diagrams as Tafel stress tests

29 well-known diagrams (UML, BPMN, ER, org charts, network/protocol figures, science sketches), each picked because it pushes Tafel's renderer and connector routing somewhere uncomfortable: self-loops, parallel and bidirectional connectors, touching boxes, nested frames, long labels, scripts from around the world, and very large coordinates. Every board's header names its source and what it stresses; [boards.md](boards.md) lists them all.

- `node generate.mjs` rebuilds `boards/*.tafel.json` from `generate.mjs` and `lib.mjs`. Ids are deterministic (`<slug>-<n>`), so a rebuild changes nothing unless the generator did.
- Import them with **Import** (several files at once work), in a private window or another browser profile to keep them out of your own boards.
- They are built the way a person would build them in Tafel: diamonds and stick figures are ink, lifelines are 2 px rectangles, joints and lifeline points are zero-size items.

Check connector and renderer changes against them in the dev build. The issues they found are fixed and covered by unit tests in `src/route.test.ts`; the original findings are in the git history of this folder.
