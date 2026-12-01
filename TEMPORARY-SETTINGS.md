# Temporary settings

Settings switched on for development, not as permanent policy. Remove or turn each one off when its purpose is done.

## `corporation-dev-mode` (autopilot.js) — added 2026-11-30

- **What:** autopilot creates and runs a corporation even in BitNodes where `corporationWorthCreating` says it cannot
  repay its $150b (CorporationValuation < 0.5, for example BN6 at 0.2).
- **Why:** to develop and exercise the corporation automation (`corporation-manager.js`, `corporation-policy.js`,
  `corporation-lifecycle.js`) live, while autopilot is replaying BN6. Immediate payoff in the node is not the goal.
- **Cost while on:** $150b to create the corporation, plus about 860 GB of home RAM for the manager.
- **Visible reminder:** autopilot logs `WARNING: TEMPORARY corporation dev mode is on` in such BitNodes.
- **How to undo:** set the default to `false` in `autopilot.js` (`['corporation-dev-mode', true]`), or remove the option
  and its `devMode` plumbing in `automation-manifest.js`. The automation preview (`automation-preview-policy.js`) does
  not pass `devMode`, so it forecasts the permanent policy while this is on.
