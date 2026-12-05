export type MoomooSearchDiscoveryTool =
  | 'quote_community_search'
  | 'quote_search_hot_stocks'
  | 'quote_search_hot_topics';

export const searchDiscoveryRoutes: Readonly<Record<MoomooSearchDiscoveryTool, string>>;

export function buildMoomooSearchDiscoveryRequest(
  tool: MoomooSearchDiscoveryTool,
  inputs: Record<string, unknown>,
): { method: string; path: string };

export function projectMoomooSearchDiscoveryResponse(
  tool: MoomooSearchDiscoveryTool,
  inputs: Record<string, unknown>,
  wire: string,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooSearchDiscovery(tool: MoomooSearchDiscoveryTool): Record<string, unknown>;

export function buildMoomooSearchDiscoveryArguments(
  tool: 'quote_community_search',
  inputs: {
    keyword: string;
    community_type?: 'ALL' | 'FEED' | 'TOPIC' | 'LIVE';
    sort_type?: 'TIME' | 'HEAT';
    lang?: 'zh-CN' | 'zh-HK' | 'en' | 'ja';
    page_size?: number;
  },
): Record<string, unknown>;
