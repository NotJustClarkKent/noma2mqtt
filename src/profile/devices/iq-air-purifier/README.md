# NOMA iQ Air Purifier

Hardware notes for this profile. The entities live in `profile.ts`, the matched models in `identities.ts`.

## LAN vs cloud

- LAN-capable: the bridge holds an Ayla LAN session and writes commands over it.
- Over LAN the device pushes only control datapoints: `power_prop`, `nightMode_prop`, `purifierMode_prop`, `motorSpeed_prop`.
- Sensor telemetry never crosses LAN, even right after the device reads a new value, and the firmware has no LAN read request. `iaq_PMtwo_prop` (PM2.5) and `filterUsed_prop` (filter life) are verified cloud-only. Entities marked `source: 'cloud'` refresh only through the cloud telemetry poll.

## Events

- Push on change only, one property per POST, as a flat `{ name, value }` object. An idle device sends nothing.
- Commanded writes are applied but not echoed: no datapoint push and no ack. The bridge publishes the commanded state itself.
- In auto mode the device pushes `purifierMode_prop` and `motorSpeed_prop` as it ramps in response to air quality.

## Values

- `purifierMode_prop`: `0` auto/off, `1`–`3` fan speeds.
- `motorSpeed_prop`: the device reports measured RPM (observed `700` / `1200` / `1800` at speeds 1–3), not the setpoint.

## Unconfirmed

- `autoSensitivity_prop` and `ledRing_prop`: read-only until their ranges are verified ([#3](https://github.com/NotJustClarkKent/noma2mqtt/issues/3)).
