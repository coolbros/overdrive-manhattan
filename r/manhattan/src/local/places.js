// Named places. Coordinates are metres from Times Square, +x east and +z south.

import { latLonToWorld } from '../config.js';

const at = (lat, lon) => {
  const p = latLonToWorld(lat, lon);
  return [Math.round(p.x), Math.round(p.z)];
};

const P = (id, name, x, z, hood, extra = {}) => ({ id, name, x, z, hood, ...extra });

export const PLACES = Object.fromEntries([
  P('timesSquare', 'Times Square', 0, 0, 'timesSquare'),
  P('bluebird', 'Bluebird Coffee', -46.42, -105.9, 'timesSquare', { kind: 'cafe' }),
  P('bank', 'the bank', 14, -75, 'timesSquare', { kind: 'bank' }),
  P('steps', 'the bank steps', 12, -72, 'timesSquare', { kind: 'bank' }),
  P('mailroom', 'the One Astor mailroom', -102, 66, 'timesSquare', { kind: 'office' }),
  P('duffy', 'Duffy Square', 37.42, -116.4, 'timesSquare', { kind: 'plaza' }),
  P('astor', 'One Astor', -113.3, 72.24, 'timesSquare', { kind: 'office' }),
  P('silks', "Silk's counter", -57, 58, 'timesSquare', { kind: 'shop' }),
  P('studio', 'the Morrow FM booth', 64, -95, 'timesSquare', { kind: 'studio' }),
  P('garage', "Osei's Garage", -92, 104, 'timesSquare', { kind: 'garage' }),
  P('diner', 'the Starlight Diner', -64, 86, 'timesSquare', { kind: 'cafe' }),
  P('cart', 'the hot dog cart', 54, -115, 'timesSquare', { kind: 'cart' }),
  P('rodgers', 'the Rodgers Theatre', -60, -127, 'timesSquare', { kind: 'theatre' }),
  P('newsstand', 'the newsstand', -7, 24, 'timesSquare', { kind: 'shop' }),
  P('subway49', '49th Street station', 86.3, -120.7, 'timesSquare', { kind: 'subway' }),
  P('laundry', 'the laundromat', -179, -86, 'hellsKitchen', { kind: 'shop' }),
  P('abadi', "Mrs. Abadi's building", 118, -30, 'timesSquare', { kind: 'home' }),
  P('marlowe', 'the Hotel Marlowe', -206, -10, 'hellsKitchen', { kind: 'hotel' }),
  P('smokeDoor', "the Marlowe's staff door", -186, 2, 'hellsKitchen', { kind: 'alley' }),
  P('playwright', "the Playwright's Arms", -221, -146, 'hellsKitchen', { kind: 'bar' }),
  P('precinct', 'the 18th Precinct', -152, -252, 'hellsKitchen', { kind: 'police' }),
  P('theoFlat', "Theo's building", -298, -76, 'hellsKitchen', { kind: 'home' }),
  P('depot', 'the bus depot', 188, 208, 'timesSquare', { kind: 'depot' }),
  P('bryant', 'Bryant Park', 214, 330, 'timesSquare', { kind: 'park' }),
  P('grandCentral', 'Grand Central', ...at(40.7524, -73.9786), 'grandCentral', { kind: 'station' }),
  P('wallStreet', 'Wall Street', -2336, 5796, 'wallStreet', { kind: 'office' }),
  P('soho', 'the Greene Street gallery', -1528, 3822, 'soho', { kind: 'gallery' }),
  P('chinatown', 'the Doyers Street tea house', -1050, 4820, 'chinatown', { kind: 'cafe' }),
  P('centralPark', 'the Central Park gate', ...at(40.7681, -73.9819), 'centralPark', { kind: 'park' }),
].map((p) => [p.id, p]));

// Each neighbourhood changes how information behaves there, and has one thing worth the drive.
export const HOODS = {
  timesSquare: { name: 'Times Square', eyes: 1.0, rumour: 1.0, note: 'Everyone is looking. Mostly up.', service: null },
  wallStreet: { name: 'Wall Street', eyes: 1.2, rumour: 0.6, note: 'Private security notices parked cars. Nobody tells the police anything.', service: 'tips' },
  grandCentral: { name: 'Grand Central', eyes: 0.7, rumour: 0.8, note: 'Best place in the city to lose somebody or miss them.', service: 'ticket' },
  soho: { name: 'SoHo', eyes: 0.8, rumour: 1.0, note: 'Forged plates, real paintings, or the other way round.', service: 'plate' },
  chinatown: { name: 'Chinatown', eyes: 1.0, rumour: 2.2, note: 'Tell one person and you have told everyone.', service: 'rumour' },
  centralPark: { name: 'Central Park', eyes: 0.35, rumour: 0.4, note: 'Long sightlines, short list of witnesses.', service: 'quiet' },
  hellsKitchen: { name: "Hell's Kitchen", eyes: 0.9, rumour: 1.3, note: 'Somebody here saw it. They would like twenty dollars.', service: 'informant' },
};

export const COVERS = {
  taxi: { id: 'taxi', name: 'Taxi driver', vehicle: 'taxi', access: ['kerb', 'hotel', 'fares'], tell: 'Driving in circles with the roof light off.' },
  courier: { id: 'courier', name: 'Courier', vehicle: 'delivery', access: ['office', 'home', 'cafe'], tell: 'Arriving without a package.' },
  journalist: { id: 'journalist', name: 'Journalist', vehicle: 'sedan', access: ['studio', 'scene', 'interview'], tell: 'Asking about things that have not been reported yet.' },
  police: { id: 'police', name: 'Police officer', vehicle: 'police', access: ['scene', 'roadblock', 'bank', 'precinct'], tell: 'Real police know who they work with.' },
  hotel: { id: 'hotel', name: 'Hotel employee', vehicle: 'taxivan', access: ['hotel', 'luggage'], tell: 'Standing on a floor you do not work.' },
  busker: { id: 'busker', name: 'Street musician', vehicle: null, access: ['loiter'], tell: 'Stopping mid-song every time one man crosses the road.' },
};
