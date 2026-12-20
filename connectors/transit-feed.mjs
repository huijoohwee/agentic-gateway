// Local scheduled service subset. The caller supplies an approved, hash-checked
// UTF-8 table set and the Sheets literal reader. No archive, network or formula evaluation.
const supported = ['agency','routes','trips','stops','stop_times','calendar','calendar_dates'];
function need(condition, reason) {
  if (!condition) throw new Error('Transit feed: ' + reason);
}
function label(s) {
  need(typeof s === 'string' && s.trim() && s.length <= 140 && !/[\x00-\x1f\x7f]/.test(s),'invalid label');
  return s.trim();
}
function id(s) {
  need(typeof s === 'string' && /^[A-Za-z0-9][\w.:-]{0,79}$/.test(s),'invalid identifier');
  return s;
}
function unique(map, key, value) {
  need(!map.has(key),'duplicate key');
  map.set(key,value);
}
function date(s) {
  need(/^\d{8}$/.test(s),'invalid date');
  const d = new Date(s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6)+'T00:00:00Z');
  need(Number.isFinite(+d) && d.toISOString().slice(0,10).replaceAll('-','') === s,'invalid date');
  return d;
}
function seconds(s) {
  need(/^(?:\d|[0-3]\d|4[0-7]):[0-5]\d:[0-5]\d$/.test(s),'invalid time');
  const [h,m,t] = s.split(':').map(Number);
  return h*3600+m*60+t;
}
function coordinate(s, max) {
  need(/^-?\d+(\.\d+)?$/.test(s) && Math.abs(Number(s))<=max,'invalid coordinate');
  return Number(s);
}
function permitted(value) {
  need([undefined,'','0','1'].includes(value),'unsupported request stop');
  return value !== '1';
}
export function compileServiceDay(tables, serviceDate, literalRecords) {
  const day = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][date(serviceDate).getUTCDay()];
  const rows = {};
  let size=0;
  for (const [name, text] of Object.entries(tables)) {
    need(supported.includes(name) && typeof text === 'string','unsupported file ' + name);
    size += new TextEncoder().encode(text).length;
    need(size < 500000,'input budget');
    rows[name]=literalRecords(text);
  }
  for (const name of supported.slice(0,5)) need(rows[name]?.length,'missing ' + name);
  need(rows.agency.length===1 && rows.agency[0].agency_timezone==='Asia/Singapore','requires one Singapore agency');
  const services = new Map(), exceptions = new Set();
  for (const row of rows.calendar ?? []) {
    const start=date(row.start_date), end=date(row.end_date);
    need(start<=end && ['0','1'].includes(row[day]),'invalid service calendar');
    unique(services,id(row.service_id),row.start_date<=serviceDate && serviceDate<=row.end_date && row[day]==='1');
  }
  for (const row of rows.calendar_dates ?? []) {
    const k=id(row.service_id);
    date(row.date);
    const pair=k+'/'+row.date;
    need(!exceptions.has(pair) && ['1','2'].includes(row.exception_type),'invalid service exception');
    exceptions.add(pair);
    if (!services.has(k)) services.set(k,false);
    if (row.date===serviceDate) services.set(k,row.exception_type==='1');
  }
  const stops = new Map(), routes = new Map(), trips = new Map();
  for (const row of rows.stops) {
    need(['','0',undefined].includes(row.location_type) && !row.parent_station,'only flat stops supported');
    unique(stops,id(row.stop_id),{id:row.stop_id,name:label(row.stop_name),codes:[row.stop_id],
      coords:[coordinate(row.stop_lon,180),coordinate(row.stop_lat,90)]});
  }
  for (const row of rows.routes) {
    const mode = {'0':'Tram','1':'Metro','2':'Rail','3':'Bus','4':'Ferry'}[row.route_type];
    need(typeof mode==='string' && (!row.agency_id || row.agency_id===rows.agency[0].agency_id),'invalid route');
    unique(routes,id(row.route_id),{id:row.route_id,name:label(row.route_short_name || row.route_long_name),mode});
  }
  for (const row of rows.trips) {
    need(services.has(row.service_id) && routes.has(row.route_id),'unknown route or service');
    unique(trips,id(row.trip_id),{id:row.trip_id,route:row.route_id,active:services.get(row.service_id),calls:[]});
  }
  for (const row of rows.stop_times) {
    const trip=trips.get(row.trip_id);
    need(trip && stops.has(row.stop_id),'orphan stop time');
    need(/^\d{1,9}$/.test(row.stop_sequence) && row.timepoint!=='0','invalid sequence or approximate time');
    const arrival=seconds(row.arrival_time), departure=seconds(row.departure_time);
    need(arrival<=departure,'negative dwell');
    trip.calls.push({id:row.stop_id,seq:Number(row.stop_sequence),arrival,departure,
      board:permitted(row.pickup_type),exit:permitted(row.drop_off_type)});
  }
  const runs=[], used=new Set(), patterns=new Map();
  for (const trip of trips.values()) {
    const {calls}=trip;
    calls.sort((a,b)=>a.seq-b.seq);
    need(calls.length>=2,'short trip');
    for (let i=1;i<calls.length;i++) need(calls[i-1].seq<calls[i].seq &&
      calls[i-1].departure<calls[i].arrival,'duplicate sequence or non-increasing trip');
    if (!trip.active) continue;
    runs.push({id:trip.id,route:trip.route,calls});
    const chain=calls.map(c=>c.id);
    for (const k of chain) used.add(k);
    patterns.set([trip.route,...chain].join('/'),{...routes.get(trip.route),stops:chain});
  }
  need(runs.length,'no service on selected date');
  const result={kind:'schedule',serviceDate,timezone:'Asia/Singapore',runs,routes:[...patterns.values()],
    stops:[...used].map(k=>stops.get(k)),candidates:trips.size,inactive:trips.size-runs.length};
  need(new TextEncoder().encode(JSON.stringify(result)).length<500000,'output budget');
  return result;
}
