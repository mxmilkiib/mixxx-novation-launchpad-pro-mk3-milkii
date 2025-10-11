# animation auto-cycle feature

## overview
hands-off automatic parameter cycling for animation pages (8 & 9), synchronized to music beats using powers of 2.

## how it works
- animations **already sync to beats** using `beat_distance` and `beat_active` connections
- auto-cycle triggers on the downbeat (when `beat_active === 1`)
- beat counter increments on each beat
- when counter reaches the interval, parameters change and counter resets

## controls (row0)

### normal press:
- **pad 0**: brightness down
- **pad 1**: brightness up
- **pad 2**: hue - (magenta dim)
- **pad 3**: hue + (magenta bright)
- **pad 4**: speed - hold (red)
- **pad 5**: speed + (blue)
- **pad 6**: toggle auto-hue (green when on)
- **pad 7**: next style (orange)

### shift + press (row0 changes to different colors):
- **pad 0**: brightness down (unchanged)
- **pad 1**: brightness up (unchanged)
- **pad 2**: **prev variant** (dim yellow)
- **pad 3**: **next variant** (bright yellow)
- **pad 4**: **cycle interval** (4 → 8 → 16 → 32 beats) - brightness shows interval
- **pad 5**: **cycle mode** (variant → style → both) - color shows mode
- **pad 6**: **toggle auto-cycle** on/off (cyan when active)
- **pad 7**: **toggle pulse mode** (cyan when on)

## auto-cycle modes

### mode 0: variant only
- changes variant every N beats
- keeps current style

### mode 1: style only
- changes style every N beats
- keeps current variant

### mode 2: both
- changes variant every N beats
- changes style every 2N beats (half as often)

## intervals (powers of 2)
- **4 beats**: very fast changes (1 bar at 4/4)
- **8 beats**: moderate changes (2 bars at 4/4)
- **16 beats**: slow changes (4 bars at 4/4) - default
- **32 beats**: very slow changes (8 bars at 4/4)

## visual feedback (row0)

**row0 completely changes colors when shift is held!**

### normal mode colors:
- **pad 2/3**: magenta (hue controls)
- **pad 4**: red (speed down)
- **pad 5**: blue (speed up)
- **pad 6**: green when auto-hue on, dim when off
- **pad 7**: orange (style)

### shift mode colors:
- **pad 2/3**: yellow (variant controls)
- **pad 4**: blue gradient (brightness shows interval: dim=4, bright=32)
- **pad 5**: color shows mode
  - yellow = variant only
  - orange = style only
  - magenta = both
- **pad 6**: cyan when auto-cycle active, dim when off
- **pad 7**: cyan when pulse on, dim when off

## use cases
- **live performance**: set it and forget it, let animations evolve automatically
- **visual interest**: prevents static patterns during long sets
- **beat-synchronized**: changes always happen on downbeat for musical coherence
- **customizable**: adjust interval and mode based on track energy/BPM

## technical notes
- beat counter stored in `autoCycleBeatCount`
- counter increments on `beat_active === 1` callback
- uses first playing deck as driving deck
- integrates with existing beat connection system
- no additional timer overhead
- speed range: 0.05x to 3.0x (slower minimum, safer maximum to prevent freeze)
- speed is clamped in beat connection to prevent render freeze at extreme values

## color restoration
- row0 automatically restores original colors when leaving animation pages
- original colors:
  - pad 2: red (hotcue color prev)
  - pad 3: green (hotcue color next)
  - pad 4: deck swatch color
  - pad 5/6: loop mode indicators
  - pad 7: effects toggle (yellow/dim)
