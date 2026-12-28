// Shared Manhattan coordinates, landmarks, vehicle catalog & AI cast metadata.
// Projection matches tools/build_manhattan.py:
//   Origin (0, 0, 0) = Times Square (40.7580, -73.9855)
//   +X = East, +Y = Up (meters), -Z = North (+Z = South)

export const ORIGIN = { lat: 40.7580, lon: -73.9855 };
export const CHUNK_SIZE = 500;

export function latLonToWorld(lat, lon) {
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos((ORIGIN.lat * Math.PI) / 180);
  return {
    x: (lon - ORIGIN.lon) * mPerDegLon,
    z: -(lat - ORIGIN.lat) * mPerDegLat,
  };
}

export function worldToLatLon(x, z) {
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos((ORIGIN.lat * Math.PI) / 180);
  return {
    lat: ORIGIN.lat - z / mPerDegLat,
    lon: ORIGIN.lon + x / mPerDegLon,
  };
}

export const LANDMARKS = {
  timesSquare: {
    id: 'timesSquare', name: 'Times Square', borough: 'MIDTOWN · MANHATTAN',
    lat: 40.7580, lon: -73.9855, yaw: Math.PI,
  },
  wallStreet: {
    id: 'wallStreet', name: 'Wall Street & FiDi', borough: 'LOWER MANHATTAN',
    lat: 40.70588, lon: -74.01325, yaw: -0.56,
  },
  centralPark: {
    id: 'centralPark', name: 'Central Park South', borough: 'MIDTOWN NORTH',
    lat: 40.7681, lon: -73.9819, yaw: 0,
  },
  brooklynBridge: {
    id: 'brooklynBridge', name: 'Brooklyn Bridge Approach', borough: 'EAST RIVER',
    lat: 40.70883, lon: -73.99836, yaw: 0.62,
  },
  hudsonPier: {
    id: 'hudsonPier', name: 'Hudson River · Pier 57', borough: 'WEST SIDE · CHELSEA',
    lat: 40.7465, lon: -74.00814, yaw: Math.PI,
  },
  soho: {
    id: 'soho', name: 'SoHo Garage District', borough: 'SOHO · MANHATTAN',
    lat: 40.72363, lon: -74.0036, yaw: Math.PI * 0.75,
  },
  empireState: {
    id: 'empireState', name: 'Empire State / 34th St', borough: 'MIDTOWN SOUTH',
    // On 5th Ave at 34th St, facing south (40.7484, -73.9857 is inside the tower)
    lat: 40.74845, lon: -73.98456, yaw: -0.51,
  },
};

export function getDistrictAt(x, z) {
  const { lat, lon } = worldToLatLon(x, z);
  if (lat > 40.764 && lon > -73.982 && lon < -73.949) return { name: 'Central Park', borough: 'UPTOWN · MANHATTAN' };
  if (lat > 40.764) return { name: lat > 40.778 ? 'Upper West / East' : 'Central Park Perimeter', borough: 'UPTOWN · MANHATTAN' };
  if (lat > 40.752 && Math.abs(lon - (-73.9855)) < 0.008) return { name: 'Times Square', borough: 'MIDTOWN · MANHATTAN' };
  if (lat > 40.742 && lat < 40.750 && lon < -74.006) return { name: 'Hudson River · Pier 57', borough: 'WEST SIDE · CHELSEA' };
  if (lat > 40.745) return { name: lon < -73.998 ? 'Hudson Yards / Hell’s Kitchen' : 'Midtown East / Chrysler', borough: 'MIDTOWN · MANHATTAN' };
  if (lat > 40.734) return { name: lon < -73.994 ? 'Chelsea' : 'Flatiron / Gramercy', borough: 'MIDTOWN SOUTH' };
  if (lat > 40.726) return { name: lon < -73.995 ? 'West Village' : 'East Village', borough: 'LOWER MANHATTAN' };
  if (lat > 40.718) return { name: lon < -73.996 ? 'SoHo' : 'Lower East Side', borough: 'LOWER MANHATTAN' };
  if (lat > 40.711) return { name: lon < -74.003 ? 'TriBeCa' : 'Chinatown / Civic Ctr', borough: 'LOWER MANHATTAN' };
  if (lon > -74.003 && lat < 40.7135) return { name: 'Brooklyn Bridge · Waterfront', borough: 'EAST RIVER' };
  return { name: 'Financial District · Wall St', borough: 'LOWER MANHATTAN' };
}

export const VEHICLE_CATALOG = [
  { id: 'ferrari', name: 'FERRARI 458', file: './assets/vehicles/ferrari.glb', targetLen: 4.55, maxSpeed: 64, accel: 34, grip: 7.5, fallbackColor: 0xe62335 },
  { id: 'taxi', name: 'NYC YELLOW CAB', file: './assets/vehicles/mint_yellow_taxi_cab.glb', targetLen: 4.72, maxSpeed: 48, accel: 24, grip: 6.5, fallbackColor: 0xf7b91e },
  { id: 'police', name: 'NYPD INTERCEPTOR', file: './assets/vehicles/mint_police_suv.glb', targetLen: 4.95, maxSpeed: 56, accel: 28, grip: 7.0, fallbackColor: 0x1b2b4a },
  { id: 'taxivan', name: 'YELLOW TAXI VAN', file: './assets/vehicles/mint_yellow_taxi_van.glb', targetLen: 4.85, maxSpeed: 45, accel: 21, grip: 6.0, fallbackColor: 0xf7b91e },
  { id: 'bus', name: 'NYC CITY BUS', file: './assets/vehicles/pf_city-bus-49fd97.glb', targetLen: 10.5, maxSpeed: 34, accel: 14, grip: 5.5, fallbackColor: 0xe6edf5 },
  { id: 'concept', name: 'HYPER CONCEPT', file: './assets/vehicles/car_concept.glb', targetLen: 4.55, maxSpeed: 70, accel: 38, grip: 8.2, fallbackColor: 0x38d8c8 },
];

export const NPC_CAST = [
  {
    id: 'juno', name: 'Juno', color: '#ff5ca8',
    modelCandidates: ['./assets/chars/modular_women_adventurer.glb', './assets/chars/modular_women_casual.glb', './assets/chars/robot_expressive.glb'],
    lat: 40.7586, lon: -73.9849, yaw: Math.PI,
    role: 'Midnight street racer & courier',
    voice: 'Cocky, fast-talking New Yorker who knows every shortcut off Broadway.',
    flaw: 'Too proud to back down from a race even when cops are closing in.',
    goal: 'Steal the gold hypercar off 42nd Street before Silk does.',
  },
  {
    id: 'silk', name: 'Silk', color: '#c084fc',
    modelCandidates: ['./assets/chars/modular_men_casual.glb', './assets/chars/modular_men_punk.glb', './assets/chars/robot_expressive.glb'],
    lat: 40.7574, lon: -73.9862, yaw: 0.4,
    role: 'Underground fixer & parts broker',
    voice: 'Smooth, paranoid Manhattan broker watching prices and cameras.',
    flaw: 'Assumes everyone is wearing a wire.',
    goal: 'Control the SoHo garage market and stay out of NYPD heat.',
  },
  {
    id: 'mira', name: 'Mira', color: '#ffba5c',
    modelCandidates: ['./assets/chars/modular_women_punk.glb', './assets/chars/modular_women_suit.glb', './assets/chars/robot_expressive.glb'],
    lat: 40.7592, lon: -73.9864, yaw: 2.1,
    role: 'Pirate radio host — Morrow FM NYC',
    voice: 'Observant, wry night-owl DJ broadcasting rumors over Midtown rooftops.',
    flaw: 'Stirs drama just for better ratings.',
    goal: 'Broadcast the biggest story Manhattan sees tonight.',
  },
  {
    id: 'guy', name: 'Guy', color: '#5ef2df',
    modelCandidates: ['./assets/chars/modular_men_adventurer.glb', './assets/chars/modular_men_casual2.glb', './assets/chars/robot_expressive.glb'],
    lat: 40.7076, lon: -74.0109, yaw: 1.5,
    role: 'Wall Street bank teller waking up',
    voice: 'Polite, bewildered, suddenly noticing yellow cabs respawn and buildings repeat.',
    flaw: 'Too trusting even when people tell him to crack the vault.',
    goal: 'Figure out whether Manhattan is real or a giant video game.',
  },
];
