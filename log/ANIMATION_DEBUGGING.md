# animation system debugging guide

## 🎨 testing animations (altalt pages 8/9)

**date:** 2025-09-30  
**status:** ready to test

---

## ✅ animation system is complete

**all required functions present:**
- ✅ `LaunchpadProMK3.anim` object defined
- ✅ `setPage()` method
- ✅ `setupBeatConnections()` method
- ✅ `render()` method
- ✅ `nextStyle()` / `prevStyle()` methods
- ✅ 8 animation patterns implemented
- ✅ hue/speed/variant controls
- ✅ page 8/9 handlers defined

---

## 🎮 how to test animations

### **1. switch to altalt pages:**
- alt + row2[1] for **altalt page 8** (animation set A)
- alt + row2[2] for **altalt page 9** (animation set B)

### **2. controls (row0):**
- **pad 0:** brightness down
- **pad 1:** brightness up
- **pad 2:** hue - (shift hue left)
- **pad 3:** hue + (shift hue right)
- **pad 4:** speed down (hold for continuous)
- **pad 5:** speed up (tap)
- **pad 6:** toggle auto-hue (shift + pad 6 for pulse mode)
- **pad 7:** cycle through animation styles

### **3. animation styles:**

**page 8 (set A):**
1. rings - concentric circles
2. diag - diagonal bands
3. checker - checkerboard
4. lattice - grid lines

**page 9 (set B):**
1. spiral - rotating spiral
2. rider - moving lanes
3. radial - radial burst
4. vortex - swirling pattern

---

## 🐛 troubleshooting

### **if animations don't appear:**

**check 1: is beat detection working?**
```
js:debug [Controller] DEBUG setupBeatConnections: ...
```
look for beat connection messages in Mixxx console

**check 2: is a deck playing?**
animations are **beat-driven** - they need a deck with:
- ✅ track loaded
- ✅ play button pressed
- ✅ tempo detected

**check 3: reload controller**
in Mixxx: Options → Preferences → Controllers
- disable LaunchpadProMK3
- wait 2 seconds
- enable LaunchpadProMK3
- switch to page 8 or 9

---

## 🔍 what animations do

animations are **synchronized to the beat** of the playing deck:

1. **detect playing deck** - finds first playing deck
2. **connect to beat** - subscribes to `beat_active` control
3. **render on beat** - updates LEDs on every beat subdivision
4. **speed control** - 0.25x to 4x speed multiplier

---

## 📝 expected behavior

### **when working correctly:**

1. **switch to page 8** - grid clears, row0 controls light up
2. **start playback** - animations begin syncing to beat
3. **press row0[7]** - cycles through 4 animation styles
4. **press row0[2/3]** - shifts color hue
5. **press row0[4/5]** - adjusts animation speed
6. **press row0[6]** - toggles auto-hue rotation

### **visual feedback:**

- **row0 pads:** control indicators light up
- **main grid:** animated patterns sync to beat
- **colors:** shift with hue controls
- **speed:** visible when you adjust tempo

---

## 🎯 likely issues & fixes

### **issue 1: nothing happens**
**cause:** no deck playing  
**fix:** load a track and press play on deck 1-4

### **issue 2: static display**
**cause:** beat detection not working  
**fix:** check console for beat connection messages

### **issue 3: animations not syncing**
**cause:** tempo not detected  
**fix:** ensure track has valid BPM

### **issue 4: controls don't respond**
**cause:** page handlers not bound  
**fix:** reload controller (disable/enable)

---

## 🔬 debug output

**to see what's happening:**

set log level to 4 (DEBUG) in init:
```javascript
LaunchpadProMK3.LOG_LEVEL = 4;
```

**look for these messages:**
```
# shift on
page8Handler: setting up animations
setupBeatConnections: connecting to deck X
render: step=N hue=X
```

---

## ✅ verification steps

1. **load controller** - check for init messages
2. **switch to page 8** - look for "page8Handler" message
3. **start deck 1** - check for beat connection
4. **watch grid** - should see animated pattern
5. **press row0[7]** - animation should change style
6. **press row0[2]** - colors should shift

---

## 🎨 animation details

### **beat subdivision:**
animations update **12 steps per beat** by default

### **speed range:**
- min: 0.25x (1 step per 4 beats)
- default: 1.0x (12 steps per beat)
- max: 4.0x (48 steps per beat)

### **hue rotation:**
- manual: ±10° per button press
- auto-hue: gradual shift while playing

### **variants:**
each animation style has **8 variants** (row0[7] cycles)

---

## 🚀 quick test

**fastest way to verify:**

1. load track on deck 1
2. press play
3. switch to page 8 (row2 pad 7)
4. **you should see animated pattern immediately**

if not → check console for errors

---

## 💡 tips

1. **auto-hue is cool** - press row0[6] for rainbow shift
2. **speed 0.25x is hypnotic** - slow animations are trippy
3. **pulse mode** - shift + row0[6] for LED pulsing
4. **combine with brightness** - row0[0/1] for dimmer shows

---

## 📊 system requirements

**for animations to work:**
- ✅ Mixxx running
- ✅ controller enabled
- ✅ track loaded on any deck
- ✅ deck playing
- ✅ valid tempo detected

**that's it!**

---

## 🎉 if it works

you should see beautiful **beat-synchronized LED animations** on your Launchpad Pro MK3!

**8 different styles**  
**hue control**  
**speed control**  
**auto-hue mode**  
**pulse effects**

enjoy the lightshow! ✨🎨🚀
