# Pins

Baselines a later pass measures against. If a pin moves, say which pass moved
it and why.

## Land

Pinned at commit `daad5c2` (live build `assets/index-B5M16x4_.js`).

| reading | value | where |
|---|---|---|
| worst drawn elbow turn, 240 Hz gate | 4.45 deg at land 0.196 | `npx tsx tools/posecheck.ts` |
| worst drawn interior elbow turn, 60 Hz | 13.54 deg at land 0.1958 | `readLand()` rows |
| near hand step at land 0.5042 | 0.003 m | `readLand()` rows |
| drawn hand below the foam, land 0.5-1.2 | -0.001 m | `posecheck` |
| settle end (1.0 / 1.15 / 1.2) | unchanged since `1bc432c` | `settlecheck` |
| hip entry angle at land 0.004 | unchanged since `1bc432c` | `posecheck` |

The 0.5044 pop (0.0791 m hand step, 4.88 deg elbow) is closed: the free
chain's keys were built without the drawn frame's pad and sink.

Still open: the catch frame at land 0.196 (4.45 deg at 240 Hz, 13.54 at 60 Hz)
and an unguarded 92 mm hand step at the air->land seam (land 0.0792).

## Air

`posecheck` hand-head 0.296; the drawn free hand's nearest approach to the
hair points is 0.265 m at air 0.812 (no overlap, closed by the owner).

## Pole

Pole toe step 0.159 m at pole 0.887 (cap 0.20). The 170 deg trunk hold and the
snap window are pinned as shipped.
