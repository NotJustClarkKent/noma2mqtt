# noma2mqtt

Control your NOMA iQ air purifier and ceiling fan from Home Assistant with fast, local control and always-current state. No cloud polling for controls.

noma2mqtt is a small service that talks to your NOMA iQ devices (they run on the Ayla platform) and shows them in Home Assistant through MQTT. Devices appear on their own thanks to MQTT Discovery.

- **Local first.** Commands and state changes travel over your home network. The device pushes its state to the service, so Home Assistant stays up to date without polling the cloud.
- **Cloud as backup.** The Ayla cloud is used to find your devices and fetch their local keys. It also carries commands if a device can't be reached locally.
- **Sensors via an opt-in cloud poll.** The devices never push passive sensor readings (PM2.5, filter life) over the local network, so those need an optional cloud poll.

## What you need

- Home Assistant with the [MQTT integration](https://www.home-assistant.io/integrations/mqtt/) set up.
- An MQTT broker, for example the Mosquitto add-on.
- A NOMA iQ app account (the email and password you use in the mobile app).
- A machine that runs Docker (or Portainer) and sits on the **same network as your devices**. See [Networking](#networking-read-this-first).
- Your own Ayla app ID and secret. See [Ayla app credentials](#ayla-app-credentials).

## Networking (read this first)

Most smart devices wait for you to call them. These ones work the other way around: noma2mqtt runs a small web server, and **the device connects back to it**. So the device must be able to reach the machine that runs noma2mqtt.

- Put the container on the same local network segment as the devices (same subnet or VLAN, with no router in between).
- Use `network_mode: host`, or a macvlan network. Docker's default bridge network hides the container behind its own private address, so the devices can't reach it. That setup will not work.
- `PORT` (default `8765`) is the port the devices connect to. Allow it through any firewall.
- `SERVER_BIND_ADDRESS` (default `0.0.0.0`, all interfaces) must include an interface the devices can reach. Don't set it to `127.0.0.1`.

## Set it up

1. In Home Assistant, make sure the MQTT integration is connected to your broker.
2. Create a `docker-compose.yml` (or a Portainer stack) like this, with your own values:

   ```yaml
   services:
     noma2mqtt:
       image: ghcr.io/notjustclarkkent/noma2mqtt:latest
       container_name: noma2mqtt
       restart: unless-stopped
       network_mode: host
       environment:
         AYLA_APP_ID: 'your-ayla-app-id'
         AYLA_APP_SECRET: 'your-ayla-app-secret'
         AYLA_EMAIL: 'clark@example.com'
         AYLA_PASSWORD: 'your-noma-iq-password'
         MQTT_BROKER_URL: 'mqtt://192.0.2.10:1883'
         MQTT_USERNAME: 'kal-el'
         MQTT_PASSWORD: 'your-mqtt-password'
         # Optional: fills in PM2.5 and filter sensors for the purifier
         CLOUD_TELEMETRY_POLL_ENABLED: 'true'
   ```

3. Start it with `docker compose up -d`.
4. Open Home Assistant. Your devices show up under **Settings > Devices & services > MQTT**.

The service also reads a `.env` file from its working directory if there is one. See [`.env.example`](.env.example).

## What you'll see in Home Assistant

Each device is added with the entities below. They are created automatically.

| Device               | Model       | Status    |
| -------------------- | ----------- | --------- |
| NOMA iQ Air Purifier | `AY008ESP1` | Supported |
| NOMA Ceiling Fan     | `AY028ESP1` | Supported |

Devices are matched on their `oem_model` and `model` values (`purifier-prod` and `ceiling-fan`). Anything else is ignored, and a warning is logged.

### Air purifier

- **Controls:** power (fan), night mode (switch), motor speed (400-1800 RPM), timer (0-480 min, raw value), purifier mode (0-3, raw value).
- **Sensors from the cloud poll:** PM2.5, filter life (%), replace filter, filter soon, ionizer, telemetry last synced. These need `CLOUD_TELEMETRY_POLL_ENABLED=true`.
- **Provisional raw sensors:** auto sensitivity, LED ring. Their meaning is unconfirmed.
- **Diagnostics:** firmware version, host MCU version, module status, purifier size.

### Ceiling fan

- **Controls:** fan power, fan speed (1-6), summer mode (downdraft) switch, light power, light brightness (0-100 %), light color index (1-5).
- **Diagnostics:** firmware version, MCU firmware version, WiFi RSSI.

Only the maximum light color index is unconfirmed; the real palette size may differ from 5.

## Troubleshooting

- **Device doesn't show up.** This is almost always networking. Check that the container uses `network_mode: host` (or macvlan), that it's on the same network as the device, and that `PORT` isn't blocked.
- **Still nothing.** Set `LOG_LEVEL=debug`, restart, and read the container logs.
- **"No profile found" in the logs.** The device model isn't supported yet.
- **Startup error about a missing variable.** The cloud settings must be a complete group. The message names the one that's missing.
- **No PM2.5 or filter sensors.** Turn on the cloud telemetry poll.
- **Health check.** `GET /api/v1/health` returns `{"status":"ok"}` when the service is up.

## Configuration reference

Everything is configured with environment variables. A DSN is the device's serial number, which the Ayla platform uses as its ID.

### Server

| Variable              | Default   | Purpose                                                            |
| --------------------- | --------- | ------------------------------------------------------------------ |
| `PORT`                | `8765`    | HTTP server listen port (device callbacks and `/api/v1`). 1-65535. |
| `SERVER_BIND_ADDRESS` | `0.0.0.0` | Bind address; must be reachable by the devices.                    |
| `LOG_LEVEL`           | `info`    | `trace`, `debug`, `info`, `warn`, `error`, `fatal`, or `silent`.   |

### Cloud

Discovers online devices and their LAN IPs from the Ayla cloud and fetches each device's LAN key. `AYLA_APP_ID`, `AYLA_APP_SECRET`, `AYLA_EMAIL`, and `AYLA_PASSWORD` are all required once any one is set.

| Variable          | Default                               | Purpose                                                                     |
| ----------------- | ------------------------------------- | --------------------------------------------------------------------------- |
| `AYLA_APP_ID`     | none                                  | Ayla OEM application ID. See [Ayla app credentials](#ayla-app-credentials). |
| `AYLA_APP_SECRET` | none                                  | Ayla OEM application secret.                                                |
| `AYLA_EMAIL`      | none                                  | NOMA iQ app account email.                                                  |
| `AYLA_PASSWORD`   | none                                  | NOMA iQ app account password.                                               |
| `AYLA_TARGET_DSN` | none                                  | Manage only this device; omit to manage every online device.                |
| `AYLA_USER_HOST`  | `https://user-field.aylanetworks.com` | Ayla auth host override.                                                    |
| `AYLA_ADS_HOST`   | `https://ads-field.aylanetworks.com`  | Ayla device/data host override.                                             |

### Cloud telemetry poll (opt-in)

| Variable                                | Default | Purpose                                                                                                              |
| --------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `CLOUD_TELEMETRY_POLL_ENABLED`          | `false` | `true` or `false`. Polls cloud `properties.json` for sensors the LAN never pushes. Requires the cloud path and MQTT. |
| `CLOUD_TELEMETRY_POLL_INTERVAL_MINUTES` | `60`    | Minutes between polls, one fetch per device per interval. Values below `5` are raised to `5`.                        |

### MQTT

MQTT is optional at the config level, but no Home Assistant entities are published without `MQTT_BROKER_URL`.

| Variable              | Default         | Purpose                                                                       |
| --------------------- | --------------- | ----------------------------------------------------------------------------- |
| `MQTT_BROKER_URL`     | none            | Broker URL, e.g. `mqtt://host:1883`.                                          |
| `MQTT_USERNAME`       | none            | Broker username.                                                              |
| `MQTT_PASSWORD`       | none            | Broker password.                                                              |
| `MQTT_CLIENT_ID`      | `noma2mqtt`     | MQTT client ID.                                                               |
| `MQTT_BASE_TOPIC`     | `noma2mqtt`     | Base topic: state at `<base>/<dsn>`, commands at `<base>/<dsn>/<entity>/set`. |
| `HA_DISCOVERY_PREFIX` | `homeassistant` | Home Assistant Discovery prefix.                                              |

## Ayla app credentials

`AYLA_APP_ID` and `AYLA_APP_SECRET` identify the NOMA iQ mobile app to the Ayla cloud. They are **not bundled or distributed** with this project, so you need to supply your own. The values are publicly searchable.

`AYLA_EMAIL` and `AYLA_PASSWORD` are your NOMA iQ app login, not a Canadian Tire website account.

## Development

Requires the Node.js version in [`.nvmrc`](.nvmrc). Supporting a new product means adding a device profile under `src/profile/`, not changing the protocol code.

```sh
npm ci
npm run dev      # run with file watching
npm run smoke    # lint, format check, typecheck, tests
npm run build    # bundle to dist/
```

### Device capture

`npm run capture -- <command>` is a development-only script (it is not part of the built image) that records what the Ayla cloud reports for one of your own devices, so a profile can be written from observed facts. It is read-only: it never writes to the device. It needs the four `AYLA_*` settings in `.env`; nothing else.

| Command                                | What it does                                                                                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor`                               | Shows the Node version and which `AYLA_*` settings are set (never their values), tests sign-in.                                                                                                    |
| `devices`                              | Lists the account's devices by number (ordered by DSN), with their names, model identifiers and whether each is supported. Device names are printed here and nowhere else.                         |
| `start --device <n> [--replace]`       | Saves a baseline for device `n` and lists existing profiles that fit it.                                                                                                                           |
| `diff --label "<action>" [--wait <s>]` | After you change something in the NOMA iQ app, records which properties changed.                                                                                                                   |
| `diff --idle [--wait <s>]`             | Watches with no action taken and remembers which properties move on their own, so later `diff` runs are not ended early by them.                                                                   |
| `report`                               | Prints the shareable capture: model identifiers, property metadata and labelled observations.                                                                                                      |
| `scan`                                 | Checks every commit on the branch, staged and unstaged changes, untracked files, file paths and the rendered report for your account's own identifiers and settings. Never prints a matched value. |

Captures are saved in `.captures/` (git-ignored) with string values reduced to a length and a salted hash. Output shows numbers and booleans, and strings only as type and length.

## License

MIT. See [`LICENSE.md`](LICENSE.md).

## Disclaimer

This project is not affiliated with or endorsed by Canadian Tire, NOMA, Ayla Networks, or Home Assistant. All trademarks belong to their respective owners. Use at your own risk.
