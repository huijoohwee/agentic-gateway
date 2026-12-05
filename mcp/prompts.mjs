// MCP prompts/list & prompts/get adapter backed by SHA-256-verified preset catalog.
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
      await getCatalog(signal);
      if (!allowDevPresets) {
        return { prompts: [] };
      }
      const catalog = await getCatalog(signal);
      const prompts = deepFreeze(
        catalog.list().map(item => ({
          name: item.id,
          title: item.label ?? item.id,
          description: item.description ?? '',
          arguments: [],
        })),
      );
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
