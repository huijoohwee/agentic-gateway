export type TransitStop = {id:string, name:string, codes:string[], coords:[number,number]}
export type TransitRoute = {id:string, name:string, mode:string, stops:string[]}
export type TransitRun = {id:string, route:string, calls:{
  id:string, seq:number, arrival:number, departure:number, board:boolean, exit:boolean
}[]}
export function compileServiceDay(tables:Record<string,string>, serviceDate:string,
  literalRecords:(text:string)=>Record<string,string>[]):{
  kind:'schedule', serviceDate:string, timezone:'Asia/Singapore', runs:TransitRun[],
  routes:TransitRoute[], stops:TransitStop[], candidates:number, inactive:number
}
