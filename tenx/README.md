# tenx: one prompt, ten playable apps

    cd tenx && npm i && node tenx.mjs "your prompt here" [--out runs/name] [--builders claude,codex] [--model sonnet] [--verify-only]

1. **Split.** The prompt is crossed with ten surrealist operators (`ops.json`). Each operator has a rule and an *angle*, a deliberately different reading of the seed, so the ten apps do not converge on one metaphor.
2. **Build.** Ten headless agent CLIs run in parallel (default: `claude -p`; `codex exec` is wired but untested), each writing one self-contained `index.html`.
3. **Verify.** Each app is loaded in real Chrome (Playwright): it renders, passes start gates, responds to clicks, keys and drag, throws no errors, makes no external requests, has a document title and the seed footer, and does not overflow on a 390px phone. Failures trigger one automatic repair pass.
4. **Page.** `index.html` with screenshots, and `manifest.json` with per-app timings and failures.

Nothing is published and nothing is spent beyond the existing subscription allowance. Measured on 2026-12-26: 113 to 130 seconds end to end for ten apps.
