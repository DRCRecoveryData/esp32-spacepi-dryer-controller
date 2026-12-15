# Creality SpacePi Filament Dryer — ESPHome Controller

ESPHome firmware that replaces the stock display board of a Creality SpacePi (and similar PTC filament dryers) with an ESP32 Cheap Yellow Display (CYD, ESP32-2432S028R). Heater drive, fan PWM, touch UI and a Vercel-style web dashboard.

This started as an Arduino sketch. It was rewritten in ESPHome after the heater ran away and scorched the chamber: the old code sensed only the BME280 (mounted wherever it fits, not on the heater), never read the stock NTC, allowed a 65 °C target with a 67 °C cutoff and let manual PWM bypass the thermostat entirely. The current firmware is deliberately conservative and fails closed.

## Safety model

| Limit | NTC wired | BME280 only |
| :--- | :--- | :--- |
| Target range (UI clamp) | 35 – 55 °C | 35 – 75 °C *(fork: 35 – 48 °C upstream)* |
| Duty cap | 25 % | 40 % *(fork: 15 % upstream)* |
| Hard thermal cut | 58 °C | 78 °C *(fork: 52 °C upstream)* |
| Rate limit | > 6 °C rise per minute, twice in a row → FAULT; ignored for the first 5 min of a run | > 12 °C rise per minute, twice in a row → FAULT; ignored for the first 10 min of a run *(fork)* |
| Stuck sensor | no change (±0.1 °C) for 10 min while heating → FAULT | NTC only |
| Sensor missing | BME280 keeps running with the stricter column | BME missing → FAULT, heater off |
| Manual mode | 10 min auto-off, still bounded by the cut | same |
| Fan interlock | fan forced 100 % while heating | same |
| Cooldown purge | fan 100 % after stop until chamber ≤ 35 °C | same |

The controller reads the stock NTC on GPIO35 when it is wired. If the NTC is absent, floating or out of range, it falls back to the BME280 with the reduced limits above — slower drying, but it still runs without the extra thermistor.

Any fault latches: heater off, fan on, red bar on the TFT and the web UI. Clear it by pressing Stop, then Start.

> **Read [Changes in this fork](#changes-in-this-fork-2026-12-16) before using the BME280-only column at 75 °C.** The upstream firmware deliberately capped that column at 48 °C / 15 % duty / 52 °C cut after a burn incident. This fork raises it for a specific, measured reason — and leaves the NTC column exactly as upstream had it.

## Changes in this fork (2026-12-16)

Developed on a live SpacePi whose **stock NTC is not connected** (the divider is open, so the pin reads ~230 °C and the controller therefore always runs the BME280-only column).

| # | Change | Why |
| :--- | :--- | :--- |
| 1 | **BME280-only column** raised: target ≤ 75 °C, duty cap 40 %, hard cut 78 °C | The upstream BME-only cap (48 °C / 15 % / 52 °C) is well below the ABS-GF drying profile (Creality material DB: 75 °C for 8 h; filament spec 70–80 °C), so ABS-GF could never be dried properly. The control loop is still closed-loop on the BME280: duty is capped, the thermal cut is 78 °C, a lost BME280 raises `SENSOR LOST` → heater off, and the fan is forced 100 % while heating. |
| 2 | **NTC column left untouched** (55 °C / 58 °C cut / 25 % duty / 6 °C per min rate limit / 5 min warm-up) | A unit with a working thermistor keeps the full upstream safety envelope. Only the BME-only path is relaxed, and only because that path has no thermistor to protect. |
| 3 | **Rate limit and warm-up made per-column** (BME-only 12 °C/min, 10 min warm-up; NTC 6 °C/min, 5 min) | The 48 → 75 °C climb needs a slower rate police and a longer warm-up grace; the NTC path must not inherit the looser values. |
| 4 | **`api.reboot_timeout: 0s`** | ESPHome reboots the ESP32 after 15 minutes without a connected native-API client. On a long drying cycle that watchdog reset the timer, so the cycle restarted from room temperature and never reached its target. |
| 5 | **`ota: - platform: web_server`** (in addition to the native `esphome` platform) | The unit already ran ESPHome but its `ota_password` was unknown, so no native OTA was possible. The web platform exposes `POST /update` on the dashboard, which accepts a firmware upload from any LAN client without a password. Keep the native platform for `esphome run --device`. |
| 6 | **iOS Safari dashboard fix** (viewport meta + zoom fallback + container query) | The ESPHome `web_server` v2 index shell carries **no `<meta name="viewport">`** — the stock ESPHome dashboard injects that tag from its own JavaScript, and this fork replaces that JavaScript with the custom dashboard in `ui/`. Without the tag iOS Safari falls back to a 980 px layout viewport and scales the whole page down, so the dashboard renders tiny inside a narrow column on a phone. `ui/dryer.js` now injects the tag and, if the browser still uses the wide fallback viewport, zooms the page back onto the phone's real pixel width. The mobile layout moved from `@media (max-width: 640px)` to `@container content (max-width: 640px)` so it stays correct on the zoomed page. |
| 7 | **`safe_mode.boot_is_good_after: 10s`** | The ESP-IDF bootloader runs a freshly flashed app in the `ESP_OTA_IMG_PENDING_VERIFY` state and **rolls back to the previous app as soon as that app resets**. ESPHome's default confirmation window is 60 s, so a new firmware that reset inside that window was always rolled back and the unit silently kept running the old image (symptom: an update appears to succeed, then the device comes back on the old dashboard). Confirming after 10 s makes the update stick. |

### Measured on the development unit

Target 75 °C, Timer mode, 8 h, ABS-GF, BME280-only (NTC open):

| Observation | Result |
| :--- | :--- |
| Chamber temperature | 69 – 72 °C once settled (target 75 °C) |
| Heater duty at steady state | 0 % — the fan alone holds the setpoint |
| Relative humidity | 25 % → 4 % |
| Uptime | 9 122 s with no reboot (the old build rebooted every ~900 s) |
| Faults | none (`Fault` empty, `BME ONLY` on the TFT) |
| Cycle end | `TIMER END` at the 8 h mark |

## Hardware

- ESP32-2432S028R (CYD 2.8", ILI9341 240×320 + XPT2046)
- BME280 on the I2C header
- Stock NTC thermistor (usually 100 kΩ, β3950) — optional; without it the firmware runs BME280-only throttled
- EL3063 optocoupler driving the stock triac, heater on GPIO17
- Fan MOSFET on GPIO16 (5 kHz PWM)

### Wiring notes

| Signal | GPIO | Notes |
| :--- | :--- | :--- |
| Heater / EL3063 | 17 | **Active-HIGH to pin 1 (anode)**. Lift pin 1 off the stock 5 V pad first — the 3.3 V ESP32 output cannot fully turn the opto off against the stock pull-up. Pin 2 (cathode) to GND through a **220 – 330 Ω series resistor**. Add a 10 kΩ pulldown from GPIO17 to GND so the gate is low while the ESP32 boots. |
| Fan PWM | 16 | 5 kHz to the fan MOSFET gate |
| NTC | 35 | Divider: 3V3 → 10 kΩ → GPIO35 → NTC → GND. NTC to GND with the 10 kΩ pull-up. If your board's NTC is not 100 kΩ/β3950, change `reference_resistance` / `b_constant` in `dryer.yaml`. |
| I2C | 27 / 22 | SDA / SCL, BME280 at 0x76 |
| TFT | 15 / 2 / 14 / 13 / 12 / 21 | CS / DC / CLK / MOSI / MISO / backlight |
| Touch | 33 / 36 / 25 / 32 / 39 | CS / IRQ / CLK / MOSI / MISO |

The 58 °C cut and 25 % duty cap are what keep a marginal triac/opto setup from cooking itself. Do not raise them to chase faster drying — that is exactly how the burn smell happened. The raised limits in this fork apply **only** to the BME280-only column, where there is no thermistor at all, and the hard cut stays in place at 78 °C.

If your unit *has* a working NTC, leave the NTC column alone and keep the target at or below 55 °C: the UI slider goes to 75 °C because the BME-only column needs it, but the firmware clamps the NTC path to 55 °C / 25 % duty internally.

## Install

1. Copy `secrets.example.yaml` to `secrets.yaml` and fill Wi-Fi + generated keys:
   ```
   openssl rand -base64 32   # api_encryption_key
   openssl rand -hex 12      # ota_password
   openssl rand -hex 8       # wifi_ap_password
   ```
2. Set `static_ip` / `gateway_ip` in the `substitutions:` block (`192.168.1.7` by default).
3. First flash must be over USB — ESPHome cannot push to the stock firmware:
   ```
   esphome run dryer.yaml
   ```
4. After that, updates are OTA:
   ```
   esphome run dryer.yaml --device 192.168.1.7
   ```
5. **If the unit already runs ESPHome but the `ota_password` is unknown**, upload the firmware through the web dashboard instead — `POST /update` accepts the OTA image without a password:
   ```
   esphome compile dryer.yaml
   curl -F "update=@.esphome/build/spacepi/build/firmware.ota.bin" http://192.168.1.7/update
   ```
   The device answers `Update Successful!` and reboots into the new build. `secrets.yaml` is git-ignored and must never be committed.

## Use

- **TFT**: chamber temp, target, RH, NTC, duty, fan; START / STOP / FAN buttons along the bottom; red FAULT bar with the reason.
- **Web**: `http://192.168.1.7/` — same controls, mode segment (Timer / Humidity / Manual), steppers, fan slider, manual-duty slider capped at 40 % (25 % on the NTC path), live values over `/events`. Hard-reload (Ctrl+F5) after a firmware update that changes the CSS/JS.
- **Timer mode**: dry for the set hours.
- **Humidity mode**: stop when chamber RH ≤ target.
- **Manual mode**: fixed duty, 10 min auto-off.

## Files

```
dryer.yaml            ESPHome config (control loop, limits, TFT)
ui/dryer.css          Vercel-style dark theme
ui/dryer.js           dashboard logic, SSE + REST against web_server v2
fonts/Roboto-Regular.ttf
secrets.example.yaml
```

## Notes

- `esphome compile dryer.yaml` from this directory; the web UI files are compiled into the firmware, so changing `ui/` requires a rebuild.
- The heater cuts **3 °C below the set target**. The BME280 sits in the fan stream off the element, so while the triac fires it reads the exhaust slug and keeps climbing ~2.7 °C after the cut as the chamber air mixes. Measured peak ≈ cut + 2.7 °C, nearly independent of approach duty, so cutting early is what parks the peak at the target instead of above it. At a 48 °C setting the chamber cycles 43 – 47.5 °C; on the BME-only path of this fork a 75 °C setting cycles 69 – 72 °C.
- The 10 kΩ/100 kΩ NTC assumption is the common SpacePi part but not verified against every revision — read `Chamber NTC` in the web UI at room temperature before the first real dry run.
- NTC pin floating or unwired reads > 120 °C; the controller then switches to BME280-only limits (`BME ONLY` on the TFT, `bme only` in the web UI). Wire the divider and the tighter limits lift automatically on the next reading.
- BME280 and NTC disagreeing is normal (different spots). The controller uses the **higher** of the two as chamber temperature.
- The TFT runs on `mipi_spi` (`model: ESP32-2432S028`), not `ili9xxx`: the CYD has no PSRAM, and `ili9xxx` wants a 153 kB full frame buffer that fails to allocate on boot (`display is marked FAILED` → backlit white panel). `mipi_spi` pages a ~19 kB buffer instead.
- Touch on this panel needs `transform: swap_xy: true` — the XPT2046 axes follow the 240×320 glass, the UI is drawn 320×240. Do **not** set `interrupt_pin`: GPIO36 is input-only with no pull-up, and the PENIRQ edge stormed the interrupt controller and starved the main loop (web/API died while WiFi stayed up). 50 ms polling works fine.
- The controller compares the chamber temperature to the *higher* of BME280 and NTC, so a missing NTC (reading ~230 °C) is rejected as out of range and the BME-only column takes over.

## Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| A firmware update reports success, but the unit keeps serving the **old** dashboard / old behaviour and reboots ~25 s after every boot | The bootloader rolled the update back: a freshly flashed app runs as `ESP_OTA_IMG_PENDING_VERIFY`, and if it resets before it is confirmed the bootloader boots the previous app again. The log shows `OTA rollback detected! Rolled back from partition 'app1'` / `The device reset before the boot was marked successful`. | `safe_mode: boot_is_good_after: 10s` — confirms the app before the bootloader can roll it back. |
| The dashboard is tiny inside a narrow column when opened on an iPhone | The `web_server` v2 index shell has no `<meta name="viewport">` and the stock dashboard that would inject it is replaced by `ui/dryer.js`. iOS Safari then uses a 980 px layout viewport and scales the page down. | `ui/dryer.js` injects the viewport meta tag and applies a zoom fallback; `ui/dryer.css` uses a container query so the mobile layout survives the zoom. Both are compiled into the firmware — a rebuild is required. |
| `Chamber NTC` reads ~230 °C and the web UI shows `bme only` | The stock NTC is not connected (open divider). Expected on units without a thermistor; the controller runs the BME280-only column. | Optional: wire the NTC divider. The tighter NTC column lifts automatically on the next reading. |
| `Fault` shows `BME LOST` right after a boot | `Start` was pressed before the BME280 published its first reading. | Wait ~10 s after boot before pressing `Start`. |

