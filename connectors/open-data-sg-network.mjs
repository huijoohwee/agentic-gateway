// Reviewed service order for the 29 December 2026 snapshot. Never infer adjacency
// by sorting the proximity catalogue or by linking geographically close stations.
import {SG_RAIL_LINES} from './open-data-sg-rail.mjs';
import {SG_OPEN_DATA_LICENCE} from './open-data-catalog.mjs';

export const EXIT_SHA256 = '4ed6db3ee6477b1d0aa3c4f5d0bdda722a7e8718688b3f1548ec68acaa043532';
const lines = {
  NS:'Jurong East|Bukit Batok|Bukit Gombak|Choa Chu Kang|Yew Tee|-|Kranji|Marsiling|Woodlands|Admiralty|Sembawang|Canberra|Yishun|Khatib|Yio Chu Kang|Ang Mo Kio|Bishan|Braddell|Toa Payoh|Novena|Newton|Orchard|Somerset|Dhoby Ghaut|City Hall|Raffles Place|Marina Bay|Marina South Pier',
  EW:'Pasir Ris|Tampines|Simei|Tanah Merah|Bedok|Kembangan|Eunos|Paya Lebar|Aljunied|Kallang|Lavender|Bugis|City Hall|Raffles Place|Tanjong Pagar|Outram Park|Tiong Bahru|Redhill|Queenstown|Commonwealth|Buona Vista|Dover|Clementi|Jurong East|Chinese Garden|Lakeside|Boon Lay|Pioneer|Joo Koon|Gul Circle|Tuas Crescent|Tuas West Road|Tuas Link',
  CG:'Expo|Changi Airport',
  NE:'HarbourFront|-|Outram Park|Chinatown|Clarke Quay|Dhoby Ghaut|Little India|Farrer Park|Boon Keng|Potong Pasir|Woodleigh|Serangoon|Kovan|Hougang|Buangkok|Sengkang|Punggol|Punggol Coast',
  CC:'Dhoby Ghaut|Bras Basah|Esplanade|Promenade|Nicoll Highway|Stadium|Mountbatten|Dakota|Paya Lebar|MacPherson|Tai Seng|Bartley|Serangoon|Lorong Chuan|Bishan|Marymount|Caldecott|-|Botanic Gardens|Farrer Road|Holland Village|Buona Vista|one-north|Kent Ridge|Haw Par Villa|Pasir Panjang|Labrador Park|Telok Blangah|HarbourFront|Keppel|Cantonment|Prince Edward Road|Marina Bay|Bayfront',
  DT:'Bukit Panjang|Cashew|Hillview|Hume|Beauty World|King Albert Park|Sixth Avenue|Tan Kah Kee|Botanic Gardens|Stevens|Newton|Little India|Rochor|Bugis|Promenade|Bayfront|Downtown|Telok Ayer|Chinatown|Fort Canning|Bencoolen|Jalan Besar|Bendemeer|Geylang Bahru|Mattar|MacPherson|Ubi|Kaki Bukit|Bedok North|Bedok Reservoir|Tampines West|Tampines|Tampines East|Upper Changi|Expo|Xilin|Sungei Bedok',
  TE:'Woodlands North|Woodlands|Woodlands South|Springleaf|Lentor|Mayflower|Bright Hill|Upper Thomson|Caldecott|-|Stevens|Napier|Orchard Boulevard|Orchard|Great World|Havelock|Outram Park|Maxwell|Shenton Way|Marina Bay|-|Gardens by the Bay|Tanjong Rhu|Katong Park|Tanjong Katong|Marine Parade|Marine Terrace|Siglap|Bayshore|Bedok South|Sungei Bedok',
  BP:'Choa Chu Kang|South View|Keat Hong|Teck Whye|Phoenix|Bukit Panjang|Petir|Pending|Bangkit|Fajar|Segar|Jelapang|Senja',
  PE:'Cove|Meridian|Coral Edge|Riviera|Kadaloor|Oasis|Damai',
  PW:'Sam Kee|Teck Lee|Punggol Point|Samudera|Nibong|Sumang|Soo Teck',
  SE:'Compassvale|Rumbia|Bakau|Kangkar|Ranggung',
  SW:'Cheng Lim|Farmway|Kupang|Thanggam|Fernvale|Layar|Tongkang|Renjong',
};
const omit = new Set(['MARINA SOUTH MRT STATION']);
const hex = bytes => Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');

export async function singaporeRailNetwork(input) {
  if (!(input instanceof Uint8Array) || input.length >= 500000) throw Error('Expected bounded station exit bytes');
  const bytes = new Uint8Array(input);
  if (hex(await crypto.subtle.digest('SHA-256',bytes)) !== EXIT_SHA256) throw Error('Unreviewed station exit digest');
  const {features} = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const index = new Map(), byCode = new Map(), routes = [];
  for (const [id, sequence] of Object.entries(lines)) {
    const line = SG_RAIL_LINES.find(l=>l.code === ({SE:'SK',SW:'SK',PE:'PG',PW:'PG'}[id] ?? id));
    const stops = [];
    for (const [i, name] of sequence.split('|').entries()) {
      if (name === '-') continue;
      const key = name.toUpperCase(), code = id + (i+1);
      if (!index.has(key)) index.set(key,{id:code, name, codes:[], points:[]});
      const station = index.get(key);
      station.codes.push(code);
      byCode.set(code, station);
      stops.push(station.id);
    }
    routes.push({id, name:line.name, mode:line.kind, stops});
  }
  const stationId = code => byCode.get(code).id;
  for (const line of routes) {
    if (line.id === 'CG') line.stops.unshift(stationId('EW4'));
    if (line.id === 'CC') line.stops.push(stationId('CC4'));
    if (line.id === 'BP') line.stops.push(stationId('BP6'));
    if (['PE','PW','SE','SW'].includes(line.id)) {
      const hub = stationId(line.id.startsWith('P') ? 'NE17' : 'NE16');
      line.stops = [hub,...line.stops,hub];
    }
  }
  let withheld = 0;
  for (const {properties:{STATION_NA:key},geometry} of features) {
    if (omit.has(key)) { withheld++; continue; }
    const station = byCode.get(key) ?? index.get(key.replace(/ (MRT|LRT) STATION$/,''));
    if (!station || geometry.type !== 'Point') throw Error('Unmatched exit ' + key);
    station.points.push(geometry.coordinates);
  }
  const stops = [...index.values()].map(({points,...stop})=>{
    if (!points.length) throw Error('Missing exit ' + stop.name);
    const coords = [0,1].map(axis=>Number((points.reduce((sum,p)=>sum+p[axis],0)/points.length).toFixed(6)));
    return {...stop,coords};
  });
  return {kind:'model',stops,routes,credit:{
    source:'LTA MRT Station Exit',sourceUrl:'https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view',
    networkUrl:'https://www.lta.gov.sg/content/ltagov/en/map/train.html',licence:SG_OPEN_DATA_LICENCE,
    licenceUrl:'https://data.gov.sg/open-data-licence',accessedOn:'2026-12-31',asOf:'2026-12-29',
    inputSha256:EXIT_SHA256,exits:features.length,withheld,
  }};
}
