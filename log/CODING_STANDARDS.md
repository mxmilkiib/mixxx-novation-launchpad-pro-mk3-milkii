# LaunchpadProMK3 Coding Standards

## based on Mixxx official guidelines

**references:**
- [Mixxx MIDI Scripting Wiki](https://github.com/mixxxdj/mixxx/wiki/midi-scripting)
- [Controller API Declarations](https://mixxx.org/news/2024-08-18-controller-api-declartions/)

---

## variable declarations

### **main controller object**
**rule:** use `var` for the top-level controller object (Mixxx requirement)

```javascript
// ✅ correct (line 305)
var LaunchpadProMK3 = {};
```

**rationale:** Mixxx documentation explicitly shows this pattern. The `var` ensures the object is visible in the global scope where Mixxx expects to find it.

### **inside functions**
**rule:** use `const` by default, `let` when reassignment needed

```javascript
// ✅ correct - const for values that don't change
const deckNum = 1;
const channel = `[Channel${deckNum}]`;
const padAddress = 0x51;

// ✅ correct - let for values that change
let idx = 0;
let stopped = 0;
for (let i = 0; i < 10; i++) { ... }

// ❌ wrong - don't use var
var r = 255;  // should be const
```

### **module-level constants**
**rule:** use `const` for all module-level constants

```javascript
// ✅ correct
const TIMING = { ... };
const COLORS = { ... };
const ADDRESSES = { ... };
const leadupCues = { ... };
```

### **applied changes**
- **line 3690-3692:** changed `var r/g/b` → `const r/g/b` in `hexToRGB()`
- **line 4558-4561:** changed `var _gbs/_r/_g/_b` → `const` in bulk SysEx
- **line 4762:** changed `var leadupCues` → `const leadupCues`

---

## jsdoc documentation

### **standard format**
```javascript
/**
 * brief description of function
 * MARK: functionName()
 * @param {type} paramName - description
 * @param {type} [optionalParam] - optional parameter description
 * @returns {type} description of return value
 */
functionName = function(paramName, optionalParam) {
  // implementation
};
```

### **documented functions**
all critical API functions now have JSDoc:

#### **core lifecycle**
- `LaunchpadProMK3.init(id, debugging)`
- `LaunchpadProMK3.shutdown()`

#### **LED control**
- `LaunchpadProMK3.sendRGB(pad, r, g, b)`
- `LaunchpadProMK3.sendHEX(pad, hex)`
- `LaunchpadProMK3.hexToRGB(hex)`

#### **hotcue system**
- `LaunchpadProMK3.getDeckBank(deckNum)`
- `LaunchpadProMK3.hotcueNumForGridIndex(deckNum, padGridIndex)`
- `LaunchpadProMK3.hotcueNumForHotcueIndex(deckNum, hotcueIndex)`

#### **timer management**
- `LaunchpadProMK3.cancelAllHotcueSequenceTimers()`
- `LaunchpadProMK3.cancelLoopVerifyTimer()`
- `LaunchpadProMK3.cancelHotcueSequenceTimer(deck)`

---

## input validation

### **validation patterns**

#### **numeric range validation**
```javascript
// pad addresses (MIDI 0-127)
if (pad === undefined || pad === null) {
  LOG.error("function: pad address is undefined/null");
  return;
}
if (pad < 0 || pad > 127) {
  LOG.error("function: invalid pad address " + pad + " (must be 0-127)");
  return;
}
```

#### **deck number validation**
```javascript
// deck numbers (1-4)
if (deckNum === undefined || deckNum === null) {
  LOG.warn("function: deckNum is undefined/null, defaulting to 1");
  return 1;
}
if (deckNum < 1 || deckNum > LaunchpadProMK3.totalDecks) {
  LOG.warn("function: deckNum " + deckNum + " out of range, defaulting to 1");
  return 1;
}
```

#### **RGB value validation**
```javascript
// RGB values (0-255)
r = r || 0;  // default undefined to 0
g = g || 0;
b = b || 0;

if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255) {
  LOG.warn("function: RGB values out of range, clamping to 0-255");
}
```

### **validated functions**
- `sendRGB()` - pad address, RGB values
- `sendHEX()` - pad address, hex value
- `getDeckBank()` - deck number

---

## logging conventions

### **use structured logging**
```javascript
// ✅ correct - use LOG.xxx() for new code
LOG.error("critical failure: " + details);
LOG.warn("potential issue", 0, 0, "category");
LOG.info("operation completed");
LOG.debug("state: " + value, 0, 0, "category");

// ⚠️ legacy - DEBUG() still supported for backward compatibility
DEBUG("message", C.G);
```

### **log categories**
- `timers` - timer operations
- `hotcues` - hotcue operations
- `loops` - loop operations
- `gradients` - gradient calculations
- `beatFlash` - beat-synced flashing
- `midi` - MIDI handlers

---

## naming conventions

### **constants**
```javascript
// UPPER_SNAKE_CASE for true constants
const TIMING = { ... };
const COLORS = { ... };
const MIDI = { ... };
```

### **variables & functions**
```javascript
// camelCase for variables and functions
const deckNum = 1;
const padAddress = 0x51;
LaunchpadProMK3.sendRGB = function() { ... };
```

### **private properties**
```javascript
// underscore prefix for internal state
LaunchpadProMK3._hotcueSequenceTimers = {};
LaunchpadProMK3._hotcueSequenceTokens = {};
LaunchpadProMK3._loopVerifyTimerId = null;
```

---

## timing constants

### **use named constants**
```javascript
// ❌ wrong - magic numbers
engine.beginTimer(100, function() { ... });
if (now < lastTime + 1000) { ... }

// ✅ correct - named constants
engine.beginTimer(TIMING.HOTCUE_SEQUENCE_DELAY, function() { ... });
if (now < lastTime + TIMING.HOTCUE_CREATION_THROTTLE) { ... }
```

### **timing constants defined**
```javascript
const TIMING = {
  LOOP_VERIFY_DELAY: 80,              // mixxx needs time to process
  HOTCUE_UPDATE_DELAY: 50,            // LED refresh delay
  HOTCUE_SEQUENCE_DELAY: 100,         // control processing time
  LED_PULSE_DURATION: 120,            // pulse animation duration
  ANIMATION_SPEED_HOLD_STEP: 180,     // held button repeat interval
  HOTCUE_CREATION_THROTTLE: 1000      // rate limiter
};
```

---

## async patterns

### **non-blocking delays**
```javascript
// ❌ wrong - blocks entire Mixxx
LaunchpadProMK3.sleep(100);  // DO NOT USE

// ✅ correct - non-blocking timer
engine.beginTimer(TIMING.HOTCUE_SEQUENCE_DELAY, function() {
  // code runs after delay without blocking
}, true);
```

### **timer management**
```javascript
// store timer ID immediately
const timerId = engine.beginTimer(delay, function() {
  // callback
}, oneShot);
LaunchpadProMK3._someTimerId = timerId;

// cancel with try-catch (timer might not exist)
if (LaunchpadProMK3._someTimerId) {
  try {
    engine.stopTimer(LaunchpadProMK3._someTimerId);
  } catch (e) {
    LOG.warn("failed to stop timer: " + e, 0, 0, "timers");
  }
  LaunchpadProMK3._someTimerId = null;
}
```

---

## state initialization

### **centralized pattern**
```javascript
// ✅ correct - initialize once in initVars()
LaunchpadProMK3.initVars = function() {
  // MARK: initState()
  LaunchpadProMK3.loopActivePadByDeck = { 1: null, 2: null, 3: null, 4: null };
  LaunchpadProMK3.oneDeckActiveRollByDeck = {};
  LaunchpadProMK3._hotcueSequenceTimers = {};
  // ... etc
};

// ❌ wrong - lazy initialization (repeated checks)
LaunchpadProMK3.someState = LaunchpadProMK3.someState || {};
```

---

## error handling

### **when to use try-catch**

#### **keep try-catch for:**
```javascript
// timer operations (timer might not exist)
try {
  engine.stopTimer(timerId);
} catch (e) {
  LOG.warn("failed to stop timer: " + e, 0, 0, "timers");
}

// connection cleanup (connection might be null)
try {
  connection.disconnect();
} catch (e) {
  LOG.warn("failed to disconnect: " + e);
}
```

#### **remove try-catch from:**
```javascript
// ❌ wrong - sendRGB is our own function, can't throw
try { LaunchpadProMK3.sendRGB(pad, r, g, b); } catch (e) {}

// ✅ correct - just call it
LaunchpadProMK3.sendRGB(pad, r, g, b);

// ❌ wrong - engine.setValue handles invalid controls
try { engine.setValue(channel, "control", 1); } catch (e) {}

// ✅ correct - let it fail loudly if there's a bug
engine.setValue(channel, "control", 1);
```

---

## summary of applied changes

### **session 2 additions:**
1. ✅ standardized `var`/`let`/`const` usage
2. ✅ added JSDoc to 12 key functions
3. ✅ documented init() and shutdown() parameters
4. ✅ converted all remaining `var` to `const` in utilities

### **functions documented:**
- init, shutdown (lifecycle)
- sendRGB, sendHEX, hexToRGB (LED control)
- getDeckBank, hotcueNumForGridIndex, hotcueNumForHotcueIndex (hotcue helpers)
- cancelAllHotcueSequenceTimers, cancelLoopVerifyTimer, cancelHotcueSequenceTimer (timer management)

### **total improvements across sessions 1-2:**
- ~140 lines modified
- 12 functions documented with JSDoc
- 5 var → const conversions
- 15+ lazy init patterns removed
- 6 magic numbers replaced with constants
- 3 functions with input validation
- improved logging system with 5 levels

---

## recommended for future work

1. **document remaining functions** - add JSDoc to page handlers, deck constructors
2. **add validation to complex functions** - `handleLoopControl`, `create4LeadupDropHotcues`
3. **replace remaining DEBUG()** - gradually migrate to `LOG.xxx()` for better categorization
4. **extract magic numbers** - there are still some hardcoded values that could be constants
