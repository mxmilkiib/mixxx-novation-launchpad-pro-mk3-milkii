// Smoke harness for the LaunchpadProMK3 Mixxx controller mapping
//
// Runs the mapping inside a Node VM with stubbed Mixxx APIs (engine, midi,
// script) but the real lodash.mixxx.js and midi-components-0.0.js, so the
// component interaction behavior matches production.
//
// Usage: node test/smoke.js
//
// Test groups:
//   smoke     - the mapping loads, inits and shuts down without throwing
//   invariant - architectural invariants: no implicit globals, stable input
//               registration across page switches, repaints and shutdown, no
//               net engine connection growth on a page tour
//   semantics - loop control naming and seek undo/redo correctness
//   undoredo  - typed hotcue undo/redo operation behaviour
//   hotcues   - leadup sequence overlap behaviour
//   dispatch  - simulated MIDI presses through the registered input handlers,
//               asserting page self-dispatch isolation and altalt row0 ownership
//
// Exit code is nonzero if any test fails.

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const MAPPING_DIR = path.resolve(__dirname, "..");
const MIXXX_CONTROLLERS_DIR = process.env.MIXXX_CONTROLLERS_DIR || "/usr/share/mixxx/controllers";

for (const lib of ["lodash.mixxx.js", "midi-components-0.0.js"]) {
  if (!fs.existsSync(path.join(MIXXX_CONTROLLERS_DIR, lib))) {
    console.error("missing Mixxx controller library: " + path.join(MIXXX_CONTROLLERS_DIR, lib));
    console.error("set MIXXX_CONTROLLERS_DIR to the directory containing " + lib);
    process.exit(2);
  }
}

// ---------------------------------------------------------------------------
// Instrumented Mixxx API stubs
// ---------------------------------------------------------------------------

const stats = {
  inputHandlerCalls: 0,
  inputHandlersActive: 0,
  engineConnectionCalls: 0,
  engineConnectionsActive: 0,
  sysexMessages: 0,
  shortMessages: 0,
  timersStarted: 0,
};

let nextTimerId = 1;
const activeTimers = {};
const controlValues = {};
// every engine.setValue call as "group|name", so dispatch tests can count writes
const engineWriteLog = [];
let testSamplesPerBeat = 0;

function controlKey(group, name) {
  return group + "|" + name;
}

function setControlValue(group, name, value) {
  controlValues[controlKey(group, name)] = value;
}

function clearControlValues() {
  for (const key of Object.keys(controlValues)) delete controlValues[key];
  testSamplesPerBeat = 0;
}

function currentPositionSamples(group) {
  const trackSamples = engineStub.getValue(group, "track_samples");
  if (!trackSamples) return PLAYPOS_SAMPLES;
  return trackSamples * engineStub.getValue(group, "playposition");
}

function runPendingTimers(limit = 100) {
  let ran = 0;
  while (ran < limit) {
    const id = Object.keys(activeTimers).map(Number).sort((a, b) => a - b)
      .find((timerId) => activeTimers[timerId] !== undefined);
    if (id === undefined) return;
    const timer = activeTimers[id];
    delete activeTimers[id];
    ran++;
    timer.callback();
  }
  if (Object.keys(activeTimers).length !== 0) throw new Error("too many pending timers");
}

// Stateful hotcue model: hotcueState[group][num] = { position, color } when set.
// Mirrors stock engine semantics closely enough to test undo/redo:
//   hotcue_X_activate = 1   -> seeks if set, otherwise creates at play position
//   hotcue_X_set/_setcue = 1 -> creates at play position if unset
//   hotcue_X_clear = 1      -> deletes
//   hotcue_X_position write -> moves an existing hotcue (ignored when unset)
//   hotcue_X_position read  -> position in samples, or -1 when unset
//   hotcue_X_color read     -> color, or -1 when unset
const hotcueState = {};
const PLAYPOS_SAMPLES = 5000; // where "the playhead" sits for creation semantics

function hotcueMatch(name) {
  return /^hotcue_(\d+)_(position|color|enabled|activate|activatecue|set|setcue|setloop|clear|type|status|end_position)$/.exec(name);
}

function hotcueSlot(group, _num) {
  if (!hotcueState[group]) hotcueState[group] = {};
  return hotcueState[group];
}

const engineStub = {
  getValue(group, name) {
    const hc = hotcueMatch(name);
    if (hc) {
      const slot = hotcueSlot(group)[Number(hc[1])];
      const field = hc[2];
      if (field === "enabled" || field === "status") return slot ? 1 : 0;
      if (field === "position") return slot ? slot.position : -1;
      if (field === "color") return slot ? slot.color : -1;
      if (field === "type") return slot ? 1 : 0;
      return 0;
    }
    const key = controlKey(group, name);
    if (Object.prototype.hasOwnProperty.call(controlValues, key)) return controlValues[key];
    if (name === "track_loaded") return 0;
    if (name === "bpm") return 0;
    if (name === "play") return 0;
    if (name === "playposition") return 0;
    if (name === "track_samples") return 0;
    if (name === "duration") return 1;
    if (name === "rate_ratio") return 1;
    if (name.endsWith("_position")) return -1;
    return 0;
  },
  getParameter() { return 0; },
  setValue(group, name, value) {
    engineWriteLog.push(group + "|" + name);
    const hc = hotcueMatch(name);
    if (!hc) {
      const jump = /^beatjump_(\d+)_(forward|backward)$/.exec(name);
      if (jump && value === 1) {
        const trackSamples = engineStub.getValue(group, "track_samples");
        if (trackSamples > 0 && testSamplesPerBeat > 0) {
          const direction = jump[2] === "forward" ? 1 : -1;
          const delta = Number(jump[1]) * testSamplesPerBeat * direction;
          const positionSamples = engineStub.getValue(group, "playposition") * trackSamples;
          setControlValue(group, "playposition", (positionSamples + delta) / trackSamples);
        }
      }
      setControlValue(group, name, value);
      return;
    }
    const slots = hotcueSlot(group);
    const num = Number(hc[1]);
    const field = hc[2];
    if ((field === "activate" || field === "activatecue" || field === "set" || field === "setcue") && value === 1) {
      if (!slots[num]) slots[num] = { position: currentPositionSamples(group), color: 0xad65ff };
    } else if (field === "clear" && value === 1) {
      delete slots[num];
    } else if (field === "position") {
      // stock behavior: a position write only moves an existing hotcue
      if (slots[num]) slots[num].position = value;
    } else if (field === "color") {
      if (slots[num]) slots[num].color = value;
    }
  },
  setParameter() {},
  trigger() {},
  makeConnection(group, name, callback) {
    stats.engineConnectionCalls++;
    stats.engineConnectionsActive++;
    return {
      disconnect() { stats.engineConnectionsActive--; return true; },
      trigger() { callback(0, group, name); },
      isConnected: true,
    };
  },
  makeUnbufferedConnection(group, name, callback) {
    return this.makeConnection(group, name, callback);
  },
  beginTimer(_delay, callback, _oneShot) {
    stats.timersStarted++;
    const id = nextTimerId++;
    activeTimers[id] = { callback };
    return id;
  },
  stopTimer(id) { delete activeTimers[id]; },
  getSetting() { return undefined; },
  getPlayer() { return undefined; },
  getStringValue() { return ""; },
};

// Input handler registry keyed by "status|control", mirroring the QMultiHash
// semantics of the real engine: multiple callbacks may share one key and all of
// them fire when that MIDI message arrives. dispatchMidi() simulates a press.
const midiInputRegistry = {};

function dispatchMidi(status, control, value) {
  const list = midiInputRegistry[status + "|" + control] || [];
  for (const callback of list.slice()) {
    callback(0, control, value, status, "");
  }
}

const midiStub = {
  sendSysexMsg() { stats.sysexMessages++; },
  sendShortMsg() { stats.shortMessages++; },
  makeInputHandler(status, control, callback) {
    stats.inputHandlerCalls++;
    stats.inputHandlersActive++;
    const key = status + "|" + control;
    if (!midiInputRegistry[key]) midiInputRegistry[key] = [];
    midiInputRegistry[key].push(callback);
    return {
      disconnect() {
        stats.inputHandlersActive--;
        const list = midiInputRegistry[key];
        const index = list.indexOf(callback);
        if (index !== -1) list.splice(index, 1);
        return true;
      },
      status,
      control,
    };
  },
};

const scriptStub = {
  // triggerControl pulses a control on then off; route through the same
  // hotcue semantics so clear/set operations take effect in the stateful model
  triggerControl(group, name) {
    engineStub.setValue(group, name, 1);
    engineStub.setValue(group, name, 0);
  },
  toggleControl() {},
  deckFromGroup(group) {
    const match = /\[Channel(\d+)\]/.exec(group);
    return match ? Number(match[1]) : 1;
  },
};

// The mapping writes copious DEBUG output through print()/console; swallow it
const silentConsole = { warn() {}, log() {}, error() {}, info() {}, debug() {} };

const context = {
  console: silentConsole,
  print() {},
  engine: engineStub,
  midi: midiStub,
  script: scriptStub,
};
vm.createContext(context);

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

const results = [];

function test(group, name, fn) {
  try {
    const detail = fn();
    results.push({ group, name, pass: true, detail: detail || "" });
  } catch (e) {
    results.push({ group, name, pass: false, detail: String(e && e.message ? e.message : e) });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function loadScript(file) {
  vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}

loadScript(path.join(MIXXX_CONTROLLERS_DIR, "lodash.mixxx.js"));
loadScript(path.join(MIXXX_CONTROLLERS_DIR, "midi-components-0.0.js"));
loadScript(path.join(MAPPING_DIR, "LaunchpadProMK3.js"));

// ---------------------------------------------------------------------------
// Smoke tests
// ---------------------------------------------------------------------------

const globalsBeforeInit = new Set(Object.getOwnPropertyNames(context));

test("smoke", "init() completes without throwing", () => {
  vm.runInContext('LaunchpadProMK3.init("smoke-test", false)', context);
});

const handlersAfterInit = stats.inputHandlerCalls;
const connectionsAfterInit = stats.engineConnectionCalls;

// ---------------------------------------------------------------------------
// Invariant tests
// ---------------------------------------------------------------------------
// init runs exactly once in this harness, mirroring production where the
// script engine calls init once per VM; shutdown is exercised at the very end
// so the dispatch tests measure a singly-registered handler table

test("invariant", "no implicit globals created during init [phase 1a]", () => {
  const leaked = Object.getOwnPropertyNames(context)
    .filter((key) => !globalsBeforeInit.has(key));
  assert(leaked.length === 0, "implicit globals leaked: " + leaked.join(", "));
});

test("invariant", "page switches register zero new input handlers [phase 4]", () => {
  const before = stats.inputHandlerCalls;
  const perPage = [];
  for (const page of [1, 2, 3, 4, 5, 8, 9, 0]) {
    const pageBefore = stats.inputHandlerCalls;
    vm.runInContext("LaunchpadProMK3.selectPage(" + page + ")", context);
    const pageAdded = stats.inputHandlerCalls - pageBefore;
    if (pageAdded !== 0) { perPage.push("page " + page + ": +" + pageAdded); }
  }
  const added = stats.inputHandlerCalls - before;
  assert(added === 0, added + " handlers registered across 8 page switches (baseline at init: " + handlersAfterInit + ")" + (perPage.length ? " [" + perPage.join(", ") + "]" : ""));
});

test("invariant", "repeated updateOneDeckPage registers zero new handlers [phase 4]", () => {
  vm.runInContext("LaunchpadProMK3.selectPage(1)", context);
  const before = stats.inputHandlerCalls;
  for (let i = 0; i < 3; i++) {
    vm.runInContext("LaunchpadProMK3.updateOneDeckPage()", context);
  }
  const added = stats.inputHandlerCalls - before;
  assert(added === 0, added + " handlers registered by 3 repaints");
});

test("invariant", "page tour leaves zero net new active engine connections [phase 4e]", () => {
  // pages have different steady-state connection footprints, so the measurement
  // must start and end on the same page - the tour itself ends on page 0
  vm.runInContext("LaunchpadProMK3.selectPage(0)", context);
  const activeBefore = stats.engineConnectionsActive;
  for (const page of [1, 2, 3, 4, 5, 8, 9, 0]) {
    vm.runInContext("LaunchpadProMK3.selectPage(" + page + ")", context);
  }
  const leaked = stats.engineConnectionsActive - activeBefore;
  assert(leaked === 0, leaked + " net active connections leaked across page tour");
});

// ---------------------------------------------------------------------------
// Semantics tests - pin loop control naming and seek undo/redo correctness
// ---------------------------------------------------------------------------

test("semantics", "loop control names encode direction [phase 3]", () => {
  const fwd = vm.runInContext(
    'LaunchpadProMK3.buildLoopControlName({ roll: false, reverse: false, size: "4", suffix: "_activate" })', context);
  const rev = vm.runInContext(
    'LaunchpadProMK3.buildLoopControlName({ roll: false, reverse: true, size: "4", suffix: "_activate" })', context);
  const revRoll = vm.runInContext(
    'LaunchpadProMK3.buildLoopControlName({ roll: true, reverse: true, size: "8", suffix: "_activate" })', context);
  assert(fwd === "beatloop_4_activate", "forward control wrong: " + fwd);
  assert(rev === "beatloop_r4_activate", "reverse control missing r prefix: " + rev);
  assert(revRoll === "beatlooproll_r8_activate", "reverse roll control wrong: " + revRoll);
});

test("semantics", "loop_anchor is never written [phase 3]", () => {
  // The engine stub records nothing, so scan the source: the only permitted
  // mention is the constant definition itself
  const src = fs.readFileSync(path.join(MAPPING_DIR, "LaunchpadProMK3.js"), "utf8");
  const writes = src.split("\n").filter((line) =>
    /loop_anchor|LOOP_ANCHOR/.test(line) && !/LOOP_ANCHOR: "loop_anchor",/.test(line) && !/^\s*(\/\/|\*)/.test(line));
  assert(writes.length === 0, "loop_anchor still referenced outside the constant: " + writes.join(" | "));
});

test("semantics", "undo/redo seek suppresses seek detection [phase 3]", () => {
  // Seed history with two positions, then undo: suppression must be armed,
  // meaning the playposition monitor will not record the programmatic jump
  // Seed newest entry as 0 to match the engine stub's playposition, so the
  // auto-record path does not fire and the test exercises pure navigation
  vm.runInContext(`
    LaunchpadProMK3.playposHistory[1] = [0.1, 0];
    LaunchpadProMK3.playposHistoryIndex[1] = 1;
    LaunchpadProMK3.playposSuppressUntil[1] = 0;
    LaunchpadProMK3.undoSeek(1);
  `, context);
  const suppress = vm.runInContext("LaunchpadProMK3.playposSuppressUntil[1]", context);
  const index = vm.runInContext("LaunchpadProMK3.playposHistoryIndex[1]", context);
  assert(suppress > Date.now(), "suppression not armed after undoSeek");
  assert(index === 0, "history index wrong after undo: " + index);
  // Redo must also arm suppression
  vm.runInContext("LaunchpadProMK3.playposSuppressUntil[1] = 0; LaunchpadProMK3.redoSeek(1);", context);
  const suppress2 = vm.runInContext("LaunchpadProMK3.playposSuppressUntil[1]", context);
  assert(suppress2 > Date.now(), "suppression not armed after redoSeek");
});

// ---------------------------------------------------------------------------
// Undo/redo operation history tests - phase 5
// ---------------------------------------------------------------------------

function resetHotcueState() {
  for (const group of Object.keys(hotcueState)) delete hotcueState[group];
  vm.runInContext("LaunchpadProMK3.lastHotcue = []; LaunchpadProMK3.redoLastDeletedHotcue = [];", context);
}

test("undoredo", "create then undo clears the hotcue [phase 5]", () => {
  resetHotcueState();
  // create hotcue 3 on deck 1 directly through the stateful engine
  engineStub.setValue("[Channel1]", "hotcue_3_setcue", 1);
  assert(hotcueState["[Channel1]"][3], "setup: hotcue not created");
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({ type: "create", deckNum: 1, hotcueNum: 3, padAddress: 0x51 });
    LaunchpadProMK3.undoLastHotcue();
  `, context);
  assert(!hotcueState["[Channel1]"][3], "hotcue still set after undoing its creation");
});

test("undoredo", "undo then redo restores exact position and color [phase 5]", () => {
  resetHotcueState();
  // hotcue at a position far from the playhead - if redo recreated at the
  // playhead (the old broken behavior) the position would be PLAYPOS_SAMPLES
  engineStub.setValue("[Channel1]", "hotcue_3_setcue", 1);
  engineStub.setValue("[Channel1]", "hotcue_3_position", 123456);
  engineStub.setValue("[Channel1]", "hotcue_3_color", 0x00ff88);
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({ type: "create", deckNum: 1, hotcueNum: 3, padAddress: 0x51 });
    LaunchpadProMK3.undoLastHotcue();
    LaunchpadProMK3.redoLastHotcue();
  `, context);
  const slot = hotcueState["[Channel1]"] && hotcueState["[Channel1]"][3];
  assert(slot, "hotcue not restored by redo");
  assert(slot.position === 123456, "position wrong after redo: " + slot.position + " (expected 123456)");
  assert(slot.color === 0x00ff88, "color wrong after redo: " + slot.color);
});

test("undoredo", "delete then undo restores the hotcue [phase 5]", () => {
  resetHotcueState();
  engineStub.setValue("[Channel2]", "hotcue_7_setcue", 1);
  engineStub.setValue("[Channel2]", "hotcue_7_position", 777777);
  engineStub.setValue("[Channel2]", "hotcue_7_color", 0xff0000);
  // capture state exactly as the shift-delete input path does, then clear
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({
      type: "delete", deckNum: 2, hotcueNum: 7, padAddress: 0x51,
      state: LaunchpadProMK3.captureHotcueState("[Channel2]", 7)
    });
  `, context);
  engineStub.setValue("[Channel2]", "hotcue_7_clear", 1);
  assert(!hotcueState["[Channel2]"][7], "setup: hotcue not cleared");
  vm.runInContext("LaunchpadProMK3.undoLastHotcue();", context);
  const slot = hotcueState["[Channel2]"] && hotcueState["[Channel2]"][7];
  assert(slot, "hotcue not restored by undoing its deletion");
  assert(slot.position === 777777, "restored position wrong: " + slot.position);
  assert(slot.color === 0xff0000, "restored color wrong: " + slot.color);
});

test("undoredo", "undoing a deletion then redoing clears it again [phase 5]", () => {
  resetHotcueState();
  engineStub.setValue("[Channel2]", "hotcue_7_setcue", 1);
  engineStub.setValue("[Channel2]", "hotcue_7_position", 777777);
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({
      type: "delete", deckNum: 2, hotcueNum: 7, padAddress: 0x51,
      state: LaunchpadProMK3.captureHotcueState("[Channel2]", 7)
    });
  `, context);
  engineStub.setValue("[Channel2]", "hotcue_7_clear", 1);
  vm.runInContext("LaunchpadProMK3.undoLastHotcue(); LaunchpadProMK3.redoLastHotcue();", context);
  assert(!hotcueState["[Channel2]"][7], "hotcue still present after redoing its deletion");
});

test("undoredo", "clearall is atomic - one undo restores every hotcue [phase 5]", () => {
  resetHotcueState();
  // set three hotcues on deck 1 at distinct positions
  engineStub.setValue("[Channel1]", "hotcue_1_setcue", 1);
  engineStub.setValue("[Channel1]", "hotcue_1_position", 111);
  engineStub.setValue("[Channel1]", "hotcue_5_setcue", 1);
  engineStub.setValue("[Channel1]", "hotcue_5_position", 555);
  engineStub.setValue("[Channel1]", "hotcue_20_setcue", 1);
  engineStub.setValue("[Channel1]", "hotcue_20_position", 202020);
  vm.runInContext("LaunchpadProMK3.clearAllHotcues(1);", context);
  assert(!hotcueState["[Channel1]"][1] && !hotcueState["[Channel1]"][5] && !hotcueState["[Channel1]"][20],
    "setup: clearall did not clear");
  const depth = vm.runInContext("LaunchpadProMK3.lastHotcue.length", context);
  assert(depth === 1, "clearall should push exactly one undo entry, got " + depth);
  vm.runInContext("LaunchpadProMK3.undoLastHotcue();", context);
  const slots = hotcueState["[Channel1]"];
  assert(slots[1] && slots[1].position === 111, "hotcue 1 not restored at 111");
  assert(slots[5] && slots[5].position === 555, "hotcue 5 not restored at 555");
  assert(slots[20] && slots[20].position === 202020, "hotcue 20 not restored at 202020");
});

test("undoredo", "a new operation invalidates the redo stack [phase 5]", () => {
  resetHotcueState();
  engineStub.setValue("[Channel1]", "hotcue_3_setcue", 1);
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({ type: "create", deckNum: 1, hotcueNum: 3, padAddress: 0x51 });
    LaunchpadProMK3.undoLastHotcue();
  `, context);
  const redoDepth = vm.runInContext("LaunchpadProMK3.redoLastDeletedHotcue.length", context);
  assert(redoDepth === 1, "setup: redo stack empty after undo");
  vm.runInContext(`
    LaunchpadProMK3.pushHotcueOperation({ type: "create", deckNum: 1, hotcueNum: 4, padAddress: 0x52 });
  `, context);
  const redoDepthAfter = vm.runInContext("LaunchpadProMK3.redoLastDeletedHotcue.length", context);
  assert(redoDepthAfter === 0, "redo stack not truncated by new operation: " + redoDepthAfter);
});

test("undoredo", "undo stack is capped at the configured depth [phase 5]", () => {
  resetHotcueState();
  vm.runInContext(`
    for (let n = 0; n < LaunchpadProMK3.hotcueUndoStackLimit + 5; n++) {
      LaunchpadProMK3.pushHotcueOperation({ type: "create", deckNum: 1, hotcueNum: 1, padAddress: 0x51 });
    }
  `, context);
  const depth = vm.runInContext("LaunchpadProMK3.lastHotcue.length", context);
  const limit = vm.runInContext("LaunchpadProMK3.hotcueUndoStackLimit", context);
  assert(depth === limit, "stack depth " + depth + " exceeds cap " + limit);
});

test("undoredo", "undo/redo with empty stacks is a silent no-op [phase 5]", () => {
  resetHotcueState();
  vm.runInContext("LaunchpadProMK3.undoLastHotcue(); LaunchpadProMK3.redoLastHotcue();", context);
});

test("hotcues", "second leadup sequence does not duplicate nearby hotcue positions", () => {
  resetHotcueState();
  clearControlValues();
  const group = "[Channel1]";
  const duration = 400;
  const trackSamples = 35280000;
  const samplesPerBeat = 37800;
  const firstPressSamples = trackSamples * 0.5;
  testSamplesPerBeat = samplesPerBeat;
  setControlValue(group, "track_loaded", 1);
  setControlValue(group, "track_samples", trackSamples);
  setControlValue(group, "duration", duration);
  setControlValue(group, "playposition", 0.5);

  try {
    vm.runInContext("LaunchpadProMK3.lastHotcueCreationTime = 0; LaunchpadProMK3.createLeadupDropHotcues(1, 127);", context);
    runPendingTimers();
    let slots = hotcueState[group];
    assert(Object.keys(slots).length === 8, "first sequence created " + Object.keys(slots).length + " hotcues, expected 8");

    const secondPressSamples = firstPressSamples + (256 * samplesPerBeat) + 500;
    setControlValue(group, "playposition", secondPressSamples / trackSamples);
    vm.runInContext("LaunchpadProMK3.lastHotcueCreationTime = 0; LaunchpadProMK3.createLeadupDropHotcues(1, 127);", context);
    runPendingTimers();

    slots = hotcueState[group];
    const positions = Object.keys(slots).map((num) => slots[num].position);
    const outroSamples = firstPressSamples + (128 * samplesPerBeat);
    const dropMatches = positions.filter((position) => Math.abs(position - firstPressSamples) <= 1000);
    const outroMatches = positions.filter((position) => Math.abs(position - outroSamples) <= 1000);
    assert(dropMatches.length === 1, "drop position has " + dropMatches.length + " overlapping hotcues");
    assert(outroMatches.length === 1, "outro position has " + outroMatches.length + " overlapping hotcues");
    assert(Object.keys(slots).length === 14, "sequences created " + Object.keys(slots).length + " hotcues, expected 14 unique positions");
  } finally {
    clearControlValues();
  }
});

// ---------------------------------------------------------------------------
// Dispatch tests - simulate MIDI presses through the registered input handlers
// and count the engine writes they produce
// ---------------------------------------------------------------------------

function writesSince(mark) {
  return engineWriteLog.slice(mark);
}

test("dispatch", "hotcue pad press on page 0 creates exactly one hotcue", () => {
  resetHotcueState();
  clearControlValues();
  vm.runInContext("LaunchpadProMK3.selectPage(0); LaunchpadProMK3.shiftHeld = false;", context);
  const pad = vm.runInContext("LaunchpadProMK3.decks[1].pads[0]", context);
  const mark = engineWriteLog.length;
  dispatchMidi(0x90, pad, 127);
  dispatchMidi(0x90, pad, 0);
  const hotcueWrites = writesSince(mark).filter((key) => /\|hotcue_\d+_(activate|activatecue|set|setcue)$/.test(key));
  const distinct = new Set(hotcueWrites);
  assert(distinct.size === 1, "press wrote hotcue controls: " + JSON.stringify(hotcueWrites));
  assert(hotcueWrites[0].indexOf("[Channel1]|") === 0, "hotcue write went to wrong deck: " + hotcueWrites[0]);
  const totalSlots = Object.keys(hotcueState).reduce((n, g) => n + Object.keys(hotcueState[g]).length, 0);
  assert(totalSlots === 1, totalSlots + " hotcues created across all decks, expected exactly 1");
});

test("dispatch", "same hotcue pad press on page 2 touches no hotcues", () => {
  resetHotcueState();
  clearControlValues();
  vm.runInContext("LaunchpadProMK3.selectPage(2)", context);
  const pad = vm.runInContext("LaunchpadProMK3.decks[1].pads[0]", context);
  const mark = engineWriteLog.length;
  dispatchMidi(0x90, pad, 127);
  dispatchMidi(0x90, pad, 0);
  const hotcueWrites = writesSince(mark).filter((key) => /\|hotcue_\d+_/.test(key));
  assert(hotcueWrites.length === 0, "press on page 2 wrote hotcue controls: " + JSON.stringify(hotcueWrites));
  vm.runInContext("LaunchpadProMK3.selectPage(0)", context);
});

test("dispatch", "row0 pads 2-7 on page 8 produce no channel or effect engine writes", () => {
  clearControlValues();
  vm.runInContext("LaunchpadProMK3.selectPage(8)", context);
  const row0 = vm.runInContext("LaunchpadProMK3.row0", context);
  for (const bank of ["A", "B"]) {
    vm.runInContext("LaunchpadProMK3.row0BankActive = '" + bank + "'", context);
    for (const padIndex of [2, 3, 4, 5, 6, 7]) {
      const mark = engineWriteLog.length;
      dispatchMidi(0xB0, row0[padIndex], 127);
      dispatchMidi(0xB0, row0[padIndex], 0);
      const bad = writesSince(mark).filter((key) => /hotcue|loop_move|loop_enabled|beatloop|cue_default|\|play$|beats_translate|EffectRack|MoveFocus|Library/.test(key));
      assert(bad.length === 0, "row0[" + padIndex + "] bank " + bank + " on page 8 wrote: " + JSON.stringify(bad));
    }
  }
});

test("dispatch", "row0 pad 1 keeps Bank B play control on page 8", () => {
  clearControlValues();
  vm.runInContext("LaunchpadProMK3.selectPage(8); LaunchpadProMK3.oneDeckCurrent = 1; LaunchpadProMK3.row0BankActive = 'B'", context);
  const row0 = vm.runInContext("LaunchpadProMK3.row0", context);
  const mark = engineWriteLog.length;
  dispatchMidi(0xB0, row0[1], 127);
  dispatchMidi(0xB0, row0[1], 0);
  const playWrites = writesSince(mark).filter((key) => key === "[Channel1]|play");
  assert(playWrites.length === 1, "expected exactly one play toggle write, got: " + JSON.stringify(writesSince(mark)));
});

test("dispatch", "one-deck sidepad loop move resolves the selected deck once", () => {
  clearControlValues();
  vm.runInContext("LaunchpadProMK3.oneDeckCurrent = 2; LaunchpadProMK3.selectPage(1)", context);
  const pad = vm.runInContext("(LaunchpadProMK3.sidepads || []).filter((a) => a !== null && a !== undefined && a % 10 === 0)[0]", context);
  assert(typeof pad === "number", "no left-column sidepad found");
  const mark = engineWriteLog.length;
  dispatchMidi(0xB0, pad, 127);
  dispatchMidi(0xB0, pad, 0);
  const moveWrites = writesSince(mark).filter((key) => /\|loop_move$/.test(key));
  const deck2Writes = moveWrites.filter((key) => key.indexOf("[Channel2]|") === 0);
  assert(deck2Writes.length === 1, "expected exactly one loop_move write on Channel2, got: " + JSON.stringify(moveWrites));
  assert(moveWrites.length === 1, "loop_move writes hit other channels too: " + JSON.stringify(moveWrites));
});

// ---------------------------------------------------------------------------
// Shutdown tests - run last so every test above measures a singly-registered
// handler table, matching production where init runs once per script engine
// ---------------------------------------------------------------------------

test("invariant", "shutdown from any page converges to the permanent connection set", () => {
  const finals = [];
  for (const page of [0, 1, 2, 3, 8, 9]) {
    vm.runInContext("LaunchpadProMK3.selectPage(" + page + ")", context);
    vm.runInContext("LaunchpadProMK3.shutdown()", context);
    finals.push(stats.engineConnectionsActive);
  }
  const distinct = new Set(finals);
  assert(distinct.size === 1, "shutdown convergence differs by page: " + finals.join(", "));
});

test("smoke", "shutdown() completes without throwing", () => {
  vm.runInContext("LaunchpadProMK3.shutdown()", context);
});

test("invariant", "shutdown registers zero new input handlers [phase 4]", () => {
  const before = stats.inputHandlerCalls;
  vm.runInContext("LaunchpadProMK3.shutdown()", context);
  const added = stats.inputHandlerCalls - before;
  assert(added === 0, added + " handlers registered during shutdown");
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

console.log("");
console.log("LaunchpadProMK3 smoke harness");
console.log("-----------------------------");

let failures = 0;
for (const result of results) {
  const mark = result.pass ? "PASS" : "FAIL";
  if (!result.pass) failures++;
  console.log(mark + "  [" + result.group + "] " + result.name + (result.detail ? "\n       " + result.detail : ""));
}

console.log("");
console.log("resource statistics:");
console.log("  input handler registrations at init: " + handlersAfterInit);
console.log("  input handler registrations total:   " + stats.inputHandlerCalls);
console.log("  engine connections at init:          " + connectionsAfterInit);
console.log("  engine connections total:            " + stats.engineConnectionCalls);
console.log("  engine connections active now:       " + stats.engineConnectionsActive);
console.log("  sysex messages sent:                 " + stats.sysexMessages);
console.log("  timers started:                      " + stats.timersStarted);
console.log("");

if (failures > 0) {
  console.log(failures + " of " + results.length + " tests failing");
  process.exit(1);
} else {
  console.log("all " + results.length + " tests passing");
}
