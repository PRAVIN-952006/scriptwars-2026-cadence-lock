# CadenceLock (Lite) — Keystroke Rhythm Authenticator

**Script Wars 2026 · Task #01**  
**Live Demo:** https://pravin-952006.github.io/scriptwars-2026-cadence-lock/  
Pure Vanilla HTML5, CSS3, and ES6+ JavaScript — zero frameworks, zero external libraries.

## Screenshots & Demo Video

- **[▶ Watch Full End-to-End Demo Video (`screenshots/demo.mp4`)](screenshots/demo.mp4)**

![Vault Entry Splash](screenshots/00-splash.png)
![Enrollment Mode](screenshots/01-enroll.png)
![Unlock Mode & Live Cadence Bar](screenshots/02-verify.png)

## My Approach & Challenges Faced

First I built a simple light theme single page with normal visible text inputs just to get the core `performance.now()` timing and scoring working... but when I tested it, the light theme didn't really give that security or protection feel since this is a passphrase authenticator... so I switched the whole UI to a dark biometric vault theme and brought in a proper padlock + waveform logo.

Next since it's a password-type app, I changed the inputs to normal password dots (`••••`) with Show/Hide buttons... while testing I noticed one small issue where clicking Hide on the typing field was still showing letters in the Live Cadence Bar because of the top setup field's Show button... so I fixed that so the Live Cadence Bar hides immediately based on the actual typing field's Hide button.

Also opening directly into a plain one-page form felt a bit flat, so I added a front vault screen with a larger sculpted lock logo where 1 click or Enter unlocks and enters the app... at first the lock animation looked like it was breaking open to the left side, so I reworked it into a slightly slower traditional padlock opening where the top shackle lifts slightly up first and then rotates open cleanly before entering.

Main bugs & challenges I ran into while testing...
- I was getting the `"Timing buffer out of sync"` error very frequently when holding Backspace or deleting words... fixed it by handling Backspace/Delete before the `event.repeat` check and keeping the timestamp array synced on input and submit.
- When I tested changing to a brand new passphrase (like `"hello"`), everything was showing `0ms` and failing at unlock... found out it was because Lock Phrase was assigning a brand new empty array (`= []`) instead of clearing the same array (`.length = 0`), so the keydown listener was still pushing into the old array. Fixed that and tested both default and custom phrases end to end.
- Caught and fixed smaller edge cases too like re-enrolling after 3 reps, clearing stale verdict state on Reset Vault, and keeping the HTML/accessibility clean with zero console errors.

## Security Refinements Made

After everything was working, I went back and tested the Unlock screen like an attacker would... and noticed a few subtle ways the UI was still leaking details about the saved passphrase, so I tightened all of them up:

- **Removed passphrase length leaks everywhere on Unlock:** At first the top pill was showing `Vault Active · 4 beats`, the card badge had `Vault: ••••• (5 chars)`, and the counter showed `0 / 5 chars`... exposing the exact length of a password makes it way easier to guess, so I stripped all length counts out and kept it strictly `Vault Active`, `Vault: Protected`, and `0 chars · 0 timestamps synced`.
- **Made the Live Visual Cadence Bar completely dynamic & blind until passphrase match:** Even after removing the character counts, I realized the Cadence Bar on the right was still pre-rendering `Beat 01` to `Beat 04` upfront... and since `beats + 1 = password length`, anyone could still figure out the exact length before typing a single key! So I changed `renderCadenceBars()` to render zero rows upfront in Unlock mode and, while typing or after a wrong passphrase, only show your own live actual timing beats (hiding expected bars, expected ms, and `Avg Expected Gap` completely until the submitted passphrase actually matches — so neither length nor saved rhythm can leak).
- **Locked down `Show` & wiped setup input after enrollment:** Clicking `Show` in Unlock mode only reveals what the user is currently typing in that box — it never reveals the stored passphrase or any letter-pair labels in the Cadence Bar. Right after rep 3 saves the profile, I also wipe the setup input so switching back to Enroll and clicking `Show` can't expose the saved phrase.
- **SHA-256 hashed passphrase storage & zero-leak `Simulate Impostor`:** Instead of storing the passphrase in plaintext inside `localStorage`, I hash it using the browser's native `crypto.subtle.digest('SHA-256', ...)` (`hashPassphrase()`), so even opening DevTools → Application → Local Storage never exposes the secret. I also made `Simulate Impostor` use anonymous synthetic intervals so clicking it from a locked state demonstrates rhythm rejection without leaking the enrolled phrase's length or real timings.
- **No hardcoded default passphrase, Enroll-first flow & full Reset Vault:** Instead of pre-filling a default passphrase (`script wars 2026`) or auto-loading the saved phrase back into the setup box, I made the setup input empty and dynamic by default, made the app always enter on **1. Enroll Vault** cleanly, and ensured **Reset Vault** wipes the profile, setup input, status banner, Security Audit Log, and tolerance/mode settings back to defaults.

## Features Implemented

- **Vault Entry Splash & Masked Passphrase Inputs:** Full-screen biometric lock gate featuring a sculpted padlock-waveform SVG emblem with a traditional vertical-lift and 3D swivel unlock animation (click anywhere or press `Enter`/`Space`/`Escape` to open the lock and enter), `type="password"` dot-masked inputs (`••••`) with `Show`/`Hide` toggles, and dynamic locked/unlocked vault icons.
- **Enrollment Mode (3 Reps + `localStorage`):** Locks a custom passphrase, records 3 consecutive repetitions using `performance.now()`, averages inter-key flight times (`averageIntervals()`), and persists the profile under `cadencelock_profile_v1`.
- **Unlock / Verification Mode:** Compares live typing intervals against the stored profile and grants/denies access dynamically based on the tolerance slider (`±10%` to `±60%`).
- **Live Visual Cadence Bar:** Renders expected vs. actual beat bars dynamically as you type (`Beat 01` while masked — and during Unlock, beats appear only as you type so neither stored characters nor passphrase length can ever leak upfront; optional `c[i] → c[i+1]` preview during Enrollment when `Show` is toggled), color-coded by match vs. drift.
- **Strict Input Hygiene:** Blocks `paste`, `drop`, `beforeinput` (`insertFromPaste`/`insertFromDrop`), and `Ctrl/Cmd+V`; filters non-printable modifier keys via `!isPrintableKey(event)` before ignoring held-down printable key repeats (`event.repeat`); handles single/held `Backspace`/`Delete` and `Option/Cmd+Backspace` cleanly via `syncTimestampsToInput()`.
- **Optional Bonus — Normalized Rhythm Mode vs. Strict Millisecond Mode:** Toggle between absolute millisecond matching and mean-normalized relative rhythm matching (`normalizeIntervals()`).
- **Optional Bonus — Attempt History Log:** Persists and displays the last 5 unlock attempts with mode, tolerance, similarity score, and `UNLOCKED`/`DENIED` status.

## README Questions

### Question 01
> *If I type 5 letters, hit Backspace twice, and then hold Shift for a capital letter, how does your keydown handler keep the timestamps synced with the actual text? Show me where you handle that in your code.*

In `app.js`, I keep a strict 1-to-1 rule (`timestamps.length === input.value.length`) inside `handleKeyDown()` (line 196) and `isPrintableKey()` (line 171)... here is how I handle that exact sequence step by step:

1. **Typing 5 letters:** Every normal printable key passes `isPrintableKey(event)` (`event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey`), so I push `performance.now()` into `timestamps`... after 5 letters, `timestamps.length` is `5`.
2. **Hitting Backspace twice:** I handle `if (event.key === 'Backspace')` *before* the `event.repeat` guard (so even if I hold Backspace down, it stays synced). It checks `selectionStart` / `selectionEnd` and splices out the exact deleted index using `timestamps.splice(Math.min(selStart - 1, timestamps.length - 1), 1)`... so two Backspaces cleanly bring `timestamps.length` from `5` → `4` → `3`, matching the 3 remaining letters.
3. **Holding Shift for a capital letter:**
   - First, `if (!isPrintableKey(event)) return;` (line 234) checks `event.key.length === 1`, which is `false` for `'Shift'` (length 5)... so both the first `Shift` press and any repeated `Shift` events while holding it down return early right there. `Shift` never enters `timestamps` and never flashes the repeat warning.
   - Next, `if (event.repeat)` (line 239) blocks held-down printable character repeats so OS auto-repeat doesn't corrupt the rhythm.
   - Once I actually press the capital letter (say `'A'`, length 1), `isPrintableKey(event)` is `true`, `event.repeat` is `false`, and I push one `performance.now()` timestamp... so `timestamps.length` becomes `4`, staying 100% synced with the 4 characters in the box.
4. **Extra safety net:** I also run `syncTimestampsToInput()` (line 263) on every `input` event and right before submit so bulk deletes (`Option+Backspace`, `Cmd+Backspace`, `Cmd+X` cut, or Clear) never cause an off-by-one mismatch.

### Question 02
> *Open your scoring function. If the saved gap between two keys is 200ms and I type it in 300ms, what exact score does your code give me, and what changes when I drag the tolerance slider?*

In `app.js`, my scoring function `scoreCadence(expected, actual, scoringMode, tolerancePct)` (line 125) calculates each beat's similarity in **Strict Millisecond Mode** like this:

```js
const base = Math.max(expVec[i], scoringMode === 'normalized' ? 0.01 : 1);
const relErr = Math.abs(actVec[i] - expVec[i]) / base;
const beatSimilarity = Math.max(0, 1 - relErr);
```

- **Exact score for `200ms` saved vs. `300ms` typed:**
  - `relErr = Math.abs(300 - 200) / 200 = 100 / 200 = 0.50`
  - `beatSimilarity = Math.max(0, 1 - 0.50) = 0.50`
  - Converted to percentage, my code gives an exact score of **`50.0%`**.
- **What changes when I drag the tolerance slider (`toleranceSlider`):**
  - Dragging the slider updates `state.tolerancePct` (`10%` to `60%`, default `30%`) and calls `updateToleranceUI()` (line 690), which immediately re-scores the last attempt live without retyping.
  - Inside `scoreCadence()`, the pass threshold is `passThreshold = 100 - tolerancePct` and the per-beat green/red cutoff is `maxBeatRelErr = tolerancePct / 100`.
  - At the default **`±30%` tolerance**, `passThreshold` is `70%` and `50.0% < 70%` → **`ACCESS DENIED — RHYTHM MISMATCH`** (and that beat bar turns red/drift because `0.50 > 0.30`).
  - If I drag the slider to **`±50%` or higher**, `passThreshold` drops to **`50%` or lower** and `maxBeatRelErr >= 0.50`... so the beat bar immediately flips green and the verdict updates live to **`VAULT UNLOCKED — RHYTHM VERIFIED`**.

## Future Extensions (Beyond Lite Scope)

If I extend CadenceLock beyond the Lite challenge scope into a full production biometric vault, here are the unique upgrades I would build next...

- **2D Keystroke Signature (Dwell Time + Flight Time):** Right now Lite captures *flight time* (gap between consecutive `keydown`s). Adding `keyup` tracking to measure *dwell time* (how long each key is held down) alongside flight time creates a 2D biometric vector per keystroke — much harder for someone watching over your shoulder to imitate.
- **Self-Adapting Rhythm Profile + Per-Beat Variance (Z-Score / EWMA):** Instead of freezing one static mean after 3 reps, I would store per-beat standard deviation so naturally noisy transitions (like shifting from letters to numbers) allow slightly wider variance than fast muscle-memory pairs, and gently update the profile using an Exponentially Weighted Moving Average after each verified unlock so the vault adapts as your typing speed evolves.
- **Real Web Crypto Vault Payload (`PBKDF2` + `AES-GCM`):** Instead of only unlocking a status badge, I would let the user store an encrypted secret note in `localStorage` using the browser's built-in `crypto.subtle` API — deriving a real key from the passphrase plus a quantized rhythm bucket so the secret only decrypts when both *what* you type and *how* you type it match.

## Running Locally

Open `index.html` directly in any modern browser or serve locally:

```sh
python3 -m http.server 8080
```
