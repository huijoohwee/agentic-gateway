export interface GatewayToolProfileDescriptor {
  readonly id: 'all' | 'core' | 'open-data' | 'environment' | 'economy' | 'commerce' | 'mobility' | 'spatial' | 'presets' | 'tables';
  readonly title: string;
  readonly description: string;
}

export interface ToolRecommendationItem {
  tool: string;
  score: number;
  availableInActiveProfile: boolean;
  rationale: string;
}

export interface ToolRecommendationResult {
  /** False when no rule covers the question. `recommendations` is then empty. */
  matched: boolean;
  authority: false;
  deterministic: true;
  llmInvoked: false;
  networkDispatched: false;
  recommendedProfile: string;
  workflowChecklist: string[];
  recommendations: ToolRecommendationItem[];
  /** Present only when `matched` is false. */
  noMatchReason?: string;
  /** Present only when `matched` is false: tools for browsing what the Gateway holds, not an answer to the question. */
  discoveryTools?: string[];
}

export const GATEWAY_TOOL_PROFILES: readonly GatewayToolProfileDescriptor[];
export const GATEWAY_PROFILE_IDS: readonly string[];

export function validateGatewayProfile(profile?: string): string;
export function toolMatchesProfile(toolName: string, profile?: string): boolean;
export function recommendGatewayTools(
  query: string,
  options?: { availableTools?: ReadonlyArray<string | { name: string }> | null; maxResults?: number },
): ToolRecommendationResult;
