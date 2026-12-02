const PARTS = {
  sensor: {
    action: 'Mark sensors cleaned',
    task: 'Cleaning',
    completed: 'Sensor counter reset.',
    button: 'button.rober2_reset_sensor_consumable',
    sensor: 'sensor.rober2_sensor_time_left',
    full: 108000,
  },
  filter: {
    action: 'Mark filter replaced',
    task: 'Replacement',
    completed: 'Filter counter reset.',
    button: 'button.rober2_reset_air_filter_consumable',
    sensor: 'sensor.rober2_filter_time_left',
    full: 540000,
  },
  main_brush: {
    action: 'Mark main brush replaced',
    task: 'Replacement',
    completed: 'Main brush counter reset.',
    button: 'button.rober2_reset_main_brush_consumable',
    sensor: 'sensor.rober2_main_brush_time_left',
    full: 1080000,
  },
  side_brush: {
    action: 'Mark side brush replaced',
    task: 'Replacement',
    completed: 'Side brush counter reset.',
    button: 'button.rober2_reset_side_brush_consumable',
    sensor: 'sensor.rober2_side_brush_time_left',
    full: 720000,
  },
} as const;

export type Rober2Maintenance = (typeof PARTS)[keyof typeof PARTS];

const byRow = new Map(Object.entries(PARTS).map(([key, part]) => [`maint:rober2:${key}`, part]));

export const rober2Maintenance = (id: string): Rober2Maintenance | undefined => byRow.get(id);
