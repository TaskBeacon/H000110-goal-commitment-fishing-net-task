# T000110 → H000110 Transfer Node

| Boundary | Canonical Python | Browser port | Status |
|---|---|---|---|
| Identity | `T000110`, `goal-commitment-fishing-net-task` | `H000110`, same slug | aligned |
| Logical trial count | 100 | 100 | aligned |
| Stage order | new-net intro when needed → 2 s preview → choice → 2.4 s update | same | aligned |
| Response | position keys 1/2/3, 30 s implementation cap | same | aligned |
| Offer process | Normal initial values, Gaussian walks, independent 0.1 up/down jumps | same seeded formulas | aligned |
| Goal state | persistence retains; switch abandons; negative values floor at zero | same | aligned |
| Scoring | completed net = +1; next trial starts a new net | same | aligned |
| Reduced data | one decision per row | one decision per row with matching plan/outcome fields | aligned |
| Hardware/runtime | PsychoPy window and optional trigger driver | shared browser display/input and logical trigger recording | intentional web difference |
| Status anchor | PsychoPy right-aligned text at `[470, 278]` | semantically identical text at `[260, 240]` with Web `alignment: right`, fitting the shared runner's safe display area | intentional rendering adjustment |

The browser task uses lazy runtime plan resolution because a future goal cannot be known until the prior participant choice has updated the net. Precompiling all 100 FishingTrialSpecs would violate the canonical choice-dependent state machine.
