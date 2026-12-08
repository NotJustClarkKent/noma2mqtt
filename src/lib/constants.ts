/** Log field paths that may hold secrets; redacted from every record so credentials are never emitted. */
export const LOGGER_REDACTED_PATHS = [
  'password',
  'lanip_key',
  'app_secret',
  '*.password',
  '*.lanip_key',
  '*.app_secret',
  'access_token',
  'refresh_token',
  '*.access_token',
  '*.refresh_token',
];

/** The URI path the controller advertises in local_reg and hosts its device-facing routes under. */
export const LAN_LOCAL_URI = '/local_lan';

/** Device-facing route paths (the device is the HTTP client that calls these). */
export const LAN_ROUTE_KEY_EXCHANGE = '/key_exchange.json';
export const LAN_ROUTE_COMMANDS = '/commands.json';
export const LAN_ROUTE_DATAPOINT = '/property/datapoint.json';
export const LAN_ROUTE_DATAPOINT_ACK = '/property/datapoint/ack.json';
export const LAN_ROUTE_STATUS = '/status.json';

/** Keep-alive cadence: refresh the registration at keep_alive/3 (device timeout is keep_alive). */
export const LAN_KEEP_ALIVE_DIVISOR = 3;

/** Handshake protocol gate — the device requires proto == 1 && ver == 1. */
export const LAN_PROTO = 1;
export const LAN_VER = 1;

/** random_2 is a 16-char [A-Za-z0-9] token the controller generates for the handshake. */
export const LAN_RANDOM_LENGTH = 16;
export const LAN_RANDOM_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** commands.json poll status: 200 when nothing more is queued; 425 before a session is active. */
export const LAN_COMMANDS_STATUS_DONE = 200;
export const LAN_COMMANDS_STATUS_MORE = 206;
export const LAN_COMMANDS_STATUS_NOT_READY = 425;

export const LAN_COMMAND_ID_LENGTH = 8;

/** LAN State Machine states */
export const LAN_STATE_REGISTERING = 'Registering';
export const LAN_STATE_AWAITING_HANDSHAKE = 'AwaitingHandshake';
export const LAN_STATE_ACTIVE = 'Active';
export const LAN_STATE_LAN_FAILED = 'LanFailed';
export const LAN_STATE_OFFLINE_ON_LAN = 'OfflineOnLan';

/** How many consecutive session failures before triggering a lan_key invalidate/refetch. */
export const LAN_CONSECUTIVE_FAILURES_THRESHOLD = 3;
export const LAN_OFFLINE_RETRY_INTERVAL = 30000;
export const LAN_DISCOVERY_REFRESH_DEBOUNCE = 5000;

/** Transport Selection sources */
export const TRANSPORT_SOURCE_LAN = 'LAN';
export const TRANSPORT_SOURCE_CLOUD = 'Cloud';

/** Ayla auth (user) host — sign_in / refresh / sign_out. */
export const CLOUD_USER_HOST = 'https://user-field.aylanetworks.com';
/** Ayla device/data (ads) host — devices, properties, lan.json. */
export const CLOUD_ADS_HOST = 'https://ads-field.aylanetworks.com';

export const CLOUD_PATH_SIGN_IN = '/users/sign_in.json';
export const CLOUD_PATH_REFRESH = '/users/refresh_token.json';
export const CLOUD_PATH_SIGN_OUT = '/users/sign_out.json';
export const CLOUD_PATH_DEVICES = '/apiv1/devices.json';
/** lan.json path template — call with the DSN. */
export const CLOUD_PATH_LAN = (dsn: string) => `/apiv1/dsns/${dsn}/lan.json`;
/** properties.json path template — call with the DSN; returns the full property snapshot. */
export const CLOUD_PATH_PROPERTIES = (dsn: string) => `/apiv1/dsns/${dsn}/properties.json`;
/** properties datapoints.json template — call with DSN and property name. */
export const CLOUD_PATH_DATAPOINT = (dsn: string, name: string) =>
  `/apiv1/dsns/${dsn}/properties/${name}/datapoints.json`;

/** TTL for coordinator pending command ACKs in milliseconds. */

/** All ads calls authenticate with this scheme (NOT Bearer). */
export const CLOUD_AUTH_SCHEME = 'auth_token';

/** Default MQTT base topic; per-device state at `<base>/<dsn>`, commands at `<base>/<dsn>/<entity>/set`. */
export const MQTT_BASE_TOPIC = 'noma2mqtt';
/** HA MQTT Discovery prefix — configs published under `<prefix>/<component>/<node>/<object>/config`. */
export const HA_DISCOVERY_PREFIX = 'homeassistant';
/** HA platforms that read state from `state_value_template`; others (sensor/switch/…) use `value_template`. */
export const HA_STATE_VALUE_TEMPLATE_COMPONENTS = new Set(['fan', 'light']);
/** Availability payloads on `<base>/<dsn>/availability`. */
export const MQTT_PAYLOAD_ONLINE = 'online';
export const MQTT_PAYLOAD_OFFLINE = 'offline';

/** Bridge availability sub-topic relative to base topic. */
export const MQTT_BRIDGE_AVAILABILITY_TOPIC = 'bridge/availability';
/** Suffix appended to state topics to form the command topic. */
export const MQTT_COMMAND_SUFFIX = '/set';
/** Default MQTT Quality of Service. */
export const MQTT_QOS_DEFAULT = 1;

/** Verified safe ranges for device controls */
export const PROFILE_MOTOR_SPEED_MIN = 400;
export const PROFILE_MOTOR_SPEED_MAX = 1800;
export const PROFILE_MOTOR_SPEED_STEP = 50;

export const PROFILE_TIMER_MIN = 0;
export const PROFILE_TIMER_MAX = 480;
export const PROFILE_TIMER_STEP = 5;

export const PROFILE_PURIFIER_MODE_MIN = 0;
export const PROFILE_PURIFIER_MODE_MAX = 3;
export const PROFILE_PURIFIER_MODE_STEP = 1;

export const PROFILE_CEILING_FAN_SPEED_MIN = 1;
export const PROFILE_CEILING_FAN_SPEED_MAX = 6;
export const PROFILE_CEILING_FAN_SPEED_STEP = 1;

export const PROFILE_CEILING_FAN_LIGHT_RATING_MIN = 0;
export const PROFILE_CEILING_FAN_LIGHT_RATING_MAX = 100;
export const PROFILE_CEILING_FAN_LIGHT_RATING_STEP = 1;

export const PROFILE_CEILING_FAN_COLOR_INDEX_MIN = 1;
/** Provisional ceiling fan color index maximum. The exact palette size is unconfirmed. */
export const PROFILE_CEILING_FAN_COLOR_INDEX_MAX = 5;
export const PROFILE_CEILING_FAN_COLOR_INDEX_STEP = 1;

/** Cloud Telemetry limits and sync property */
export const CLOUD_TELEMETRY_MIN_INTERVAL_MINUTES = 5;
export const CLOUD_TELEMETRY_DEFAULT_INTERVAL_MINUTES = 60;
export const CLOUD_TELEMETRY_SYNCED_AT_PROP = '__telemetry_synced_at';

/** Sub-topic for telemetry availability; full topic is `<baseTopic>/<dsn>/telemetry_availability`. */
export const MQTT_TELEMETRY_AVAILABILITY_SUBTOPIC = 'telemetry_availability';

export const AYLA_BASE_TYPES = ['boolean', 'integer', 'string', 'decimal'] as const;
export type AylaBaseType = (typeof AYLA_BASE_TYPES)[number];
