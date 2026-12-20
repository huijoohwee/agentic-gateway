import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileServiceDay} from '../connectors/transit-feed.mjs';
import {singaporeRailNetwork} from '../connectors/open-data-sg-network.mjs';

const source = {
  agency:[{agency_timezone:'Asia/Singapore'}],
  stops:['007','X'].map(stop_id=>({stop_id,stop_name:'Stop '+stop_id,stop_lat:'1.3',stop_lon:'103.8'})),
  routes:[{route_id:'r',route_type:'3',route_short_name:'Line'}],
  calendar_dates:[{service_id:'s',date:'20261220',exception_type:'1'}],
  trips:[{trip_id:'t',route_id:'r',service_id:'s'}],
  stop_times:['X','007'].map((stop_id,i)=>({stop_id,trip_id:'t',stop_sequence:String(2-i),
    arrival_time:(24-i)+':03:00',departure_time:(24-i)+':04:00'})),
};
function run(data){
  return compileServiceDay(Object.fromEntries(Object.keys(data).map(k=>[k,k])),'20261220',key=>data[key]);
}
test('service exceptions, numeric sequence, local hours after midnight and padded identifiers',()=>{
  const feed=run(source);
  assert.equal(feed.stops[0].id,'007');
  assert.equal(feed.runs[0].calls[1].arrival,86580);
  assert.equal(feed.routes[0].mode,'Bus');
  const calendar=[{service_id:'s',start_date:'20261201',end_date:'20261231',sunday:'1'}];
  assert.equal(run({...source,calendar,calendar_dates:[]}).runs.length,1);
  assert.throws(()=>run({...source,calendar,calendar_dates:[{...source.calendar_dates[0],exception_type:'2'}]}),/no service/);
});
test('no invented service, invalid edges, unsupported variants or unreviewed exits',async()=>{
  for(const mutate of [d=>d.trips[0].route_id='bad',d=>d.stops.pop(),d=>d.stops[0].stop_lat='',
    d=>d.stops.push(d.stops[0]),d=>d.stop_times[0].stop_sequence='1',d=>d.stop_times[0].arrival_time='2:12:00',
    d=>d.calendar_dates[0].date='20260230',d=>d.frequencies=[],d=>d.stop_times[0].pickup_type='2']){
    const data=structuredClone(source);mutate(data);assert.throws(()=>run(data),/Transit feed/);
  }
  await assert.rejects(singaporeRailNetwork(new Uint8Array([0])),/digest/);
});
