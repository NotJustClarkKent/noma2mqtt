# NOMA Ceiling Fan

Hardware notes for this profile. The entities live in `profile.ts`, the matched models in `identities.ts`.

## LAN vs cloud

- LAN-capable: uses the same Ayla LAN session, cloud seed, and optimistic echo as the purifier. No entity is cloud-only.

## Events

- Integer setpoints (`fan_speed`, `light_rating`, `light_color_index`) are validated or clamped only while the matching `*_control` is on. While off, the device echoes back any written value verbatim, so ranges cannot be probed by writing while off.
- `fan_speed` keeps its level while the fan is off.

## Values

- `fan_speed`: discrete levels `1`–`6`.
- `fan_direction`: `1` = summer (downdraft). `0` = winter (reverse) is inferred, not verified.
- `light_rating`: brightness `0`–`100`.
- `light_color_index`: index into a fixed color palette. The device has no RGB property; the NOMA app's color picker maps to this index.
- Fan and light are separate raw entities (on/off plus a `number` per attribute). Idiomatic HA `fan`/`light` cards would need multi-attribute discovery support.
- Ignored properties: `firedome_*` (embedded security agent), `light_name`, `voice_data`.

## Unconfirmed

- `light_color_index` palette size and index-to-color mapping ([#4](https://github.com/NotJustClarkKent/noma2mqtt/issues/4)).
