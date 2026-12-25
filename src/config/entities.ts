/**
 * Entity IDs for vacuum, locks, doors, robot maps, and transit.
 * Set these to match your Home Assistant entity_ids so the vacuum card (Office) and room cleaning toggles appear.
 */

import type { HassEntities } from '../types';

/** Vacuum robot entity (e.g. vacuum.rober2). */
export const VACUUM_ENTITY = 'vacuum.rober2';

/** Robot vacuum battery sensor. */
export const VACUUM_BATTERY_SENSOR = 'sensor.rober2_battery';

/** Robot cleaning progress sensor. */
export const VACUUM_CLEANING_PROGRESS_SENSOR = 'sensor.rober2_cleaning_progress';

/** Robot current room (input_text). */
export const VACUUM_CURRENT_ROOM_INPUT = 'input_text.rober2_current_room';

/** Robot current room (sensor). */
export const VACUUM_CURRENT_ROOM_SENSOR = 'sensor.rober2_current_room';

/** Robot map camera (live map image; in your HA this is image.rober2_rooftop). */
export const VACUUM_MAP_IMAGE_ENTITY = 'image.rober2_rooftop';

/** Raw apartment lock command target. State truth comes from APARTMENT_LOCK_ENTITY. */
export const FRONT_DOOR_LOCK_ENTITY = 'lock.yale_bt';
/** The other transport for the same physical apartment lock. Never a building door. */
export const APARTMENT_LOCK_CLOUD_ENTITY = 'lock.yale';
/** LockHealth arbitrates the Yale twins; displays and toggle intent share this state. */
export const APARTMENT_LOCK_ENTITY = 'sensor.apartment_lock';

/**
 * Template: any apartment entry door open (OR of physical contacts).
 * Prefer this everywhere the UI shows a single “apartment door” state.
 */
export const APARTMENT_DOOR_OPEN_ENTITY = 'binary_sensor.apartment_door_open';

/** Single contact fallback when the template entity is not in the registry. */
export const YALE_DOOR_CONTACT_ENTITY = 'binary_sensor.yale_door';
/** Who or what last operated the lock: a keypad name, 'Manual Unlock' from the inside, 'Auto Lock'. */
export const YALE_OPERATOR_ENTITY = 'sensor.yale_operator';

/**
 * Hallway room tile: combined template first, then legacy single Yale contact.
 */
export function resolveHallwayDoorSensorId(entities: HassEntities | undefined): string | null {
  if (!entities) return null;
  if (entities[APARTMENT_DOOR_OPEN_ENTITY]) return APARTMENT_DOOR_OPEN_ENTITY;
  if (entities[YALE_DOOR_CONTACT_ENTITY]) return YALE_DOOR_CONTACT_ENTITY;
  return null;
}

/** Input boolean: robot automation paused. */
export const ROBOT_PAUSED_BOOLEAN_ENTITY = 'input_boolean.rober2_automation_paused';

/** Input boolean: robot enabled/disabled. */
export const ROBOT_ENABLED_BOOLEAN_ENTITY = 'input_boolean.rober2_enabled';

/** Input text: robot pause reason. */
export const ROBOT_PAUSE_REASON_ENTITY = 'input_text.rober2_pause_reason';

/** Input text: milestone cleaning narrative (human-readable; updated by automation, not per-percent). */
export const ROBOT_CLEANING_NARRATIVE_ENTITY = 'input_text.rober2_cleaning_narrative';

/** Prefix for per-room cleaning toggles (e.g. input_boolean.rober2_clean_kitchen). Room toggle ID = prefix + area (e.g. rober2_clean_bathroom). */
export const ROBOT_CLEAN_PREFIX = 'input_boolean.rober2_clean_';

/** Kitchen cleaning toggle (cook area). */
export const ROBOT_CLEAN_KITCHEN_1 = 'input_boolean.rober2_clean_kitchen';

/** Kitchen cleaning toggle (dining area). */
export const ROBOT_CLEAN_KITCHEN_2 = 'input_boolean.rober2_clean_kitchen_2';

/** Transit refresh button entity. */
export const TRANSIT_REFRESH_BUTTON = 'input_button.transit_refresh';

/** Transit last updated sensor. */
export const TRANSIT_LAST_UPDATED_SENSOR = 'sensor.transit_last_updated';

/**
 * Bedroom bedside occupancy sensors with display metadata for overview + timeline UI.
 * Each side's Withings sleep mat stays the canonical entity (selector rows + timelines);
 * `witnessEntityIds` are extra fast/local witnesses (ESPHome pressure strip, installed
 * 2026-08-12) OR'd into that side's occupancy display. Additive only — a witness may
 * assert presence, never absence: this display's own rule still lets the mat alone decide
 * "bed empty". The backend's own rule no longer matches — it was reversed 2026-08-31
 * (mikkel_sleep_mode's bed-empty release) to require the strip explicitly "off" too,
 * not mats-only as before. The bed's sole occupant doesn't always sleep left, so each
 * side maps to its own strip zone (`_left` / `_right`) rather than
 * sharing one. The whole-bed aggregate (`_either`) used to stand in on the left side
 * for the then-unvalidated `_right` zone; dropped as redundant now that `_right` has
 * its own live validation (2026-08-30: raw pressure tracked right-side occupancy
 * cleanly while `_left` stayed near 0%, confirming `_right` is trustworthy on its own).
 */
export const BEDROOM_BED_OCCUPANCY_SENSORS: ReadonlyArray<{
  /** Withings sleep mat — the per-side entity shown in the selection modal and timeline. */
  entityId: string;
  side: string;
  /** Additional occupied-only witnesses OR'd into this side (may be empty). */
  witnessEntityIds: readonly string[];
}> = [
  {
    entityId: 'binary_sensor.left_bedside',
    side: 'Left side',
    witnessEntityIds: ['binary_sensor.bed_presence_6b9c94_bed_occupied_left'],
  },
  {
    entityId: 'binary_sensor.right_bedside',
    side: 'Right side',
    witnessEntityIds: ['binary_sensor.bed_presence_6b9c94_bed_occupied_right'],
  },
];

// --- Washer (guest bathroom; matches AppDaemon / backend entity_ids) ---

/** Washer state sensor (Off, Running, Paused, Unemptied, Emptied). */
export const WASHER_STATE_ENTITY = 'sensor.washer_state';

/** Confirmed programme; the classifier's guess is confirmed or corrected here. */
export const WASHER_PROGRAMME_SELECT = 'input_select.washer_confirmed_programme';

/** Temperature of the confirmed programme; its options narrow to that programme's own values. */
export const WASHER_TEMPERATURE_SELECT = 'input_select.washer_temperature';

/** Spin speed of the confirmed programme; its options narrow to that programme's own values. */
export const WASHER_SPIN_SELECT = 'input_select.washer_spin_speed';

/** Soak option, for the programmes that support it. */
export const WASHER_SOAK_BOOLEAN = 'input_boolean.washer_option_soak';

/** Kort (Miele's shorter wash), for the programmes that offer it. */
export const WASHER_SHORT_BOOLEAN = 'input_boolean.washer_option_short';

/** Announce when finished. */
export const WASHER_ANNOUNCE_BOOLEAN = 'input_boolean.washer_announce';

/** Press when the drum is emptied (or aired, after a drum clean). */
export const WASHER_EMPTIED_BUTTON = 'input_button.washer_emptied';

// --- Dryer (guest bathroom; matches AppDaemon / backend entity_ids) ---

/** Dryer state sensor (Off, Running, Paused, Unemptied, Emptied). */
export const DRYER_STATE_ENTITY = 'sensor.dryer_state';

/** Programme selector on the panel. */
export const DRYER_PROGRAMME_SELECT = 'input_select.dryer_programme';

/** Dryness / result (when the programme supports it). */
export const DRYER_DRYNESS_SELECT = 'input_select.dryer_dryness';

/** Skåne + (when applicable). */
export const DRYER_SKANE_PLUS_BOOLEAN = 'input_boolean.dryer_skane_plus';

/** Duration for “Varm luft” only. */
export const DRYER_TIME_MINUTES_SELECT = 'input_select.dryer_time_minutes';

/** Announce when finished. */
export const DRYER_ANNOUNCE_BOOLEAN = 'input_boolean.dryer_announce';

/** Press when the drum is emptied. */
export const DRYER_EMPTIED_BUTTON = 'input_button.dryer_emptied';

// --- Dishwasher (kitchen; matches AppDaemon / backend entity_ids) ---

/** Dishwasher state sensor (Off, Running, Paused, Unemptied, Emptied). */
export const DISHWASHER_STATE_ENTITY = 'sensor.dishwasher_state';

/** The state sensor's persisted mirror, which the card falls back to while the sensor has no usable state. */
export const DISHWASHER_STATE_SELECT = 'input_select.dishwasher_state';

/** Confirmed programme; the classifier's guess is confirmed or corrected here. */
export const DISHWASHER_PROGRAMME_SELECT = 'input_select.dishwasher_confirmed_programme';

/** Express option (Yes or No), for the programmes that have it. */
export const DISHWASHER_SHORT_SELECT = 'input_select.dishwasher_short';

/** On while a delay-start timer counts down. */
export const DISHWASHER_TIMER_SENSOR = 'binary_sensor.dishwasher_timer';

/** Announce when finished. */
export const DISHWASHER_ANNOUNCE_BOOLEAN = 'input_boolean.dishwasher_announce';

/** Press when the dishwasher is emptied. */
export const DISHWASHER_EMPTIED_BUTTON = 'input_button.dishwasher_emptied';

// --- Portable air conditioner (Midea porta split; seasonal, lives in the bedroom) ---
// The device has no HA area assigned, so it is surfaced via these explicit ids rather than
// the area-derived `climate.{area}_thermostat` convention (that one is the bedroom's
// underfloor heating). When the unit is stored away / unplugged the climate entity reports
// `unavailable`, which is how the dashboard auto-hides the card and the bedroom cooling badge.

/** Main climate entity for the portable AC (mode, target temp, fan, swing). */
export const AC_THERMOSTAT_ENTITY = 'climate.air_conditioner_thermostat';

/** Rich device status; attributes expose outdoor_temperature (bathroom/condenser side) and pmv (comfort). */

/** Live power draw in W. */

/** Window that must be OPEN while cooling, so the condenser (in the bathroom) can vent its heat. */
export const AC_VENT_WINDOW_SENSOR = 'binary_sensor.bathroom_window_contact';

/**
 * Bathroom room temperature — the room the condenser vents into. Shown on the card so you can
 * see if the bathroom is overheating. (Use this real room temp, NOT the AC's `outdoor_temperature`
 * attribute, which is the condenser unit's own sensor and reads hotter than the room.)
 */

/**
 * Room temperature shown on the card. The AC's own `current_temperature` is its intake-air
 * sensor (reads ~2° cold while cooling, so target can look like "heating"). Use a combined
 * bedroom reading instead — a min_max(median) helper over the 1.5m wall, floor and ceiling
 * sensors (median rejects the noisy ceiling/presence sensor). Falls back to the AC's own
 * reading if the combined sensor is ever unavailable.
 */
export const AC_ROOM_TEMP_SENSOR = 'sensor.bedroom_median_temperature';

/** Normalized area name that hosts the AC card (the indoor unit is in the bedroom). */
export const AC_HOST_AREA = 'bedroom';

/** True when the portable AC is physically deployed (plugged in / reachable), i.e. not stored away. */
export function isAcDeployed(entities: HassEntities | undefined): boolean {
  const ac = entities?.[AC_THERMOSTAT_ENTITY];
  if (!ac) return false;
  return ac.state !== 'unavailable' && ac.state !== 'unknown';
}

// --- Smart cooling (AppDaemon `SmartCooling` app: autonomous price-aware pre-cool + comfort) ---
// The app recomputes every 15 min and drives `climate.air_conditioner_thermostat`. These ids are
// the published status sensor + the control helpers it reads (all created via the HA MCP).

/** Published status sensor: state (waiting/cooling/comfort/off/…) + plan attributes for the card. */
export const SMART_COOLING_STATUS_SENSOR = 'sensor.smart_cooling_status';

/** Master enable — your morning toggle. Turning it OFF makes the app turn the AC off. */
export const SMART_COOLING_ENABLE = 'input_boolean.smart_cooling';

/** Enables cooling advice when the portable A/C is packed away. */
export const SMART_COOLING_SEASON_ACTIVE = 'input_boolean.smart_cooling_season_active';

/** Click right before physically removing the AC — seals the room for the night. Auto-resets. */
export const SMART_COOLING_AC_REMOVED = 'input_boolean.smart_cooling_ac_removed';

/** One tap holds the compressor off for ~30 min (the condenser stands in the bathroom, so a
 * planner start mid-shower means hot exhaust in the shower room). SmartCooling clears it
 * itself when the window ends; tap again to resume early. */
export const SMART_COOLING_SHOWER_PAUSE = 'input_boolean.smart_cooling_shower_pause';

/** Bedroom comfort middle layer (AppDaemon BedroomComfort): dew point, effective ceiling, vent advice. */
export const BEDROOM_COMFORT_SENSOR = 'sensor.bedroom_comfort';

/** Bedroom humidifier (AppDaemon BedroomHumidifier): off | humidifying | drying | manual | no_water | unknown, with a
 * plain-English `reason`. The app runs it; the dashboard only reads it. */
export const BEDROOM_HUMIDIFIER_SENSOR = 'sensor.bedroom_humidifier';

/** AC deploy advisor (AppDaemon DeployAdvisor): projected sleeping-zone night peaks without cooling. */
export const BEDROOM_NIGHT_PROJECTION_SENSOR = 'sensor.bedroom_night_projection';

/** Warmest wake-up temperature (°C) the SmartCooling automation is allowed to settle for. The
 * Tonight card's only interactive control besides the master on/off (input_number, 20-26, 0.5 step). */
export const SMART_COOLING_NIGHT_CEILING = 'input_number.smart_cooling_night_ceiling';

/** Tonight's recommendation (state: windows/hybrid/ac/nothing) + wake projection/time + the
 * one-voice verdict (verdict_title/verdict_text) shared by the Tonight card, push notifications,
 * and the rescue flow - so they never say three different things about the same night. */
export const SLEEP_PLAN_SENSOR = 'sensor.sleep_plan';

/** EntryTruth combines the arbitrated apartment lock with the door contact. */
export const APARTMENT_ENTRY_SECURE_ENTITY = 'binary_sensor.apartment_entry_secure';

// --- Bedroom solar shade (AppDaemon `BedroomSolarShade` app: blocks morning ENE sun, keeps daylight) ---

/** Opt-in toggle for automatic sun-shading of cover.bedroom_blind. */
export const BEDROOM_SOLAR_SHADE_ENABLE = 'input_boolean.bedroom_solar_shade';

/** Blind position (0 open … 100 closed) used while the morning sun is on the window. */
export const BEDROOM_SOLAR_SHADE_POSITION = 'input_number.bedroom_solar_shade_position';

/** Published status sensor (shading/open/inactive + reason). */
export const BEDROOM_SOLAR_SHADE_STATUS = 'sensor.bedroom_solar_shade_status';

// --- Home activity (AppDaemon `HouseEvents` app, apps/home_pulse/house_events.py): plain-English
// feed of what the house just did, for non-technical housemates. ---

/**
 * Feed sensor. state is the UTC ISO timestamp of the newest event (or the string "empty");
 * attributes.events is a newest-first array of `{ ts, icon, text }` (max 40 entries). Ephemeral —
 * the list resets across HA restarts (nothing is persisted), so gaps are expected, not a bug.
 */
export const HOUSE_EVENTS_ENTITY = 'sensor.house_events';

/** Rows of `sensor.house_events` worked out afterwards from the recorder, for days before a source fed the feed
 * (attributes.events, same shape). Its copy of a row wins, so it can also name a row the feed wrote unnamed. */
export const HOUSE_EVENTS_BACKFILL_ENTITY = 'sensor.house_events_backfill';

/** What was going on (AppDaemon HouseScenarios): attributes.scenarios, oldest first, the ones going on or ended in the
 * last two days, each naming the feed rows it owns. Older ones come from the recorder and the backfill sensor. */
export const HOUSE_SCENARIOS_ENTITY = 'sensor.house_scenarios';
export const HOUSE_SCENARIOS_BACKFILL_ENTITY = 'sensor.house_scenarios_backfill';

// --- Quiet hours (time-only input_datetime helpers): AppDaemon's SonosNotifier speaks no announcement
// inside them, and keeps 22:00-07:00 for a helper it cannot read. ---

export const QUIET_HOURS_START_ENTITY = 'input_datetime.quiet_hours_start';
export const QUIET_HOURS_END_ENTITY = 'input_datetime.quiet_hours_end';

/** AppDaemon `HouseUpcoming` (apps/home_pulse/house_upcoming.py): upcoming rows that need server
 * history or a forecast (maintenance, Kristine's train, rain while a terrace door is open), under a
 * lease in `attributes.expires`. */
export const HOUSE_UPCOMING_ENTITY = 'sensor.house_upcoming';

/** AppDaemon `HomeDelivery` (apps/deliveries/home_delivery.py): every food, grocery and parcel delivery on its way to the
 * flat. `attributes.deliveries` lists them, `attributes.upcoming` the parcels still days away. */
export const HOME_DELIVERY_ENTITY = 'sensor.home_delivery';

// --- Fire safety (AppDaemon `FireSafety` app, apps/safety/fire_safety.py) ---

/** Published phase sensor: state = clear | pre_alarm | alarm | hushed | cooldown | offline. */
export const FIRE_SAFETY_SENSOR = 'sensor.fire_safety';

/** Housemate action: silence the alarm for the hush window. */
export const FIRE_HUSH_BUTTON = 'input_button.fire_safety_hush';

/** Housemate action: end the hush and re-arm now. */
export const FIRE_REARM_BUTTON = 'input_button.fire_safety_clear';

/** Owner-only device controls (never render `select.kitchen_smoke_alarm_alarm` — it drives the siren). */
export const SMOKE_ALARM_SELF_TEST_SWITCH = 'switch.kitchen_smoke_alarm_self_test';
export const SMOKE_ALARM_SENSITIVITY_SELECT = 'select.kitchen_smoke_alarm_sensitivity';
export const SMOKE_ALARM_HEARTBEAT_SWITCH = 'switch.kitchen_smoke_alarm_heartbeat';
export const SMOKE_ALARM_PRE_ALARM_SWITCH = 'switch.kitchen_smoke_alarm_pre_alarm';
export const KITCHEN_COOKING_MODE_BOOLEAN = 'input_boolean.kitchen_cooking_mode';

/** Raw device sensors for the owner sheet. */
export const SMOKE_ALARM_SENSORS = {
  temperature: 'sensor.kitchen_smoke_alarm_temperature',
  humidity: 'sensor.kitchen_smoke_alarm_humidity',
  eco2: 'sensor.kitchen_smoke_alarm_eco2',
  aqi: 'sensor.kitchen_smoke_alarm_aqi',
  illuminance: 'sensor.kitchen_smoke_alarm_illuminance',
  battery: 'sensor.kitchen_smoke_alarm_battery',
  linkquality: 'sensor.kitchen_smoke_alarm_linkquality',
  lastSeen: 'sensor.kitchen_smoke_alarm_last_seen',
  sirenState: 'sensor.kitchen_smoke_alarm_siren_state',
} as const;

/** Kitchen tile temperature: the wall sensor, never the ceiling smoke alarm over the hob. */
export const KITCHEN_TEMP_SENSOR = 'sensor.kitchen_temperature';

/** Kitchen humidity candidates in preference order; the smoke alarm is deliberately absent. */
export const KITCHEN_HUMIDITY_SENSORS = ['sensor.kitchen_humidity', 'sensor.kitchen_presence_humidity'] as const;

function readsNumber(entity: { state?: string } | undefined): boolean {
  if (!entity) return false;
  const state = entity.state;
  if (state == null || state === 'unknown' || state === 'unavailable' || state === '') return false;
  return Number.isFinite(Number(state));
}

export function resolveKitchenHumiditySensorId(entities: HassEntities | undefined): string | null {
  if (!entities) return null;
  return KITCHEN_HUMIDITY_SENSORS.find(id => readsNumber(entities[id])) ?? null;
}

// --- Room "feel" fused comfort sensors (AppDaemon publishes sensor.<area>_feel per HA area) ---
// State is the fused air temperature (°C); attributes carry rh, dew_point_c, floor_temp_c/
// floor_spread_c, air_band, window_open, mould_risk, sources, headline/detail, etc.

/**
 * Per-area fused comfort sensor id. Keyed off the HA area_id (not the display name) - same
 * convention as `isRooftop`/`isDiningRoom` elsewhere - because area_id is stable across renames.
 * Claudia's room is the one exception: its area_id is still the historical `office`, while its
 * feel sensor uses the current room name like everything else.
 */
export function roomFeelSensorId(areaId: string | undefined | null): string | null {
  if (!areaId) return null;
  const normalized = areaId.toLowerCase().replace(/\s+/g, '_');
  const suffix = normalized === 'office' ? 'claudias_room' : normalized;
  return `sensor.${suffix}_feel`;
}

// --- Rooftop weather station (Ecowitt GW2000A / WS90) - the outdoor context for climate advice ---

export const OUTDOOR_TEMP_SENSOR = 'sensor.gw2000a_outdoor_temperature';
export const OUTDOOR_HUMIDITY_SENSOR = 'sensor.gw2000a_humidity';
/** km/h. */
export const OUTDOOR_WIND_SPEED_SENSOR = 'sensor.gw2000a_wind_speed';
/** km/h; the station emits about one bogus spike a day, so read it through `isPlausibleGustMs`. */
export const OUTDOOR_WIND_GUST_SENSOR = 'sensor.gw2000a_wind_gust';
/** Degrees the wind blows from. */
export const OUTDOOR_WIND_DIRECTION_SENSOR = 'sensor.gw2000a_wind_direction';
/** The water in the ice bath on the terrace (a floating WN36 on the station's hub), °C. */
export const ICE_BATH_SENSOR = 'sensor.ice_bath_temperature';
/** AppDaemon's RainNow: on while rain is measured, not when the rain plate is only tapped. Read this to decide that it
 * rains; the station's rate sensor is for showing the number. */
export const OUTDOOR_RAINING_ENTITY = 'binary_sensor.raining';

/** The forecast (met.no): condition, cloud cover, and the temperature while the roof station is quiet. */
export const WEATHER_ENTITY = 'weather.forecast_home';
export const SUN_ENTITY = 'sun.sun';

// --- Underfloor heating thermostats (Salus iT600, one climate.* per zone) ---

/** The living-area rooms are ONE physical zone on the Salus master at the hallway. HA still carries
 * `climate.kitchen_/living_room_/dining_room_/hallway_thermostat` clones of it (slated for
 * retirement once nothing reads them), so the dashboard targets the master directly. */
const FAMILY_ZONE_AREAS = new Set(['kitchen', 'living_room', 'dining_room', 'hallway']);

export interface RoomThermostat {
  entityId: string;
  /** True for the living-area rooms that share the family-room zone. */
  shared: boolean;
  /** Plain-words note shown next to the target control when the zone is shared. */
  sharedNote: string | null;
}

/** Which thermostat a room's target control writes to, keyed off the HA area_id (Claudia's room
 * is still `office` in the registry - see `roomFeelSensorId`). Returns null for areas with no
 * underfloor zone (rooftop, technical room). */
export function roomThermostat(areaId: string | undefined | null): RoomThermostat | null {
  if (!areaId) return null;
  const normalized = areaId.toLowerCase().replace(/\s+/g, '_');
  if (FAMILY_ZONE_AREAS.has(normalized)) {
    return {
      entityId: 'climate.family_room_thermostat',
      shared: true,
      sharedNote: normalized === 'living_room' ? 'Shared with the kitchen, dining and hallway' : 'Shared with the living area',
    };
  }
  const suffix = normalized === 'office' ? 'claudias_room' : normalized;
  if (['bedroom', 'claudias_room', 'kristines_room', 'bathroom', 'guest_bathroom'].includes(suffix)) {
    return { entityId: `climate.${suffix}_thermostat`, shared: false, sharedNote: null };
  }
  return null;
}
