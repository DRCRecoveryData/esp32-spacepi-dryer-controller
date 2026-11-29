# Creality SpacePi Filament Dryer — ESPHome Controller

ESPHome firmware that replaces the stock display board of a Creality SpacePi (and similar PTC filament dryers) with an ESP32 Cheap Yellow Display (CYD, ESP32-2432S028R). Heater drive, fan PWM, touch UI and a Vercel-style web dashboard.

This started as an Arduino sketch. It was rewritten in ESPHome after the heater ran away and scorched the chamber: the old code sensed only the BME280 (mounted wherever it fits, not on the heater), never read the stock NTC, allowed a 65 °C target with a 67 °C cutoff and let manual PWM bypass the thermostat entirely. The current firmware is deliberately conservative and fails closed.

## Safety model

| Limit | NTC wired | BME280 only |
| :--- | :--- | :--- |
| Target range (UI clamp) | 35 – 55 °C | 35 – 48 °C |
| Duty cap | 25 % | 15 % (slow PWM, 1 s window) |
| Hard thermal cut | 58 °C | 52 °C |
| Rate limit | > 6 °C rise per minute, twice in a row → FAULT; ignored for the first 5 min of a run | same |
| Stuck sensor | no change (±0.1 °C) for 10 min while heating → FAULT | NTC only |
| Sensor missing | BME280 keeps running with the stricter column | BME missing → FAULT, heater off |
| Manual mode | 10 min auto-off, still bounded by the cut | same |
| Fan interlock | fan forced 100 % while heating | same |
| Cooldown purge | fan 100 % after stop until chamber ≤ 35 °C | same |

The controller reads the stock NTC on GPIO35 when it is wired. If the NTC is absent, floating or out of range, it falls back to the BME280 with the reduced limits above — slower drying, but it still runs without the extra thermistor.

Any fault latches: heater off, fan on, red bar on the TFT and the web UI. Clear it by pressing Stop, then Start.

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

The 58 °C cut and 25 % duty cap are what keep a marginal triac/opto setup from cooking itself. Do not raise them to chase faster drying — that is exactly how the burn smell happened.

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

## Use

- **TFT**: chamber temp, target, RH, NTC, duty, fan; START / STOP / FAN buttons along the bottom; red FAULT bar with the reason.
- **Web**: `http://192.168.1.7/` — same controls, mode segment (Timer / Humidity / Manual), steppers, fan slider, manual-duty slider capped at 25 %, live values over `/events`. Hard-reload (Ctrl+F5) after a firmware update that changes the CSS/JS.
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
- The heater cuts **3 °C below the set target**. The BME280 sits in the fan stream off the element, so while the triac fires it reads the exhaust slug and keeps climbing ~2.7 °C after the cut as the chamber air mixes. Measured peak ≈ cut + 2.7 °C, nearly independent of approach duty, so cutting early is what parks the peak at the target instead of above it. At a 48 °C setting the chamber cycles 43 – 47.5 °C.
- The 10 kΩ/100 kΩ NTC assumption is the common SpacePi part but not verified against every revision — read `Chamber NTC` in the web UI at room temperature before the first real dry run.
- NTC pin floating or unwired reads > 120 °C; the controller then switches to BME280-only limits (`BME ONLY` on the TFT, `bme only` in the web UI). Wire the divider and the tighter limits lift automatically on the next reading.
- BME280 and NTC disagreeing is normal (different spots). The controller uses the **higher** of the two as chamber temperature.
- The TFT runs on `mipi_spi` (`model: ESP32-2432S028`), not `ili9xxx`: the CYD has no PSRAM, and `ili9xxx` wants a 153 kB full frame buffer that fails to allocate on boot (`display is marked FAILED` → backlit white panel). `mipi_spi` pages a ~19 kB buffer instead.
- Touch on this panel needs `transform: swap_xy: true` — the XPT2046 axes follow the 240×320 glass, the UI is drawn 320×240. Do **not** set `interrupt_pin`: GPIO36 is input-only with no pull-up, and the PENIRQ edge stormed the interrupt controller and starved the main loop (web/API died while WiFi stayed up). 50 ms polling works fine.