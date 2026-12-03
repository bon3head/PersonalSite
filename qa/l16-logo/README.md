# L16: the logo and the SideQuests trail markers (option A)

DESIGN 6.12, 1.11.3 and 1.11.4. Approved by Justin 2026-12-02 as option A. Phone viewport 390x844, the trail pair that exposed the bug: Trails 1 and 2 walked, then Trail 3, whose camera pan carries the Trail 1 marker across the logo.

## Red and green (cloud Chromium, SwiftShader; logs in `red-green/`)

| Check | Original 5b98253 | Parked option 1, 5289eaf | Fix (option A) |
|---|---|---|---|
| T-HERO-YIELD visible (no overlap while the logo has any opacity, every 16 ms frame) | fail: 16 overlap frames, opacity 0.23 to 0.07 at the Trail 3 tap, and at 1 when the logo came back | pass (no pan for Trail 3) | pass: 742 frames, 0 overlaps |
| T-HERO-YIELD through (a tap inside the logo's bounds reaches the marker) | fail: 4 frames with the marker under the logo, all 4 missed; a real tap at opacity 0.12 hit the logo, the trail did not start | fail: Trail 3 never comes on screen, nothing to tap | pass: 11 frames under the logo, 0 missed, the tap at opacity 0 started Trail 1 |
| T-HERO-YIELD last tap (a second trail tap mid-transition wins) | fail | fail: no pan for Trail 3, so no transition to interrupt | pass: focus moved from Trail 3 to Trail 1 and held; Trail 1 on screen at its claim; Trail 3 still finished |
| T-HERO-BAND-WALK x4 (camera test that caught the regression) | 4 of 4 fail (walk 3, twin0) | 4 of 4 pass | 4 of 4 pass |
| T-HERO-YIELD last tap, first tap lands first (Trail 1, then Trail 3 350 ms later; added after the independent review, DESIGN 1.11.4) | not run | not run | 6678504 (first A build): fail, focus dropped on 15 frames while Trail 3 walked, mark back early on 42 frames, 31 overlap frames at opacity 0.42 to 1.0. 9d27f4a: pass, 0, 0, 0, mark home at opacity 1 |
| T-SQ-TRACK x3 | 3 of 3 pass | trail 3 fails | 3 of 3 pass |

## Recordings (page clock stepped 16 ms per frame, played at 62.5 fps, so 1x speed)

- `walk-before-vs-fix.mp4`: Trail 3 tap to settle, original on the left, fix on the right. The box is the logo's bounds: red when a marker touches it while the logo is visible. The moment: +64 ms (`still-64ms.png`), left at opacity 0.21 with the Trail 1 marker inside the box, right at 0.03 and already taking no taps.
- `fix-retap.mp4`: the same walk, with a tap on Trail 1 at +320 ms. The camera turns to Trail 1 at once.
- `rec-*.json`: per-run frame and overlap counts.

Cloud rendering note: in this headless SwiftShader browser the logo area renders as an opaque square, in the original and the fix alike, which hides the 3D marker under it. The overlay box and the counts come from the DOM, not the picture. Not checked on a phone.

`record.cjs` regenerates the frames: `PW_CHROMIUM=<chrome> node qa/l16-logo/record.cjs <dev url> <tag> <out dir> walk|retap`.
