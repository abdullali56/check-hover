# Progress

- Plan approved. Build done.
- DeparturesPanel.tsx: hover lift classes on all Concourse (by Gate) buttons (AOCC + standalone + Loaded).
- Added Concourse D and Concourse F. Internal F value stays 'Terminal 2'. Label helper concourseLabel().
- Loaded-count fallbacks extended for D and F gates.
- Test aoccOverviewFilters.test.ts updated: grid length 5, D/F mocks. D/F assertions pass.
- Full test file still fails on a pre-existing ArrivalsPanel assertion (grid-cols-2 lg:grid-cols-4). Confirmed it fails on clean tree too. Not caused by this change.
- npx tsc --noEmit: pass. npm run build: pass.
- Browser verify: AOCC grid shows CONCOURSE A-F with lift classes. Click D selects, tooltip "Concourse D (Terminal 1) (3 departing flights)". Click F selects, tooltip "Concourse F (Terminal 2)". ALL clears. Standalone Departures bar shows Concourse A-F with lift, D/F tooltips correct.
- Web-design check on changed buttons: they are buttons with visible focus via flight-feed-interactive in index.css. Hover is not the only signal; selected state uses colour + checkbox. Reduced motion handled by shared class.
- Not committed. No push/PR.
