(() => {
  'use strict';

  const STORAGE_PROFILE_KEY = 'cadencelock_profile_v1';
  const STORAGE_HISTORY_KEY = 'cadencelock_history_v1';
  const REQUIRED_REPS = 3;
  const MAX_HISTORY = 5;

  const LOCKED_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <rect x="4" y="11" width="16" height="10" rx="2.5" stroke="currentColor" stroke-width="2" />
    <path d="M8 11V7.5C8 5.29 9.79 3.5 12 3.5C14.21 3.5 16 5.29 16 7.5V11" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  </svg>`;

  const UNLOCKED_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <rect x="4" y="11" width="16" height="10" rx="2.5" stroke="currentColor" stroke-width="2" />
    <path d="M8 11V7.5C8 5.29 9.79 3.5 12 3.5C13.85 3.5 15.4 4.76 15.86 6.46" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  </svg>`;

  // DOM References
  const el = {
    vaultSplash: document.getElementById('vaultSplash'),
    splashStatus: document.getElementById('splashStatus'),
    enterVaultBtn: document.getElementById('enterVaultBtn'),
    profileStatusChip: document.getElementById('profileStatusChip'),
    resetProfileBtn: document.getElementById('resetProfileBtn'),
    tabEnroll: document.getElementById('tabEnroll'),
    tabVerify: document.getElementById('tabVerify'),
    panelEnroll: document.getElementById('panelEnroll'),
    panelVerify: document.getElementById('panelVerify'),
    hygieneBanner: document.getElementById('hygieneBanner'),
    phraseSetupInput: document.getElementById('phraseSetupInput'),
    toggleSetupVisBtn: document.getElementById('toggleSetupVisBtn'),
    lockPhraseBtn: document.getElementById('lockPhraseBtn'),
    repCounter: document.getElementById('repCounter'),
    repDots: [
      document.getElementById('repDot0'),
      document.getElementById('repDot1'),
      document.getElementById('repDot2'),
    ],
    enrollForm: document.getElementById('enrollForm'),
    enrollInput: document.getElementById('enrollInput'),
    toggleEnrollVisBtn: document.getElementById('toggleEnrollVisBtn'),
    enrollPromptLabel: document.getElementById('enrollPromptLabel'),
    enrollCharCount: document.getElementById('enrollCharCount'),
    clearEnrollBtn: document.getElementById('clearEnrollBtn'),
    restartEnrollBtn: document.getElementById('restartEnrollBtn'),
    enrollFeedback: document.getElementById('enrollFeedback'),
    verifyForm: document.getElementById('verifyForm'),
    verifyTargetBadge: document.getElementById('verifyTargetBadge'),
    verifyInput: document.getElementById('verifyInput'),
    toggleVerifyVisBtn: document.getElementById('toggleVerifyVisBtn'),
    verifyCharCount: document.getElementById('verifyCharCount'),
    clearVerifyBtn: document.getElementById('clearVerifyBtn'),
    demoImpostorBtn: document.getElementById('demoImpostorBtn'),
    toleranceSlider: document.getElementById('toleranceSlider'),
    toleranceValue: document.getElementById('toleranceValue'),
    thresholdValue: document.getElementById('thresholdValue'),
    modeStrictBtn: document.getElementById('modeStrictBtn'),
    modeNormalizedBtn: document.getElementById('modeNormalizedBtn'),
    verifyVerdict: document.getElementById('verifyVerdict'),
    vaultStateIcon: document.getElementById('vaultStateIcon'),
    verdictTitle: document.getElementById('verdictTitle'),
    verdictScore: document.getElementById('verdictScore'),
    verdictDetail: document.getElementById('verdictDetail'),
    cadenceBars: document.getElementById('cadenceBars'),
    cadenceSubtitle: document.getElementById('cadenceSubtitle'),
    metricAvgExpected: document.getElementById('metricAvgExpected'),
    metricAvgActual: document.getElementById('metricAvgActual'),
    metricMode: document.getElementById('metricMode'),
    historyList: document.getElementById('historyList'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  };

  // Application State
  const state = {
    mode: 'enroll',
    scoringMode: 'strict',
    tolerancePct: 30,
    targetPhrase: '',
    phraseLocked: false,
    enrollReps: [],
    enrollTimestamps: [],
    verifyTimestamps: [],
    profile: null,
    lastAttempt: null,
    history: [],
    revealChars: false,
  };

  let hygieneTimer = null;

  /* =========================================================================
     CORE TIMING & SCORING ENGINE (Pure Deterministic Vanilla JS)
     ========================================================================= */

  function getIntervals(timestamps) {
    const deltas = [];
    for (let i = 1; i < timestamps.length; i += 1) {
      deltas.push(Math.max(0, timestamps[i] - timestamps[i - 1]));
    }
    return deltas;
  }

  function averageIntervals(repIntervals) {
    if (!repIntervals.length) return [];
    const len = repIntervals[0].length;
    const mean = new Array(len).fill(0);
    for (let i = 0; i < len; i += 1) {
      let sum = 0;
      for (let r = 0; r < repIntervals.length; r += 1) {
        sum += repIntervals[r][i];
      }
      mean[i] = Number((sum / repIntervals.length).toFixed(2));
    }
    return mean;
  }

  function normalizeIntervals(intervals) {
    if (!intervals.length) return [];
    const avg = intervals.reduce((acc, v) => acc + v, 0) / intervals.length;
    const denom = avg > 0 ? avg : 1;
    return intervals.map((v) => v / denom);
  }

  function scoreCadence(expected, actual, scoringMode, tolerancePct) {
    const count = Math.min(expected.length, actual.length);
    if (count === 0) {
      return {
        score: 0,
        passThreshold: 100 - tolerancePct,
        passed: false,
        beats: [],
      };
    }

    const expVec = scoringMode === 'normalized' ? normalizeIntervals(expected) : expected;
    const actVec = scoringMode === 'normalized' ? normalizeIntervals(actual) : actual;
    const passThreshold = 100 - tolerancePct;
    const maxBeatRelErr = tolerancePct / 100;

    let sumScore = 0;
    const beats = [];

    for (let i = 0; i < count; i += 1) {
      const base = Math.max(expVec[i], scoringMode === 'normalized' ? 0.01 : 1);
      const relErr = Math.abs(actVec[i] - expVec[i]) / base;
      const beatSimilarity = Math.max(0, 1 - relErr);
      sumScore += beatSimilarity;
      beats.push({
        expectedMs: expected[i],
        actualMs: actual[i],
        relErr,
        similarityPct: Number((beatSimilarity * 100).toFixed(1)),
        withinTolerance: relErr <= maxBeatRelErr,
      });
    }

    const score = Number(((sumScore / count) * 100).toFixed(1));
    return {
      score,
      passThreshold,
      passed: score >= passThreshold,
      beats,
    };
  }

  /* =========================================================================
     STRICT INPUT HYGIENE (Repeat, Modifier, Backspace, Paste/Drop Blocking)
     ========================================================================= */

  function isPrintableKey(event) {
    return (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    );
  }

  function showHygieneWarning(message) {
    el.hygieneBanner.textContent = message;
    el.hygieneBanner.hidden = false;
    clearTimeout(hygieneTimer);
    hygieneTimer = setTimeout(() => {
      el.hygieneBanner.hidden = true;
    }, 2800);
  }

  /**
   * Keeps timestamps strictly 1-to-1 synced with characters in the input:
   * - Allows smooth Backspace/Delete (including held Backspace & Option/Cmd+Backspace)
   * - Blocks held-down character key repeats (event.repeat)
   * - Ignores modifier keys (Shift, Control, Alt, Meta, CapsLock, Arrows, etc.)
   * - Records performance.now() ONLY for printable character insertions
   */
  function handleKeyDown(event, inputEl, timestamps, onUpdate) {
    // Block Ctrl/Cmd+V shortcut explicitly in addition to paste event
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      showHygieneWarning('Paste blocked — type manually so keystroke rhythm can be measured.');
      return;
    }

    if (event.key === 'Backspace') {
      // Allow held Backspace and Option/Cmd+Backspace; selection checked before metaKey
      const selStart = inputEl.selectionStart ?? inputEl.value.length;
      const selEnd = inputEl.selectionEnd ?? inputEl.value.length;
      if (selEnd > selStart) {
        timestamps.splice(selStart, selEnd - selStart);
      } else if (event.metaKey) {
        timestamps.splice(0, selStart);
      } else if (!event.altKey && selStart > 0 && timestamps.length > 0) {
        timestamps.splice(Math.min(selStart - 1, timestamps.length - 1), 1);
      }
      queueMicrotask(onUpdate);
      return;
    }

    if (event.key === 'Delete') {
      if (!event.altKey && !event.metaKey) {
        const selStart = inputEl.selectionStart ?? inputEl.value.length;
        const selEnd = inputEl.selectionEnd ?? inputEl.value.length;
        if (selEnd > selStart) {
          timestamps.splice(selStart, selEnd - selStart);
        } else if (selStart < timestamps.length) {
          timestamps.splice(selStart, 1);
        }
      }
      queueMicrotask(onUpdate);
      return;
    }

    // Ignore Shift, Control, Alt, Meta, Arrows, Tab, Enter, Escape, etc.
    if (!isPrintableKey(event)) {
      return;
    }

    // Ignore held-down printable key repeats so fake 30ms OS repeats don't corrupt cadence
    if (event.repeat) {
      event.preventDefault();
      showHygieneWarning('Held-down key repeat ignored (event.repeat) to preserve cadence accuracy.');
      return;
    }

    const now = performance.now();
    const selStart = inputEl.selectionStart ?? inputEl.value.length;
    const selEnd = inputEl.selectionEnd ?? inputEl.value.length;

    if (selEnd > selStart) {
      timestamps.splice(selStart, selEnd - selStart, now);
    } else if (selStart < timestamps.length) {
      timestamps.splice(selStart, 0, now);
    } else {
      timestamps.push(now);
    }
    queueMicrotask(onUpdate);
  }

  /**
   * Reconciles timestamps after any input mutation (Option+Backspace, Cmd+Backspace,
   * clear button, or OS composition) so timestamps.length always equals input.value.length.
   */
  function syncTimestampsToInput(inputEl, timestamps, onUpdate) {
    const len = inputEl.value.length;
    if (len === 0) {
      timestamps.length = 0;
    } else if (timestamps.length > len) {
      timestamps.length = len;
    } else if (timestamps.length < len) {
      const now = performance.now();
      while (timestamps.length < len) {
        timestamps.push(now);
      }
    }
    onUpdate();
  }

  function attachStrictInputGuards(inputEl, timestamps, onUpdate) {
    let pendingWordDeleteEnd = null;
    inputEl.addEventListener('keydown', (e) => handleKeyDown(e, inputEl, timestamps, onUpdate));
    inputEl.addEventListener('cut', () => {
      const selStart = inputEl.selectionStart ?? 0;
      const selEnd = inputEl.selectionEnd ?? 0;
      if (selEnd > selStart) {
        timestamps.splice(selStart, selEnd - selStart);
      }
      queueMicrotask(onUpdate);
    });
    inputEl.addEventListener('input', () => {
      if (pendingWordDeleteEnd !== null) {
        const newPos = inputEl.selectionStart ?? inputEl.value.length;
        if (pendingWordDeleteEnd > newPos) {
          timestamps.splice(newPos, pendingWordDeleteEnd - newPos);
        }
        pendingWordDeleteEnd = null;
      }
      syncTimestampsToInput(inputEl, timestamps, onUpdate);
    });
    inputEl.addEventListener('paste', (e) => {
      e.preventDefault();
      showHygieneWarning('Clipboard paste is disabled — type your passphrase manually.');
    });
    inputEl.addEventListener('drop', (e) => {
      e.preventDefault();
      showHygieneWarning('Drag-and-drop text is disabled — type your passphrase manually.');
    });
    inputEl.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') {
        e.preventDefault();
        showHygieneWarning('Paste/drop blocked — manual typing required for cadence capture.');
        return;
      }
      if (e.inputType === 'deleteWordBackward' || e.inputType === 'deleteSoftLineBackward') {
        pendingWordDeleteEnd = inputEl.selectionStart ?? inputEl.value.length;
      }
    });
  }

  function bindVisibilityToggle(inputEl, btnEl, onToggle) {
    btnEl.addEventListener('click', () => {
      const showing = inputEl.type === 'password';
      inputEl.type = showing ? 'text' : 'password';
      btnEl.textContent = showing ? 'Hide' : 'Show';
      btnEl.setAttribute('aria-pressed', String(showing));
      if (onToggle) onToggle(showing);
      inputEl.focus();
    });
  }

  /* =========================================================================
     CRYPTO HASHING & PERSISTENCE (Native SHA-256 + localStorage)
     ========================================================================= */

  async function hashPassphrase(text) {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    }
    return `fb_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  function loadPersistedState() {
    try {
      const rawProfile = localStorage.getItem(STORAGE_PROFILE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile);
        const validIntervals = Array.isArray(parsed?.meanIntervals) &&
          parsed.meanIntervals.length >= 3 &&
          parsed.meanIntervals.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
        if (
          parsed &&
          typeof parsed.passphraseHash === 'string' &&
          parsed.passphraseHash.length >= 16 &&
          validIntervals
        ) {
          state.profile = parsed;
        }
      }
      const rawHistory = localStorage.getItem(STORAGE_HISTORY_KEY);
      if (rawHistory) {
        const parsedHist = JSON.parse(rawHistory);
        if (Array.isArray(parsedHist)) {
          state.history = parsedHist
            .filter(
              (entry) =>
                entry &&
                typeof entry.score === 'number' &&
                Number.isFinite(entry.score) &&
                typeof entry.tolerancePct === 'number' &&
                Number.isFinite(entry.tolerancePct)
            )
            .slice(0, MAX_HISTORY);
        }
      }
    } catch {
      // Ignore malformed storage
    }
  }

  function saveProfile(profile) {
    state.profile = profile;
    try {
      localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage quota errors
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(state.history.slice(0, MAX_HISTORY)));
    } catch {
      // Ignore storage quota errors
    }
  }

  /* =========================================================================
     UI RENDERING
     ========================================================================= */

  function setMode(nextMode, shouldFocus = true) {
    state.mode = nextMode;
    const isEnroll = nextMode === 'enroll';
    el.tabEnroll.classList.toggle('active', isEnroll);
    el.tabEnroll.setAttribute('aria-selected', String(isEnroll));
    el.tabEnroll.tabIndex = isEnroll ? 0 : -1;
    el.panelEnroll.hidden = !isEnroll;

    el.tabVerify.classList.toggle('active', !isEnroll);
    el.tabVerify.setAttribute('aria-selected', String(!isEnroll));
    el.tabVerify.tabIndex = isEnroll ? -1 : 0;
    el.panelVerify.hidden = isEnroll;

    resetVisibility();
    el.enrollInput.value = '';
    state.enrollTimestamps.length = 0;
    el.verifyInput.value = '';
    state.verifyTimestamps.length = 0;
    renderEnrollProgress();
    renderVerifyMeta();

    if (shouldFocus && el.vaultSplash.hidden) {
      if (!isEnroll && state.profile) {
        el.verifyInput.focus();
      } else if (isEnroll) {
        (state.targetPhrase ? el.enrollInput : el.phraseSetupInput).focus();
      }
    }
    renderCadenceBars();
  }

  function formatChar(ch) {
    return ch === ' ' ? '␣' : ch;
  }

  function renderProfileHeader() {
    if (state.profile) {
      el.profileStatusChip.textContent = 'Vault Active';
      el.profileStatusChip.classList.add('enrolled');
      el.resetProfileBtn.hidden = false;
      el.verifyTargetBadge.textContent = 'Vault: Protected';
    } else {
      el.profileStatusChip.textContent = 'Vault Unenrolled';
      el.profileStatusChip.classList.remove('enrolled');
      el.resetProfileBtn.hidden = true;
      el.verifyTargetBadge.textContent = 'Vault: Enroll First';
    }
  }

  function renderEnrollProgress() {
    const doneCount = state.enrollReps.length;
    el.repCounter.textContent = `${doneCount} / ${REQUIRED_REPS} Reps`;
    el.enrollPromptLabel.textContent =
      doneCount < REQUIRED_REPS ? `Rep ${doneCount + 1} of ${REQUIRED_REPS}` : 'Profile Ready';

    el.repDots.forEach((dot, idx) => {
      dot.classList.remove('done', 'active');
      const small = dot.querySelector('small');
      if (idx < doneCount) {
        dot.classList.add('done');
        const avg = Math.round(
          state.enrollReps[idx].reduce((a, b) => a + b, 0) / Math.max(1, state.enrollReps[idx].length)
        );
        small.textContent = `✓ ~${avg} ms`;
      } else if (idx === doneCount) {
        dot.classList.add('active');
        small.textContent = 'Next';
      } else {
        small.textContent = 'Pending';
      }
    });

    el.phraseSetupInput.disabled = state.phraseLocked;
    el.lockPhraseBtn.textContent = state.phraseLocked ? 'Change Phrase' : 'Lock Phrase';
    const targetPart = state.targetPhrase.length ? ` / ${state.targetPhrase.length}` : '';
    el.enrollCharCount.textContent =
      `${el.enrollInput.value.length}${targetPart} chars · ${state.enrollTimestamps.length} timestamps synced`;
  }

  function renderVerifyMeta() {
    el.verifyCharCount.textContent =
      `${el.verifyInput.value.length} chars · ${state.verifyTimestamps.length} timestamps synced`;
  }

  function renderCadenceBars(liveActualIntervals = null, revealExpected = null, expectedOverride = null) {
    const isVerify = state.mode === 'verify';
    const phrase = isVerify ? '' : state.targetPhrase;
    const expected = expectedOverride
      ? expectedOverride
      : isVerify
        ? (state.profile ? state.profile.meanIntervals : [])
        : (state.enrollReps.length > 0 ? averageIntervals(state.enrollReps) : []);

    if (!expected.length) {
      el.cadenceBars.innerHTML =
        '<div class="empty-cadence">Complete at least 1 enrollment repetition to visualize your biometric rhythm signature.</div>';
      el.metricAvgExpected.textContent = '—';
      el.metricAvgActual.textContent = '—';
      el.metricMode.textContent = state.scoringMode === 'strict' ? 'Strict ms' : 'Normalized';
      return;
    }

    const actual = liveActualIntervals !== null
      ? liveActualIntervals
      : isVerify && state.verifyTimestamps.length > 1
        ? getIntervals(state.verifyTimestamps)
        : isVerify && state.lastAttempt
          ? state.lastAttempt.actualIntervals
          : [];

    // In Unlock mode, render beats dynamically as the user types so beat count never leaks passphrase length
    if (isVerify && actual.length === 0) {
      el.cadenceBars.innerHTML =
        '<div class="empty-cadence">Start typing your passphrase — live cadence beats appear dynamically as you type.</div>';
      el.metricAvgExpected.textContent = '—';
      el.metricAvgActual.textContent = '—';
      el.metricMode.textContent = state.scoringMode === 'strict' ? 'Strict ms' : 'Normalized';
      return;
    }

    // Never reveal stored expected timings or passphrase end-boundary while typing or after a wrong passphrase
    const isLiveTyping = isVerify && state.verifyTimestamps.length > 1;
    const showExpected = !isVerify
      || (revealExpected !== null
        ? Boolean(revealExpected)
        : (!isLiveTyping && Boolean(state.lastAttempt && state.lastAttempt.textMatches)));

    const visibleCount = isVerify ? actual.length : expected.length;
    const evalResult = showExpected && actual.length
      ? scoreCadence(expected, actual, state.scoringMode, state.tolerancePct)
      : null;

    const visibleExpected = showExpected ? expected.slice(0, Math.min(expected.length, visibleCount)) : [];
    const maxMs = Math.max(120, ...(visibleExpected.length ? visibleExpected : [0]), ...(actual.length ? actual : [0]));
    const frag = document.createDocumentFragment();

    for (let i = 0; i < visibleCount; i += 1) {
      const hasExpected = showExpected && i < expected.length;
      const expMs = hasExpected ? expected[i] : null;
      const actMs = i < actual.length ? actual[i] : null;
      const beat = hasExpected && evalResult && evalResult.beats[i] ? evalResult.beats[i] : null;

      const row = document.createElement('div');
      row.className = 'beat-row';

      const pair = document.createElement('span');
      pair.className = 'beat-pair';
      const beatNum = String(i + 1).padStart(2, '0');
      const showLetters = !isVerify && state.revealChars;
      pair.textContent = showLetters
        ? `${beatNum} · ${formatChar(phrase[i] || '?')}→${formatChar(phrase[i + 1] || '?')}`
        : `Beat ${beatNum}`;

      const tracks = document.createElement('div');
      tracks.className = 'beat-tracks';

      const expTrack = document.createElement('div');
      expTrack.className = 'track';
      const expFill = document.createElement('div');
      expFill.className = 'bar-fill bar-expected';
      expFill.style.width = expMs !== null ? `${Math.min(100, (expMs / maxMs) * 100).toFixed(1)}%` : '0%';
      expTrack.appendChild(expFill);

      const actTrack = document.createElement('div');
      actTrack.className = 'track';
      const actFill = document.createElement('div');
      const statusClass = !showExpected
        ? (actMs !== null ? 'live' : 'pending')
        : !hasExpected
          ? 'drift'
          : beat
            ? (beat.withinTolerance ? 'match' : 'drift')
            : 'pending';
      actFill.className = `bar-fill bar-actual ${statusClass}`;
      actFill.style.width = actMs !== null ? `${Math.min(100, (actMs / maxMs) * 100).toFixed(1)}%` : '0%';
      actTrack.appendChild(actFill);

      tracks.appendChild(expTrack);
      tracks.appendChild(actTrack);

      const msLabel = document.createElement('span');
      msLabel.className = 'beat-ms';
      if (expMs !== null && actMs !== null) {
        msLabel.textContent = `${Math.round(expMs)} / ${Math.round(actMs)}ms`;
      } else if (expMs !== null) {
        msLabel.textContent = `${Math.round(expMs)}ms`;
      } else {
        msLabel.textContent = `${Math.round(actMs)}ms`;
      }

      row.appendChild(pair);
      row.appendChild(tracks);
      row.appendChild(msLabel);
      frag.appendChild(row);
    }

    el.cadenceBars.innerHTML = '';
    el.cadenceBars.appendChild(frag);

    const avgExp = visibleExpected.length
      ? Math.round(visibleExpected.reduce((a, b) => a + b, 0) / visibleExpected.length)
      : null;
    el.metricAvgExpected.textContent = avgExp !== null ? `${avgExp} ms` : '—';
    el.metricAvgActual.textContent = actual.length
      ? `${Math.round(actual.reduce((a, b) => a + b, 0) / actual.length)} ms`
      : '—';
    el.metricMode.textContent = state.scoringMode === 'strict' ? 'Strict ms' : 'Normalized';
  }

  function renderVerdict(result, textMatches) {
    if (!state.profile) {
      el.verifyVerdict.className = 'verdict-box neutral';
      el.vaultStateIcon.innerHTML = LOCKED_SVG;
      el.verdictTitle.textContent = 'VAULT UNENROLLED';
      el.verdictScore.textContent = '—%';
      el.verdictDetail.textContent = 'Switch to Enroll Vault and complete 3 repetitions first.';
      return;
    }

    if (!textMatches) {
      el.verifyVerdict.className = 'verdict-box denied';
      el.vaultStateIcon.innerHTML = LOCKED_SVG;
      el.verdictTitle.textContent = 'ACCESS DENIED — PASSPHRASE MISMATCH';
      el.verdictScore.textContent = '0.0%';
      el.verdictDetail.textContent = 'Passphrase did not match the enrolled secret. Rhythm verification aborted.';
      return;
    }

    const unlocked = result.passed;
    el.verifyVerdict.className = `verdict-box ${unlocked ? 'unlocked' : 'denied'}`;
    el.vaultStateIcon.innerHTML = unlocked ? UNLOCKED_SVG : LOCKED_SVG;
    el.verdictTitle.textContent = unlocked ? 'VAULT UNLOCKED — RHYTHM VERIFIED' : 'ACCESS DENIED — RHYTHM MISMATCH';
    el.verdictScore.textContent = `${result.score.toFixed(1)}%`;
    el.verdictDetail.textContent = unlocked
      ? `Similarity ${result.score.toFixed(1)}% met the ${result.passThreshold}% threshold (±${state.tolerancePct}% tolerance, ${state.scoringMode} mode).`
      : `Similarity ${result.score.toFixed(1)}% fell below the ${result.passThreshold}% threshold (±${state.tolerancePct}% tolerance, ${state.scoringMode} mode).`;
  }

  function renderHistory() {
    if (!state.history.length) {
      el.historyList.innerHTML = '<p class="muted">No unlock attempts recorded yet.</p>';
      return;
    }

    const frag = document.createDocumentFragment();
    state.history.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'history-item';

      const left = document.createElement('div');
      const timeStrong = document.createElement('strong');
      timeStrong.textContent = String(entry.time || '');
      const modeSpan = document.createElement('span');
      modeSpan.className = 'mono';
      modeSpan.textContent = String(entry.mode || '');
      left.append(timeStrong, ' · ', modeSpan, ` · Tolerance ±${entry.tolerancePct}%`);

      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '10px';

      const scoreSpan = document.createElement('span');
      scoreSpan.className = 'mono';
      scoreSpan.textContent = `${entry.score.toFixed(1)}%`;

      const badge = document.createElement('span');
      badge.className = `history-badge ${entry.unlocked ? 'unlocked' : 'denied'}`;
      badge.textContent = entry.unlocked ? 'UNLOCKED' : 'DENIED';

      right.appendChild(scoreSpan);
      right.appendChild(badge);
      row.appendChild(left);
      row.appendChild(right);
      frag.appendChild(row);
    });

    el.historyList.innerHTML = '';
    el.historyList.appendChild(frag);
  }

  function updateToleranceUI() {
    el.toleranceValue.textContent = `±${state.tolerancePct}%`;
    el.thresholdValue.textContent = `${100 - state.tolerancePct}%`;
    if (state.lastAttempt && state.profile) {
      const expectedVec = state.lastAttempt.isSimulated
        ? state.lastAttempt.simExpected
        : state.profile.meanIntervals;
      const result = scoreCadence(
        expectedVec,
        state.lastAttempt.actualIntervals,
        state.scoringMode,
        state.tolerancePct
      );
      renderVerdict(result, state.lastAttempt.textMatches);
      renderCadenceBars(
        state.lastAttempt.actualIntervals,
        state.lastAttempt.isSimulated ? true : state.lastAttempt.textMatches,
        state.lastAttempt.isSimulated ? state.lastAttempt.simExpected : null
      );
    } else {
      renderCadenceBars();
    }
  }

  /* =========================================================================
     EVENT WIRING
     ========================================================================= */

  let splashDismissing = false;
  const backgroundRegions = Array.from(document.querySelectorAll('header, main, footer'));

  function setBackgroundInert(isInert) {
    backgroundRegions.forEach((node) => { node.inert = isInert; });
  }

  function dismissSplash(immediate = false) {
    if (el.vaultSplash.hidden || splashDismissing) return;
    splashDismissing = true;
    const focusActiveInput = () => {
      if (state.mode === 'verify' && state.profile) {
        el.verifyInput.focus();
      } else if (state.targetPhrase) {
        el.enrollInput.focus();
      } else {
        el.phraseSetupInput.focus();
      }
    };
    if (immediate) {
      el.vaultSplash.hidden = true;
      setBackgroundInert(false);
      return;
    }
    el.vaultSplash.classList.add('is-unlocking');
    el.splashStatus.textContent = 'LOCK OPENED';
    el.enterVaultBtn.textContent = 'Entering Vault…';
    setTimeout(() => {
      el.vaultSplash.classList.add('is-leaving');
      setTimeout(() => {
        el.vaultSplash.hidden = true;
        setBackgroundInert(false);
        focusActiveInput();
      }, 420);
    }, 980);
  }

  el.vaultSplash.addEventListener('click', () => dismissSplash(false));
  el.enterVaultBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissSplash(false);
  });
  document.addEventListener('keydown', (e) => {
    if (!el.vaultSplash.hidden && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
      e.preventDefault();
      dismissSplash(false);
    }
  });

  el.tabEnroll.addEventListener('click', () => setMode('enroll'));
  el.tabVerify.addEventListener('click', () => setMode('verify'));

  [el.tabEnroll, el.tabVerify].forEach((tabEl) => {
    tabEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = state.mode === 'enroll' ? 'verify' : 'enroll';
        setMode(next, false);
        (next === 'enroll' ? el.tabEnroll : el.tabVerify).focus();
      }
    });
  });

  function resetVisibility() {
    [
      [el.phraseSetupInput, el.toggleSetupVisBtn],
      [el.enrollInput, el.toggleEnrollVisBtn],
      [el.verifyInput, el.toggleVerifyVisBtn],
    ].forEach(([inputEl, btnEl]) => {
      inputEl.type = 'password';
      btnEl.textContent = 'Show';
      btnEl.setAttribute('aria-pressed', 'false');
    });
    state.revealChars = false;
    renderProfileHeader();
  }

  const syncRevealState = (showing) => {
    state.revealChars = showing;
    renderProfileHeader();
    renderCadenceBars();
  };
  bindVisibilityToggle(el.phraseSetupInput, el.toggleSetupVisBtn);
  bindVisibilityToggle(el.enrollInput, el.toggleEnrollVisBtn, syncRevealState);
  bindVisibilityToggle(el.verifyInput, el.toggleVerifyVisBtn);

  el.phraseSetupInput.addEventListener('input', () => {
    if (!state.phraseLocked) {
      state.targetPhrase = el.phraseSetupInput.value.trim();
      renderEnrollProgress();
    }
  });
  el.phraseSetupInput.addEventListener('paste', (e) => {
    e.preventDefault();
    showHygieneWarning('Clipboard paste is disabled — type your passphrase manually.');
  });
  el.phraseSetupInput.addEventListener('drop', (e) => {
    e.preventDefault();
    showHygieneWarning('Drag-and-drop text is disabled — type your passphrase manually.');
  });

  el.lockPhraseBtn.addEventListener('click', () => {
    if (state.phraseLocked) {
      state.phraseLocked = false;
      state.enrollReps = [];
      state.enrollTimestamps.length = 0;
      el.enrollInput.value = '';
      el.enrollFeedback.className = 'verdict-box neutral';
      el.enrollFeedback.textContent = 'Passphrase unlocked — edit it and lock again to enroll.';
    } else {
      const candidate = el.phraseSetupInput.value.trim();
      if (candidate.length < 4) {
        el.enrollFeedback.className = 'verdict-box denied';
        el.enrollFeedback.textContent = 'Passphrase must be at least 4 characters long.';
        return;
      }
      el.phraseSetupInput.value = candidate;
      state.targetPhrase = candidate;
      state.phraseLocked = true;
      state.enrollReps = [];
      state.enrollTimestamps.length = 0;
      el.enrollInput.value = '';
      el.enrollInput.focus();
      el.enrollFeedback.className = 'verdict-box neutral';
      el.enrollFeedback.textContent = `Secret passphrase locked (${candidate.length} chars). Type it 3 times below.`;
    }
    renderEnrollProgress();
  });

  el.clearEnrollBtn.addEventListener('click', () => {
    el.enrollInput.value = '';
    state.enrollTimestamps.length = 0;
    renderEnrollProgress();
    el.enrollInput.focus();
  });

  el.restartEnrollBtn.addEventListener('click', () => {
    state.enrollReps = [];
    state.enrollTimestamps.length = 0;
    el.enrollInput.value = '';
    el.enrollFeedback.className = 'verdict-box neutral';
    el.enrollFeedback.textContent = 'Enrollment reps cleared. Type repetition 1 of 3.';
    renderEnrollProgress();
    renderCadenceBars();
  });

  el.enrollForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const candidate = el.phraseSetupInput.value.trim();
    if (candidate.length < 4) {
      el.enrollFeedback.className = 'verdict-box denied';
      el.enrollFeedback.textContent = 'Passphrase must be at least 4 characters long.';
      return;
    }

    if (!state.phraseLocked) {
      el.phraseSetupInput.value = candidate;
      state.targetPhrase = candidate;
      state.phraseLocked = true;
    }

    const typed = el.enrollInput.value;
    if (typed !== state.targetPhrase) {
      el.enrollFeedback.className = 'verdict-box denied';
      el.enrollFeedback.textContent = 'Passphrase mismatch — try this repetition again (click Show if needed).';
      el.enrollInput.value = '';
      state.enrollTimestamps.length = 0;
      renderEnrollProgress();
      return;
    }

    syncTimestampsToInput(el.enrollInput, state.enrollTimestamps, () => {});
    const intervals = getIntervals(state.enrollTimestamps);
    state.enrollReps.push(intervals);
    el.enrollInput.value = '';
    state.enrollTimestamps.length = 0;

    if (state.enrollReps.length < REQUIRED_REPS) {
      el.enrollFeedback.className = 'verdict-box neutral';
      el.enrollFeedback.textContent = `Repetition ${state.enrollReps.length} of ${REQUIRED_REPS} captured! Type it again.`;
      renderEnrollProgress();
      renderCadenceBars(intervals);
      el.enrollInput.focus();
      return;
    }

    const meanIntervals = averageIntervals(state.enrollReps);
    const passphraseHash = await hashPassphrase(state.targetPhrase);
    saveProfile({
      passphraseHash,
      meanIntervals,
      createdAt: new Date().toISOString(),
    });
    state.targetPhrase = '';
    el.phraseSetupInput.value = '';
    state.enrollReps = [];
    state.phraseLocked = false;
    state.lastAttempt = null;
    el.verifyVerdict.className = 'verdict-box neutral';
    el.vaultStateIcon.innerHTML = LOCKED_SVG;
    el.verdictTitle.textContent = 'VAULT LOCKED — AWAITING ATTEMPT';
    el.verdictScore.textContent = '—%';
    el.verdictDetail.textContent = 'Profile enrolled — type your passphrase at your natural rhythm to unlock.';
    renderProfileHeader();
    renderEnrollProgress();
    renderCadenceBars([]);

    el.enrollFeedback.className = 'verdict-box unlocked';
    el.enrollFeedback.textContent = 'Biometric vault profile enrolled and saved to localStorage! Switching to Unlock Vault…';

    setTimeout(() => setMode('verify'), 450);
  });

  el.clearVerifyBtn.addEventListener('click', () => {
    el.verifyInput.value = '';
    state.verifyTimestamps.length = 0;
    renderVerifyMeta();
    renderCadenceBars([]);
    el.verifyInput.focus();
  });

  el.verifyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.profile) {
      renderVerdict(null, false);
      return;
    }

    syncTimestampsToInput(el.verifyInput, state.verifyTimestamps, () => {});
    const typed = el.verifyInput.value;
    const actualIntervals = getIntervals(state.verifyTimestamps);
    const typedHash = await hashPassphrase(typed);
    const textMatches = typedHash === state.profile.passphraseHash;
    const result = textMatches
      ? scoreCadence(state.profile.meanIntervals, actualIntervals, state.scoringMode, state.tolerancePct)
      : { score: 0, passThreshold: 100 - state.tolerancePct, passed: false, beats: [] };

    state.lastAttempt = { actualIntervals, textMatches, isSimulated: false };
    renderVerdict(result, textMatches);
    renderCadenceBars(actualIntervals, textMatches);

    state.history.unshift({
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      mode: state.scoringMode === 'strict' ? 'Strict ms' : 'Normalized',
      tolerancePct: state.tolerancePct,
      score: textMatches ? result.score : 0,
      unlocked: textMatches && result.passed,
    });
    state.history = state.history.slice(0, MAX_HISTORY);
    saveHistory();
    renderHistory();

    el.verifyInput.value = '';
    state.verifyTimestamps.length = 0;
    renderVerifyMeta();
  });

  el.demoImpostorBtn.addEventListener('click', () => {
    if (!state.profile) {
      renderVerdict(null, false);
      return;
    }
    // Uses anonymous synthetic intervals so Simulate Impostor never leaks real passphrase length or timings
    const simExpected = [132, 108, 154, 118, 146];
    const simActual = [258, 49, 301, 53, 285];
    const result = scoreCadence(
      simExpected,
      simActual,
      state.scoringMode,
      state.tolerancePct
    );
    state.lastAttempt = {
      actualIntervals: simActual,
      textMatches: true,
      isSimulated: true,
      simExpected,
    };
    renderVerdict(result, true);
    renderCadenceBars(simActual, true, simExpected);
    state.history.unshift({
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      mode: `${state.scoringMode === 'strict' ? 'Strict ms' : 'Normalized'} (Sim)`,
      tolerancePct: state.tolerancePct,
      score: result.score,
      unlocked: result.passed,
    });
    state.history = state.history.slice(0, MAX_HISTORY);
    saveHistory();
    renderHistory();
  });

  el.toleranceSlider.addEventListener('input', (e) => {
    state.tolerancePct = Number(e.target.value);
    updateToleranceUI();
  });

  el.modeStrictBtn.addEventListener('click', () => {
    state.scoringMode = 'strict';
    el.modeStrictBtn.classList.add('active');
    el.modeStrictBtn.setAttribute('aria-pressed', 'true');
    el.modeNormalizedBtn.classList.remove('active');
    el.modeNormalizedBtn.setAttribute('aria-pressed', 'false');
    updateToleranceUI();
  });

  el.modeNormalizedBtn.addEventListener('click', () => {
    state.scoringMode = 'normalized';
    el.modeNormalizedBtn.classList.add('active');
    el.modeNormalizedBtn.setAttribute('aria-pressed', 'true');
    el.modeStrictBtn.classList.remove('active');
    el.modeStrictBtn.setAttribute('aria-pressed', 'false');
    updateToleranceUI();
  });

  el.resetProfileBtn.addEventListener('click', () => {
    state.profile = null;
    state.enrollReps = [];
    state.enrollTimestamps.length = 0;
    state.verifyTimestamps.length = 0;
    state.lastAttempt = null;
    state.phraseLocked = false;
    state.targetPhrase = '';
    state.scoringMode = 'strict';
    state.tolerancePct = 30;
    el.toleranceSlider.value = '30';
    el.modeStrictBtn.classList.add('active');
    el.modeStrictBtn.setAttribute('aria-pressed', 'true');
    el.modeNormalizedBtn.classList.remove('active');
    el.modeNormalizedBtn.setAttribute('aria-pressed', 'false');
    el.phraseSetupInput.value = '';
    el.enrollInput.value = '';
    el.verifyInput.value = '';
    state.history = [];
    el.enrollFeedback.className = 'verdict-box neutral';
    el.enrollFeedback.textContent = 'Ready — type your secret passphrase 3 times to build your rhythm signature.';
    try {
      localStorage.removeItem(STORAGE_PROFILE_KEY);
      localStorage.removeItem(STORAGE_HISTORY_KEY);
    } catch {
      // Ignore
    }
    renderProfileHeader();
    renderEnrollProgress();
    renderVerifyMeta();
    renderHistory();
    renderVerdict(null, false);
    updateToleranceUI();
    setMode('enroll');
  });

  el.clearHistoryBtn.addEventListener('click', () => {
    state.history = [];
    saveHistory();
    renderHistory();
  });

  attachStrictInputGuards(el.enrollInput, state.enrollTimestamps, () => {
    renderEnrollProgress();
    if (state.enrollTimestamps.length > 1) {
      renderCadenceBars(getIntervals(state.enrollTimestamps));
    } else if (state.profile || state.enrollReps.length) {
      renderCadenceBars([]);
    }
  });

  attachStrictInputGuards(el.verifyInput, state.verifyTimestamps, () => {
    renderVerifyMeta();
    if (state.profile && state.verifyTimestamps.length > 1) {
      renderCadenceBars(getIntervals(state.verifyTimestamps), false);
    } else if (state.profile) {
      renderCadenceBars([], false);
    }
  });

  window.CadenceLock = {
    getIntervals,
    averageIntervals,
    normalizeIntervals,
    scoreCadence,
  };

  // Boot
  const params = new URLSearchParams(location.search);
  const isDemoVerify = params.get('demo') === 'verify';
  if (isDemoVerify || params.get('skipSplash') === '1') {
    dismissSplash(true);
  }
  loadPersistedState();
  if (isDemoVerify) {
    const demoExpected = [118, 94, 132, 108, 125, 162, 140, 105, 114, 128, 155, 138, 110, 102, 119];
    const demoActual = [122, 91, 139, 104, 130, 158, 144, 112, 109, 135, 149, 142, 107, 99, 124];
    const demoScore = scoreCadence(demoExpected, demoActual, 'strict', 30).score;
    state.profile = {
      passphraseHash: 'demo_profile_hash_v1',
      meanIntervals: demoExpected,
      createdAt: new Date().toISOString(),
    };
    state.lastAttempt = { actualIntervals: demoActual, textMatches: true };
    state.history = [
      { time: '09:14:22', mode: 'Strict ms', tolerancePct: 30, score: demoScore, unlocked: true },
      { time: '09:13:58', mode: 'Strict ms', tolerancePct: 30, score: 42.8, unlocked: false },
      { time: '09:13:11', mode: 'Normalized', tolerancePct: 30, score: 94.5, unlocked: true },
    ];
  }
  renderProfileHeader();
  renderEnrollProgress();
  renderVerifyMeta();
  renderHistory();
  updateToleranceUI();
  if (isDemoVerify) {
    setMode('verify', false);
  }
  if (!el.vaultSplash.hidden) {
    setBackgroundInert(true);
    el.enterVaultBtn.focus();
  }
})();
