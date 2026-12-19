# Findings

- EK624 LHE paging placard bug: dxbScheduleFallback blueprint had EK 624 with hourOffset 17, minuteOffset 45, stand/gate C12 (showed gate C12 and departure 17:45). Corrected to hourOffset 7, minuteOffset 5, stand A09, gate A21 (real EK624 LHE departs 07:05 gate A21). Fixed in check-hover and P2-DXB-OPS-7DEC.

- Status buttons lift: AoccFilterGrid.tsx lines 99,145 have flight-feed-interactive + hover:scale-105.
- Concourse buttons in DeparturesPanel.tsx lack that class. They only change colour.
- Only A,B,C buttons exist: lines 35-36.
- Data already maps D->'D', F->'Terminal 2' in standGateMapping.ts lines 108-109.
- Type DepartureConcourse includes 'D' | 'Terminal 2' in flight.ts line 50.
- Counts already include D and Terminal 2.
