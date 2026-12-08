/* imgsfix — audio-trimmer.js
   100% Client-Side Multi-Track DAW & Studio Audio Editor:
   - Imports Audio (MP3, WAV, M4A, OGG, FLAC, WebM) & Video (MP4, WebM, MOV) via AudioContext.decodeAudioData
   - Live Microphone Recording (getUserMedia + real-time canvas waveform + strict MediaStream cleanup)
   - Track 1 Multi-Clip Free-Gap Non-Linear Timeline (Scissors [C], Select [V], Delete leaving gap, Magnet Snap, Trim Handles, Visual Corner Fade Handles, Overlapping X-Crossfade)
   - Track 2 Background Music / Bed Track with Smart Auto-Ducking driven by Track 1 RMS speech activity
   - Auto Strip Silence (adjustable dB threshold & min silence duration + optional compact gaps)
   - One-Click Voice Clarity & Noise Gate (80Hz HPF + Presence EQ + Compressor + RMS Noise Gate)
   - Preserves all Web Audio DSP: WSOLA Time-Stretch & Pitch, 3-Band EQ + Presets, Studio Reverb, Auto-Balance, Live Stereo VU Meter, MP3 (@breezystack/lamejs), WAV & OGG/WebM Export
   - Local .aproj Save & Load with prototype-pollution & schema validation
   - Zero XSS (textContent / createElement only) & strict memory cleanup
*/
import { Mp3Encoder } from '@breezystack/lamejs';

(function () {
  'use strict';

  var I = window.imgsfix || {};
  var $ = I.$ || function (s, r) { return (r || document).querySelector(s); };
  var t = I.t || function (k) { return k; };
  var toast = I.toast || function () {};

  var MAX_FILE_BYTES = 250 * 1024 * 1024;
  var MAX_CLIP_DURATION_SEC = 1800; // 30 minutes safety guard
  var MAX_UNDO = 25;
  var MIN_CLIP_DUR = 0.08;
  var VALID_EXT_RE = /\.(mp3|wav|ogg|oga|m4a|mp4|aac|flac|webm|opus|mov|mkv|m4v)$/i;
  var VALID_PROJ_RE = /\.(aproj|json)$/i;

  var EQ_PRESETS = {
    flat: { bass: 0, mid: 0, treble: 0 },
    podcast: { bass: -2, mid: 3.5, treble: 4.5 },
    bass: { bass: 6, mid: 0, treble: 1.5 }
  };

  /* ----- DOM References ----- */
  var atFileInput = $('#atFileInput');
  var atAddFileInput = $('#atAddFileInput');
  var atBedFileInput = $('#atBedFileInput');
  var atProjInput = $('#atProjInput');
  var atStartBrowseInput = $('#atStartBrowseInput');

  var atErrorBanner = $('#atErrorBanner');
  var atLoadingCard = $('#atLoadingCard');
  var atLoadingText = $('#atLoadingText');
  var atWorkspace = $('#atWorkspace');

  // Start Modal
  var atStartModal = $('#atStartModal');
  var btnAtStartClose = $('#btnAtStartClose');
  var btnAtBrowse = $('#btnAtBrowse');
  var btnAtStartMic = $('#btnAtStartMic');
  var btnAtStartBlank = $('#btnAtStartBlank');
  var btnAtDemo = $('#btnAtDemo');
  var atDropzone = $('#atDropzone');
  var btnAtStartOpenProj = $('#btnAtStartOpenProj');

  // Rail & Drawer
  var railBtns = Array.prototype.slice.call(document.querySelectorAll('[data-ae-tab]'));
  var aeDrawer = $('#aeDrawer');
  var aeDrawerTitle = $('#aeDrawerTitle');
  var btnAeCloseDrawer = $('#btnAeCloseDrawer');
  var drawerPanels = Array.prototype.slice.call(document.querySelectorAll('[data-ae-panel]'));

  var btnAtClear = $('#btnAtClear');
  var btnAtOpenProj = $('#btnAtOpenProj');
  var btnAtSaveProj = $('#btnAtSaveProj');
  var btnAtAddMedia = $('#btnAtAddMedia');
  var btnAtMicRecord = $('#btnAtMicRecord');
  var btnAtMicLabel = $('#btnAtMicLabel');
  var atMicTimer = $('#atMicTimer');
  var btnAtToolSelect = $('#btnAtToolSelect');
  var btnAtToolScissors = $('#btnAtToolScissors');
  var btnAtDeleteClip = $('#btnAtDeleteClip');
  var btnAtStripSilence = $('#btnAtStripSilence');
  var btnAtUndo = $('#btnAtUndo');
  var btnAtRedo = $('#btnAtRedo');
  var btnAtZoomOut = $('#btnAtZoomOut');
  var atZoomReadout = $('#atZoomReadout');
  var btnAtZoomIn = $('#btnAtZoomIn');
  var btnAtZoomReset = $('#btnAtZoomReset');

  // Stage Header & Canvas
  var atProjectTitle = $('#atProjectTitle');
  var atMetaClips = $('#atMetaClips');
  var atMetaRate = $('#atMetaRate');
  var atSelClipTitle = $('#atSelClipTitle');
  var btnAtSnap = $('#btnAtSnap');
  var btnAtSplit = $('#btnAtSplit');
  var atWaveStage = $('#atWaveStage');
  var atWaveCanvas = $('#atWaveCanvas');
  var atHandleStart = $('#atHandleStart');
  var atHandleEnd = $('#atHandleEnd');
  var atPanRow = $('#atPanRow');
  var atPanSlider = $('#atPanSlider');

  // Transport & Live Stereo VU
  var btnAtPlayAll = $('#btnAtPlayAll');
  var btnAtPlayClip = $('#btnAtPlayClip');
  var btnAtStop = $('#btnAtStop');
  var btnAtLoop = $('#btnAtLoop');
  var atPlayheadReadout = $('#atPlayheadReadout');
  var atOutputDur = $('#atOutputDur');
  var atVuPeakReadout = $('#atVuPeakReadout');
  var atVuCanvas = $('#atVuCanvas');

  // Drawer 1: Clip FX & Strip Silence
  var btnAtMoveLeft = $('#btnAtMoveLeft');
  var btnAtMoveRight = $('#btnAtMoveRight');
  var btnAtDupClip = $('#btnAtDupClip');
  var btnAtResetClip = $('#btnAtResetClip');
  var atClipInspectorName = $('#atClipInspectorName');
  var atClipInspectorDur = $('#atClipInspectorDur');
  var atClipGainSlider = $('#atClipGainSlider');
  var atClipGainReadout = $('#atClipGainReadout');
  var atClipXfadeSlider = $('#atClipXfadeSlider');
  var atClipXfadeReadout = $('#atClipXfadeReadout');
  var atClipFadeInSlider = $('#atClipFadeInSlider');
  var atClipFadeInReadout = $('#atClipFadeInReadout');
  var atClipFadeOutSlider = $('#atClipFadeOutSlider');
  var atClipFadeOutReadout = $('#atClipFadeOutReadout');
  var atClipSpeedSlider = $('#atClipSpeedSlider');
  var atClipSpeedReadout = $('#atClipSpeedReadout');
  var atClipPitchSlider = $('#atClipPitchSlider');
  var atClipPitchReadout = $('#atClipPitchReadout');
  var silenceBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-silence]'));

  var btnAtStripSilenceDrawer = $('#btnAtStripSilenceDrawer');
  var atStripThreshSlider = $('#atStripThreshSlider');
  var atStripThreshReadout = $('#atStripThreshReadout');
  var atStripMinSlider = $('#atStripMinSlider');
  var atStripMinReadout = $('#atStripMinReadout');
  var btnAtStripCompact = $('#btnAtStripCompact');

  // Drawer 2: Voice Pro, Live Mic & Track 2 Auto-Ducking
  var micTargetBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-mic-target]'));
  var atMicTargetBadge = $('#atMicTargetBadge');
  var btnAtMicDrawer = $('#btnAtMicDrawer');
  var atMicStatus = $('#atMicStatus');
  var btnAtVoiceClarity = $('#btnAtVoiceClarity');
  var atGateThreshSlider = $('#atGateThreshSlider');
  var atGateThreshReadout = $('#atGateThreshReadout');
  var atPresenceSlider = $('#atPresenceSlider');
  var atPresenceReadout = $('#atPresenceReadout');

  var btnAtMuteBed = $('#btnAtMuteBed');
  var btnAtClearBed = $('#btnAtClearBed');
  var atBedTitle = $('#atBedTitle');
  var atBedDur = $('#atBedDur');
  var btnAtAddBed = $('#btnAtAddBed');
  var atBedVolSlider = $('#atBedVolSlider');
  var atBedVolReadout = $('#atBedVolReadout');
  var atBedFadeInSlider = $('#atBedFadeInSlider');
  var atBedFadeInReadout = $('#atBedFadeInReadout');
  var atBedFadeOutSlider = $('#atBedFadeOutSlider');
  var atBedFadeOutReadout = $('#atBedFadeOutReadout');
  var btnAtAutoDuck = $('#btnAtAutoDuck');
  var atDuckDepthSlider = $('#atDuckDepthSlider');
  var atDuckDepthReadout = $('#atDuckDepthReadout');

  // Drawer 3: Master EQ, Reverb, Auto-Balance
  var btnAtResetMasterFx = $('#btnAtResetMasterFx');
  var eqPresetBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-eq]'));
  var atEqBassSlider = $('#atEqBassSlider');
  var atEqBassReadout = $('#atEqBassReadout');
  var atEqMidSlider = $('#atEqMidSlider');
  var atEqMidReadout = $('#atEqMidReadout');
  var atEqTrebleSlider = $('#atEqTrebleSlider');
  var atEqTrebleReadout = $('#atEqTrebleReadout');
  var atReverbSlider = $('#atReverbSlider');
  var atReverbReadout = $('#atReverbReadout');
  var btnAtAutoBalance = $('#btnAtAutoBalance');

  // Drawer 4: Export & .aproj
  var formatBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-format]'));
  var atMp3BitrateBox = $('#atMp3BitrateBox');
  var mp3BitrateBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-bitrate]'));
  var atExportChBox = $('#atExportChBox');
  var exportChBtns = Array.prototype.slice.call(document.querySelectorAll('[data-at-channels]'));
  var atExportFilenameInput = $('#atExportFilenameInput');
  var atCompressedTag = $('#atCompressedTag');
  var atExportProgressWrap = $('#atExportProgressWrap');
  var atExportStatusText = $('#atExportStatusText');
  var btnAtCancelExport = $('#btnAtCancelExport');
  var btnAtExport = $('#btnAtExport');
  var btnAtDrawerSaveProj = $('#btnAtDrawerSaveProj');
  var btnAtDrawerOpenProj = $('#btnAtDrawerOpenProj');

  /* ----- DAW Studio State ----- */
  var state = {
    audioCtx: null,
    sources: Object.create(null),
    dspCache: Object.create(null),
    nextSrcId: 1,
    nextClipId: 1,
    projectName: 'master_mix',
    projectRate: 44100,
    activeTab: 'select',
    toolMode: 'select', // 'select' | 'scissors'
    snapEnabled: true,
    hoverCut: null, // { track: 1|2, clipId, time }
    snapGuideTime: null,
    track1: { clips: [] },
    track2: {
      clips: [],
      volumePct: 35,
      fadeIn: 1.5,
      fadeOut: 2.0,
      muted: false,
      autoDuck: false,
      duckDepthPct: 55
    },
    voicePro: {
      enabled: false,
      gateThresholdDb: -40,
      presenceDb: 4.5
    },
    stripSilence: {
      thresholdDb: -38,
      minSilenceSec: 0.45,
      compactGaps: false
    },
    master: {
      eqPreset: 'flat',
      bassDb: 0,
      midDb: 0,
      trebleDb: 0,
      reverbPct: 0,
      autoBalance: false
    },
    selectedTrack: 1,
    selectedClipId: null,
    playhead: 0,
    rulerHoverTime: null,
    loopSelection: false,
    zoom: 1,
    pan: 0,
    exportFormat: 'mp3',
    mp3BitrateKbps: 192,
    exportChannels: 2,
    isExporting: false,
    exportCancelled: false,
    isDecoding: false,
    undoStack: [],
    redoStack: [],
    vuHoldPeakL: 0,
    vuHoldPeakR: 0,
    mic: {
      isRecording: false,
      targetTrack: 1,
      stream: null,
      sourceNode: null,
      processorNode: null,
      analyser: null,
      muteGain: null,
      chunks: [],
      livePeaks: [],
      sampleRate: 44100,
      startTimeMs: 0,
      startTimelinePos: 0,
      rafId: 0
    },
    playback: {
      isPlaying: false,
      mode: 'mix',
      sessionId: 0,
      nodes: [],
      liveMaster: null,
      analyserL: null,
      analyserR: null,
      ctxStartTime: 0,
      playOffset: 0,
      playSpanEnd: 0,
      rafId: 0
    }
  };

  /* ----- Utility Helpers ----- */
  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function sanitizeFilename(raw) {
    var noExt = String(raw || 'audio').replace(/\.[^/.]+$/, '');
    var cleaned = noExt
      .replace(/[/\\:*?"<>|\x00-\x1F]/g, '-')
      .replace(/\s+/g, '_')
      .replace(/-+/g, '-')
      .replace(/^[._-]+|[._-]+$/g, '');
    return cleaned.slice(0, 80) || 'audio';
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    var mins = Math.floor(sec / 60);
    var rem = sec - mins * 60;
    var whole = Math.floor(rem);
    var cs = Math.floor((rem - whole) * 100 + 0.0001);
    if (cs >= 100) { cs = 0; whole += 1; }
    if (whole >= 60) { whole = 0; mins += 1; }
    return (
      String(mins).padStart(2, '0') + ':' +
      String(whole).padStart(2, '0') + '.' +
      String(cs).padStart(2, '0')
    );
  }

  function formatShortTimer(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    var mins = Math.floor(sec / 60);
    var whole = Math.floor(sec % 60);
    return String(mins).padStart(2, '0') + ':' + String(whole).padStart(2, '0');
  }

  function formatRulerTime(sec, tickStep) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    if (tickStep && tickStep < 1) {
      return (Math.round(sec * 10) / 10).toFixed(1) + 's';
    }
    return Math.round(sec) + 's';
  }

  function getAudioContextCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function getOfflineAudioContextCtor() {
    return window.OfflineAudioContext || window.webkitOfflineAudioContext || null;
  }

  function ensureAudioContext() {
    if (state.audioCtx && state.audioCtx.state !== 'closed') {
      return state.audioCtx;
    }
    var Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    state.audioCtx = new Ctor();
    return state.audioCtx;
  }

  function getSupportedCompressedMime() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return null;
    }
    var candidates = [
      { mime: 'audio/ogg;codecs=opus', ext: 'ogg', label: 'OGG' },
      { mime: 'audio/ogg', ext: 'ogg', label: 'OGG' },
      { mime: 'audio/webm;codecs=opus', ext: 'webm', label: 'WEBM' },
      { mime: 'audio/webm', ext: 'webm', label: 'WEBM' }
    ];
    for (var i = 0; i < candidates.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(candidates[i].mime)) return candidates[i];
      } catch (e) {}
    }
    return null;
  }

  function syncDocumentMeta() {
    var titlePrefix = t('t_audio_trim_t');
    if (titlePrefix && titlePrefix !== 't_audio_trim_t') {
      document.title = titlePrefix + ' — imgsfix';
    }
    var metaDesc = document.querySelector('meta[name="description"]');
    var descVal = t('at_meta_desc');
    if (metaDesc && descVal && descVal !== 'at_meta_desc') {
      metaDesc.setAttribute('content', descVal);
    }
  }

  function showError(msg) {
    if (!atErrorBanner) return;
    atErrorBanner.textContent = msg;
    atErrorBanner.classList.remove('hide');
  }

  function hideError() {
    if (!atErrorBanner) return;
    atErrorBanner.textContent = '';
    atErrorBanner.classList.add('hide');
  }

  function openStartModal() {
    if (atStartModal) atStartModal.classList.remove('hide');
  }

  function closeStartModal() {
    if (atStartModal) atStartModal.classList.add('hide');
    requestAnimationFrame(drawTimeline);
  }

  /* ----- Collapsible Overlay Drawer & 5-Tab Rail Navigation ----- */
  var DRAWER_TITLES = {
    clip: 'at_card_clip_t',
    voice: 'at_rail_voice_t',
    eq: 'at_card_eq_t',
    export: 'at_card_export_t'
  };

  function setActiveRailTab(tabId) {
    if (!tabId) tabId = 'select';
    var isSameOpen = (tabId !== 'select' && state.activeTab === tabId && aeDrawer && aeDrawer.classList.contains('is-open'));
    if (tabId === 'select' || isSameOpen) {
      state.activeTab = 'select';
      if (aeDrawer) {
        aeDrawer.classList.remove('is-open');
        aeDrawer.setAttribute('aria-hidden', 'true');
      }
    } else {
      state.activeTab = tabId;
      if (aeDrawer) {
        aeDrawer.classList.add('is-open');
        aeDrawer.setAttribute('aria-hidden', 'false');
      }
      if (aeDrawerTitle && DRAWER_TITLES[tabId]) {
        aeDrawerTitle.textContent = t(DRAWER_TITLES[tabId]);
      }
      drawerPanels.forEach(function (panel) {
        panel.classList.toggle('is-active', panel.getAttribute('data-ae-panel') === tabId);
      });
    }
    railBtns.forEach(function (btn) {
      var active = btn.getAttribute('data-ae-tab') === state.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function setToolMode(mode) {
    state.toolMode = (mode === 'scissors') ? 'scissors' : 'select';
    state.hoverCut = null;
    if (btnAtToolSelect) {
      btnAtToolSelect.classList.toggle('is-active', state.toolMode === 'select');
      btnAtToolSelect.setAttribute('aria-pressed', String(state.toolMode === 'select'));
    }
    if (btnAtToolScissors) {
      btnAtToolScissors.classList.toggle('is-active', state.toolMode === 'scissors');
      btnAtToolScissors.setAttribute('aria-pressed', String(state.toolMode === 'scissors'));
    }
    if (atWaveStage) {
      atWaveStage.classList.toggle('is-scissors', state.toolMode === 'scissors');
    }
    drawTimeline();
  }

  /* ----- Clip & Timeline Math (Free-Gap Non-Linear) ----- */
  function clipDur(clip) {
    if (!clip) return 0;
    var raw = Math.max(0.05, clip.trimOut - clip.trimIn);
    return clip.isSilence ? raw : Math.max(0.05, raw / (clip.speed || 1));
  }

  function getEffectiveCrossfade(prevClip, currClip) {
    if (!prevClip || !currClip || prevClip.isSilence || currClip.isSilence) return 0;
    var prevEnd = prevClip.timelineStart + clipDur(prevClip);
    var actualOverlap = Math.max(0, prevEnd - currClip.timelineStart);
    var sliderReq = currClip.crossfade || 0;
    var rawXf = Math.max(actualOverlap, sliderReq);
    if (rawXf <= 0.01) return 0;
    var maxAllowed = Math.min(clipDur(prevClip) * 0.48, clipDur(currClip) * 0.48, 4.0);
    return clamp(rawXf, 0, Math.max(0, maxAllowed));
  }

  function sortTrack1Clips() {
    state.track1.clips.sort(function (a, b) {
      if (Math.abs(a.timelineStart - b.timelineStart) > 0.001) {
        return a.timelineStart - b.timelineStart;
      }
      return String(a.id).localeCompare(String(b.id));
    });
  }

  function applyCrossfadePull(targetClip) {
    sortTrack1Clips();
    var clips = state.track1.clips;
    var idx = clips.indexOf(targetClip);
    if (idx <= 0) return;
    var prev = clips[idx - 1];
    var prevEnd = prev.timelineStart + clipDur(prev);
    var req = targetClip.crossfade || 0;
    if (req > 0) {
      var clampedXf = clamp(req, 0, Math.min(clipDur(prev) * 0.48, clipDur(targetClip) * 0.48, 3.0));
      targetClip.timelineStart = Math.max(0, prevEnd - clampedXf);
    }
  }

  function getTrack1Duration() {
    var clips = state.track1.clips;
    var maxEnd = 0;
    for (var i = 0; i < clips.length; i++) {
      var end = clips[i].timelineStart + clipDur(clips[i]);
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  function sortTrack2Clips() {
    state.track2.clips.sort(function (a, b) {
      if (Math.abs(a.timelineStart - b.timelineStart) > 0.001) {
        return a.timelineStart - b.timelineStart;
      }
      return String(a.id).localeCompare(String(b.id));
    });
  }

  function getTrack2Duration(includeMuted) {
    var clips = state.track2.clips;
    var maxEnd = 0;
    for (var i = 0; i < clips.length; i++) {
      if (!includeMuted && (state.track2.muted || clips[i].muted)) continue;
      var end = clips[i].timelineStart + clipDur(clips[i]);
      if (end > maxEnd) maxEnd = end;
    }
    return maxEnd;
  }

  function getProjectDuration() {
    var d1 = getTrack1Duration();
    var d2 = getTrack2Duration(true);
    var recEnd = state.mic.isRecording
      ? state.mic.startTimelinePos + ((performance.now() - state.mic.startTimeMs) / 1000) + 1.5
      : 0;
    return Math.max(d1 + 10, d2 + 10, recEnd, 60);
  }

  function getMixExportDuration() {
    var d1 = getTrack1Duration();
    var d2 = getTrack2Duration(false);
    return Math.max(d1, d2);
  }

  function getSelectedTrack2Clip() {
    var clips = state.track2.clips;
    if (!clips.length) return null;
    if (state.selectedTrack === 2 && state.selectedClipId) {
      for (var i = 0; i < clips.length; i++) {
        if (clips[i].id === state.selectedClipId) return clips[i];
      }
    }
    return clips[0] || null;
  }

  function getSelectedClip() {
    if (state.selectedTrack === 2) return getSelectedTrack2Clip();
    var clips = state.track1.clips;
    for (var i = 0; i < clips.length; i++) {
      if (clips[i].id === state.selectedClipId) return clips[i];
    }
    return clips[0] || null;
  }

  /* ----- Undo / Redo Stack (MAX_UNDO = 25) ----- */
  function cloneClip(c) {
    return {
      id: c.id,
      srcId: c.srcId,
      isSilence: !!c.isSilence,
      title: c.title,
      trimIn: c.trimIn,
      trimOut: c.trimOut,
      timelineStart: c.timelineStart,
      gainPct: c.gainPct,
      fadeIn: c.fadeIn,
      fadeOut: c.fadeOut,
      muted: !!c.muted,
      speed: c.speed,
      pitchSemis: c.pitchSemis,
      crossfade: c.crossfade
    };
  }

  function captureSnapshot() {
    return {
      track1Clips: state.track1.clips.map(cloneClip),
      track2Clips: state.track2.clips.map(cloneClip),
      track2Vol: state.track2.volumePct,
      track2FadeIn: state.track2.fadeIn,
      track2FadeOut: state.track2.fadeOut,
      track2Muted: state.track2.muted,
      track2AutoDuck: state.track2.autoDuck,
      track2DuckDepth: state.track2.duckDepthPct,
      voicePro: {
        enabled: state.voicePro.enabled,
        gateThresholdDb: state.voicePro.gateThresholdDb,
        presenceDb: state.voicePro.presenceDb
      },
      selectedTrack: state.selectedTrack,
      selectedClipId: state.selectedClipId,
      playhead: state.playhead,
      master: {
        eqPreset: state.master.eqPreset,
        bassDb: state.master.bassDb,
        midDb: state.master.midDb,
        trebleDb: state.master.trebleDb,
        reverbPct: state.master.reverbPct,
        autoBalance: state.master.autoBalance
      }
    };
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    stopPlayback(false);
    state.track1.clips = snap.track1Clips.map(cloneClip);
    if (Array.isArray(snap.track2Clips)) {
      state.track2.clips = snap.track2Clips.map(cloneClip);
    } else if (snap.track2Clip) {
      state.track2.clips = [cloneClip(snap.track2Clip)];
    } else {
      state.track2.clips = [];
    }
    state.track2.volumePct = snap.track2Vol;
    state.track2.fadeIn = snap.track2FadeIn;
    state.track2.fadeOut = snap.track2FadeOut;
    state.track2.muted = snap.track2Muted;
    state.track2.autoDuck = !!snap.track2AutoDuck;
    state.track2.duckDepthPct = snap.track2DuckDepth || 55;
    if (snap.voicePro) {
      state.voicePro.enabled = !!snap.voicePro.enabled;
      state.voicePro.gateThresholdDb = snap.voicePro.gateThresholdDb;
      state.voicePro.presenceDb = snap.voicePro.presenceDb;
    }
    state.selectedTrack = snap.selectedTrack;
    state.selectedClipId = snap.selectedClipId;
    state.playhead = snap.playhead;
    if (snap.master) {
      state.master.eqPreset = snap.master.eqPreset;
      state.master.bassDb = snap.master.bassDb;
      state.master.midDb = snap.master.midDb;
      state.master.trebleDb = snap.master.trebleDb;
      state.master.reverbPct = snap.master.reverbPct;
      state.master.autoBalance = snap.master.autoBalance;
    }
    syncAllUI();
  }

  function pushUndo() {
    state.undoStack.push(captureSnapshot());
    if (state.undoStack.length > MAX_UNDO) {
      state.undoStack.shift();
      pruneUnusedSources();
    }
    state.redoStack = [];
    updateHistoryButtons();
  }

  function performUndo() {
    if (!state.undoStack.length) return;
    state.redoStack.push(captureSnapshot());
    var prev = state.undoStack.pop();
    restoreSnapshot(prev);
    updateHistoryButtons();
  }

  function performRedo() {
    if (!state.redoStack.length) return;
    state.undoStack.push(captureSnapshot());
    var next = state.redoStack.pop();
    restoreSnapshot(next);
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    if (btnAtUndo) btnAtUndo.disabled = state.undoStack.length === 0;
    if (btnAtRedo) btnAtRedo.disabled = state.redoStack.length === 0;
  }

  function collectSrcRefs(list, set) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].srcId) set[list[i].srcId] = true;
    }
  }

  function pruneUnusedSources() {
    var active = Object.create(null);
    collectSrcRefs(state.track1.clips, active);
    collectSrcRefs(state.track2.clips, active);
    for (var u = 0; u < state.undoStack.length; u++) {
      collectSrcRefs(state.undoStack[u].track1Clips, active);
      if (Array.isArray(state.undoStack[u].track2Clips)) {
        collectSrcRefs(state.undoStack[u].track2Clips, active);
      } else if (state.undoStack[u].track2Clip && state.undoStack[u].track2Clip.srcId) {
        active[state.undoStack[u].track2Clip.srcId] = true;
      }
    }
    for (var r = 0; r < state.redoStack.length; r++) {
      collectSrcRefs(state.redoStack[r].track1Clips, active);
      if (Array.isArray(state.redoStack[r].track2Clips)) {
        collectSrcRefs(state.redoStack[r].track2Clips, active);
      } else if (state.redoStack[r].track2Clip && state.redoStack[r].track2Clip.srcId) {
        active[state.redoStack[r].track2Clip.srcId] = true;
      }
    }
    var srcKeys = Object.keys(state.sources);
    for (var k = 0; k < srcKeys.length; k++) {
      var sid = srcKeys[k];
      if (!active[sid]) {
        state.sources[sid].audioBuffer = null;
        state.sources[sid].peaksMin = null;
        state.sources[sid].peaksMax = null;
        delete state.sources[sid];
      }
    }
    var cacheKeys = Object.keys(state.dspCache);
    for (var c = 0; c < cacheKeys.length; c++) {
      var ck = cacheKeys[c];
      var sidPart = ck.split('|')[0];
      if (!active[sidPart]) {
        state.dspCache[ck] = null;
        delete state.dspCache[ck];
      }
    }
  }

  /* ----- Peaks & DSP Processing (WSOLA Time-Stretch + Pitch) ----- */
  function computePeaks(buffer) {
    var bucketCount = 2400;
    var len = buffer.length;
    var channels = buffer.numberOfChannels;
    var mins = new Float32Array(bucketCount);
    var maxs = new Float32Array(bucketCount);
    var chData = [];
    for (var c = 0; c < channels; c++) chData.push(buffer.getChannelData(c));

    var blockSize = Math.max(1, Math.floor(len / bucketCount));
    var step = Math.max(1, Math.floor(blockSize / 48));

    for (var i = 0; i < bucketCount; i++) {
      var s0 = Math.floor((i / bucketCount) * len);
      var s1 = Math.min(len, Math.floor(((i + 1) / bucketCount) * len));
      if (s1 <= s0) s1 = Math.min(len, s0 + 1);
      var mn = 1;
      var mx = -1;
      for (var j = s0; j < s1; j += step) {
        var sample = 0;
        for (var ch = 0; ch < channels; ch++) sample += chData[ch][j];
        sample /= channels;
        if (sample < mn) mn = sample;
        if (sample > mx) mx = sample;
      }
      if (mn > mx) { mn = 0; mx = 0; }
      mins[i] = mn;
      maxs[i] = mx;
    }
    return { mins: mins, maxs: maxs };
  }

  function wsolaStretchSlice(srcBuf, trimIn, trimOut, stretchFactor) {
    var sr = srcBuf.sampleRate;
    var numCh = srcBuf.numberOfChannels;
    var sFrame = clamp(Math.round(trimIn * sr), 0, srcBuf.length);
    var eFrame = clamp(Math.round(trimOut * sr), sFrame + 1, srcBuf.length);
    var inLen = eFrame - sFrame;
    var outLen = Math.max(64, Math.round(inLen * stretchFactor));

    var winSize = Math.round(sr * 0.036);
    if (winSize % 2 !== 0) winSize += 1;
    var halfWin = winSize >> 1;

    var ctx = ensureAudioContext();
    var outBuf = ctx
      ? ctx.createBuffer(numCh, outLen, sr)
      : new AudioBuffer({ length: outLen, numberOfChannels: numCh, sampleRate: sr });

    if (inLen < winSize * 2 || Math.abs(stretchFactor - 1) < 0.004) {
      for (var ch0 = 0; ch0 < numCh; ch0++) {
        var src0 = srcBuf.getChannelData(ch0);
        var dst0 = outBuf.getChannelData(ch0);
        var copyCount = Math.min(inLen, outLen);
        dst0.set(src0.subarray(sFrame, sFrame + copyCount), 0);
      }
      return outBuf;
    }

    var hann = new Float32Array(winSize);
    for (var w = 0; w < winSize; w++) {
      hann[w] = 0.5 * (1 - Math.cos((2 * Math.PI * w) / winSize));
    }

    var searchRadius = Math.round(sr * 0.008);
    var hopOut = halfWin;
    var hopIn = hopOut / stretchFactor;

    var refCh = srcBuf.getChannelData(0);
    var offsets = [];
    var prevNaturalEnd = 0;
    var outPos = 0;
    var inFloat = 0;

    while (outPos + winSize <= outLen) {
      var nomIn = Math.round(inFloat);
      var bestOff = clamp(nomIn, 0, inLen - winSize);

      if (outPos > 0) {
        var targetRef = clamp(prevNaturalEnd, 0, inLen - halfWin);
        var bestScore = -1e12;
        var minSearch = Math.max(0, nomIn - searchRadius);
        var maxSearch = Math.min(inLen - winSize, nomIn + searchRadius);

        for (var cand = minSearch; cand <= maxSearch; cand += 3) {
          var score = 0;
          for (var k = 0; k < halfWin; k += 4) {
            score += refCh[sFrame + targetRef + k] * refCh[sFrame + cand + k];
          }
          if (score > bestScore) {
            bestScore = score;
            bestOff = cand;
          }
        }
      }

      offsets.push({ outPos: outPos, inOff: bestOff });
      prevNaturalEnd = bestOff + hopOut;
      outPos += hopOut;
      inFloat += hopIn;
    }

    for (var ch = 0; ch < numCh; ch++) {
      var src = srcBuf.getChannelData(ch);
      var dst = outBuf.getChannelData(ch);
      for (var f = 0; f < offsets.length; f++) {
        var oP = offsets[f].outPos;
        var iO = offsets[f].inOff;
        for (var n = 0; n < winSize; n++) {
          dst[oP + n] += src[sFrame + iO + n] * hann[n];
        }
      }
    }
    return outBuf;
  }

  function getProcessedClipPlaybackSpec(clip) {
    if (!clip || clip.isSilence) return null;
    var src = state.sources[clip.srcId];
    if (!src || !src.audioBuffer) return null;

    var speed = clip.speed || 1;
    var semis = clip.pitchSemis || 0;
    if (Math.abs(speed - 1) < 0.005 && semis === 0) {
      return {
        buffer: src.audioBuffer,
        offset: clip.trimIn,
        duration: Math.max(0.05, clip.trimOut - clip.trimIn),
        playbackRate: 1.0
      };
    }

    var key = clip.srcId + '|' + clip.trimIn.toFixed(3) + '|' + clip.trimOut.toFixed(3) + '|' + speed.toFixed(2) + '|' + semis;
    if (!state.dspCache[key]) {
      var pitchFactor = Math.pow(2, semis / 12);
      var stretch = pitchFactor / speed;
      state.dspCache[key] = wsolaStretchSlice(src.audioBuffer, clip.trimIn, clip.trimOut, stretch);
    }
    var buf = state.dspCache[key];
    var pFactor = Math.pow(2, semis / 12);
    return {
      buffer: buf,
      offset: 0,
      duration: buf.duration,
      playbackRate: pFactor
    };
  }

  /* ----- RMS Analysis Helpers (Auto Strip Silence, Noise Gate & Smart Auto-Ducking) ----- */
  function computeTimelineTrack1RmsGrid(rangeStart, rangeEnd, stepSec) {
    var steps = Math.max(1, Math.ceil((rangeEnd - rangeStart) / stepSec));
    var levels = new Float32Array(steps);
    var clips = state.track1.clips;

    for (var i = 0; i < clips.length; i++) {
      var clip = clips[i];
      if (clip.isSilence) continue;
      var src = state.sources[clip.srcId];
      if (!src || !src.audioBuffer) continue;

      var dur = clipDur(clip);
      var cStart = clip.timelineStart;
      var cEnd = cStart + dur;
      if (cEnd <= rangeStart || cStart >= rangeEnd) continue;

      var buf = src.audioBuffer;
      var ch0 = buf.getChannelData(0);
      var sr = buf.sampleRate;
      var speed = clip.speed || 1;
      var gainScale = clamp((clip.gainPct || 100) / 100, 0, 3);

      var b0 = Math.max(0, Math.floor((cStart - rangeStart) / stepSec));
      var b1 = Math.min(steps - 1, Math.ceil((cEnd - rangeStart) / stepSec));
      for (var b = b0; b <= b1; b++) {
        var tMid = rangeStart + (b + 0.5) * stepSec;
        if (tMid < cStart || tMid > cEnd) continue;
        var srcT = clip.trimIn + (tMid - cStart) * speed;
        var centerIdx = clamp(Math.floor(srcT * sr), 0, buf.length - 1);
        var halfWin = Math.max(64, Math.floor(stepSec * sr * 0.5));
        var sStart = Math.max(0, centerIdx - halfWin);
        var sEnd = Math.min(buf.length, centerIdx + halfWin);
        var sumSq = 0;
        var cnt = 0;
        var stride = Math.max(1, Math.floor((sEnd - sStart) / 32));
        for (var k = sStart; k < sEnd; k += stride) {
          var v = ch0[k] * gainScale;
          sumSq += v * v;
          cnt++;
        }
        var rms = cnt > 0 ? Math.sqrt(sumSq / cnt) : 0;
        if (rms > levels[b]) levels[b] = rms;
      }
    }
    return levels;
  }

  function applyRmsNoiseGateEnvelope(ctx, gateGainNode, rangeStart, rangeEnd, nowCtxTime, thresholdDb) {
    var stepSec = 0.03;
    var grid = computeTimelineTrack1RmsGrid(rangeStart, rangeEnd, stepSec);
    var threshAmp = Math.pow(10, thresholdDb / 20);
    var floorGain = 0.06;
    var smoothed = 1.0;

    gateGainNode.gain.setValueAtTime(1.0, nowCtxTime);
    for (var i = 0; i < grid.length; i++) {
      var target = grid[i] >= threshAmp ? 1.0 : floorGain;
      var coeff = target > smoothed ? 0.55 : 0.22;
      smoothed = smoothed + (target - smoothed) * coeff;
      gateGainNode.gain.linearRampToValueAtTime(smoothed, nowCtxTime + i * stepSec);
    }
  }

  function applySmartAutoDuckEnvelope(ctx, duckGainNode, rangeStart, rangeEnd, nowCtxTime, depthPct) {
    var stepSec = 0.04;
    var grid = computeTimelineTrack1RmsGrid(rangeStart, rangeEnd, stepSec);
    var speechThresh = 0.018; // ~-35 dB
    var duckTarget = clamp(1 - depthPct / 100, 0.12, 0.95);
    var smoothed = 1.0;

    duckGainNode.gain.setValueAtTime(1.0, nowCtxTime);
    for (var i = 0; i < grid.length; i++) {
      // Look slightly ahead (attack) and hold release smoothly
      var active = grid[i] >= speechThresh || (i + 1 < grid.length && grid[i + 1] >= speechThresh);
      var target = active ? duckTarget : 1.0;
      var coeff = target < smoothed ? 0.45 : 0.14;
      smoothed = smoothed + (target - smoothed) * coeff;
      duckGainNode.gain.linearRampToValueAtTime(smoothed, nowCtxTime + i * stepSec);
    }
  }

  /* ----- Master Processing Graph (Live & Offline Shared!) ----- */
  function createRoomImpulseResponse(ctx, sampleRate) {
    var len = Math.floor(sampleRate * 1.45);
    var ir = ctx.createBuffer(2, len, sampleRate);
    var seed = 1337;
    function nextRand() {
      seed = (seed * 16807) % 2147483647;
      return ((seed - 1) / 2147483646) * 2 - 1;
    }
    for (var ch = 0; ch < 2; ch++) {
      var d = ir.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        var decay = Math.pow(1 - i / len, 2.8);
        d[i] = nextRand() * decay * 0.65;
      }
    }
    return ir;
  }

  function buildMasterBus(ctx, destNode) {
    var inputBus = ctx.createGain();

    var eqBass = ctx.createBiquadFilter();
    eqBass.type = 'lowshelf';
    eqBass.frequency.value = 120;
    eqBass.gain.value = state.master.bassDb;

    var eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1000;
    eqMid.Q.value = 1.0;
    eqMid.gain.value = state.master.midDb;

    var eqTreble = ctx.createBiquadFilter();
    eqTreble.type = 'highshelf';
    eqTreble.frequency.value = 4500;
    eqTreble.gain.value = state.master.trebleDb;

    var dryGain = ctx.createGain();
    var wetGain = ctx.createGain();
    var wetRatio = clamp(state.master.reverbPct / 100, 0, 1);
    dryGain.gain.value = 1 - wetRatio * 0.25;
    wetGain.gain.value = wetRatio * 0.55;

    var convolver = ctx.createConvolver();
    convolver.buffer = createRoomImpulseResponse(ctx, ctx.sampleRate || 44100);

    var autoComp = ctx.createDynamicsCompressor();
    var autoMakeup = ctx.createGain();
    if (state.master.autoBalance) {
      autoComp.threshold.value = -20;
      autoComp.knee.value = 12;
      autoComp.ratio.value = 4.5;
      autoComp.attack.value = 0.005;
      autoComp.release.value = 0.18;
      autoMakeup.gain.value = 1.55;
    } else {
      autoComp.threshold.value = 0;
      autoComp.knee.value = 0;
      autoComp.ratio.value = 1;
      autoMakeup.gain.value = 1.0;
    }

    var limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.0;
    limiter.knee.value = 4;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.06;

    inputBus.connect(eqBass);
    eqBass.connect(eqMid);
    eqMid.connect(eqTreble);

    eqTreble.connect(dryGain);
    eqTreble.connect(convolver);
    convolver.connect(wetGain);

    dryGain.connect(autoComp);
    wetGain.connect(autoComp);
    autoComp.connect(autoMakeup);
    autoMakeup.connect(limiter);
    limiter.connect(destNode);

    return {
      input: inputBus,
      output: limiter,
      eqBass: eqBass,
      eqMid: eqMid,
      eqTreble: eqTreble,
      dryGain: dryGain,
      wetGain: wetGain,
      autoComp: autoComp,
      autoMakeup: autoMakeup
    };
  }

  function buildTrack1VoiceBus(ctx, masterInput, rangeStart, rangeEnd, nowCtxTime, registerNodeFn) {
    if (!state.voicePro.enabled) {
      return masterInput;
    }
    var hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 80;
    hpf.Q.value = 0.7;

    var presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.Q.value = 1.1;
    presence.gain.value = state.voicePro.presenceDb;

    var voiceComp = ctx.createDynamicsCompressor();
    voiceComp.threshold.value = -22;
    voiceComp.knee.value = 10;
    voiceComp.ratio.value = 3.2;
    voiceComp.attack.value = 0.006;
    voiceComp.release.value = 0.15;

    var gateGain = ctx.createGain();
    applyRmsNoiseGateEnvelope(ctx, gateGain, rangeStart, rangeEnd, nowCtxTime, state.voicePro.gateThresholdDb);

    hpf.connect(presence);
    presence.connect(voiceComp);
    voiceComp.connect(gateGain);
    gateGain.connect(masterInput);

    if (registerNodeFn) {
      registerNodeFn(hpf, presence);
      registerNodeFn(voiceComp, gateGain);
    }
    return hpf;
  }

  function applyClipEnvelope(ctx, gainNode, baseGain, dur, fadeIn, fadeOut, xfadeIn, xfadeOut, startCtxTime, clipElapsedOffset) {
    var fi = Math.max(fadeIn, xfadeIn);
    var fo = Math.max(fadeOut, xfadeOut);
    fi = Math.min(fi, dur * 0.85);
    fo = Math.min(fo, Math.max(0, dur - fi));

    var steps = 40;
    var stepDt = Math.max(0.01, (dur - clipElapsedOffset) / steps);
    gainNode.gain.setValueAtTime(0, startCtxTime);

    for (var i = 0; i <= steps; i++) {
      var localT = clipElapsedOffset + i * stepDt;
      if (localT > dur) localT = dur;
      var env = 1;
      if (fi > 0.01 && localT < fi) {
        env *= Math.sin((localT / fi) * (Math.PI / 2));
      }
      if (fo > 0.01 && localT > dur - fo) {
        var rem = Math.max(0, dur - localT);
        env *= Math.sin((rem / fo) * (Math.PI / 2));
      }
      var targetVal = Math.max(0.0001, baseGain * env);
      if (baseGain <= 0.001) targetVal = 0;
      if (i === 0) {
        gainNode.gain.setValueAtTime(targetVal, startCtxTime);
      } else {
        gainNode.gain.linearRampToValueAtTime(targetVal, startCtxTime + i * stepDt);
      }
    }
  }

  function scheduleArrangement(ctx, masterInput, rangeStart, rangeEnd, nowCtxTime, includeBed, registerNodeFn) {
    // 1. Track 1 Voice Bus + Clips
    var track1Target = buildTrack1VoiceBus(ctx, masterInput, rangeStart, rangeEnd, nowCtxTime, registerNodeFn);
    var clips = state.track1.clips;
    for (var i = 0; i < clips.length; i++) {
      var clip = clips[i];
      if (clip.isSilence) continue;
      var dur = clipDur(clip);
      var cStart = clip.timelineStart;
      var cEnd = cStart + dur;
      if (cEnd <= rangeStart + 0.005 || cStart >= rangeEnd - 0.005) continue;

      var spec = getProcessedClipPlaybackSpec(clip);
      if (!spec) continue;

      var prevClip = i > 0 ? clips[i - 1] : null;
      var nextClip = i < clips.length - 1 ? clips[i + 1] : null;
      var xfIn = getEffectiveCrossfade(prevClip, clip);
      var xfOut = getEffectiveCrossfade(clip, nextClip);

      var clipPlayFrom = Math.max(0, rangeStart - cStart);
      var clipPlayTo = Math.min(dur, rangeEnd - cStart);
      var playSpan = clipPlayTo - clipPlayFrom;
      if (playSpan <= 0.01) continue;

      var ctxWhen = nowCtxTime + Math.max(0, cStart - rangeStart);
      var srcNode = ctx.createBufferSource();
      srcNode.buffer = spec.buffer;
      srcNode.playbackRate.value = spec.playbackRate;

      var clipGain = ctx.createGain();
      var baseGain = clamp(clip.gainPct / 100, 0, 3);
      applyClipEnvelope(ctx, clipGain, baseGain, dur, clip.fadeIn, clip.fadeOut, xfIn, xfOut, ctxWhen, clipPlayFrom);

      srcNode.connect(clipGain);
      clipGain.connect(track1Target);

      var srcOffset = spec.offset + clipPlayFrom * (spec.buffer === state.sources[clip.srcId].audioBuffer ? clip.speed : spec.playbackRate);
      var safeOffset = clamp(srcOffset, 0, Math.max(0, spec.buffer.duration - 0.02));
      var srcDur = Math.max(0.01, Math.min(spec.buffer.duration - safeOffset, playSpan * spec.playbackRate));

      srcNode.start(ctxWhen, safeOffset, srcDur);
      if (registerNodeFn) registerNodeFn(srcNode, clipGain);
    }

    // 2. Track 2 Multi-Layer Background Bed & SFX Clips + Smart Auto-Ducking
    var t2Clips = state.track2.clips || [];
    if (includeBed && t2Clips.length && !state.track2.muted) {
      var sharedBedDest = masterInput;
      var sharedDuckNode = null;
      if (state.track2.autoDuck && state.track1.clips.length) {
        sharedDuckNode = ctx.createGain();
        applySmartAutoDuckEnvelope(ctx, sharedDuckNode, rangeStart, rangeEnd, nowCtxTime, state.track2.duckDepthPct);
        sharedDuckNode.connect(masterInput);
        sharedBedDest = sharedDuckNode;
      }
      for (var bi = 0; bi < t2Clips.length; bi++) {
        var bed = t2Clips[bi];
        if (!bed || bed.muted) continue;
        var bDur = clipDur(bed);
        var bStart = bed.timelineStart;
        var bEnd = bStart + bDur;
        if (bEnd <= rangeStart + 0.005 || bStart >= rangeEnd - 0.005) continue;
        var bedSrc = state.sources[bed.srcId];
        if (!bedSrc || !bedSrc.audioBuffer) continue;

        var bedFrom = Math.max(0, rangeStart - bStart);
        var bedTo = Math.min(bDur, rangeEnd - bStart);
        var bedSpan = bedTo - bedFrom;
        if (bedSpan <= 0.01) continue;

        var bWhen = nowCtxTime + Math.max(0, bStart - rangeStart);
        var bNode = ctx.createBufferSource();
        bNode.buffer = bedSrc.audioBuffer;

        var bGain = ctx.createGain();
        var rawPct = (typeof bed.gainPct === 'number' && Number.isFinite(bed.gainPct)) ? bed.gainPct : state.track2.volumePct;
        var bVol = clamp(rawPct / 100, 0, 2);
        var fInBed = (typeof bed.fadeIn === 'number' && Number.isFinite(bed.fadeIn)) ? bed.fadeIn : state.track2.fadeIn;
        var fOutBed = (typeof bed.fadeOut === 'number' && Number.isFinite(bed.fadeOut)) ? bed.fadeOut : state.track2.fadeOut;
        applyClipEnvelope(ctx, bGain, bVol, bDur, fInBed, fOutBed, 0, 0, bWhen, bedFrom);

        bNode.connect(bGain);
        bGain.connect(sharedBedDest);
        var bOffset = clamp(bed.trimIn + bedFrom, 0, Math.max(0, bedSrc.audioBuffer.duration - 0.02));
        bNode.start(bWhen, bOffset, Math.min(bedSrc.audioBuffer.duration - bOffset, bedSpan));
        if (registerNodeFn) registerNodeFn(bNode, bGain);
      }
      if (sharedDuckNode && registerNodeFn) {
        registerNodeFn(sharedDuckNode, sharedDuckNode);
      }
    }
  }

  /* ----- Live Playback & Stereo VU Meter ----- */
  function stopPlayback(resetPlayhead) {
    var pb = state.playback;
    pb.sessionId += 1;
    pb.isPlaying = false;
    if (pb.rafId) {
      cancelAnimationFrame(pb.rafId);
      pb.rafId = 0;
    }
    for (var i = 0; i < pb.nodes.length; i++) {
      try {
        if (typeof pb.nodes[i].stop === 'function') pb.nodes[i].stop();
      } catch (e) {}
      try { pb.nodes[i].disconnect(); } catch (e2) {}
    }
    pb.nodes = [];
    pb.liveMaster = null;
    pb.analyserL = null;
    pb.analyserR = null;

    if (resetPlayhead) {
      if (pb.mode === 'clip') {
        var sel = getSelectedClip();
        state.playhead = sel ? sel.timelineStart : 0;
      } else {
        state.playhead = 0;
      }
    }
    state.vuHoldPeakL = 0;
    state.vuHoldPeakR = 0;
    updateTransportUI();
    drawTimeline();
    drawVuMeter(0, 0);
  }

  function startPlayback(mode) {
    if (state.isExporting || state.isDecoding || state.mic.isRecording) return;
    if (!state.track1.clips.length && !state.track2.clips.length) {
      toast(t('at_err_empty_clip'), 'info');
      return;
    }

    var ctx = ensureAudioContext();
    if (!ctx) {
      toast(t('at_err_no_webaudio'), 'error');
      return;
    }

    var totalDur = getMixExportDuration();
    if (totalDur < 0.04) {
      toast(t('at_err_empty_clip'), 'error');
      return;
    }

    var rangeStart = 0;
    var rangeEnd = totalDur;
    if (mode === 'clip') {
      var sel = getSelectedClip();
      if (!sel) return;
      rangeStart = sel.timelineStart;
      rangeEnd = sel.timelineStart + clipDur(sel);
    } else {
      rangeStart = (state.playhead >= 0 && state.playhead < totalDur - 0.04) ? state.playhead : 0;
      rangeEnd = totalDur;
    }

    stopPlayback(false);
    var sid = state.playback.sessionId + 1;
    state.playback.sessionId = sid;

    var resumeP = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    resumeP.then(function () {
      if (state.playback.sessionId !== sid) return;

      var bus = buildMasterBus(ctx, ctx.destination);
      var splitter = ctx.createChannelSplitter(2);
      var anL = ctx.createAnalyser();
      var anR = ctx.createAnalyser();
      anL.fftSize = 256;
      anR.fftSize = 256;
      bus.output.connect(splitter);
      splitter.connect(anL, 0);
      splitter.connect(anR, 1);

      var now = ctx.currentTime + 0.025;
      var trackedNodes = [bus.input, bus.output, splitter, anL, anR];

      scheduleArrangement(ctx, bus.input, rangeStart, rangeEnd, now, mode === 'mix', function (srcN, gainN) {
        trackedNodes.push(srcN, gainN);
      });

      var sentinel = ctx.createBufferSource();
      var silentBuf = ctx.createBuffer(1, Math.max(1, Math.round(0.05 * ctx.sampleRate)), ctx.sampleRate);
      sentinel.buffer = silentBuf;
      var muteG = ctx.createGain();
      muteG.gain.value = 0;
      sentinel.connect(muteG);
      muteG.connect(ctx.destination);
      var playSpan = Math.max(0.05, rangeEnd - rangeStart);
      sentinel.start(now + playSpan - 0.01);
      sentinel.onended = function () {
        if (state.playback.sessionId !== sid) return;
        if (state.loopSelection && mode === 'clip') {
          startPlayback('clip');
        } else {
          stopPlayback(true);
        }
      };
      trackedNodes.push(sentinel, muteG);

      state.playback.isPlaying = true;
      state.playback.mode = mode;
      state.playback.nodes = trackedNodes;
      state.playback.liveMaster = bus;
      state.playback.analyserL = anL;
      state.playback.analyserR = anR;
      state.playback.ctxStartTime = now;
      state.playback.playOffset = rangeStart;
      state.playback.playSpanEnd = rangeEnd;
      state.playhead = rangeStart;

      updateTransportUI();
      tickPlayback();
    }).catch(function () {
      stopPlayback(false);
    });
  }

  function measurePeak(analyser) {
    if (!analyser) return 0;
    var buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    var pk = 0;
    for (var i = 0; i < buf.length; i++) {
      var a = Math.abs(buf[i]);
      if (a > pk) pk = a;
    }
    return pk;
  }

  function tickPlayback() {
    var pb = state.playback;
    if (!pb.isPlaying || !state.audioCtx) return;

    var elapsed = Math.max(0, state.audioCtx.currentTime - pb.ctxStartTime);
    state.playhead = clamp(pb.playOffset + elapsed, 0, pb.playSpanEnd);
    if (atPlayheadReadout) atPlayheadReadout.textContent = formatTime(state.playhead);

    var pkL = measurePeak(pb.analyserL);
    var pkR = measurePeak(pb.analyserR);
    state.vuHoldPeakL = Math.max(pkL, state.vuHoldPeakL * 0.92);
    state.vuHoldPeakR = Math.max(pkR, state.vuHoldPeakR * 0.92);

    drawTimeline();
    drawVuMeter(state.vuHoldPeakL, state.vuHoldPeakR);
    pb.rafId = requestAnimationFrame(tickPlayback);
  }

  function drawVuMeter(peakL, peakR) {
    if (!atVuCanvas) return;
    var rect = atVuCanvas.getBoundingClientRect();
    var w = Math.max(90, Math.floor(rect.width));
    var h = Math.max(22, Math.floor(rect.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (atVuCanvas.width !== Math.round(w * dpr) || atVuCanvas.height !== Math.round(h * dpr)) {
      atVuCanvas.width = Math.round(w * dpr);
      atVuCanvas.height = Math.round(h * dpr);
    }

    var ctx = atVuCanvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, w, h);

    var maxPk = Math.max(peakL, peakR);
    var db = maxPk > 0.0005 ? 20 * Math.log10(maxPk) : -60;
    if (atVuPeakReadout) {
      atVuPeakReadout.textContent = maxPk <= 0.0005 ? '-∞ dB' : db.toFixed(1) + ' dB';
      atVuPeakReadout.classList.toggle('is-hot', db > -1.5);
    }

    var channels = [peakL, peakR];
    var barH = Math.max(5, Math.floor((h - 6) / 2));
    for (var c = 0; c < 2; c++) {
      var y = 2 + c * (barH + 2);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, y, w, barH);

      var chDb = channels[c] > 0.0005 ? 20 * Math.log10(channels[c]) : -60;
      var norm = clamp((chDb + 60) / 60, 0, 1);
      var fillW = norm * w;

      var grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#10b981');
      grad.addColorStop(0.72, '#38bdf8');
      grad.addColorStop(0.88, '#f59e0b');
      grad.addColorStop(1, '#ef4444');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, fillW, barH);
    }
    ctx.restore();
  }

  /* ----- Multi-Track DAW Canvas Renderer ----- */
  function getViewWindow() {
    var total = getProjectDuration();
    var span = total / state.zoom;
    var extraOpenSpan = state.zoom <= 1.01 ? Math.max(30, total * 0.5) : 0;
    var maxStart = Math.max(total - span, extraOpenSpan);
    var vStart = clamp(state.pan * maxStart, 0, maxStart);
    return { start: vStart, end: vStart + span, span: span, total: Math.max(total, vStart + span) };
  }

  function getRulerSteps(width, spanSec) {
    var pxPerSec = width / Math.max(0.01, spanSec);
    if (pxPerSec >= 140) return { majorStep: 0.5, minorStep: 0.1 };
    if (pxPerSec >= 34)  return { majorStep: 1,   minorStep: 0.2 };
    if (pxPerSec >= 18)  return { majorStep: 2,   minorStep: 1 };
    if (pxPerSec >= 8)   return { majorStep: 5,   minorStep: 1 };
    if (pxPerSec >= 3.5) return { majorStep: 10,  minorStep: 1 };
    return { majorStep: 30, minorStep: 5 };
  }

  function timeToCanvasX(sec, win, width) {
    return ((sec - win.start) / (win.span || 1)) * width;
  }

  function canvasXToTime(clientX) {
    var rect = atWaveStage.getBoundingClientRect();
    var ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    var win = getViewWindow();
    return clamp(win.start + ratio * win.span, 0, win.end);
  }

  function computeTrack2SubLanes(t2Y, t2H) {
    var byId = Object.create(null);
    var list = state.track2.clips || [];
    if (!list.length) return { byId: byId, numLanes: 1 };

    var sorted = list.slice().sort(function (a, b) {
      return (a.timelineStart - b.timelineStart) || String(a.id).localeCompare(String(b.id));
    });
    var laneEnds = [];
    var assignments = [];
    for (var i = 0; i < sorted.length; i++) {
      var c = sorted[i];
      var cEnd = c.timelineStart + clipDur(c);
      var chosen = -1;
      for (var l = 0; l < Math.min(3, laneEnds.length); l++) {
        if (laneEnds[l] <= c.timelineStart + 0.02) {
          chosen = l;
          break;
        }
      }
      if (chosen === -1) {
        if (laneEnds.length < 3) {
          chosen = laneEnds.length;
          laneEnds.push(cEnd);
        } else {
          var earliest = 0;
          for (var k = 1; k < 3; k++) {
            if (laneEnds[k] < laneEnds[earliest]) earliest = k;
          }
          chosen = earliest;
          laneEnds[earliest] = Math.max(laneEnds[earliest], cEnd);
        }
      } else {
        laneEnds[chosen] = cEnd;
      }
      assignments.push({ clip: c, lane: chosen });
    }
    var numLanes = Math.max(1, Math.min(3, laneEnds.length));
    var padY = numLanes > 1 ? 3 : 4;
    var gap = numLanes > 1 ? 2 : 0;
    var usableH = Math.max(24, t2H - padY * 2 - gap * (numLanes - 1));
    var subH = usableH / numLanes;
    for (var j = 0; j < assignments.length; j++) {
      var a = assignments[j];
      var blockTop = t2Y + padY + a.lane * (subH + gap);
      byId[a.clip.id] = {
        yTop: blockTop - 4,
        laneH: subH + 8,
        blockTop: blockTop,
        blockH: subH,
        laneIdx: a.lane
      };
    }
    return { byId: byId, numLanes: numLanes };
  }

  function hitTestTrack2At(tAtX, yPx, t2Y, t2H) {
    var list = state.track2.clips || [];
    if (!list.length) return null;
    var sub = computeTrack2SubLanes(t2Y, t2H);
    for (var i = list.length - 1; i >= 0; i--) {
      var c = list[i];
      var box = sub.byId[c.id];
      if (!box) continue;
      if (yPx >= box.blockTop - 2 && yPx <= box.blockTop + box.blockH + 2 &&
          tAtX >= c.timelineStart && tAtX <= c.timelineStart + clipDur(c)) {
        return c;
      }
    }
    return null;
  }

  function getClipFadeCornerPositions(clip, yTop, laneH, win, canvasW) {
    var dur = clipDur(clip);
    var cStart = clip.timelineStart;
    var cEnd = cStart + dur;
    var x1 = timeToCanvasX(cStart, win, canvasW);
    var x2 = timeToCanvasX(cEnd, win, canvasW);
    var blockY = yTop + 4;
    var waveTop = blockY + 24;
    var fiC = Math.min(clip.fadeIn || 0, dur * 0.85);
    var foC = Math.min(clip.fadeOut || 0, Math.max(0, dur - fiC));
    return {
      inX: timeToCanvasX(cStart + fiC, win, canvasW),
      outX: timeToCanvasX(cEnd - foC, win, canvasW),
      y: waveTop + 2,
      minX: x1,
      maxX: x2
    };
  }

  function drawClipBlock(ctx, clip, yTop, laneH, win, canvasW, isTrack2, isSelected) {
    var dur = clipDur(clip);
    var cStart = clip.timelineStart;
    var cEnd = cStart + dur;
    var x1 = timeToCanvasX(cStart, win, canvasW);
    var x2 = timeToCanvasX(cEnd, win, canvasW);
    if (x2 < -4 || x1 > canvasW + 4) return;

    var drawX = Math.max(0, x1);
    var drawR = Math.min(canvasW, x2);
    var drawW = Math.max(2, drawR - drawX);
    var blockY = yTop + 4;
    var blockH = Math.max(18, laneH - 8);
    var isCompact = blockH < 44;

    if (clip.isSilence) {
      ctx.fillStyle = isSelected ? 'rgba(100, 116, 139, 0.35)' : 'rgba(51, 65, 85, 0.45)';
    } else if (isTrack2) {
      ctx.fillStyle = isSelected ? 'rgba(16, 185, 129, 0.28)' : 'rgba(16, 185, 129, 0.14)';
    } else {
      ctx.fillStyle = isSelected ? 'rgba(37, 99, 235, 0.26)' : 'rgba(30, 41, 59, 0.86)';
    }
    ctx.fillRect(drawX, blockY, drawW, blockH);

    var headH = isCompact ? Math.max(12, Math.min(16, Math.round(blockH * 0.44))) : 20;
    ctx.fillStyle = clip.isSilence
      ? 'rgba(71, 85, 105, 0.7)'
      : (isTrack2 ? (isSelected ? 'rgba(5, 150, 105, 0.84)' : 'rgba(5, 150, 105, 0.58)') : (isSelected ? 'rgba(37, 99, 235, 0.78)' : 'rgba(30, 58, 138, 0.65)'));
    ctx.fillRect(drawX, blockY, drawW, headH);

    if (drawW > 38) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(drawX + 4, blockY, drawW - 8, headH);
      ctx.clip();
      ctx.fillStyle = '#f8fafc';
      ctx.font = (isCompact ? '700 9.5px ' : '700 10.5px ') + 'ui-sans-serif, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      var tag = clip.title + ' · ' + dur.toFixed(1) + 's';
      if (isTrack2 && (state.track2.muted || clip.muted)) tag = '[M] ' + tag;
      if (!clip.isSilence && !isTrack2 && (clip.speed !== 1 || clip.pitchSemis !== 0)) {
        tag += ' (' + clip.speed.toFixed(1) + 'x' + (clip.pitchSemis ? (clip.pitchSemis > 0 ? ' +' : ' ') + clip.pitchSemis + 'st' : '') + ')';
      }
      ctx.fillText(tag, drawX + 6, blockY + headH / 2);
      ctx.restore();
    }

    var waveTop = blockY + headH + (isCompact ? 2 : 4);
    var waveBot = blockY + blockH - (isCompact ? 2 : 4);
    var waveH = Math.max(8, waveBot - waveTop);
    var midY = waveTop + waveH / 2;

    if (clip.isSilence) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(drawX, midY);
      ctx.lineTo(drawX + drawW, midY);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      var src = state.sources[clip.srcId];
      if (src && src.peaksMin && src.peaksMax) {
        var bTotal = src.peaksMin.length;
        var srcDur = src.duration || 1;
        var gainPct = isTrack2
          ? ((typeof clip.gainPct === 'number' && Number.isFinite(clip.gainPct)) ? clip.gainPct : state.track2.volumePct)
          : clip.gainPct;
        var gainScale = clamp(Math.pow(gainPct / 100, 0.72), 0.1, 1.85);
        var fIn = isTrack2 ? ((typeof clip.fadeIn === 'number' && Number.isFinite(clip.fadeIn)) ? clip.fadeIn : state.track2.fadeIn) : clip.fadeIn;
        var fOut = isTrack2 ? ((typeof clip.fadeOut === 'number' && Number.isFinite(clip.fadeOut)) ? clip.fadeOut : state.track2.fadeOut) : clip.fadeOut;
        var fInC = Math.min(fIn, dur * 0.85);
        var fOutC = Math.min(fOut, Math.max(0, dur - fInC));
        var t2Muted = isTrack2 && (state.track2.muted || clip.muted);

        ctx.fillStyle = isTrack2 ? (t2Muted ? 'rgba(52, 211, 153, 0.35)' : '#34d399') : (gainPct > 105 ? '#38bdf8' : '#60a5fa');
        var stepPx = 2;
        for (var px = drawX; px < drawR; px += stepPx) {
          var tAtPx = win.start + (px / canvasW) * win.span;
          var localT = clamp(tAtPx - cStart, 0, dur);
          var rawOffset = clip.trimIn + localT * (isTrack2 ? 1 : (clip.speed || 1));
          var bucket = clamp(Math.floor((rawOffset / srcDur) * bTotal), 0, bTotal - 1);

          var env = 1;
          if (fInC > 0.01 && localT < fInC) env *= localT / fInC;
          if (fOutC > 0.01 && localT > dur - fOutC) env *= Math.max(0, (dur - localT) / fOutC);

          var amp = Math.max(Math.abs(src.peaksMin[bucket]), Math.abs(src.peaksMax[bucket])) * gainScale * env;
          var halfBar = clamp(amp, 0, 1) * (waveH * 0.46);
          ctx.fillRect(px, midY - halfBar, 1.5, Math.max(1.5, halfBar * 2));
        }

        // Visual Fade Shaded Curves
        if (fInC > 0.02 || fOutC > 0.02) {
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.8;
          if (fInC > 0.02) {
            var xFiEnd = timeToCanvasX(cStart + fInC, win, canvasW);
            ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
            ctx.beginPath();
            ctx.moveTo(x1, waveTop);
            ctx.lineTo(xFiEnd, waveTop);
            ctx.lineTo(x1, waveBot);
            ctx.closePath();
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(x1, waveBot);
            ctx.lineTo(xFiEnd, waveTop);
            ctx.stroke();
          }
          if (fOutC > 0.02) {
            var xFoStart = timeToCanvasX(cEnd - fOutC, win, canvasW);
            ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
            ctx.beginPath();
            ctx.moveTo(xFoStart, waveTop);
            ctx.lineTo(x2, waveTop);
            ctx.lineTo(x2, waveBot);
            ctx.closePath();
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(xFoStart, waveTop);
            ctx.lineTo(x2, waveBot);
            ctx.stroke();
          }
        }

        // Visual Corner Fade Handles on Selected Track 1 Clip
        if (isSelected && !isTrack2 && drawW > 34) {
          var corners = getClipFadeCornerPositions(clip, yTop, laneH, win, canvasW);
          ctx.fillStyle = '#fbbf24';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.6;
          [corners.inX, corners.outX].forEach(function (cx) {
            if (cx >= 0 && cx <= canvasW) {
              ctx.beginPath();
              ctx.arc(cx, corners.y, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          });
        }
      }
    }

    ctx.strokeStyle = isSelected
      ? (isTrack2 ? '#34d399' : '#38bdf8')
      : (isTrack2 ? 'rgba(52, 211, 153, 0.55)' : 'rgba(96, 165, 250, 0.45)');
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.strokeRect(drawX + 0.5, blockY + 0.5, Math.max(1, drawW - 1), blockH - 1);
  }

  function drawTimeline() {
    if (!atWaveCanvas || !atWaveStage) return;
    var rect = atWaveStage.getBoundingClientRect();
    var w = Math.max(320, Math.floor(rect.width));
    var h = Math.max(220, Math.floor(rect.height));
    var dpr = Math.min(2.5, window.devicePixelRatio || 1);

    if (atWaveCanvas.width !== Math.round(w * dpr) || atWaveCanvas.height !== Math.round(h * dpr)) {
      atWaveCanvas.width = Math.round(w * dpr);
      atWaveCanvas.height = Math.round(h * dpr);
    }

    var ctx = atWaveCanvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    var rulerH = 26;
    var t1Y = rulerH;
    var t1H = Math.round((h - rulerH - 8) * 0.55);
    var divY = t1Y + t1H;
    var t2Y = divY + 8;
    var t2H = h - t2Y;

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, w, h);

    // Time Ruler (Adaptive Pixel-Density Major / Mid / Minor Seconds)
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, rulerH);

    var win = getViewWindow();
    var rSteps = getRulerSteps(w, win.span);
    var majorStep = rSteps.majorStep;
    var minorStep = rSteps.minorStep;
    var majorRatio = Math.max(1, Math.round(majorStep / minorStep));
    var firstMinorIdx = Math.ceil(win.start / minorStep - 1e-9);
    var lastMinorIdx = Math.floor(win.end / minorStep + 1e-9);
    var lastLabelRightX = -Infinity;

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    for (var rk = firstMinorIdx; rk <= lastMinorIdx; rk++) {
      var tk = Number((rk * minorStep).toFixed(3));
      var tx = timeToCanvasX(tk, win, w);
      if (tx < -1 || tx > w + 1) continue;
      var modMajor = ((rk % majorRatio) + majorRatio) % majorRatio;
      var isMajor = modMajor === 0;
      var isMid = !isMajor && (
        (majorRatio === 10 && (((rk % 5) + 5) % 5 === 0)) ||
        (majorRatio % 2 === 0 && majorRatio > 2 && modMajor === majorRatio / 2)
      );

      var tickH = isMajor ? 9 : (isMid ? 6 : 4);
      ctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.56)' : (isMid ? 'rgba(148, 163, 184, 0.4)' : 'rgba(148, 163, 184, 0.24)');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, rulerH - tickH);
      ctx.lineTo(tx, rulerH);
      ctx.stroke();

      if (isMajor) {
        var rLbl = formatRulerTime(tk, majorStep);
        var rLblW = ctx.measureText(rLbl).width;
        var rLblX = tx + 4;
        if (rLblX >= lastLabelRightX && rLblX + rLblW <= w - 4) {
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(rLbl, rLblX, 10);
          lastLabelRightX = rLblX + rLblW + 6;
        }
      }
    }

    // Track 1 Lane Background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, t1Y, w, t1H);

    // Divider
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, divY, w, 8);

    // Track 2 Lane Background
    ctx.fillStyle = '#0c161d';
    ctx.fillRect(0, t2Y, w, t2H);

    // Subtle vertical major-second gridlines across lanes (behind clips)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    for (var gk = firstMinorIdx; gk <= lastMinorIdx; gk++) {
      var gMod = ((gk % majorRatio) + majorRatio) % majorRatio;
      if (gMod !== 0) continue;
      var gtk = Number((gk * minorStep).toFixed(3));
      var gtx = timeToCanvasX(gtk, win, w);
      if (gtx < -1 || gtx > w + 1) continue;
      ctx.beginPath();
      ctx.moveTo(gtx, rulerH);
      ctx.lineTo(gtx, h);
      ctx.stroke();
    }

    // Track 1 Clips or Empty Prompt
    var clips = state.track1.clips;
    if (clips.length) {
      for (var i = 0; i < clips.length; i++) {
        var c = clips[i];
        var isSel = (state.selectedTrack === 1 && c.id === state.selectedClipId);
        drawClipBlock(ctx, c, t1Y, t1H, win, w, false, isSel);

        if (i > 0) {
          var xf = getEffectiveCrossfade(clips[i - 1], c);
          if (xf > 0.02) {
            var xfX1 = timeToCanvasX(c.timelineStart, win, w);
            var xfX2 = timeToCanvasX(c.timelineStart + xf, win, w);
            if (xfX2 > 0 && xfX1 < w) {
              ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
              ctx.fillRect(xfX1, t1Y + 4, Math.max(2, xfX2 - xfX1), t1H - 8);
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(xfX1, t1Y + 24);
              ctx.lineTo(xfX2, t1Y + t1H - 4);
              ctx.moveTo(xfX1, t1Y + t1H - 4);
              ctx.lineTo(xfX2, t1Y + 24);
              ctx.stroke();
            }
          }
        }
      }
    } else if (!state.mic.isRecording) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('at_lane1_empty'), w / 2, t1Y + t1H / 2);
    }

    // Track 2 Multi-Layer Stacked Bed / SFX Clips or Empty Prompt
    var t2Clips = state.track2.clips || [];
    var t2Sub = computeTrack2SubLanes(t2Y, t2H);
    if (t2Clips.length) {
      for (var b = 0; b < t2Clips.length; b++) {
        var bc = t2Clips[b];
        var box = t2Sub.byId[bc.id] || { yTop: t2Y, laneH: t2H };
        var isBedSel = (state.selectedTrack === 2 && bc.id === state.selectedClipId);
        drawClipBlock(ctx, bc, box.yTop, box.laneH, win, w, true, isBedSel);
      }
    } else if (!(state.mic.isRecording && state.mic.targetTrack === 2)) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t('at_lane2_empty'), w / 2, t2Y + t2H / 2);
    }

    // Live Mic Recording Waveform Preview Directly on Target Track
    if (state.mic.isRecording) {
      var recLaneY = state.mic.targetTrack === 2 ? t2Y : t1Y;
      var recLaneH = state.mic.targetTrack === 2 ? t2H : t1H;
      var recElapsed = (performance.now() - state.mic.startTimeMs) / 1000;
      var rx1 = timeToCanvasX(state.mic.startTimelinePos, win, w);
      var rx2 = timeToCanvasX(state.mic.startTimelinePos + Math.max(0.15, recElapsed), win, w);
      var rw = Math.max(8, rx2 - rx1);

      ctx.fillStyle = 'rgba(220, 38, 38, 0.25)';
      ctx.fillRect(rx1, recLaneY + 4, rw, recLaneH - 8);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx1 + 0.5, recLaneY + 4.5, Math.max(1, rw - 1), recLaneH - 9);

      var peaks = state.mic.livePeaks;
      var midRecY = recLaneY + recLaneH / 2;
      ctx.fillStyle = '#fca5a5';
      for (var pk = 0; pk < peaks.length; pk++) {
        var frac = pk / Math.max(1, peaks.length);
        var pxRec = rx1 + frac * rw;
        if (pxRec < 0 || pxRec > w) continue;
        var barRecH = clamp(peaks[pk] * 1.8, 0.04, 1) * ((recLaneH - 22) * 0.45);
        ctx.fillRect(pxRec, midRecY - barRecH, 2, barRecH * 2);
      }
    }

    // Track Labels Overlay Pills
    ctx.textAlign = 'left';
    ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(6, t1Y + 6, 54, 16);
    ctx.fillRect(6, t2Y + 6, 58, 16);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('T1 MAIN', 10, t1Y + 14);
    ctx.fillStyle = '#34d399';
    ctx.fillText('T2 MIX', 10, t2Y + 14);

    // Magnetic Snap Vertical Guide
    if (state.snapGuideTime !== null) {
      var sgX = timeToCanvasX(state.snapGuideTime, win, w);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(sgX, rulerH);
      ctx.lineTo(sgX, h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Scissors Hover Cut Guide
    if (state.toolMode === 'scissors' && state.hoverCut) {
      var cutX = timeToCanvasX(state.hoverCut.time, win, w);
      var laneTopC = state.hoverCut.track === 2 ? t2Y : t1Y;
      var laneBotC = laneTopC + (state.hoverCut.track === 2 ? t2H : t1H);
      if (state.hoverCut.track === 2 && t2Sub.byId[state.hoverCut.clipId]) {
        laneTopC = t2Sub.byId[state.hoverCut.clipId].blockTop;
        laneBotC = laneTopC + t2Sub.byId[state.hoverCut.clipId].blockH;
      }
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cutX, laneTopC);
      ctx.lineTo(cutX, laneBotC);
      ctx.stroke();
      ctx.setLineDash([]);

      var cutTag = formatTime(state.hoverCut.time);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(clamp(cutX - 28, 4, w - 60), laneTopC + 4, 56, 16);
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cutTag, clamp(cutX, 32, w - 32), laneTopC + 12);
      ctx.textAlign = 'left';
    }

    // Live Ruler Hover Hairline & Timestamp Badge
    if (state.rulerHoverTime !== null && !(state.toolMode === 'scissors' && state.hoverCut)) {
      var rhX = timeToCanvasX(state.rulerHoverTime, win, w);
      if (rhX >= 0 && rhX <= w) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(rhX, rulerH);
        ctx.lineTo(rhX, h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rhX, 0);
        ctx.lineTo(rhX, rulerH);
        ctx.stroke();

        var rhTxt = state.rulerHoverTime.toFixed(2) + 's';
        ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        var rhW = Math.max(48, ctx.measureText(rhTxt).width + 10);
        var rhBx = clamp(rhX - rhW / 2, 2, w - rhW - 2);
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(rhBx, 2, rhW, 16);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rhTxt, rhBx + rhW / 2, 10);
        ctx.textAlign = 'left';
      }
    }

    // Live Playhead Cursor
    if (state.playhead >= win.start && state.playhead <= win.end) {
      var phX = timeToCanvasX(state.playhead, win, w);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(phX, 0);
      ctx.lineTo(phX, h);
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(phX - 6, 0);
      ctx.lineTo(phX + 6, 0);
      ctx.lineTo(phX, 9);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    updateTrimHandlesPosition(win, { t1Y: t1Y, t1H: t1H, t2Y: t2Y, t2H: t2H, t2Sub: t2Sub });
  }

  function updateTrimHandlesPosition(win, metrics) {
    if (!atHandleStart || !atHandleEnd) return;
    var clip = getSelectedClip();
    if (!clip) {
      atHandleStart.classList.add('is-hidden');
      atHandleEnd.classList.add('is-hidden');
      return;
    }
    if (metrics) {
      var topPx = metrics.t1Y;
      var heightPx = metrics.t1H;
      if (state.selectedTrack === 2 && metrics.t2Sub && metrics.t2Sub.byId[clip.id]) {
        topPx = metrics.t2Sub.byId[clip.id].blockTop;
        heightPx = metrics.t2Sub.byId[clip.id].blockH;
      }
      atHandleStart.style.top = topPx + 'px';
      atHandleStart.style.height = Math.max(24, heightPx) + 'px';
      atHandleEnd.style.top = topPx + 'px';
      atHandleEnd.style.height = Math.max(24, heightPx) + 'px';
    }
    var cStart = clip.timelineStart;
    var cEnd = cStart + clipDur(clip);
    var leftPct = ((cStart - win.start) / (win.span || 1)) * 100;
    var rightPct = ((cEnd - win.start) / (win.span || 1)) * 100;

    atHandleStart.style.left = leftPct + '%';
    atHandleStart.classList.toggle('is-hidden', leftPct < -2 || leftPct > 102);

    atHandleEnd.style.left = rightPct + '%';
    atHandleEnd.classList.toggle('is-hidden', rightPct < -2 || rightPct > 102);
  }

  /* ----- UI Synchronizers ----- */
  function updateTransportUI() {
    var playing = state.playback.isPlaying;
    if (btnAtPlayAll) {
      btnAtPlayAll.classList.toggle('btn-primary', !playing || state.playback.mode === 'mix');
      btnAtPlayAll.classList.toggle('btn-secondary', playing && state.playback.mode !== 'mix');
    }
    if (btnAtPlayClip) {
      btnAtPlayClip.classList.toggle('btn-primary', playing && state.playback.mode === 'clip');
      btnAtPlayClip.classList.toggle('btn-secondary', !(playing && state.playback.mode === 'clip'));
    }
    if (btnAtLoop) {
      btnAtLoop.classList.toggle('is-active', state.loopSelection);
      btnAtLoop.setAttribute('aria-pressed', String(state.loopSelection));
    }
  }

  function updateClipInspectorUI() {
    var clip = (state.selectedTrack === 1) ? getSelectedClip() : null;
    var bedClip = (state.selectedTrack === 2) ? getSelectedTrack2Clip() : null;
    var hasClip = !!clip;
    var isSil = hasClip && clip.isSilence;

    if (atSelClipTitle) {
      atSelClipTitle.textContent = hasClip ? clip.title : (bedClip ? bedClip.title : '--');
    }
    if (atClipInspectorName) {
      atClipInspectorName.textContent = hasClip ? clip.title : t('at_no_clip_sel');
    }
    if (atClipInspectorDur) {
      atClipInspectorDur.textContent = hasClip ? clipDur(clip).toFixed(2) + ' s' : '--';
    }

    var idx = hasClip ? state.track1.clips.indexOf(clip) : -1;
    if (btnAtMoveLeft) btnAtMoveLeft.disabled = !hasClip || idx <= 0;
    if (btnAtMoveRight) btnAtMoveRight.disabled = !hasClip || idx === -1 || idx >= state.track1.clips.length - 1;
    if (btnAtDupClip) btnAtDupClip.disabled = !hasClip;
    if (btnAtResetClip) btnAtResetClip.disabled = !hasClip || isSil;
    if (btnAtDeleteClip) btnAtDeleteClip.disabled = !hasClip && !bedClip;

    if (atClipGainSlider) {
      atClipGainSlider.disabled = !hasClip || isSil;
      atClipGainSlider.value = String(hasClip ? clip.gainPct : 100);
    }
    if (atClipGainReadout) atClipGainReadout.textContent = (hasClip ? clip.gainPct : 100) + '%';

    if (atClipXfadeSlider) {
      atClipXfadeSlider.disabled = !hasClip || isSil || idx <= 0;
      atClipXfadeSlider.value = String(hasClip ? clip.crossfade : 0);
    }
    if (atClipXfadeReadout) atClipXfadeReadout.textContent = (hasClip ? clip.crossfade : 0).toFixed(1) + ' s';

    if (atClipFadeInSlider) {
      atClipFadeInSlider.disabled = !hasClip || isSil;
      atClipFadeInSlider.value = String(hasClip ? clip.fadeIn : 0);
    }
    if (atClipFadeInReadout) atClipFadeInReadout.textContent = (hasClip ? clip.fadeIn : 0).toFixed(1) + ' s';

    if (atClipFadeOutSlider) {
      atClipFadeOutSlider.disabled = !hasClip || isSil;
      atClipFadeOutSlider.value = String(hasClip ? clip.fadeOut : 0);
    }
    if (atClipFadeOutReadout) atClipFadeOutReadout.textContent = (hasClip ? clip.fadeOut : 0).toFixed(1) + ' s';

    if (atClipSpeedSlider) {
      atClipSpeedSlider.disabled = !hasClip || isSil;
      atClipSpeedSlider.value = String(hasClip ? clip.speed : 1);
    }
    if (atClipSpeedReadout) atClipSpeedReadout.textContent = (hasClip ? clip.speed : 1).toFixed(2) + 'x';

    if (atClipPitchSlider) {
      atClipPitchSlider.disabled = !hasClip || isSil;
      atClipPitchSlider.value = String(hasClip ? clip.pitchSemis : 0);
    }
    if (atClipPitchReadout) {
      var st = hasClip ? clip.pitchSemis : 0;
      atClipPitchReadout.textContent = (st > 0 ? '+' : '') + st + ' st';
    }

    if (atStripThreshSlider) atStripThreshSlider.value = String(state.stripSilence.thresholdDb);
    if (atStripThreshReadout) atStripThreshReadout.textContent = state.stripSilence.thresholdDb + ' dB';
    if (atStripMinSlider) atStripMinSlider.value = String(state.stripSilence.minSilenceSec);
    if (atStripMinReadout) atStripMinReadout.textContent = state.stripSilence.minSilenceSec.toFixed(2) + ' s';
    if (btnAtStripCompact) {
      btnAtStripCompact.classList.toggle('is-on', state.stripSilence.compactGaps);
      btnAtStripCompact.setAttribute('aria-pressed', String(state.stripSilence.compactGaps));
      btnAtStripCompact.textContent = state.stripSilence.compactGaps ? t('at_on') : t('at_off');
    }
  }

  function updateVoiceAndTrack2UI() {
    var t2Clips = state.track2.clips || [];
    var bed = getSelectedTrack2Clip();
    var bedIdx = bed ? t2Clips.indexOf(bed) : -1;
    if (atBedTitle) atBedTitle.textContent = bed ? bed.title : t('at_bed_empty');
    if (atBedDur) {
      atBedDur.textContent = bed
        ? (clipDur(bed).toFixed(2) + ' s @ ' + bed.timelineStart.toFixed(1) + 's' + (t2Clips.length > 1 ? ' · #' + (bedIdx + 1) + '/' + t2Clips.length : ''))
        : '--';
    }
    var isBedMuted = !!(state.track2.muted || (bed && bed.muted));
    if (btnAtMuteBed) {
      btnAtMuteBed.disabled = !bed;
      btnAtMuteBed.textContent = isBedMuted ? t('at_btn_unmute') : t('at_btn_mute');
    }
    if (btnAtClearBed) btnAtClearBed.disabled = !bed;

    var curVol = bed && typeof bed.gainPct === 'number' ? bed.gainPct : state.track2.volumePct;
    var curFi = bed && typeof bed.fadeIn === 'number' ? bed.fadeIn : state.track2.fadeIn;
    var curFo = bed && typeof bed.fadeOut === 'number' ? bed.fadeOut : state.track2.fadeOut;
    if (atBedVolSlider) atBedVolSlider.value = String(curVol);
    if (atBedVolReadout) atBedVolReadout.textContent = curVol + '%';
    if (atBedFadeInSlider) atBedFadeInSlider.value = String(curFi);
    if (atBedFadeInReadout) atBedFadeInReadout.textContent = curFi.toFixed(1) + ' s';
    if (atBedFadeOutSlider) atBedFadeOutSlider.value = String(curFo);
    if (atBedFadeOutReadout) atBedFadeOutReadout.textContent = curFo.toFixed(1) + ' s';

    if (btnAtAutoDuck) {
      btnAtAutoDuck.classList.toggle('is-on', state.track2.autoDuck);
      btnAtAutoDuck.setAttribute('aria-pressed', String(state.track2.autoDuck));
      btnAtAutoDuck.textContent = state.track2.autoDuck ? t('at_on') : t('at_off');
    }
    if (atDuckDepthSlider) atDuckDepthSlider.value = String(state.track2.duckDepthPct);
    if (atDuckDepthReadout) atDuckDepthReadout.textContent = state.track2.duckDepthPct + '%';

    if (btnAtVoiceClarity) {
      btnAtVoiceClarity.classList.toggle('is-on', state.voicePro.enabled);
      btnAtVoiceClarity.setAttribute('aria-pressed', String(state.voicePro.enabled));
      btnAtVoiceClarity.textContent = state.voicePro.enabled ? t('at_on') : t('at_off');
    }
    if (atGateThreshSlider) atGateThreshSlider.value = String(state.voicePro.gateThresholdDb);
    if (atGateThreshReadout) atGateThreshReadout.textContent = state.voicePro.gateThresholdDb + ' dB';
    if (atPresenceSlider) atPresenceSlider.value = String(state.voicePro.presenceDb);
    if (atPresenceReadout) atPresenceReadout.textContent = '+' + state.voicePro.presenceDb.toFixed(1) + ' dB';

    micTargetBtns.forEach(function (b) {
      b.classList.toggle('is-active', parseInt(b.getAttribute('data-at-mic-target'), 10) === state.mic.targetTrack);
    });
    if (atMicTargetBadge) atMicTargetBadge.textContent = 'T' + state.mic.targetTrack;
    updateMicUI();
  }

  function updateMicUI() {
    var rec = state.mic.isRecording;
    if (btnAtMicRecord) {
      btnAtMicRecord.classList.toggle('is-recording', rec);
      btnAtMicRecord.setAttribute('aria-pressed', String(rec));
    }
    if (btnAtMicLabel) {
      btnAtMicLabel.textContent = rec ? t('at_btn_mic_stop') : t('at_btn_mic');
    }
    if (atMicTimer) {
      atMicTimer.classList.toggle('hide', !rec);
    }
    if (btnAtMicDrawer) {
      btnAtMicDrawer.classList.toggle('is-recording', rec);
      btnAtMicDrawer.textContent = rec ? t('at_btn_mic_stop') : t('at_btn_mic_start');
    }
    if (atMicStatus) {
      atMicStatus.textContent = rec ? t('at_mic_recording') : t('at_mic_ready');
    }
  }

  function updateMasterFxUI() {
    eqPresetBtns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-at-eq') === state.master.eqPreset);
    });
    if (atEqBassSlider) atEqBassSlider.value = String(state.master.bassDb);
    if (atEqBassReadout) atEqBassReadout.textContent = (state.master.bassDb > 0 ? '+' : '') + state.master.bassDb + ' dB';
    if (atEqMidSlider) atEqMidSlider.value = String(state.master.midDb);
    if (atEqMidReadout) atEqMidReadout.textContent = (state.master.midDb > 0 ? '+' : '') + state.master.midDb + ' dB';
    if (atEqTrebleSlider) atEqTrebleSlider.value = String(state.master.trebleDb);
    if (atEqTrebleReadout) atEqTrebleReadout.textContent = (state.master.trebleDb > 0 ? '+' : '') + state.master.trebleDb + ' dB';
    if (atReverbSlider) atReverbSlider.value = String(state.master.reverbPct);
    if (atReverbReadout) atReverbReadout.textContent = state.master.reverbPct + '%';

    if (btnAtAutoBalance) {
      btnAtAutoBalance.classList.toggle('is-on', state.master.autoBalance);
      btnAtAutoBalance.setAttribute('aria-pressed', String(state.master.autoBalance));
      btnAtAutoBalance.textContent = state.master.autoBalance ? t('at_on') : t('at_off');
    }
  }

  function updateZoomUI() {
    if (atZoomReadout) {
      atZoomReadout.textContent = state.zoom.toFixed(state.zoom % 1 === 0 ? 0 : 1) + 'x';
    }
    if (atPanRow) atPanRow.classList.remove('hide');
    if (atPanSlider) atPanSlider.value = String(state.pan);
  }

  function updateExportUI() {
    formatBtns.forEach(function (x) {
      var active = x.getAttribute('data-at-format') === state.exportFormat;
      x.classList.toggle('is-active', active);
      x.setAttribute('aria-checked', String(active));
    });
    if (atMp3BitrateBox) {
      atMp3BitrateBox.classList.toggle('hide', state.exportFormat !== 'mp3');
    }
    mp3BitrateBtns.forEach(function (b) {
      var kbps = parseInt(b.getAttribute('data-at-bitrate'), 10);
      var active = kbps === state.mp3BitrateKbps;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (atExportChBox) {
      atExportChBox.classList.toggle('hide', state.exportFormat === 'compressed');
    }
    exportChBtns.forEach(function (b) {
      var ch = parseInt(b.getAttribute('data-at-channels'), 10);
      var active = ch === state.exportChannels;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (atExportFilenameInput && document.activeElement !== atExportFilenameInput) {
      atExportFilenameInput.value = state.projectName;
    }
  }

  function syncAllUI() {
    var mixDur = getMixExportDuration();
    if (atProjectTitle) {
      atProjectTitle.textContent = state.projectName;
      atProjectTitle.title = state.projectName;
    }
    if (atMetaClips) atMetaClips.textContent = String(state.track1.clips.length + state.track2.clips.length);
    if (atOutputDur) atOutputDur.textContent = formatTime(mixDur);
    if (atMetaRate) atMetaRate.textContent = (state.projectRate / 1000).toFixed(1) + ' kHz';
    if (atPlayheadReadout) atPlayheadReadout.textContent = formatTime(state.playhead);
    if (btnAtSnap) {
      btnAtSnap.classList.toggle('is-active', state.snapEnabled);
      btnAtSnap.setAttribute('aria-pressed', String(state.snapEnabled));
    }

    updateHistoryButtons();
    updateZoomUI();
    updateClipInspectorUI();
    updateVoiceAndTrack2UI();
    updateMasterFxUI();
    updateExportUI();
    updateTransportUI();
    drawTimeline();
    if (!state.playback.isPlaying) drawVuMeter(0, 0);
  }

  /* ----- Source Registration Helper ----- */
  function registerSourceBuffer(name, audioBuffer, forcedSrcId) {
    var srcId = forcedSrcId || ('s' + (state.nextSrcId++));
    var peaks = computePeaks(audioBuffer);
    state.sources[srcId] = {
      id: srcId,
      name: name || 'audio',
      audioBuffer: audioBuffer,
      peaksMin: peaks.mins,
      peaksMax: peaks.maxs,
      duration: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels
    };
    return srcId;
  }

  /* ----- File Decoding (Audio + Video Audio Extraction + .aproj Dispatch) ----- */
  function decodeUploadedFile(file, targetMode) {
    if (!file || state.isDecoding) return;
    hideError();

    if (VALID_PROJ_RE.test(file.name || '')) {
      loadProjectFile(file);
      return;
    }

    var isMediaMime = file.type && (file.type.indexOf('audio/') === 0 || file.type.indexOf('video/') === 0);
    var isMediaExt = VALID_EXT_RE.test(file.name || '');
    if (!isMediaMime && !isMediaExt) {
      showError(t('at_err_invalid_audio'));
      toast(t('at_err_invalid_audio'), 'error');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      showError(t('at_err_too_large'));
      toast(t('at_err_too_large'), 'error');
      return;
    }

    var ctx = ensureAudioContext();
    if (!ctx) {
      showError(t('at_err_no_webaudio'));
      toast(t('at_err_no_webaudio'), 'error');
      return;
    }

    state.isDecoding = true;
    if (atLoadingText) atLoadingText.textContent = t('at_decoding');
    if (atLoadingCard) atLoadingCard.classList.remove('hide');

    file.arrayBuffer()
      .then(function (arrBuf) {
        return ctx.decodeAudioData(arrBuf);
      })
      .then(function (decoded) {
        if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration < 0.08 || decoded.numberOfChannels < 1) {
          throw new Error('empty-audio');
        }
        if (decoded.duration > MAX_CLIP_DURATION_SEC) {
          throw new Error('duration-limit');
        }

        var srcId = registerSourceBuffer(file.name || 'media', decoded);

        if (targetMode === 'initial') {
          state.projectName = sanitizeFilename(file.name);
          state.projectRate = decoded.sampleRate;
          state.undoStack = [];
          state.redoStack = [];
          state.track1.clips = [];
          state.track2.clips = [];
          state.playhead = 0;
        } else {
          pushUndo();
        }
        state.zoom = 1;
        state.pan = 0;

        if (targetMode === 'bed') {
          var bedStart = Math.max(0, state.playhead || 0);
          var bedClip = {
            id: 'c' + (state.nextClipId++),
            srcId: srcId,
            isSilence: false,
            title: file.name || 'bed_audio',
            trimIn: 0,
            trimOut: decoded.duration,
            timelineStart: bedStart,
            gainPct: state.track2.volumePct,
            fadeIn: state.track2.fadeIn,
            fadeOut: state.track2.fadeOut,
            muted: false,
            speed: 1.0,
            pitchSemis: 0,
            crossfade: 0
          };
          state.track2.clips.push(bedClip);
          sortTrack2Clips();
          state.track2.muted = false;
          state.selectedTrack = 2;
          state.selectedClipId = bedClip.id;
        } else {
          var startPos = getTrack1Duration();
          var newClip = {
            id: 'c' + (state.nextClipId++),
            srcId: srcId,
            isSilence: false,
            title: file.name || 'clip',
            trimIn: 0,
            trimOut: decoded.duration,
            timelineStart: startPos,
            gainPct: 100,
            fadeIn: 0,
            fadeOut: 0,
            speed: 1.0,
            pitchSemis: 0,
            crossfade: 0
          };
          state.track1.clips.push(newClip);
          sortTrack1Clips();
          state.selectedTrack = 1;
          state.selectedClipId = newClip.id;
        }

        closeStartModal();
        if (atLoadingCard) atLoadingCard.classList.add('hide');
        syncAllUI();
        toast(targetMode === 'bed' ? t('at_bed_loaded_ok') : t('at_loaded_ok'), 'success');
      })
      .catch(function (err) {
        if (atLoadingCard) atLoadingCard.classList.add('hide');
        var msg = (err && err.message === 'duration-limit') ? t('at_err_dur_limit') : t('at_err_decode');
        showError(msg);
        toast(msg, 'error');
      })
      .finally(function () {
        state.isDecoding = false;
        if (atFileInput) atFileInput.value = '';
        if (atAddFileInput) atAddFileInput.value = '';
        if (atBedFileInput) atBedFileInput.value = '';
        if (atStartBrowseInput) atStartBrowseInput.value = '';
      });
  }

  /* ----- Feature 1: Live Microphone Recording (getUserMedia) ----- */
  function cleanupMicStream() {
    var m = state.mic;
    m.isRecording = false;
    if (m.rafId) {
      cancelAnimationFrame(m.rafId);
      m.rafId = 0;
    }
    if (m.processorNode) {
      try { m.processorNode.onaudioprocess = null; } catch (e) {}
      try { m.processorNode.disconnect(); } catch (e2) {}
      m.processorNode = null;
    }
    if (m.sourceNode) {
      try { m.sourceNode.disconnect(); } catch (e3) {}
      m.sourceNode = null;
    }
    if (m.analyser) {
      try { m.analyser.disconnect(); } catch (e4) {}
      m.analyser = null;
    }
    if (m.muteGain) {
      try { m.muteGain.disconnect(); } catch (e5) {}
      m.muteGain = null;
    }
    if (m.stream) {
      try {
        var tracks = m.stream.getTracks();
        for (var i = 0; i < tracks.length; i++) tracks[i].stop();
      } catch (e6) {}
      m.stream = null;
    }
  }

  function tickMicRecording() {
    if (!state.mic.isRecording) return;
    var elapsed = (performance.now() - state.mic.startTimeMs) / 1000;
    if (atMicTimer) atMicTimer.textContent = formatShortTimer(elapsed);

    if (state.mic.analyser) {
      var pk = measurePeak(state.mic.analyser);
      drawVuMeter(pk, pk);
    }
    drawTimeline();
    state.mic.rafId = requestAnimationFrame(tickMicRecording);
  }

  function startMicRecording() {
    if (state.mic.isRecording || state.isExporting || state.isDecoding) return;
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      toast(t('at_err_mic_denied'), 'error');
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx) {
      toast(t('at_err_no_webaudio'), 'error');
      return;
    }

    stopPlayback(false);
    closeStartModal();

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(function (stream) {
        var resumeP = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
        return resumeP.then(function () { return stream; });
      })
      .then(function (stream) {
        var m = state.mic;
        m.stream = stream;
        m.chunks = [];
        m.livePeaks = [];
        m.sampleRate = ctx.sampleRate || 44100;
        m.startTimeMs = performance.now();
        m.startTimelinePos = Math.max(0, state.playhead || 0);

        m.sourceNode = ctx.createMediaStreamSource(stream);
        m.analyser = ctx.createAnalyser();
        m.analyser.fftSize = 256;
        m.processorNode = ctx.createScriptProcessor(4096, 1, 1);
        m.muteGain = ctx.createGain();
        m.muteGain.gain.value = 0;

        m.processorNode.onaudioprocess = function (ev) {
          if (!state.mic.isRecording) return;
          var input = ev.inputBuffer.getChannelData(0);
          var copy = new Float32Array(input.length);
          copy.set(input);
          state.mic.chunks.push(copy);
          var pk = 0;
          for (var i = 0; i < copy.length; i += 8) {
            var v = Math.abs(copy[i]);
            if (v > pk) pk = v;
          }
          state.mic.livePeaks.push(pk);
          if (state.mic.livePeaks.length > 600) state.mic.livePeaks.shift();
        };

        m.sourceNode.connect(m.analyser);
        m.sourceNode.connect(m.processorNode);
        m.processorNode.connect(m.muteGain);
        m.muteGain.connect(ctx.destination);

        m.isRecording = true;
        updateMicUI();
        tickMicRecording();
      })
      .catch(function () {
        cleanupMicStream();
        updateMicUI();
        toast(t('at_err_mic_denied'), 'error');
      });
  }

  function stopMicRecording() {
    var m = state.mic;
    if (!m.isRecording) return;

    var chunks = m.chunks.slice();
    var sr = m.sampleRate || 44100;
    var targetTrack = m.targetTrack;
    var startPos = m.startTimelinePos;
    cleanupMicStream();
    updateMicUI();

    var totalFrames = 0;
    for (var i = 0; i < chunks.length; i++) totalFrames += chunks[i].length;
    if (totalFrames < Math.round(sr * 0.1)) {
      syncAllUI();
      return;
    }

    var ctx = ensureAudioContext();
    var buf = ctx
      ? ctx.createBuffer(1, totalFrames, sr)
      : new AudioBuffer({ length: totalFrames, numberOfChannels: 1, sampleRate: sr });
    var dst = buf.getChannelData(0);
    var off = 0;
    for (var j = 0; j < chunks.length; j++) {
      dst.set(chunks[j], off);
      off += chunks[j].length;
    }

    pushUndo();
    var recTitle = 'Mic_' + formatShortTimer(buf.duration).replace(':', '-');
    var srcId = registerSourceBuffer(recTitle, buf);
    var recClip = {
      id: 'c' + (state.nextClipId++),
      srcId: srcId,
      isSilence: false,
      title: recTitle,
      trimIn: 0,
      trimOut: buf.duration,
      timelineStart: Math.max(0, startPos),
      gainPct: targetTrack === 2 ? state.track2.volumePct : 100,
      fadeIn: targetTrack === 2 ? state.track2.fadeIn : 0,
      fadeOut: targetTrack === 2 ? state.track2.fadeOut : 0,
      muted: false,
      speed: 1.0,
      pitchSemis: 0,
      crossfade: 0
    };

    if (targetTrack === 2) {
      state.track2.clips.push(recClip);
      sortTrack2Clips();
      state.track2.muted = false;
      state.selectedTrack = 2;
      state.selectedClipId = recClip.id;
    } else {
      state.track1.clips.push(recClip);
      sortTrack1Clips();
      state.selectedTrack = 1;
      state.selectedClipId = recClip.id;
    }
    state.projectRate = sr;
    state.zoom = 1;
    state.pan = 0;
    syncAllUI();
    drawVuMeter(0, 0);
    toast(t('at_mic_saved_ok'), 'success');
  }

  /* ----- Feature 2: Auto Strip Silence ----- */
  function stripSilenceOnTrack1() {
    var clips = state.track1.clips;
    if (!clips.length) return;

    var sel = (state.selectedTrack === 1) ? getSelectedClip() : null;
    var targetClips = (sel && !sel.isSilence) ? [sel] : clips.filter(function (c) { return !c.isSilence; });
    if (!targetClips.length) {
      toast(t('at_strip_none'), 'info');
      return;
    }

    var threshAmp = Math.pow(10, state.stripSilence.thresholdDb / 20);
    var minSilSec = clamp(state.stripSilence.minSilenceSec, 0.15, 3.0);
    var padSec = 0.05;
    var winSec = 0.02;
    var changed = false;
    var nextList = [];

    for (var i = 0; i < clips.length; i++) {
      var clip = clips[i];
      if (clip.isSilence || targetClips.indexOf(clip) === -1) {
        nextList.push(clip);
        continue;
      }
      var src = state.sources[clip.srcId];
      if (!src || !src.audioBuffer) {
        nextList.push(clip);
        continue;
      }

      var buf = src.audioBuffer;
      var ch0 = buf.getChannelData(0);
      var sr = buf.sampleRate;
      var winFrames = Math.max(64, Math.floor(winSec * sr));
      var startF = clamp(Math.floor(clip.trimIn * sr), 0, buf.length);
      var endF = clamp(Math.floor(clip.trimOut * sr), startF + 1, buf.length);
      var gainScale = clamp((clip.gainPct || 100) / 100, 0.1, 3);

      var isActive = [];
      for (var f = startF; f < endF; f += winFrames) {
        var fEnd = Math.min(endF, f + winFrames);
        var sumSq = 0;
        var cnt = 0;
        var step = Math.max(1, Math.floor((fEnd - f) / 16));
        for (var k = f; k < fEnd; k += step) {
          var v = ch0[k] * gainScale;
          sumSq += v * v;
          cnt++;
        }
        var rms = cnt > 0 ? Math.sqrt(sumSq / cnt) : 0;
        isActive.push(rms >= threshAmp);
      }

      // Close brief silences shorter than minSilSec
      var minSilWins = Math.max(1, Math.round(minSilSec / winSec));
      var w = 0;
      while (w < isActive.length) {
        if (!isActive[w]) {
          var sStart = w;
          while (w < isActive.length && !isActive[w]) w++;
          var runLen = w - sStart;
          if (runLen < minSilWins && sStart > 0 && w < isActive.length) {
            for (var fill = sStart; fill < w; fill++) isActive[fill] = true;
          }
        } else {
          w++;
        }
      }

      // Extract non-silent ranges
      var ranges = [];
      var idx = 0;
      while (idx < isActive.length) {
        if (isActive[idx]) {
          var aStart = idx;
          while (idx < isActive.length && isActive[idx]) idx++;
          var t0 = Math.max(clip.trimIn, clip.trimIn + aStart * winSec - padSec);
          var t1 = Math.min(clip.trimOut, clip.trimIn + idx * winSec + padSec);
          if (t1 - t0 >= MIN_CLIP_DUR) {
            if (ranges.length && t0 <= ranges[ranges.length - 1].out + 0.04) {
              ranges[ranges.length - 1].out = t1;
            } else {
              ranges.push({ inT: t0, out: t1 });
            }
          }
        } else {
          idx++;
        }
      }

      if (!ranges.length || (ranges.length === 1 && Math.abs(ranges[0].inT - clip.trimIn) < 0.08 && Math.abs(ranges[0].out - clip.trimOut) < 0.08)) {
        nextList.push(clip);
        continue;
      }

      changed = true;
      var spd = clip.speed || 1;
      for (var r = 0; r < ranges.length; r++) {
        var seg = cloneClip(clip);
        seg.id = 'c' + (state.nextClipId++);
        seg.trimIn = ranges[r].inT;
        seg.trimOut = ranges[r].out;
        seg.timelineStart = clip.timelineStart + (ranges[r].inT - clip.trimIn) / spd;
        if (r > 0) seg.crossfade = 0;
        nextList.push(seg);
      }
    }

    if (!changed) {
      toast(t('at_strip_none'), 'info');
      return;
    }

    stopPlayback(false);
    pushUndo();
    state.track1.clips = nextList;
    sortTrack1Clips();

    if (state.stripSilence.compactGaps) {
      var cursor = 0;
      for (var c = 0; c < state.track1.clips.length; c++) {
        state.track1.clips[c].timelineStart = cursor;
        cursor += clipDur(state.track1.clips[c]);
      }
    }
    state.selectedTrack = 1;
    state.selectedClipId = state.track1.clips[0] ? state.track1.clips[0].id : null;
    syncAllUI();
    toast(t('at_strip_ok'), 'success');
  }

  /* ----- Multi-Clip Editing Actions (Scissors, Non-Destructive Delete, Reorder, Silence) ----- */
  function splitClipAtTime(trackNum, clip, splitTime) {
    if (!clip || (trackNum !== 1 && trackNum !== 2)) return false;
    var dur = clipDur(clip);
    if (splitTime <= clip.timelineStart + 0.04 || splitTime >= clip.timelineStart + dur - 0.04) {
      toast(t('at_err_split_pos'), 'info');
      return false;
    }

    var targetList = trackNum === 2 ? state.track2.clips : state.track1.clips;
    var idx = targetList.indexOf(clip);
    if (idx === -1) return false;

    stopPlayback(false);
    pushUndo();

    var splitOffsetRendered = splitTime - clip.timelineStart;
    var splitSrcOffset = clip.trimIn + splitOffsetRendered * (clip.isSilence || trackNum === 2 ? 1 : (clip.speed || 1));

    var leftClip = cloneClip(clip);
    leftClip.trimOut = splitSrcOffset;
    leftClip.fadeOut = 0;

    var rightClip = cloneClip(clip);
    rightClip.id = 'c' + (state.nextClipId++);
    rightClip.trimIn = splitSrcOffset;
    rightClip.timelineStart = splitTime;
    rightClip.fadeIn = 0;
    rightClip.crossfade = 0;

    targetList.splice(idx, 1, leftClip, rightClip);
    state.selectedTrack = trackNum;
    state.selectedClipId = rightClip.id;
    syncAllUI();
    toast(t('at_split_ok'), 'success');
    return true;
  }

  function splitAtPlayhead() {
    var ph = state.playhead;
    if (state.selectedTrack === 2) {
      var selT2 = getSelectedTrack2Clip();
      if (selT2 && ph > selT2.timelineStart + 0.04 && ph < selT2.timelineStart + clipDur(selT2) - 0.04) {
        splitClipAtTime(2, selT2, ph);
        return;
      }
      for (var b = 0; b < state.track2.clips.length; b++) {
        var bc = state.track2.clips[b];
        if (ph > bc.timelineStart + 0.04 && ph < bc.timelineStart + clipDur(bc) - 0.04) {
          splitClipAtTime(2, bc, ph);
          return;
        }
      }
    }
    var clips = state.track1.clips;
    for (var i = 0; i < clips.length; i++) {
      var c = clips[i];
      var dur = clipDur(c);
      if (ph > c.timelineStart + 0.04 && ph < c.timelineStart + dur - 0.04) {
        splitClipAtTime(1, c, ph);
        return;
      }
    }
    for (var k = 0; k < state.track2.clips.length; k++) {
      var bc2 = state.track2.clips[k];
      if (ph > bc2.timelineStart + 0.04 && ph < bc2.timelineStart + clipDur(bc2) - 0.04) {
        splitClipAtTime(2, bc2, ph);
        return;
      }
    }
    toast(t('at_err_split_pos'), 'info');
  }

  function trimSelectedClipInAtPlayhead() {
    var clip = (state.selectedTrack === 1) ? getSelectedClip() : null;
    if (!clip) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    var dur = clipDur(clip);
    var cEnd = clip.timelineStart + dur;
    var ph = state.playhead;
    if (ph <= clip.timelineStart + 0.01 || ph >= cEnd - MIN_CLIP_DUR) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    var speed = clip.isSilence ? 1 : (clip.speed || 1);
    var deltaTL = ph - clip.timelineStart;
    var newTrimIn = clip.trimIn + deltaTL * speed;
    if (clip.trimOut - newTrimIn < MIN_CLIP_DUR * speed) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    stopPlayback(false);
    pushUndo();
    clip.timelineStart = ph;
    clip.trimIn = newTrimIn;
    clip.crossfade = 0;
    sortTrack1Clips();
    syncAllUI();
    toast(t('at_trim_in_ok'), 'success');
  }

  function trimSelectedClipOutAtPlayhead() {
    var clip = (state.selectedTrack === 1) ? getSelectedClip() : null;
    if (!clip) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    var dur = clipDur(clip);
    var cEnd = clip.timelineStart + dur;
    var ph = state.playhead;
    if (ph <= clip.timelineStart + MIN_CLIP_DUR || ph >= cEnd - 0.01) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    var speed = clip.isSilence ? 1 : (clip.speed || 1);
    var maxSrcDur = clip.isSilence ? 60 : (state.sources[clip.srcId] ? state.sources[clip.srcId].duration : clip.trimOut);
    var newDur = clamp(ph - clip.timelineStart, MIN_CLIP_DUR, (maxSrcDur - clip.trimIn) / speed);
    var newTrimOut = clip.trimIn + newDur * speed;
    if (newTrimOut - clip.trimIn < MIN_CLIP_DUR * speed) {
      toast(t('at_err_trim_pos'), 'info');
      return;
    }
    stopPlayback(false);
    pushUndo();
    clip.trimOut = newTrimOut;
    sortTrack1Clips();
    syncAllUI();
    toast(t('at_trim_out_ok'), 'success');
  }

  function deleteSelectedClip() {
    if (state.selectedTrack === 2 && state.track2.clips.length) {
      var t2 = state.track2.clips;
      var t2Idx = -1;
      for (var j = 0; j < t2.length; j++) {
        if (t2[j].id === state.selectedClipId) { t2Idx = j; break; }
      }
      if (t2Idx === -1) t2Idx = 0;
      stopPlayback(false);
      pushUndo();
      t2.splice(t2Idx, 1);
      if (t2.length) {
        var nextT2 = t2[Math.min(t2Idx, t2.length - 1)];
        state.selectedTrack = 2;
        state.selectedClipId = nextT2.id;
      } else {
        state.selectedTrack = 1;
        state.selectedClipId = state.track1.clips[0] ? state.track1.clips[0].id : null;
      }
      state.playhead = clamp(state.playhead, 0, getProjectDuration());
      syncAllUI();
      toast(t('at_deleted_ok'), 'info');
      return;
    }
    var clips = state.track1.clips;
    if (!clips.length) return;
    var idx = -1;
    for (var i = 0; i < clips.length; i++) {
      if (clips[i].id === state.selectedClipId) { idx = i; break; }
    }
    if (idx === -1) return;

    stopPlayback(false);
    pushUndo();
    // Non-destructive gap deletion: keep other clips' timelineStart untouched!
    clips.splice(idx, 1);
    var nextSel = clips[Math.min(idx, clips.length - 1)] || null;
    if (nextSel) {
      state.selectedTrack = 1;
      state.selectedClipId = nextSel.id;
    } else if (state.track2.clips.length) {
      state.selectedTrack = 2;
      state.selectedClipId = state.track2.clips[0].id;
    } else {
      state.selectedClipId = null;
    }
    state.playhead = clamp(state.playhead, 0, getProjectDuration());
    syncAllUI();
    toast(t('at_deleted_ok'), 'info');
  }

  function duplicateSelectedClip() {
    if (state.selectedTrack !== 1) return;
    var clips = state.track1.clips;
    var idx = -1;
    for (var i = 0; i < clips.length; i++) {
      if (clips[i].id === state.selectedClipId) { idx = i; break; }
    }
    if (idx === -1) return;

    stopPlayback(false);
    pushUndo();
    var orig = clips[idx];
    var copy = cloneClip(orig);
    copy.id = 'c' + (state.nextClipId++);
    copy.crossfade = 0;
    copy.timelineStart = getTrack1Duration();
    clips.push(copy);
    sortTrack1Clips();
    state.selectedClipId = copy.id;
    syncAllUI();
  }

  function moveSelectedClip(dir) {
    if (state.selectedTrack !== 1) return;
    var clips = state.track1.clips;
    var idx = -1;
    for (var i = 0; i < clips.length; i++) {
      if (clips[i].id === state.selectedClipId) { idx = i; break; }
    }
    var target = idx + dir;
    if (idx === -1 || target < 0 || target >= clips.length) return;

    stopPlayback(false);
    pushUndo();
    var cA = clips[idx];
    var cB = clips[target];
    var startA = cA.timelineStart;
    var startB = cB.timelineStart;
    if (dir < 0) {
      cA.timelineStart = startB;
      cB.timelineStart = startB + clipDur(cA);
    } else {
      cB.timelineStart = startA;
      cA.timelineStart = startA + clipDur(cB);
    }
    sortTrack1Clips();
    syncAllUI();
  }

  function insertSilence(sec) {
    stopPlayback(false);
    pushUndo();

    var ph = state.playhead;
    var clips = state.track1.clips;
    var silClip = {
      id: 'c' + (state.nextClipId++),
      srcId: null,
      isSilence: true,
      title: t('at_silence_name') + ' (' + sec + 's)',
      trimIn: 0,
      trimOut: sec,
      timelineStart: ph,
      gainPct: 100,
      fadeIn: 0,
      fadeOut: 0,
      speed: 1.0,
      pitchSemis: 0,
      crossfade: 0
    };

    for (var i = 0; i < clips.length; i++) {
      var c = clips[i];
      var dur = clipDur(c);
      if (ph > c.timelineStart + 0.04 && ph < c.timelineStart + dur - 0.04) {
        var splitRendered = ph - c.timelineStart;
        var splitSrc = c.trimIn + splitRendered * (c.isSilence ? 1 : (c.speed || 1));
        var leftC = cloneClip(c);
        leftC.trimOut = splitSrc;
        leftC.fadeOut = 0;
        var rightC = cloneClip(c);
        rightC.id = 'c' + (state.nextClipId++);
        rightC.trimIn = splitSrc;
        rightC.timelineStart = ph + sec;
        rightC.fadeIn = 0;
        rightC.crossfade = 0;
        clips.splice(i, 1, leftC, silClip, rightC);
        break;
      }
    }
    if (clips.indexOf(silClip) === -1) {
      clips.push(silClip);
      sortTrack1Clips();
    }

    state.selectedTrack = 1;
    state.selectedClipId = silClip.id;
    syncAllUI();
    toast(t('at_silence_ok').replace('{s}', String(sec)), 'success');
  }

  /* ----- Procedural Demo Multi-Track Session Generator ----- */
  function loadDemoSession() {
    var ctx = ensureAudioContext();
    if (!ctx) {
      toast(t('at_err_no_webaudio'), 'error');
      return;
    }
    stopPlayback(false);
    if (state.mic.isRecording) stopMicRecording();

    var sr = ctx.sampleRate || 44100;
    // Track 1: 8-second speech-cadence phrases with quiet pauses for Strip Silence / Auto-Ducking demo
    var t1Dur = 8.0;
    var t1Buf = ctx.createBuffer(2, Math.floor(sr * t1Dur), sr);
    var phrases = [
      { start: 0.35, end: 2.35, freq: 196 },
      { start: 3.15, end: 5.05, freq: 220 },
      { start: 5.85, end: 7.55, freq: 246.94 }
    ];
    for (var ch = 0; ch < 2; ch++) {
      var d1 = t1Buf.getChannelData(ch);
      for (var i = 0; i < d1.length; i++) {
        var sec = i / sr;
        var sig = 0;
        for (var p = 0; p < phrases.length; p++) {
          var ph = phrases[p];
          if (sec >= ph.start && sec <= ph.end) {
            var local = sec - ph.start;
            var span = ph.end - ph.start;
            var env = Math.sin(Math.PI * Math.min(1, local / span));
            var syllable = 0.65 + 0.35 * Math.sin(2 * Math.PI * 3.8 * local);
            var f0 = ph.freq * (1 + 0.03 * Math.sin(2 * Math.PI * 1.4 * local));
            sig = env * syllable * 0.42 * (
              Math.sin(2 * Math.PI * f0 * sec) +
              0.45 * Math.sin(2 * Math.PI * f0 * 2 * sec) +
              0.22 * Math.sin(2 * Math.PI * f0 * 3 * sec)
            );
            break;
          }
        }
        d1[i] = sig;
      }
    }

    // Track 2: 9-second warm ambient pad bed
    var t2Dur = 9.0;
    var t2Buf = ctx.createBuffer(2, Math.floor(sr * t2Dur), sr);
    var chords = [
      [130.81, 196.0, 246.94, 329.63],
      [146.83, 220.0, 261.63, 349.23],
      [164.81, 246.94, 293.66, 392.0]
    ];
    for (var c2 = 0; c2 < 2; c2++) {
      var d2 = t2Buf.getChannelData(c2);
      for (var j = 0; j < d2.length; j++) {
        var s2 = j / sr;
        var bar = Math.min(2, Math.floor(s2 / 3.0));
        var notes = chords[bar];
        var pad = 0;
        for (var n = 0; n < notes.length; n++) {
          var det = 1 + (c2 === 0 ? -0.002 : 0.002) * (n + 1);
          pad += Math.sin(2 * Math.PI * notes[n] * det * s2) * 0.12;
        }
        var pulse = 0.78 + 0.22 * Math.sin(2 * Math.PI * 1.0 * s2);
        d2[j] = pad * pulse;
      }
    }

    state.sources = Object.create(null);
    state.dspCache = Object.create(null);
    state.nextSrcId = 1;
    state.nextClipId = 1;
    state.projectName = 'studio_demo_session';
    state.projectRate = sr;
    state.undoStack = [];
    state.redoStack = [];

    var s1 = registerSourceBuffer('Voice_Takes_Demo.wav', t1Buf);
    var s2 = registerSourceBuffer('Ambient_Pad_Bed.wav', t2Buf);

    var clip1 = {
      id: 'c' + (state.nextClipId++),
      srcId: s1,
      isSilence: false,
      title: 'Voice_Takes_Demo',
      trimIn: 0,
      trimOut: t1Dur,
      timelineStart: 0,
      gainPct: 110,
      fadeIn: 0.1,
      fadeOut: 0.2,
      speed: 1.0,
      pitchSemis: 0,
      crossfade: 0
    };
    state.track1.clips = [clip1];
    state.track2.clips = [{
      id: 'c' + (state.nextClipId++),
      srcId: s2,
      isSilence: false,
      title: 'Ambient_Pad_Bed',
      trimIn: 0,
      trimOut: t2Dur,
      timelineStart: 0,
      gainPct: 35,
      fadeIn: 0.8,
      fadeOut: 1.4,
      muted: false,
      speed: 1.0,
      pitchSemis: 0,
      crossfade: 0
    }];
    state.track2.volumePct = 35;
    state.track2.fadeIn = 0.8;
    state.track2.fadeOut = 1.4;
    state.track2.muted = false;
    state.track2.autoDuck = true;
    state.track2.duckDepthPct = 55;
    state.voicePro.enabled = true;
    state.selectedTrack = 1;
    state.selectedClipId = clip1.id;
    state.playhead = 0;
    state.zoom = 1;
    state.pan = 0;

    closeStartModal();
    syncAllUI();
    toast(t('at_demo_loaded_ok'), 'success');
  }

  function enterBlankStudio() {
    stopPlayback(false);
    if (state.mic.isRecording) stopMicRecording();
    state.track1.clips = [];
    state.track2.clips = [];
    state.undoStack = [];
    state.redoStack = [];
    state.selectedTrack = 1;
    state.selectedClipId = null;
    state.projectName = 'untitled_audio';
    state.playhead = 0;
    state.zoom = 1;
    state.pan = 0;
    pruneUnusedSources();
    hideError();
    closeStartModal();
    syncAllUI();
  }

  /* ----- Local .aproj Save & Open (Prototype-Pollution & Schema Safe) ----- */
  function arrayBufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var chunkSize = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunkSize) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(parts.join(''));
  }

  function base64ToArrayBuffer(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function stripProtoKeys(obj) {
    if (Array.isArray(obj)) {
      return obj.map(stripProtoKeys);
    }
    if (obj && typeof obj === 'object') {
      var out = Object.create(null);
      var keys = Object.keys(obj);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        out[k] = stripProtoKeys(obj[k]);
      }
      return out;
    }
    return obj;
  }

  function saveProjectFile() {
    if (state.isExporting || state.isDecoding) return;
    if (!state.track1.clips.length && !state.track2.clips.length) {
      toast(t('at_err_empty_clip'), 'info');
      return;
    }

    var activeIds = Object.create(null);
    collectSrcRefs(state.track1.clips, activeIds);
    collectSrcRefs(state.track2.clips, activeIds);

    var sourceKeys = Object.keys(activeIds);
    var serializedSources = [];
    for (var i = 0; i < sourceKeys.length; i++) {
      var sid = sourceKeys[i];
      var src = state.sources[sid];
      if (!src || !src.audioBuffer) continue;
      var wavBlob = encodeWavBlob(src.audioBuffer);
      serializedSources.push({ id: sid, name: src.name, wavBlob: wavBlob });
    }

    Promise.all(serializedSources.map(function (item) {
      return item.wavBlob.arrayBuffer().then(function (ab) {
        return { id: item.id, name: String(item.name || 'audio').slice(0, 120), wavBase64: arrayBufferToBase64(ab) };
      });
    })).then(function (encodedSources) {
      var payload = {
        format: 'imgsfix-audio-project',
        version: 2,
        projectName: state.projectName,
        projectRate: state.projectRate,
        track1Clips: state.track1.clips.map(cloneClip),
        track2: {
          clips: state.track2.clips.map(cloneClip),
          clip: state.track2.clips[0] ? cloneClip(state.track2.clips[0]) : null,
          volumePct: state.track2.volumePct,
          fadeIn: state.track2.fadeIn,
          fadeOut: state.track2.fadeOut,
          muted: state.track2.muted,
          autoDuck: state.track2.autoDuck,
          duckDepthPct: state.track2.duckDepthPct
        },
        voicePro: {
          enabled: state.voicePro.enabled,
          gateThresholdDb: state.voicePro.gateThresholdDb,
          presenceDb: state.voicePro.presenceDb
        },
        master: {
          eqPreset: state.master.eqPreset,
          bassDb: state.master.bassDb,
          midDb: state.master.midDb,
          trebleDb: state.master.trebleDb,
          reverbPct: state.master.reverbPct,
          autoBalance: state.master.autoBalance
        },
        sources: encodedSources
      };
      var jsonBlob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      triggerSafeDownload(jsonBlob, sanitizeFilename(state.projectName) + '.aproj');
      toast(t('at_proj_saved_ok'), 'success');
    }).catch(function () {
      toast(t('at_err_export'), 'error');
    });
  }

  function validateSerializedClip(raw, validSourceMap) {
    if (!raw || typeof raw !== 'object') return null;
    var isSil = !!raw.isSilence;
    var srcId = typeof raw.srcId === 'string' ? raw.srcId.slice(0, 40) : null;
    if (!isSil && (!srcId || !validSourceMap[srcId])) return null;

    var maxDur = isSil ? 120 : validSourceMap[srcId].duration;
    var trimIn = clamp(Number(raw.trimIn) || 0, 0, Math.max(0, maxDur - MIN_CLIP_DUR));
    var trimOut = clamp(Number(raw.trimOut) || maxDur, trimIn + MIN_CLIP_DUR, maxDur);
    var parsedGain = Number(raw.gainPct);
    return {
      id: 'c' + (state.nextClipId++),
      srcId: isSil ? null : srcId,
      isSilence: isSil,
      title: String(raw.title || 'clip').slice(0, 80),
      trimIn: trimIn,
      trimOut: trimOut,
      timelineStart: clamp(Number(raw.timelineStart) || 0, 0, 7200),
      gainPct: Number.isFinite(parsedGain) ? clamp(parsedGain, 0, 300) : 100,
      fadeIn: clamp(Number(raw.fadeIn) || 0, 0, 10),
      fadeOut: clamp(Number(raw.fadeOut) || 0, 0, 10),
      muted: !!raw.muted,
      speed: clamp(Number(raw.speed) || 1, 0.5, 2.0),
      pitchSemis: Math.round(clamp(Number(raw.pitchSemis) || 0, -12, 12)),
      crossfade: clamp(Number(raw.crossfade) || 0, 0, 3)
    };
  }

  function loadProjectFile(file) {
    if (!file || state.isDecoding) return;
    if (file.size > MAX_FILE_BYTES) {
      toast(t('at_err_too_large'), 'error');
      return;
    }
    var ctx = ensureAudioContext();
    if (!ctx) {
      toast(t('at_err_no_webaudio'), 'error');
      return;
    }

    state.isDecoding = true;
    if (atLoadingText) atLoadingText.textContent = t('at_decoding');
    if (atLoadingCard) atLoadingCard.classList.remove('hide');

    file.text().then(function (txt) {
      var parsed = stripProtoKeys(JSON.parse(txt));
      if (!parsed || parsed.format !== 'imgsfix-audio-project' || !Array.isArray(parsed.sources) || !Array.isArray(parsed.track1Clips)) {
        throw new Error('invalid-proj');
      }

      var newSources = Object.create(null);
      var decodeChain = Promise.resolve();
      parsed.sources.slice(0, 32).forEach(function (srcEntry) {
        if (!srcEntry || typeof srcEntry.id !== 'string' || typeof srcEntry.wavBase64 !== 'string') return;
        decodeChain = decodeChain.then(function () {
          var arrBuf = base64ToArrayBuffer(srcEntry.wavBase64);
          return ctx.decodeAudioData(arrBuf).then(function (decoded) {
            if (!decoded || decoded.duration < 0.05 || decoded.duration > MAX_CLIP_DURATION_SEC) return;
            var sid = srcEntry.id.slice(0, 40);
            var peaks = computePeaks(decoded);
            newSources[sid] = {
              id: sid,
              name: String(srcEntry.name || 'audio').slice(0, 120),
              audioBuffer: decoded,
              peaksMin: peaks.mins,
              peaksMax: peaks.maxs,
              duration: decoded.duration,
              sampleRate: decoded.sampleRate,
              channels: decoded.numberOfChannels
            };
          });
        });
      });

      return decodeChain.then(function () {
        var validT1 = [];
        for (var i = 0; i < parsed.track1Clips.length; i++) {
          var vc = validateSerializedClip(parsed.track1Clips[i], newSources);
          if (vc) validT1.push(vc);
        }
        var validT2List = [];
        if (parsed.track2 && Array.isArray(parsed.track2.clips)) {
          for (var j = 0; j < parsed.track2.clips.length; j++) {
            var vt2 = validateSerializedClip(parsed.track2.clips[j], newSources);
            if (vt2) validT2List.push(vt2);
          }
        } else if (parsed.track2 && parsed.track2.clip) {
          var legacyT2 = validateSerializedClip(parsed.track2.clip, newSources);
          if (legacyT2) {
            legacyT2.gainPct = clamp(Number(parsed.track2.volumePct) || 35, 0, 200);
            legacyT2.fadeIn = clamp(Number(parsed.track2.fadeIn) || 0, 0, 10);
            legacyT2.fadeOut = clamp(Number(parsed.track2.fadeOut) || 0, 0, 10);
            validT2List.push(legacyT2);
          }
        }

        if (!validT1.length && !validT2List.length) throw new Error('empty-proj');

        stopPlayback(false);
        state.sources = newSources;
        state.dspCache = Object.create(null);
        state.nextSrcId = parsed.sources.length + 10;
        state.projectName = sanitizeFilename(parsed.projectName || file.name);
        state.projectRate = clamp(Number(parsed.projectRate) || 44100, 8000, 192000);
        state.track1.clips = validT1;
        sortTrack1Clips();
        state.track2.clips = validT2List;
        sortTrack2Clips();

        if (parsed.track2) {
          state.track2.volumePct = clamp(Number(parsed.track2.volumePct) || 35, 0, 200);
          state.track2.fadeIn = clamp(Number(parsed.track2.fadeIn) || 0, 0, 10);
          state.track2.fadeOut = clamp(Number(parsed.track2.fadeOut) || 0, 0, 10);
          state.track2.muted = !!parsed.track2.muted;
          state.track2.autoDuck = !!parsed.track2.autoDuck;
          state.track2.duckDepthPct = clamp(Number(parsed.track2.duckDepthPct) || 55, 15, 85);
        }
        if (parsed.voicePro) {
          state.voicePro.enabled = !!parsed.voicePro.enabled;
          state.voicePro.gateThresholdDb = clamp(Number(parsed.voicePro.gateThresholdDb) || -40, -55, -20);
          state.voicePro.presenceDb = clamp(Number(parsed.voicePro.presenceDb) || 4.5, 0, 9);
        }
        if (parsed.master) {
          state.master.eqPreset = (typeof parsed.master.eqPreset === 'string' && EQ_PRESETS[parsed.master.eqPreset]) ? parsed.master.eqPreset : 'custom';
          state.master.bassDb = clamp(Number(parsed.master.bassDb) || 0, -12, 12);
          state.master.midDb = clamp(Number(parsed.master.midDb) || 0, -12, 12);
          state.master.trebleDb = clamp(Number(parsed.master.trebleDb) || 0, -12, 12);
          state.master.reverbPct = clamp(Number(parsed.master.reverbPct) || 0, 0, 100);
          state.master.autoBalance = !!parsed.master.autoBalance;
        }
        state.undoStack = [];
        state.redoStack = [];
        state.selectedTrack = validT1.length ? 1 : 2;
        state.selectedClipId = validT1[0] ? validT1[0].id : (validT2List[0] ? validT2List[0].id : null);
        state.playhead = 0;
        state.zoom = 1;
        state.pan = 0;

        closeStartModal();
        syncAllUI();
        toast(t('at_proj_loaded_ok'), 'success');
      });
    }).catch(function () {
      toast(t('at_err_proj_invalid'), 'error');
    }).finally(function () {
      state.isDecoding = false;
      if (atLoadingCard) atLoadingCard.classList.add('hide');
      if (atProjInput) atProjInput.value = '';
      if (atStartBrowseInput) atStartBrowseInput.value = '';
    });
  }

  /* ----- Offline Master Mix Export (MP3 via @breezystack/lamejs, WAV & Compressed OGG/WebM) ----- */
  function extractExportChannelData(audioBuffer, targetChannels) {
    var srcCh = audioBuffer.numberOfChannels;
    var len = audioBuffer.length;
    var outCh = targetChannels === 1 ? 1 : 2;
    var channels = [];

    if (outCh === 1) {
      if (srcCh === 1) {
        channels.push(audioBuffer.getChannelData(0));
      } else {
        var mono = new Float32Array(len);
        var srcList = [];
        for (var c = 0; c < srcCh; c++) srcList.push(audioBuffer.getChannelData(c));
        var scale = 1 / srcCh;
        for (var i = 0; i < len; i++) {
          var sum = 0;
          for (var sc = 0; sc < srcCh; sc++) sum += srcList[sc][i];
          mono[i] = sum * scale;
        }
        channels.push(mono);
      }
    } else {
      channels.push(audioBuffer.getChannelData(0));
      channels.push(srcCh > 1 ? audioBuffer.getChannelData(1) : audioBuffer.getChannelData(0));
    }
    return { numberOfChannels: outCh, sampleRate: audioBuffer.sampleRate, length: len, channels: channels };
  }

  function encodeWavBlob(audioBuffer, targetChannels) {
    var chCount = targetChannels === 1 ? 1 : (targetChannels === 2 ? 2 : audioBuffer.numberOfChannels);
    var extracted = extractExportChannelData(audioBuffer, chCount);
    var numCh = extracted.numberOfChannels;
    var sr = extracted.sampleRate;
    var len = extracted.length;
    var channels = extracted.channels;
    var dataSize = len * numCh * 2;
    var arrayBuf = new ArrayBuffer(44 + dataSize);
    var view = new DataView(arrayBuf);

    function writeAscii(off, s) {
      for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    }
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);

    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var ch = 0; ch < numCh; ch++) {
        var s = clamp(channels[ch][i], -1, 1);
        view.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
        off += 2;
      }
    }
    return new Blob([arrayBuf], { type: 'audio/wav' });
  }

  function encodeMp3BlobAsync(audioBuffer, bitrateKbps, targetChannels, onProgress) {
    var extracted = extractExportChannelData(audioBuffer, targetChannels === 1 ? 1 : 2);
    var numCh = extracted.numberOfChannels;
    var sr = clamp(extracted.sampleRate || 44100, 8000, 48000);
    var len = extracted.length;
    var chData = extracted.channels;
    var kbps = clamp(Number(bitrateKbps) || 192, 64, 320);

    return new Promise(function (resolve, reject) {
      var mp3enc;
      try {
        mp3enc = new Mp3Encoder(numCh, sr, kbps);
      } catch (e) {
        reject(e);
        return;
      }

      var blockSize = 1152 * 40;
      var offset = 0;
      var mp3Parts = [];
      var leftInt = new Int16Array(blockSize);
      var rightInt = numCh === 2 ? new Int16Array(blockSize) : null;

      function cleanupAndReject(err) {
        mp3Parts = null;
        chData = null;
        leftInt = null;
        rightInt = null;
        reject(err);
      }

      function step() {
        if (state.exportCancelled) {
          cleanupAndReject(new Error('export-cancelled'));
          return;
        }
        try {
          var remaining = len - offset;
          if (remaining <= 0) {
            var tail = mp3enc.flush();
            if (tail && tail.length > 0) {
              mp3Parts.push(new Uint8Array(tail.buffer, tail.byteOffset, tail.byteLength));
            }
            var blob = new Blob(mp3Parts, { type: 'audio/mp3' });
            mp3Parts = null;
            chData = null;
            leftInt = null;
            rightInt = null;
            if (onProgress) onProgress(100);
            resolve(blob);
            return;
          }

          var count = Math.min(blockSize, remaining);
          var lSrc = chData[0];
          var lSub = count === blockSize ? leftInt : leftInt.subarray(0, count);
          for (var i = 0; i < count; i++) {
            var sl = clamp(lSrc[offset + i], -1, 1);
            lSub[i] = sl < 0 ? Math.round(sl * 32768) : Math.round(sl * 32767);
          }

          var encoded;
          if (numCh === 2) {
            var rSrc = chData[1];
            var rSub = count === blockSize ? rightInt : rightInt.subarray(0, count);
            for (var j = 0; j < count; j++) {
              var srr = clamp(rSrc[offset + j], -1, 1);
              rSub[j] = srr < 0 ? Math.round(srr * 32768) : Math.round(srr * 32767);
            }
            encoded = mp3enc.encodeBuffer(lSub, rSub);
          } else {
            encoded = mp3enc.encodeBuffer(lSub);
          }

          if (encoded && encoded.length > 0) {
            mp3Parts.push(new Uint8Array(encoded.buffer, encoded.byteOffset, encoded.byteLength));
          }
          offset += count;
          if (onProgress) {
            onProgress(Math.min(99, Math.round((offset / len) * 100)));
          }
          setTimeout(step, 0);
        } catch (err) {
          cleanupAndReject(err);
        }
      }

      setTimeout(step, 0);
    });
  }

  function encodeCompressedBlob(audioBuffer, codecInfo) {
    var Ctor = getAudioContextCtor();
    if (!Ctor || !codecInfo) return Promise.reject(new Error('compressed-unsupported'));

    return new Promise(function (resolve, reject) {
      var encCtx = new Ctor({ sampleRate: audioBuffer.sampleRate });
      var dest = encCtx.createMediaStreamDestination();
      var src = encCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(dest);

      var recorder;
      try {
        recorder = new MediaRecorder(dest.stream, { mimeType: codecInfo.mime, audioBitsPerSecond: 192000 });
      } catch (e) {
        try { encCtx.close(); } catch (e2) {}
        reject(e);
        return;
      }

      var chunks = [];
      var dur = audioBuffer.duration || 1;
      var t0 = Date.now();
      var timer = setInterval(function () {
        if (state.exportCancelled) {
          clearInterval(timer);
          if (recorder.state !== 'inactive') {
            try { recorder.stop(); } catch (eCancel) {}
          }
          return;
        }
        if (!atExportStatusText) return;
        var pct = Math.min(99, Math.round((((Date.now() - t0) / 1000) / dur) * 100));
        atExportStatusText.textContent = t('at_encoding_pct').replace('{p}', String(pct));
      }, 150);

      recorder.ondataavailable = function (ev) {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = function (err) {
        clearInterval(timer);
        try { encCtx.close(); } catch (e3) {}
        reject(err);
      };
      recorder.onstop = function () {
        clearInterval(timer);
        try { encCtx.close(); } catch (e4) {}
        if (state.exportCancelled) {
          chunks = null;
          reject(new Error('export-cancelled'));
          return;
        }
        resolve(new Blob(chunks, { type: codecInfo.mime }));
      };
      src.onended = function () {
        setTimeout(function () {
          if (recorder.state !== 'inactive') {
            try { recorder.stop(); } catch (e5) {}
          }
        }, 60);
      };

      encCtx.resume().then(function () {
        recorder.start(250);
        src.start(0);
      }).catch(function (err) {
        clearInterval(timer);
        try { encCtx.close(); } catch (e6) {}
        reject(err);
      });
    });
  }

  function triggerSafeDownload(blob, filename) {
    var safeName = String(filename || 'master_mix.mp3').replace(/[/\\:*?"<>|\x00-\x1F]/g, '-');
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function exportMasterMix() {
    if (state.isExporting || state.isDecoding || state.mic.isRecording) return;
    var totalDur = getMixExportDuration();
    if (totalDur < 0.04) {
      toast(t('at_err_empty_clip'), 'error');
      return;
    }

    var compCodec = getSupportedCompressedMime();
    if (state.exportFormat === 'compressed' && !compCodec) {
      toast(t('at_err_compressed_unsupported'), 'error');
      return;
    }

    var OfflineCtor = getOfflineAudioContextCtor();
    if (!OfflineCtor) {
      toast(t('at_err_export'), 'error');
      return;
    }

    var rawFilename = atExportFilenameInput && atExportFilenameInput.value ? atExportFilenameInput.value : state.projectName;
    var baseFilename = sanitizeFilename(rawFilename);
    state.projectName = baseFilename;
    if (atProjectTitle) {
      atProjectTitle.textContent = baseFilename;
      atProjectTitle.title = baseFilename;
    }
    if (atExportFilenameInput) atExportFilenameInput.value = baseFilename;

    stopPlayback(false);
    state.exportCancelled = false;
    state.isExporting = true;
    if (btnAtExport) btnAtExport.disabled = true;
    if (btnAtCancelExport) btnAtCancelExport.disabled = false;
    if (atExportProgressWrap) atExportProgressWrap.classList.remove('hide');
    if (atExportStatusText) atExportStatusText.textContent = t('at_exporting');

    var baseSr = state.projectRate || 44100;
    var sr = state.exportFormat === 'mp3' ? clamp(baseSr, 8000, 48000) : baseSr;
    var frames = Math.max(1, Math.round(totalDur * sr));
    var offCtx = new OfflineCtor(2, frames, sr);
    var bus = buildMasterBus(offCtx, offCtx.destination);
    scheduleArrangement(offCtx, bus.input, 0, totalDur, 0, true, null);

    offCtx.startRendering()
      .then(function (rendered) {
        if (state.exportCancelled) {
          rendered = null;
          throw new Error('export-cancelled');
        }
        if (state.exportFormat === 'wav') {
          var wavBlob = encodeWavBlob(rendered, state.exportChannels);
          rendered = null;
          triggerSafeDownload(wavBlob, baseFilename + '.wav');
          toast(t('at_export_ok'), 'success');
          return null;
        }
        if (state.exportFormat === 'mp3') {
          if (atExportStatusText) atExportStatusText.textContent = t('at_encoding_mp3_pct').replace('{p}', '0');
          return encodeMp3BlobAsync(rendered, state.mp3BitrateKbps, state.exportChannels, function (pct) {
            if (atExportStatusText) atExportStatusText.textContent = t('at_encoding_mp3_pct').replace('{p}', String(pct));
          }).then(function (mp3Blob) {
            rendered = null;
            triggerSafeDownload(mp3Blob, baseFilename + '.mp3');
            toast(t('at_export_ok'), 'success');
          });
        }
        if (atExportStatusText) atExportStatusText.textContent = t('at_encoding_pct').replace('{p}', '0');
        return encodeCompressedBlob(rendered, compCodec).then(function (cBlob) {
          rendered = null;
          triggerSafeDownload(cBlob, baseFilename + '.' + compCodec.ext);
          toast(t('at_export_ok'), 'success');
        });
      })
      .catch(function (err) {
        if (err && err.message === 'export-cancelled') {
          toast(t('at_export_cancelled'), 'info');
        } else {
          toast(t('at_err_export'), 'error');
        }
      })
      .finally(function () {
        state.isExporting = false;
        state.exportCancelled = false;
        if (btnAtExport) btnAtExport.disabled = false;
        if (btnAtCancelExport) btnAtCancelExport.disabled = true;
        if (atExportProgressWrap) atExportProgressWrap.classList.add('hide');
      });
  }

  /* ----- Event Listeners: Rail, Drawer, Start Modal & Files ----- */
  railBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setActiveRailTab(btn.getAttribute('data-ae-tab'));
    });
  });
  if (btnAeCloseDrawer) {
    btnAeCloseDrawer.addEventListener('click', function () {
      setActiveRailTab('select');
    });
  }

  if (btnAtClear) btnAtClear.addEventListener('click', openStartModal);
  if (btnAtStartClose) btnAtStartClose.addEventListener('click', closeStartModal);
  if (btnAtStartBlank) btnAtStartBlank.addEventListener('click', enterBlankStudio);
  if (btnAtDemo) btnAtDemo.addEventListener('click', loadDemoSession);
  if (btnAtStartMic) {
    btnAtStartMic.addEventListener('click', function () {
      startMicRecording();
    });
  }

  if (btnAtBrowse && atFileInput) {
    btnAtBrowse.addEventListener('click', function () { atFileInput.click(); });
  }
  if (atFileInput) {
    atFileInput.addEventListener('change', function () {
      var files = atFileInput.files;
      if (!files || !files.length) return;
      for (var i = 0; i < files.length; i++) {
        decodeUploadedFile(files[i], i === 0 ? 'initial' : 'append');
      }
    });
  }

  if (btnAtAddMedia && atAddFileInput) {
    btnAtAddMedia.addEventListener('click', function () { atAddFileInput.click(); });
    atAddFileInput.addEventListener('change', function () {
      var files = atAddFileInput.files;
      if (!files || !files.length) return;
      for (var i = 0; i < files.length; i++) decodeUploadedFile(files[i], 'append');
    });
  }

  if (btnAtAddBed && atBedFileInput) {
    btnAtAddBed.addEventListener('click', function () { atBedFileInput.click(); });
    atBedFileInput.addEventListener('change', function () {
      if (atBedFileInput.files && atBedFileInput.files[0]) decodeUploadedFile(atBedFileInput.files[0], 'bed');
    });
  }

  if (btnAtOpenProj && atProjInput) btnAtOpenProj.addEventListener('click', function () { atProjInput.click(); });
  if (btnAtDrawerOpenProj && atProjInput) btnAtDrawerOpenProj.addEventListener('click', function () { atProjInput.click(); });
  if (btnAtSaveProj) btnAtSaveProj.addEventListener('click', saveProjectFile);
  if (btnAtDrawerSaveProj) btnAtDrawerSaveProj.addEventListener('click', saveProjectFile);

  if (atProjInput) {
    atProjInput.addEventListener('change', function () {
      if (atProjInput.files && atProjInput.files[0]) loadProjectFile(atProjInput.files[0]);
    });
  }

  if (btnAtStartOpenProj && atStartBrowseInput) {
    btnAtStartOpenProj.addEventListener('click', function (e) {
      e.stopPropagation();
      atStartBrowseInput.click();
    });
  }
  if (atStartBrowseInput) {
    atStartBrowseInput.addEventListener('change', function () {
      var files = atStartBrowseInput.files;
      if (!files || !files.length) return;
      if (VALID_PROJ_RE.test(files[0].name || '')) {
        loadProjectFile(files[0]);
      } else {
        decodeUploadedFile(files[0], 'initial');
      }
    });
  }
  if (atDropzone && atStartBrowseInput) {
    atDropzone.addEventListener('click', function () { atStartBrowseInput.click(); });
    atDropzone.addEventListener('keydown', function (e) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        atStartBrowseInput.click();
      }
    });
    atDropzone.addEventListener('dragover', function (e) {
      e.preventDefault();
      atDropzone.classList.add('is-dragover');
    });
    atDropzone.addEventListener('dragleave', function () {
      atDropzone.classList.remove('is-dragover');
    });
    atDropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      atDropzone.classList.remove('is-dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      if (VALID_PROJ_RE.test(file.name || '')) {
        loadProjectFile(file);
      } else {
        decodeUploadedFile(file, 'initial');
      }
    });
  }

  /* ----- Event Listeners: Top Bar, Tools, Mic, Strip Silence, Zoom ----- */
  if (btnAtMicRecord) {
    btnAtMicRecord.addEventListener('click', function () {
      if (state.mic.isRecording) stopMicRecording(); else startMicRecording();
    });
  }
  if (btnAtMicDrawer) {
    btnAtMicDrawer.addEventListener('click', function () {
      if (state.mic.isRecording) stopMicRecording(); else startMicRecording();
    });
  }
  micTargetBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      if (state.mic.isRecording) return;
      state.mic.targetTrack = parseInt(b.getAttribute('data-at-mic-target'), 10) === 2 ? 2 : 1;
      updateVoiceAndTrack2UI();
    });
  });

  if (btnAtToolSelect) btnAtToolSelect.addEventListener('click', function () { setToolMode('select'); });
  if (btnAtToolScissors) {
    btnAtToolScissors.addEventListener('click', function () {
      setToolMode(state.toolMode === 'scissors' ? 'select' : 'scissors');
    });
  }
  if (btnAtSnap) {
    btnAtSnap.addEventListener('click', function () {
      state.snapEnabled = !state.snapEnabled;
      syncAllUI();
    });
  }

  if (btnAtSplit) btnAtSplit.addEventListener('click', splitAtPlayhead);
  if (btnAtDeleteClip) btnAtDeleteClip.addEventListener('click', deleteSelectedClip);
  if (btnAtStripSilence) btnAtStripSilence.addEventListener('click', stripSilenceOnTrack1);
  if (btnAtStripSilenceDrawer) btnAtStripSilenceDrawer.addEventListener('click', stripSilenceOnTrack1);
  if (btnAtUndo) btnAtUndo.addEventListener('click', performUndo);
  if (btnAtRedo) btnAtRedo.addEventListener('click', performRedo);

  silenceBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var s = parseFloat(b.getAttribute('data-at-silence')) || 1;
      insertSilence(s);
    });
  });

  if (btnAtZoomIn) {
    btnAtZoomIn.addEventListener('click', function () {
      var prevWin = getViewWindow();
      var anchorFrac = clamp((state.playhead - prevWin.start) / prevWin.span, 0, 1);
      state.zoom = clamp(Math.round((state.zoom * 1.5) * 10) / 10, 1, 12);
      var totalDur = getProjectDuration();
      var newSpan = totalDur / state.zoom;
      var maxStart = Math.max(0, totalDur - newSpan);
      state.pan = maxStart > 0 ? clamp(state.playhead - anchorFrac * newSpan, 0, maxStart) / maxStart : 0;
      updateZoomUI();
      drawTimeline();
    });
  }
  if (btnAtZoomOut) {
    btnAtZoomOut.addEventListener('click', function () {
      state.zoom = clamp(Math.round((state.zoom / 1.5) * 10) / 10, 1, 12);
      if (state.zoom <= 1.05) { state.zoom = 1; state.pan = 0; }
      updateZoomUI();
      drawTimeline();
    });
  }
  if (btnAtZoomReset) {
    btnAtZoomReset.addEventListener('click', function () {
      state.zoom = 1;
      state.pan = 0;
      updateZoomUI();
      drawTimeline();
    });
  }
  if (atPanSlider) {
    atPanSlider.addEventListener('input', function () {
      state.pan = clamp(parseFloat(atPanSlider.value) || 0, 0, 1);
      drawTimeline();
    });
  }

  /* ----- Interactive Timeline Pointer Dragging (Trim, Corner Fades, Free-Gap Move + Snap, Scissors) ----- */
  function findSnapTargetTime(rawStart, dur, movingClipId, win, stageWidth) {
    if (!state.snapEnabled) {
      state.snapGuideTime = null;
      return rawStart;
    }
    var threshSec = (10 / Math.max(200, stageWidth)) * win.span;
    var candidates = [0, state.playhead];
    for (var i = 0; i < state.track1.clips.length; i++) {
      var c = state.track1.clips[i];
      if (c.id === movingClipId) continue;
      candidates.push(c.timelineStart, c.timelineStart + clipDur(c));
    }
    for (var b = 0; b < state.track2.clips.length; b++) {
      var bc = state.track2.clips[b];
      if (bc.id === movingClipId) continue;
      candidates.push(bc.timelineStart, bc.timelineStart + clipDur(bc));
    }

    var bestDelta = threshSec + 1;
    var snapAt = null;
    var rawEnd = rawStart + dur;
    for (var j = 0; j < candidates.length; j++) {
      var dStart = candidates[j] - rawStart;
      if (Math.abs(dStart) < Math.abs(bestDelta)) {
        bestDelta = dStart;
        snapAt = candidates[j];
      }
      var dEnd = candidates[j] - rawEnd;
      if (Math.abs(dEnd) < Math.abs(bestDelta)) {
        bestDelta = dEnd;
        snapAt = candidates[j];
      }
    }

    if (snapAt !== null && Math.abs(bestDelta) <= threshSec) {
      state.snapGuideTime = snapAt;
      return Math.max(0, rawStart + bestDelta);
    }
    state.snapGuideTime = null;
    return rawStart;
  }

  function attachTrimHandle(handleEl, which) {
    if (!handleEl) return;
    handleEl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var clip = getSelectedClip();
      if (!clip) return;
      var selTrack = state.selectedTrack;
      stopPlayback(false);
      pushUndo();
      handleEl.setPointerCapture(e.pointerId);

      var speed = (clip.isSilence || selTrack === 2) ? 1 : (clip.speed || 1);
      var maxSrcDur = clip.isSilence ? 60 : (state.sources[clip.srcId] ? state.sources[clip.srcId].duration : clip.trimOut);

      function onMove(ev) {
        var newT = canvasXToTime(ev.clientX);
        if (which === 'start') {
          var cEnd = clip.timelineStart + clipDur(clip);
          var clampedStart = clamp(newT, 0, cEnd - MIN_CLIP_DUR);
          var deltaTL = clampedStart - clip.timelineStart;
          var newTrimIn = clip.trimIn + deltaTL * speed;
          if (newTrimIn < 0) {
            deltaTL = -clip.trimIn / speed;
            newTrimIn = 0;
          }
          if (clip.trimOut - newTrimIn >= MIN_CLIP_DUR * speed) {
            clip.timelineStart += deltaTL;
            clip.trimIn = newTrimIn;
          }
          state.playhead = clip.timelineStart;
        } else {
          var newDur = clamp(newT - clip.timelineStart, MIN_CLIP_DUR, (maxSrcDur - clip.trimIn) / speed);
          clip.trimOut = clip.trimIn + newDur * speed;
          state.playhead = clip.timelineStart + clipDur(clip);
        }
        syncAllUI();
      }
      function onUp(ev) {
        try { handleEl.releasePointerCapture(ev.pointerId); } catch (err) {}
        handleEl.removeEventListener('pointermove', onMove);
        handleEl.removeEventListener('pointerup', onUp);
        handleEl.removeEventListener('pointercancel', onUp);
        if (selTrack === 2) sortTrack2Clips();
        else sortTrack1Clips();
        syncAllUI();
      }
      handleEl.addEventListener('pointermove', onMove);
      handleEl.addEventListener('pointerup', onUp);
      handleEl.addEventListener('pointercancel', onUp);
    });
  }

  attachTrimHandle(atHandleStart, 'start');
  attachTrimHandle(atHandleEnd, 'end');

  if (atWaveStage) {
    var isStageDragging = false;

    function isOverSelectedFadeHandle(xPx, y, rulerH, t1H, stageWidth) {
      var selClip = (state.selectedTrack === 1) ? getSelectedClip() : null;
      if (!selClip || selClip.isSilence) return false;
      var corners = getClipFadeCornerPositions(selClip, rulerH, t1H, getViewWindow(), stageWidth);
      if (Math.abs(y - corners.y) <= 13) {
        if (Math.abs(xPx - corners.inX) <= 12 || Math.abs(xPx - corners.outX) <= 12) {
          return true;
        }
      }
      return false;
    }

    atWaveStage.addEventListener('pointermove', function (e) {
      var rect = atWaveStage.getBoundingClientRect();
      var xPx = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      var h = rect.height;
      var rulerH = 26;
      var t1H = Math.round((h - rulerH - 8) * 0.55);
      var t2Y = rulerH + t1H + 8;
      var t2H = h - t2Y;
      var tAtX = canvasXToTime(e.clientX);
      var needHoverDraw = false;

      if (isStageDragging) {
        if (state.rulerHoverTime !== null) {
          state.rulerHoverTime = null;
        }
      } else if (y >= 0 && y < rulerH) {
        if (state.rulerHoverTime === null || Math.abs(state.rulerHoverTime - tAtX) > 0.004) {
          state.rulerHoverTime = tAtX;
          needHoverDraw = true;
        }
      } else if (state.rulerHoverTime !== null) {
        state.rulerHoverTime = null;
        needHoverDraw = true;
      }

      if (state.toolMode !== 'scissors') {
        if (state.hoverCut) {
          state.hoverCut = null;
          needHoverDraw = true;
        }
        if (needHoverDraw) {
          drawTimeline();
        }
        if (!isStageDragging) {
          var isClipHover = false;
          if (y >= rulerH && y < rulerH + t1H && !isOverSelectedFadeHandle(xPx, y, rulerH, t1H, rect.width)) {
            for (var hi = 0; hi < state.track1.clips.length; hi++) {
              var hc = state.track1.clips[hi];
              if (tAtX >= hc.timelineStart && tAtX <= hc.timelineStart + clipDur(hc)) {
                isClipHover = true;
                break;
              }
            }
          } else if (y >= t2Y && state.track2.clips.length) {
            if (hitTestTrack2At(tAtX, y, t2Y, t2H)) {
              isClipHover = true;
            }
          }
          atWaveStage.style.cursor = isClipHover ? 'grab' : 'crosshair';
        }
        return;
      }

      atWaveStage.style.cursor = (y >= 0 && y < rulerH) ? 'crosshair' : '';
      var found = null;

      if (y >= rulerH && y < rulerH + t1H) {
        for (var i = 0; i < state.track1.clips.length; i++) {
          var c = state.track1.clips[i];
          if (tAtX > c.timelineStart + 0.04 && tAtX < c.timelineStart + clipDur(c) - 0.04) {
            found = { track: 1, clipId: c.id, time: tAtX };
            break;
          }
        }
      } else if (y >= t2Y && state.track2.clips.length) {
        var cutBed = hitTestTrack2At(tAtX, y, t2Y, t2H);
        if (cutBed && tAtX > cutBed.timelineStart + 0.04 && tAtX < cutBed.timelineStart + clipDur(cutBed) - 0.04) {
          found = { track: 2, clipId: cutBed.id, time: tAtX };
        }
      }
      state.hoverCut = found;
      drawTimeline();
    });

    atWaveStage.addEventListener('pointerleave', function () {
      if (!isStageDragging) {
        atWaveStage.style.cursor = '';
      }
      var needRedraw = false;
      if (state.hoverCut) {
        state.hoverCut = null;
        needRedraw = true;
      }
      if (state.rulerHoverTime !== null) {
        state.rulerHoverTime = null;
        needRedraw = true;
      }
      if (needRedraw) {
        drawTimeline();
      }
    });

    atWaveStage.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('.at-handle')) return;
      var rect = atWaveStage.getBoundingClientRect();
      var xPx = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      var h = rect.height;
      var rulerH = 26;
      var t1H = Math.round((h - rulerH - 8) * 0.55);
      var t2Y = rulerH + t1H + 8;
      var t2H = h - t2Y;
      var tAtX = canvasXToTime(e.clientX);

      // Scissors Cut Mode Click
      if (state.toolMode === 'scissors') {
        if (y >= rulerH && y < rulerH + t1H) {
          for (var sc = 0; sc < state.track1.clips.length; sc++) {
            var scClip = state.track1.clips[sc];
            if (tAtX >= scClip.timelineStart && tAtX <= scClip.timelineStart + clipDur(scClip)) {
              splitClipAtTime(1, scClip, tAtX);
              return;
            }
          }
        } else if (y >= t2Y && state.track2.clips.length) {
          var scBed = hitTestTrack2At(tAtX, y, t2Y, t2H);
          if (scBed) {
            splitClipAtTime(2, scBed, tAtX);
            return;
          }
        }
      }

      // Ruler click: seek playhead
      if (y < rulerH) {
        state.playhead = tAtX;
        if (atPlayheadReadout) atPlayheadReadout.textContent = formatTime(state.playhead);
        drawTimeline();
        if (state.playback.isPlaying && state.playback.mode === 'mix') startPlayback('mix');
        return;
      }

      // Track 2 Multi-Layer Click & Free Horizontal Drag with Magnet Snap
      if (y >= t2Y && state.track2.clips.length) {
        var hitBed = hitTestTrack2At(tAtX, y, t2Y, t2H);
        if (hitBed) {
          state.selectedTrack = 2;
          state.selectedClipId = hitBed.id;
          state.playhead = tAtX;
          syncAllUI();

          var startDragX = tAtX;
          var origBedStart = hitBed.timelineStart;
          var bedMoved = false;
          isStageDragging = true;
          atWaveStage.style.cursor = 'grabbing';
          atWaveStage.setPointerCapture(e.pointerId);

          function onBedMove(ev) {
            var curT = canvasXToTime(ev.clientX);
            if (!bedMoved && Math.abs(curT - startDragX) > 0.06) {
              bedMoved = true;
              stopPlayback(false);
              pushUndo();
            }
            if (!bedMoved) return;
            var curWin = getViewWindow();
            var rawStart = Math.max(0, origBedStart + (curT - startDragX));
            hitBed.timelineStart = findSnapTargetTime(rawStart, clipDur(hitBed), hitBed.id, curWin, rect.width);
            sortTrack2Clips();
            syncAllUI();
          }
          function onBedUp(ev) {
            isStageDragging = false;
            state.snapGuideTime = null;
            atWaveStage.style.cursor = '';
            try { atWaveStage.releasePointerCapture(ev.pointerId); } catch (err) {}
            atWaveStage.removeEventListener('pointermove', onBedMove);
            atWaveStage.removeEventListener('pointerup', onBedUp);
            atWaveStage.removeEventListener('pointercancel', onBedUp);
            drawTimeline();
          }
          atWaveStage.addEventListener('pointermove', onBedMove);
          atWaveStage.addEventListener('pointerup', onBedUp);
          atWaveStage.addEventListener('pointercancel', onBedUp);
          return;
        }
      }

      // Track 1 Corner Fade Handle & Free Horizontal Drag Move
      if (y >= rulerH && y < rulerH + t1H) {
        var win = getViewWindow();
        var selClip = (state.selectedTrack === 1) ? getSelectedClip() : null;
        if (selClip && !selClip.isSilence) {
          var corners = getClipFadeCornerPositions(selClip, rulerH, t1H, win, rect.width);
          var hitFadeMode = null;
          if (Math.abs(y - corners.y) <= 13) {
            if (Math.abs(xPx - corners.inX) <= 12) hitFadeMode = 'fadeIn';
            else if (Math.abs(xPx - corners.outX) <= 12) hitFadeMode = 'fadeOut';
          }
          if (hitFadeMode) {
            e.preventDefault();
            stopPlayback(false);
            pushUndo();
            isStageDragging = true;
            atWaveStage.setPointerCapture(e.pointerId);
            var fDur = clipDur(selClip);

            function onFadeMove(ev) {
              var curT = canvasXToTime(ev.clientX);
              if (hitFadeMode === 'fadeIn') {
                selClip.fadeIn = Math.round(clamp(curT - selClip.timelineStart, 0, Math.min(10, fDur * 0.85)) * 10) / 10;
              } else {
                var cEndF = selClip.timelineStart + fDur;
                selClip.fadeOut = Math.round(clamp(cEndF - curT, 0, Math.min(10, fDur * 0.85)) * 10) / 10;
              }
              syncAllUI();
            }
            function onFadeUp(ev) {
              isStageDragging = false;
              atWaveStage.style.cursor = '';
              try { atWaveStage.releasePointerCapture(ev.pointerId); } catch (err) {}
              atWaveStage.removeEventListener('pointermove', onFadeMove);
              atWaveStage.removeEventListener('pointerup', onFadeUp);
              atWaveStage.removeEventListener('pointercancel', onFadeUp);
            }
            atWaveStage.addEventListener('pointermove', onFadeMove);
            atWaveStage.addEventListener('pointerup', onFadeUp);
            atWaveStage.addEventListener('pointercancel', onFadeUp);
            return;
          }
        }

        // Clip Body Hit & Free Dragging with Magnet Snap
        var hitClip = null;
        for (var i = 0; i < state.track1.clips.length; i++) {
          var c = state.track1.clips[i];
          if (tAtX >= c.timelineStart && tAtX <= c.timelineStart + clipDur(c)) {
            hitClip = c;
            break;
          }
        }
        if (hitClip) {
          state.selectedTrack = 1;
          state.selectedClipId = hitClip.id;
          state.playhead = tAtX;
          syncAllUI();

          var dragStartT = tAtX;
          var origClipStart = hitClip.timelineStart;
          var hasMoved = false;
          isStageDragging = true;
          atWaveStage.style.cursor = 'grabbing';
          atWaveStage.setPointerCapture(e.pointerId);

          function onClipMove(ev) {
            var curT = canvasXToTime(ev.clientX);
            if (!hasMoved && Math.abs(curT - dragStartT) > 0.06) {
              hasMoved = true;
              stopPlayback(false);
              pushUndo();
            }
            if (!hasMoved) return;

            var curWin = getViewWindow();
            var rawStart = Math.max(0, origClipStart + (curT - dragStartT));
            hitClip.timelineStart = findSnapTargetTime(rawStart, clipDur(hitClip), hitClip.id, curWin, rect.width);
            sortTrack1Clips();
            syncAllUI();
          }
          function onClipUp(ev) {
            isStageDragging = false;
            state.snapGuideTime = null;
            atWaveStage.style.cursor = '';
            try { atWaveStage.releasePointerCapture(ev.pointerId); } catch (err) {}
            atWaveStage.removeEventListener('pointermove', onClipMove);
            atWaveStage.removeEventListener('pointerup', onClipUp);
            atWaveStage.removeEventListener('pointercancel', onClipUp);
            drawTimeline();
          }
          atWaveStage.addEventListener('pointermove', onClipMove);
          atWaveStage.addEventListener('pointerup', onClipUp);
          atWaveStage.addEventListener('pointercancel', onClipUp);
          return;
        }
      }

      // Empty background click -> seek playhead
      state.playhead = tAtX;
      if (atPlayheadReadout) atPlayheadReadout.textContent = formatTime(state.playhead);
      drawTimeline();
      if (state.playback.isPlaying && state.playback.mode === 'mix') startPlayback('mix');
    });
  }

  /* ----- Transport & Per-Clip Inspector Bindings ----- */
  if (btnAtPlayAll) btnAtPlayAll.addEventListener('click', function () { startPlayback('mix'); });
  if (btnAtPlayClip) btnAtPlayClip.addEventListener('click', function () { startPlayback('clip'); });
  if (btnAtStop) btnAtStop.addEventListener('click', function () { stopPlayback(false); });
  if (btnAtLoop) {
    btnAtLoop.addEventListener('click', function () {
      state.loopSelection = !state.loopSelection;
      updateTransportUI();
    });
  }

  if (btnAtMoveLeft) btnAtMoveLeft.addEventListener('click', function () { moveSelectedClip(-1); });
  if (btnAtMoveRight) btnAtMoveRight.addEventListener('click', function () { moveSelectedClip(1); });
  if (btnAtDupClip) btnAtDupClip.addEventListener('click', duplicateSelectedClip);
  if (btnAtResetClip) {
    btnAtResetClip.addEventListener('click', function () {
      var c = (state.selectedTrack === 1) ? getSelectedClip() : null;
      if (!c || c.isSilence) return;
      stopPlayback(false);
      pushUndo();
      c.gainPct = 100;
      c.fadeIn = 0;
      c.fadeOut = 0;
      c.speed = 1.0;
      c.pitchSemis = 0;
      c.crossfade = 0;
      syncAllUI();
    });
  }

  function bindClipRange(sliderEl, prop, isFloat, isCrossfade) {
    if (!sliderEl) return;
    var pushed = false;
    sliderEl.addEventListener('pointerdown', function () { pushed = false; });
    sliderEl.addEventListener('input', function () {
      var c = (state.selectedTrack === 1) ? getSelectedClip() : null;
      if (!c || c.isSilence) return;
      if (!pushed) { pushUndo(); pushed = true; }
      c[prop] = isFloat ? parseFloat(sliderEl.value) : parseInt(sliderEl.value, 10);
      if (isCrossfade) applyCrossfadePull(c);
      syncAllUI();
    });
  }

  bindClipRange(atClipGainSlider, 'gainPct', false, false);
  bindClipRange(atClipFadeInSlider, 'fadeIn', true, false);
  bindClipRange(atClipFadeOutSlider, 'fadeOut', true, false);
  bindClipRange(atClipSpeedSlider, 'speed', true, false);
  bindClipRange(atClipPitchSlider, 'pitchSemis', false, false);
  bindClipRange(atClipXfadeSlider, 'crossfade', true, true);

  /* ----- Strip Silence & Voice Pro Bindings ----- */
  if (atStripThreshSlider) {
    atStripThreshSlider.addEventListener('input', function () {
      state.stripSilence.thresholdDb = parseInt(atStripThreshSlider.value, 10) || -38;
      updateClipInspectorUI();
    });
  }
  if (atStripMinSlider) {
    atStripMinSlider.addEventListener('input', function () {
      state.stripSilence.minSilenceSec = parseFloat(atStripMinSlider.value) || 0.45;
      updateClipInspectorUI();
    });
  }
  if (btnAtStripCompact) {
    btnAtStripCompact.addEventListener('click', function () {
      state.stripSilence.compactGaps = !state.stripSilence.compactGaps;
      updateClipInspectorUI();
    });
  }

  if (btnAtVoiceClarity) {
    btnAtVoiceClarity.addEventListener('click', function () {
      pushUndo();
      state.voicePro.enabled = !state.voicePro.enabled;
      syncAllUI();
    });
  }
  if (atGateThreshSlider) {
    var gatePushed = false;
    atGateThreshSlider.addEventListener('pointerdown', function () { gatePushed = false; });
    atGateThreshSlider.addEventListener('input', function () {
      if (!gatePushed) { pushUndo(); gatePushed = true; }
      state.voicePro.gateThresholdDb = parseInt(atGateThreshSlider.value, 10) || -40;
      updateVoiceAndTrack2UI();
    });
  }
  if (atPresenceSlider) {
    var presPushed = false;
    atPresenceSlider.addEventListener('pointerdown', function () { presPushed = false; });
    atPresenceSlider.addEventListener('input', function () {
      if (!presPushed) { pushUndo(); presPushed = true; }
      state.voicePro.presenceDb = parseFloat(atPresenceSlider.value) || 0;
      updateVoiceAndTrack2UI();
    });
  }

  /* ----- Track 2 Bed & Auto-Ducking Controls ----- */
  if (btnAtMuteBed) {
    btnAtMuteBed.addEventListener('click', function () {
      var bed = getSelectedTrack2Clip();
      if (!bed) return;
      stopPlayback(false);
      pushUndo();
      bed.muted = !bed.muted;
      syncAllUI();
    });
  }
  if (btnAtClearBed) {
    btnAtClearBed.addEventListener('click', function () {
      if (!state.track2.clips.length) return;
      var target = getSelectedTrack2Clip();
      var idx = target ? state.track2.clips.indexOf(target) : 0;
      if (idx === -1) idx = 0;
      stopPlayback(false);
      pushUndo();
      state.track2.clips.splice(idx, 1);
      if (state.track2.clips.length) {
        if (state.selectedTrack === 2) {
          state.selectedClipId = state.track2.clips[Math.min(idx, state.track2.clips.length - 1)].id;
        }
      } else if (state.selectedTrack === 2) {
        state.selectedTrack = 1;
        state.selectedClipId = state.track1.clips[0] ? state.track1.clips[0].id : null;
      }
      syncAllUI();
    });
  }
  if (btnAtAutoDuck) {
    btnAtAutoDuck.addEventListener('click', function () {
      pushUndo();
      state.track2.autoDuck = !state.track2.autoDuck;
      syncAllUI();
    });
  }

  function bindBedRange(sliderEl, prop, clipProp, isFloat) {
    if (!sliderEl) return;
    var pushed = false;
    sliderEl.addEventListener('pointerdown', function () { pushed = false; });
    sliderEl.addEventListener('input', function () {
      if (!pushed) { pushUndo(); pushed = true; }
      var val = isFloat ? parseFloat(sliderEl.value) : parseInt(sliderEl.value, 10);
      state.track2[prop] = val;
      if (clipProp) {
        var bed = getSelectedTrack2Clip();
        if (bed) bed[clipProp] = val;
      }
      syncAllUI();
    });
  }

  bindBedRange(atBedVolSlider, 'volumePct', 'gainPct', false);
  bindBedRange(atBedFadeInSlider, 'fadeIn', 'fadeIn', true);
  bindBedRange(atBedFadeOutSlider, 'fadeOut', 'fadeOut', true);
  bindBedRange(atDuckDepthSlider, 'duckDepthPct', null, false);

  /* ----- Master EQ, Reverb & Auto-Balance Controls ----- */
  function applyLiveMasterParams() {
    var lm = state.playback.liveMaster;
    if (!state.playback.isPlaying || !lm || !state.audioCtx) return;
    var now = state.audioCtx.currentTime;
    lm.eqBass.gain.setTargetAtTime(state.master.bassDb, now, 0.02);
    lm.eqMid.gain.setTargetAtTime(state.master.midDb, now, 0.02);
    lm.eqTreble.gain.setTargetAtTime(state.master.trebleDb, now, 0.02);
    var wetR = clamp(state.master.reverbPct / 100, 0, 1);
    lm.dryGain.gain.setTargetAtTime(1 - wetR * 0.25, now, 0.02);
    lm.wetGain.gain.setTargetAtTime(wetR * 0.55, now, 0.02);
    if (state.master.autoBalance) {
      lm.autoComp.threshold.setTargetAtTime(-20, now, 0.02);
      lm.autoComp.ratio.setTargetAtTime(4.5, now, 0.02);
      lm.autoMakeup.gain.setTargetAtTime(1.55, now, 0.02);
    } else {
      lm.autoComp.threshold.setTargetAtTime(0, now, 0.02);
      lm.autoComp.ratio.setTargetAtTime(1, now, 0.02);
      lm.autoMakeup.gain.setTargetAtTime(1.0, now, 0.02);
    }
  }

  eqPresetBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-at-eq');
      var preset = EQ_PRESETS[id];
      if (!preset) return;
      pushUndo();
      state.master.eqPreset = id;
      state.master.bassDb = preset.bass;
      state.master.midDb = preset.mid;
      state.master.trebleDb = preset.treble;
      applyLiveMasterParams();
      updateMasterFxUI();
    });
  });

  function bindMasterEqSlider(sliderEl, prop) {
    if (!sliderEl) return;
    var pushed = false;
    sliderEl.addEventListener('pointerdown', function () { pushed = false; });
    sliderEl.addEventListener('input', function () {
      if (!pushed) { pushUndo(); pushed = true; }
      state.master[prop] = parseFloat(sliderEl.value);
      state.master.eqPreset = 'custom';
      applyLiveMasterParams();
      updateMasterFxUI();
    });
  }

  bindMasterEqSlider(atEqBassSlider, 'bassDb');
  bindMasterEqSlider(atEqMidSlider, 'midDb');
  bindMasterEqSlider(atEqTrebleSlider, 'trebleDb');

  if (atReverbSlider) {
    var revPushed = false;
    atReverbSlider.addEventListener('pointerdown', function () { revPushed = false; });
    atReverbSlider.addEventListener('input', function () {
      if (!revPushed) { pushUndo(); revPushed = true; }
      state.master.reverbPct = parseInt(atReverbSlider.value, 10) || 0;
      applyLiveMasterParams();
      updateMasterFxUI();
    });
  }

  if (btnAtAutoBalance) {
    btnAtAutoBalance.addEventListener('click', function () {
      pushUndo();
      state.master.autoBalance = !state.master.autoBalance;
      applyLiveMasterParams();
      updateMasterFxUI();
    });
  }

  if (btnAtResetMasterFx) {
    btnAtResetMasterFx.addEventListener('click', function () {
      pushUndo();
      state.master.eqPreset = 'flat';
      state.master.bassDb = 0;
      state.master.midDb = 0;
      state.master.trebleDb = 0;
      state.master.reverbPct = 0;
      state.master.autoBalance = false;
      applyLiveMasterParams();
      updateMasterFxUI();
    });
  }

  /* ----- Export Format, Bitrate, Channels, Filename & Cancel Controls ----- */
  var detectedCodec = getSupportedCompressedMime();
  if (atCompressedTag) {
    atCompressedTag.textContent = detectedCodec ? detectedCodec.label : 'N/A';
  }
  formatBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var fmt = b.getAttribute('data-at-format');
      if (fmt !== 'mp3' && fmt !== 'wav' && fmt !== 'compressed') return;
      state.exportFormat = fmt;
      updateExportUI();
    });
  });

  mp3BitrateBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var kbps = parseInt(b.getAttribute('data-at-bitrate'), 10);
      if (kbps !== 128 && kbps !== 192 && kbps !== 320) return;
      state.mp3BitrateKbps = kbps;
      updateExportUI();
    });
  });

  exportChBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var ch = parseInt(b.getAttribute('data-at-channels'), 10);
      if (ch !== 1 && ch !== 2) return;
      state.exportChannels = ch;
      updateExportUI();
    });
  });

  if (atExportFilenameInput) {
    atExportFilenameInput.addEventListener('change', function () {
      var clean = sanitizeFilename(atExportFilenameInput.value);
      state.projectName = clean;
      atExportFilenameInput.value = clean;
      if (atProjectTitle) {
        atProjectTitle.textContent = clean;
        atProjectTitle.title = clean;
      }
    });
  }

  if (btnAtCancelExport) {
    btnAtCancelExport.addEventListener('click', function () {
      if (!state.isExporting) return;
      state.exportCancelled = true;
      btnAtCancelExport.disabled = true;
    });
  }

  if (btnAtExport) btnAtExport.addEventListener('click', exportMasterMix);

  /* ----- Layout-Independent Keyboard Shortcuts (e.code) & Clipboard Paste ----- */
  document.addEventListener('paste', function (e) {
    if (state.isExporting || state.isDecoding || state.mic.isRecording) return;
    var active = document.activeElement;
    var tag = active && active.tagName ? active.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (active && active.isContentEditable)) return;

    var cd = e.clipboardData;
    if (!cd) return;
    var mediaFiles = [];
    if (cd.files && cd.files.length) {
      for (var i = 0; i < cd.files.length; i++) mediaFiles.push(cd.files[i]);
    } else if (cd.items && cd.items.length) {
      for (var j = 0; j < cd.items.length; j++) {
        if (cd.items[j].kind === 'file') {
          var f = cd.items[j].getAsFile();
          if (f) mediaFiles.push(f);
        }
      }
    }
    if (!mediaFiles.length) return;

    var accepted = [];
    for (var k = 0; k < mediaFiles.length; k++) {
      var file = mediaFiles[k];
      var isMediaMime = file.type && (file.type.indexOf('audio/') === 0 || file.type.indexOf('video/') === 0);
      var isValidName = VALID_EXT_RE.test(file.name || '') || VALID_PROJ_RE.test(file.name || '');
      if (isMediaMime || isValidName) accepted.push(file);
    }
    if (!accepted.length) return;

    e.preventDefault();
    var isBlankWorkspace = !state.track1.clips.length && !state.track2.clips.length;
    for (var m = 0; m < accepted.length; m++) {
      decodeUploadedFile(accepted[m], (m === 0 && isBlankWorkspace) ? 'initial' : 'append');
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Escape') {
      if (aeDrawer && aeDrawer.classList.contains('is-open')) {
        setActiveRailTab('select');
        return;
      }
      if (state.toolMode === 'scissors') {
        setToolMode('select');
        return;
      }
      if (atStartModal && !atStartModal.classList.contains('hide')) {
        closeStartModal();
        return;
      }
    }

    if (atStartModal && !atStartModal.classList.contains('hide')) return;
    if (state.isExporting || state.isDecoding) return;

    var active = document.activeElement;
    var tag = active && active.tagName ? active.tagName.toLowerCase() : '';
    var isInput = tag === 'input' || tag === 'textarea' || tag === 'select';

    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      saveProjectFile();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') {
      e.preventDefault();
      performUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.shiftKey && e.code === 'KeyZ'))) {
      e.preventDefault();
      performRedo();
      return;
    }

    if (isInput) return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (state.playback.isPlaying) stopPlayback(false);
      else startPlayback('mix');
    } else if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setToolMode('select');
    } else if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setToolMode(state.toolMode === 'scissors' ? 'select' : 'scissors');
    } else if (e.code === 'KeyS' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      splitAtPlayhead();
    } else if (e.code === 'KeyI' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      trimSelectedClipInAtPlayhead();
    } else if (e.code === 'KeyO' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      trimSelectedClipOutAtPlayhead();
    } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (state.mic.isRecording) stopMicRecording();
      else startMicRecording();
    } else if (e.code === 'Delete' || e.code === 'Backspace') {
      e.preventDefault();
      deleteSelectedClip();
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
      var step = e.shiftKey ? 1.0 : 0.1;
      var delta = e.code === 'ArrowRight' ? step : -step;
      state.playhead = clamp(state.playhead + delta, 0, getProjectDuration());
      if (atPlayheadReadout) atPlayheadReadout.textContent = formatTime(state.playhead);
      drawTimeline();
      if (state.playback.isPlaying && state.playback.mode === 'mix') startPlayback('mix');
    }
  });

  window.addEventListener('resize', function () {
    drawTimeline();
    if (!state.playback.isPlaying && !state.mic.isRecording) drawVuMeter(0, 0);
  });

  window.addEventListener('imgsfix:langchange', function () {
    syncDocumentMeta();
    if (state.activeTab !== 'select' && aeDrawerTitle && DRAWER_TITLES[state.activeTab]) {
      aeDrawerTitle.textContent = t(DRAWER_TITLES[state.activeTab]);
    }
    syncAllUI();
  });

  window.addEventListener('beforeunload', function () {
    stopPlayback(false);
    cleanupMicStream();
    state.track1.clips = [];
    state.track2.clips = [];
    state.undoStack = [];
    state.redoStack = [];
    pruneUnusedSources();
    if (state.audioCtx && state.audioCtx.state !== 'closed') {
      try { state.audioCtx.close(); } catch (e) {}
    }
  });

  syncDocumentMeta();
  syncAllUI();
  openStartModal();
})();
