// MCP prompts/list & prompts/get adapter with default analytical open-data prompts + gated dev presets.
import { readFile } from 'node:fs/promises';
import { openPresetCatalog } from '../presets.mjs';
import {
  RPC_CODES,
  RpcError,
  deepFreeze,
  enforceWireCap,
  invalidParams,
  isAbortError,
  isPlainObject,
} from './schemas.mjs';

const PACKAGE_ROOT = new URL('../', import.meta.url);
export const PRESET_PUBLISH_POLICY = 'Dev-only until explicit operator approval';

export const ANALYTICAL_OPEN_DATA_PROMPTS = deepFreeze([
  {
    name: 'open-data-research-brief',
    title: 'Cross-Agency Open-Data Research Brief',
    description: 'Structured 6-step read-only open-data research workflow with freshness, period alignment, and provenance attribution.',
    arguments: [
      { name: 'topic', description: 'Research question or policy/market topic to investigate', required: true },
      { name: 'jurisdiction', description: 'Open-data jurisdiction profile (default: sg-public)', required: false },
    ],
  },
  {
    name: 'open-data-neighbourhood-brief',
    title: 'Neighbourhood & Spatial Amenity Brief',
    description: 'Evaluate transit proximity, public housing/carparks, civic amenities, and live environmental conditions for an area.',
    arguments: [
      { name: 'area', description: 'Neighbourhood, planning area, or postal district name', required: true },
    ],
  },
  {
    name: 'open-data-entity-brief',
    title: 'Public Corporate Registry & Sector Brief',
    description: 'Combine public corporate registration records (with non-solvency caveat) and SingStat formation/cessation trends.',
    arguments: [
      { name: 'entity', description: 'Registered entity name or UEN identifier', required: true },
    ],
  },
  {
    name: 'open-data-macro-brief',
    title: 'Macroeconomic Series & Rate Stress Brief',
    description: 'Align multi-agency economic series to a shared frequency and run local YoY, correlation, or repayment stress scenarios.',
    arguments: [
      { name: 'indicator', description: 'Economic indicator or rate topic (e.g. CPI, GDP, SORA, HDB resale)', required: true },
      { name: 'frequency', description: 'Target alignment frequency: monthly, quarterly, or annual', required: false },
    ],
  },
]);

const ANALYTICAL_BY_NAME = new Map(ANALYTICAL_OPEN_DATA_PROMPTS.map(item => [item.name, item]));

function validateAnalyticalArgs(spec, rawArgs) {
  const args = rawArgs ?? {};
  if (!isPlainObject(args)) throw invalidParams('prompts/get arguments must be an object');
  const allowed = new Set(spec.arguments.map(a => a.name));
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) throw invalidParams(`Unexpected prompt argument: ${key}`);
    const val = args[key];
    if (val !== undefined && (typeof val !== 'string' || !val.trim() || val.length > 256 || /[\u0000-\u001f\u007f]/.test(val))) {
      throw invalidParams(`Prompt argument "${key}" must be a clean non-empty string <= 256 chars`);
    }
  }
  for (const argSpec of spec.arguments) {
    if (argSpec.required && (!Object.hasOwn(args, argSpec.name) || !args[argSpec.name]?.trim())) {
      throw invalidParams(`Missing required prompt argument: ${argSpec.name}`);
    }
  }
  return args;
}

function renderAnalyticalPrompt(spec, args) {
  if (spec.name === 'open-data-research-brief') {
    const jurisdiction = args.jurisdiction?.trim() || 'sg-public';
    return [
      `Investigate "${args.topic.trim()}" using the ${jurisdiction} read-only open-data tools in agentic-gateway ($0 cost):`,
      '1. Call gateway.tools.recommend and gateway.open_data.catalog to identify authoritative datasets, tables, and feeds.',
      '2. Check dataset metadata and freshness (fresh <=60d, stale <=365d, frozen >365d) before issuing row queries.',
      '3. Fetch minimal bounded slices (limit <= 50) with explicit filters; never extrapolate truncated pages.',
      '4. Normalize calendar frequencies (monthly/quarterly/annual) and units via gateway.open_data.series_analyze before comparing.',
      '5. Compute descriptive statistics, YoY deltas, or correlations locally (stating non-causation and non-advice caveats).',
      '6. Report publishing agency, dataset/table ID, observation period, unit, freshness status, and explicit limitations.',
    ].join('\n');
  }
  if (spec.name === 'open-data-neighbourhood-brief') {
    return [
      `Prepare an evidence-backed neighbourhood brief for "${args.area.trim()}":`,
      '1. Search bundled MRT/LRT stations and interchanges in or near the area via gateway.open_data.rail_stations.',
      '2. Query curated public datasets (hdb_resale_prices, hdb_carparks, nea_hawker_centres, moe_schools, ecda_childcare) via gateway.open_data.portal_query when live open-data is enabled, or build/project wire fixtures offline.',
      '3. Check current regional weather, PSI, PM2.5, or UV readings via gateway.open_data.realtime_environment if enabled.',
      '4. Summarize median prices, amenity coverage, transit connectivity, freshness dates, and data boundaries without investment advice.',
    ].join('\n');
  }
  if (spec.name === 'open-data-entity-brief') {
    return [
      `Prepare a public registry and sector context brief for "${args.entity.trim()}":`,
      '1. Query gateway.open_data.corporate_lookup (by UEN or entity name) when live open-data is enabled.',
      '2. Pair with SingStat business_formations (M085851) and business_cessations (M085861) via gateway.open_data.singstat_query.',
      '3. State explicitly that public ACRA name/UEN matches do NOT establish solvency, active licensing, beneficial ownership, creditworthiness, or endorsement.',
      '4. Cite exact UEN, registration status/date, SingStat observation period, and verification steps.',
    ].join('\n');
  }
  const freq = args.frequency?.trim() || 'quarterly';
  return [
    `Prepare a macroeconomic and rate-sensitivity brief for "${args.indicator.trim()}" aligned to ${freq} frequency:`,
    '1. Inspect curated SingStat tables and MAS/DOS datasets via gateway.open_data.catalog.',
    `2. Fetch bounded series observations and align periods to ${freq} via gateway.open_data.series_analyze (mode="align" or "derive").`,
    '3. Where financing sensitivity is relevant, run gateway.open_data.finance_calculator (mode="stress_test" or "headroom").',
    '4. Include mandatory non-causation caveats on correlations and non-financial-advice caveats on repayment scenarios.',
  ].join('\n');
}

export function isDevPresetsAllowed(options = {}) {
  if (typeof options.allowDevPresets === 'boolean') return options.allowDevPresets;
  const env = options.env ?? process.env;
  return env?.AGENTIC_GATEWAY_ALLOW_DEV_PRESETS === '1';
}

export function createGatewayPromptStore(options = {}) {
  const allowDevPresets = isDevPresetsAllowed(options);
  const readPkgText = options.readPackageText ?? (relPath => readFile(new URL(relPath, PACKAGE_ROOT), 'utf8'));
  let cachedCatalog = null;

  async function getCatalog(signal) {
    signal?.throwIfAborted?.();
    if (cachedCatalog) return cachedCatalog;
    const [indexText, pinText] = await Promise.all([
      readPkgText('catalog/index.json'),
      readPkgText('catalog/pin.json'),
    ]);
    signal?.throwIfAborted?.();
    cachedCatalog = await openPresetCatalog(indexText, JSON.parse(pinText));
    return cachedCatalog;
  }

  return Object.freeze({
    get allowDevPresets() {
      return allowDevPresets;
    },
    async listPrompts({ signal } = {}) {
      const catalog = await getCatalog(signal);
      const devPrompts = allowDevPresets
        ? catalog.list().map(item => ({
            name: item.id,
            title: item.label ?? item.id,
            description: item.description ?? '',
            arguments: [],
          }))
        : [];
      const prompts = deepFreeze([...ANALYTICAL_OPEN_DATA_PROMPTS, ...devPrompts]);
      enforceWireCap(JSON.stringify({ prompts }), 'prompts/list');
      return { prompts };
    },
    async getPrompt(params, { signal } = {}) {
      if (!isPlainObject(params) || typeof params.name !== 'string' || !params.name.trim()) {
        throw invalidParams('prompts/get requires a non-empty prompt name');
      }
      for (const key of Object.keys(params)) {
        if (!['name', 'arguments', '_meta'].includes(key)) {
          throw invalidParams(`Unexpected prompts/get parameter: ${key}`);
        }
      }
      if (params.name.length > 128 || /[\u0000-\u001f\u007f]/.test(params.name)) {
        throw invalidParams('Invalid prompt preset name');
      }

      const analytical = ANALYTICAL_BY_NAME.get(params.name);
      if (analytical) {
        signal?.throwIfAborted?.();
        const cleanArgs = validateAnalyticalArgs(analytical, params.arguments);
        const result = {
          description: analytical.description,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: renderAnalyticalPrompt(analytical, cleanArgs),
              },
            },
          ],
        };
        enforceWireCap(JSON.stringify(result), `Prompt ${params.name}`);
        return result;
      }

      if (Object.hasOwn(params, 'arguments') && params.arguments !== undefined) {
        if (!isPlainObject(params.arguments) || Object.keys(params.arguments).length > 0) {
          throw invalidParams('Gateway prompt presets accept no template arguments');
        }
      }
      const catalog = await getCatalog(signal);
      if (!allowDevPresets) {
        throw new RpcError(
          RPC_CODES.INVALID_PARAMS,
          `Prompt presets are ${PRESET_PUBLISH_POLICY} (catalog/PROMPT-PRESETS.md:13); pass --allow-dev-presets or set AGENTIC_GATEWAY_ALLOW_DEV_PRESETS=1`,
          {
            code: 'PRESET_PUBLISH_POLICY_GATED',
            publishPolicy: PRESET_PUBLISH_POLICY,
            source: 'catalog/PROMPT-PRESETS.md:13',
          },
        );
      }
      try {
        const selected = await catalog.select(
          params.name,
          async digest => {
            signal?.throwIfAborted?.();
            if (!/^[a-f0-9]{64}$/.test(digest)) {
              throw Object.assign(new Error('invalid_preset_digest'), { code: 'invalid_preset' });
            }
            const body = await readPkgText(`catalog/bodies/${digest}.txt`);
            signal?.throwIfAborted?.();
            return body;
          },
          { signal },
        );
        const result = {
          description: selected.metadata.description ?? selected.metadata.label ?? selected.metadata.id,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: selected.prompt,
              },
            },
          ],
        };
        enforceWireCap(JSON.stringify(result), `Prompt ${params.name}`);
        return result;
      } catch (err) {
        if (isAbortError(err) || err instanceof RpcError) throw err;
        if (err?.code === 'unknown_preset') {
          throw invalidParams(`Unknown prompt preset: ${params.name}`, { code: 'UNKNOWN_PRESET' });
        }
        throw new RpcError(RPC_CODES.INTERNAL_ERROR, `Preset verification failed: ${err?.code || err?.message}`, {
          code: err?.code ?? 'PRESET_ERROR',
        });
      }
    },
    async listPresetMetadata({ signal } = {}) {
      const catalog = await getCatalog(signal);
      if (!allowDevPresets) {
        return {
          allowDevPresets: false,
          publishPolicy: PRESET_PUBLISH_POLICY,
          count: 0,
          presets: [],
        };
      }
      const presets = catalog.list();
      return {
        allowDevPresets: true,
        publishPolicy: PRESET_PUBLISH_POLICY,
        count: presets.length,
        presets,
      };
    },
  });
}
