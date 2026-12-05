import {
  indicatorRoutes,
  buildMoomooIndicatorRequest,
  projectMoomooIndicatorResponse,
  describeMoomooIndicators,
} from './moomoo-indicators.mjs';
import {
  rtDataRoutes,
  buildMoomooRtDataArguments,
  buildMoomooRtDataRequest,
  projectMoomooRtDataResponse,
  describeMoomooRtData,
} from './moomoo-rt-data.mjs';
import {
  marketSnapshotRoutes,
  buildMoomooMarketSnapshotArguments,
  buildMoomooMarketSnapshotRequest,
  projectMoomooMarketSnapshotResponse,
  describeMoomooMarketSnapshot,
} from './moomoo-market-snapshot.mjs';
import {
  watchlistRestRoutes,
  buildMoomooWatchlistRequest,
  projectMoomooWatchlistResponse,
} from './moomoo-watchlist.mjs';
import { describeMoomooFinancials } from './moomoo-financials.mjs';

export {
  indicatorRoutes,
  buildMoomooIndicatorRequest,
  projectMoomooIndicatorResponse,
  describeMoomooIndicators,
  rtDataRoutes,
  buildMoomooRtDataArguments,
  buildMoomooRtDataRequest,
  projectMoomooRtDataResponse,
  describeMoomooRtData,
  marketSnapshotRoutes,
  buildMoomooMarketSnapshotArguments,
  buildMoomooMarketSnapshotRequest,
  projectMoomooMarketSnapshotResponse,
  describeMoomooMarketSnapshot,
  watchlistRestRoutes,
  buildMoomooWatchlistRequest,
  projectMoomooWatchlistResponse,
  describeMoomooFinancials,
};

export const arkRestRoutes: Readonly<Record<string, string>>;
export const marketRestRoutes: Readonly<Record<string, string>>;

export interface MoomooRestRequest {
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

export function buildMoomooArkRequest(tool: string, inputs: Record<string, unknown>): MoomooRestRequest;
export function projectMoomooArkResponse(
  tool: string,
  inputs: Record<string, unknown>,
  wire: string,
): Record<string, unknown>;

export function describeMoomooIpo(tool: string): Record<string, unknown>;
export function describeMoomooRanking(tool: string): Record<string, unknown>;
export function describeMoomooResearch(tool: string): Record<string, unknown>;
export function describeMoomooArk(tool: string): Record<string, unknown>;
export function describeMoomooCapitalFlow(tool: string): Record<string, unknown>;
export function describeMoomooAnalystConsensus(tool: string): Record<string, unknown>;
export function describeMoomooCorporateActions(tool: string): Record<string, unknown>;
export function describeMoomooCalendar(tool: string): Record<string, unknown>;
export function describeMoomooValuation(tool: string): Record<string, unknown>;
export function describeMoomooCompany(tool: string): Record<string, unknown>;
export function describeMoomooOwnerPlate(): Record<string, unknown>;
export function describeMoomooHistory(): {
  decimalFields: readonly string[];
  integerFields: readonly string[];
};

export function buildMoomooSessionArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooCapitalFlowArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooAnalystConsensusArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooIpoArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooHistoryArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooOwnerPlateArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooCorporateActionsArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooCalendarArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooValuationArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;
export function buildMoomooFinancialsArguments(tool: string, inputs: Record<string, unknown>): Record<string, unknown>;

export function buildMoomooMarketRequest(tool: string, inputs: Record<string, unknown>): MoomooRestRequest;
export function projectMoomooMarketResponse(
  tool: string,
  inputs: Record<string, unknown>,
  wire: string,
): Record<string, unknown>;
