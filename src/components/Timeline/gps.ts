interface Place {
  latitude?: unknown;
  longitude?: unknown;
  gps_accuracy?: unknown;
}

const rad = Math.PI / 180;
const farM = 500;

/** Whether a phone's GPS fix is clearly outside the home zone. */
export function isFar(fix: Place | undefined, home: Place | undefined): boolean {
  if (typeof fix?.latitude !== 'number' || typeof fix.longitude !== 'number' || typeof fix.gps_accuracy !== 'number') return false;
  if (typeof home?.latitude !== 'number' || typeof home.longitude !== 'number') return false;
  const x = (fix.longitude - home.longitude) * rad * Math.cos(home.latitude * rad);
  const y = (fix.latitude - home.latitude) * rad;
  return 6_371_000 * Math.hypot(x, y) - fix.gps_accuracy > farM;
}
