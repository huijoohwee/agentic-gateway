import type {TransitStop, TransitRoute} from './transit-feed.mjs'
export const EXIT_SHA256:string
export function singaporeRailNetwork(input:Uint8Array):Promise<{
  kind:'model', stops:TransitStop[], routes:TransitRoute[],
  credit:{source:string,sourceUrl:string,networkUrl:string,licence:string,licenceUrl:string,
    accessedOn:string,asOf:string,inputSha256:string,exits:number,withheld:number}
}>
