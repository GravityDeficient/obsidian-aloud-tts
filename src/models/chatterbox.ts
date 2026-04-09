import { TTSPluginSettings } from "../player/TTSPluginSettings";
import {
  AudioData,
  AudioTextContext,
  ErrorMessage,
  MediaFormat,
  TTSErrorInfo,
  TTSModel,
  TTSModelOptions,
  validate200,
} from "./tts-model";

/**
 * Provider for a self-hosted Chatterbox TTS server
 * (https://github.com/devnen/chatterbox-tts-server).
 *
 * Targets the native `/tts` endpoint, which exposes Chatterbox's full
 * generation parameter surface (voice mode, temperature, exaggeration,
 * CFG weight, seed, speed factor) — unlike the OpenAI-compatible
 * `/v1/audio/speech` route which only carries `model`, `voice`, `input`
 * and `response_format`.
 */
export const chatterboxTextToSpeech: TTSModel = {
  call: chatterboxCallTextToSpeech,
  validateConnection: async (settings) => {
    if (!settings.chatterbox_apiBase) {
      return "Please set the Chatterbox API base URL in settings.";
    }
    return await validateChatterboxConnection(settings.chatterbox_apiBase);
  },
  convertToOptions: (settings): TTSModelOptions => {
    // Report whichever voice identifier is active for the selected mode.
    // This keeps Aloud's cache key stable per voice choice, since cache
    // entries hash over the options record.
    const voice =
      settings.chatterbox_voiceMode === "clone"
        ? settings.chatterbox_referenceAudio
        : settings.chatterbox_predefinedVoice;
    return {
      apiUri: settings.chatterbox_apiBase,
      voice,
      model: `chatterbox:${settings.chatterbox_voiceMode}`,
      responseFormat: settings.chatterbox_outputFormat,
    };
  },
};

/**
 * Request body for Chatterbox's `/tts` endpoint. Mirrors the
 * `CustomTTSRequest` pydantic model on the server.
 */
interface ChatterboxRequestBody {
  text: string;
  voice_mode: "predefined" | "clone";
  predefined_voice_id?: string;
  reference_audio_filename?: string;
  output_format: "mp3" | "wav" | "opus";
  split_text: boolean;
  temperature?: number;
  exaggeration?: number;
  cfg_weight?: number;
  seed?: number;
  speed_factor?: number;
  language?: string;
}

/**
 * Build the Chatterbox request body from Aloud's plugin settings and the
 * text for this chunk. Aloud already splits input into sentence chunks
 * before calling the provider, so we disable Chatterbox's own chunking
 * (`split_text: false`) to avoid double-splitting.
 */
function buildChatterboxRequest(
  text: string,
  settings: TTSPluginSettings,
): ChatterboxRequestBody {
  const body: ChatterboxRequestBody = {
    text,
    voice_mode: settings.chatterbox_voiceMode,
    output_format: settings.chatterbox_outputFormat,
    split_text: false,
  };

  if (settings.chatterbox_voiceMode === "predefined") {
    body.predefined_voice_id = settings.chatterbox_predefinedVoice;
  } else {
    body.reference_audio_filename = settings.chatterbox_referenceAudio;
  }

  // Chatterbox treats missing fields as "use config.yaml defaults". We
  // always pass explicit values so the audio is reproducible from the
  // plugin settings alone, independent of server-side config drift.
  body.temperature = settings.chatterbox_temperature;
  body.exaggeration = settings.chatterbox_exaggeration;
  body.cfg_weight = settings.chatterbox_cfgWeight;
  body.seed = settings.chatterbox_seed;
  body.speed_factor = settings.chatterbox_speedFactor;
  if (settings.chatterbox_language) {
    body.language = settings.chatterbox_language;
  }

  return body;
}

function ttsFormatToMediaFormat(format: "mp3" | "wav" | "opus"): MediaFormat {
  // Aloud's AudioData currently recognizes mp3/wav/pcm. Opus isn't
  // supported, so we fall back to mp3 tagging if the user selected it —
  // but in practice the default is mp3 and the settings UI only exposes
  // mp3/wav to keep this simple.
  if (format === "wav") return "wav";
  return "mp3";
}

export async function chatterboxCallTextToSpeech(
  text: string,
  options: TTSModelOptions,
  settings: TTSPluginSettings,
  _context: AudioTextContext = {},
): Promise<AudioData> {
  if (!options.apiUri) {
    throw new TTSErrorInfo("Chatterbox API base URL is not configured", {
      error: {
        message: "Chatterbox API base URL is not configured",
        type: "chatterbox_configuration_error",
        code: "missing_api_base",
        param: null,
      },
    });
  }
  if (
    settings.chatterbox_voiceMode === "predefined" &&
    !settings.chatterbox_predefinedVoice
  ) {
    throw new TTSErrorInfo("No predefined voice selected for Chatterbox", {
      error: {
        message: "No predefined voice selected for Chatterbox",
        type: "chatterbox_configuration_error",
        code: "missing_voice",
        param: null,
      },
    });
  }
  if (
    settings.chatterbox_voiceMode === "clone" &&
    !settings.chatterbox_referenceAudio
  ) {
    throw new TTSErrorInfo("No reference audio selected for Chatterbox", {
      error: {
        message: "No reference audio selected for Chatterbox",
        type: "chatterbox_configuration_error",
        code: "missing_reference_audio",
        param: null,
      },
    });
  }

  const body = buildChatterboxRequest(text, settings);
  const url = joinUrl(options.apiUri, "/tts");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: `audio/${settings.chatterbox_outputFormat}`,
    },
    body: JSON.stringify(body),
  });

  await validate200(response, chatterboxErrorFromBody);
  const audio = await response.arrayBuffer();
  return {
    data: audio,
    format: ttsFormatToMediaFormat(settings.chatterbox_outputFormat),
  };
}

/**
 * Translates Chatterbox's FastAPI error shape `{ detail: "..." }` into
 * the OpenAI-style ErrorMessage that Aloud's TTSErrorInfo expects.
 */
function chatterboxErrorFromBody(body: unknown): ErrorMessage | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail !== "string") return undefined;
  return {
    error: {
      message: detail,
      type: "chatterbox_error",
      code: "chatterbox_http_error",
      param: null,
    },
  };
}

/**
 * Validate that the Chatterbox server is reachable by hitting the
 * lightweight `/api/model-info` endpoint (GET). Returns an error message
 * string on failure, or undefined on success.
 */
export async function validateChatterboxConnection(
  apiBase: string,
): Promise<string | undefined> {
  try {
    const url = joinUrl(apiBase, "/api/model-info");
    const response = await fetch(url);
    if (response.status >= 300) {
      return `Chatterbox server returned HTTP ${response.status} at ${url}`;
    }
    return undefined;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return `Cannot connect to Chatterbox at ${apiBase}: ${message}`;
  }
}

/**
 * Resolve a path against a base URL while tolerating bases with or
 * without trailing slashes, and paths with or without leading slashes.
 */
function joinUrl(base: string, path: string): string {
  const trimmedBase = base.replace(/\/+$/, "");
  const trimmedPath = path.replace(/^\/+/, "");
  return `${trimmedBase}/${trimmedPath}`;
}

/**
 * Shape of the response from `GET /api/model-info`. Only the fields the
 * plugin actually uses are typed; the server returns additional fields
 * (sample_rate, paralinguistic tags, etc.) that we ignore.
 */
export interface ChatterboxModelInfo {
  /** True when a model is currently loaded into memory on the server */
  loaded: boolean;
  /**
   * Loaded model variant. "original" is the full ResembleAI model;
   * "turbo" is the distilled variant. Other strings may be returned for
   * unrecognized backends.
   */
  type: string;
  /** True when the chatterbox-turbo package is installed on the server */
  turbo_available_in_package: boolean;
}

/**
 * Known Chatterbox model `repo_id` values that map to the two main
 * variants the server supports out of the box.
 */
export const CHATTERBOX_MODEL_REPOS = {
  full: "ResembleAI/chatterbox",
  turbo: "chatterbox-turbo",
} as const;

export type ChatterboxModelChoice = keyof typeof CHATTERBOX_MODEL_REPOS;

/**
 * Fetch the currently-loaded model info from a Chatterbox server. Returns
 * undefined on any error so callers can render a "couldn't fetch" state
 * without throwing.
 */
export async function getChatterboxModelInfo(
  apiBase: string,
): Promise<ChatterboxModelInfo | undefined> {
  if (!apiBase) return undefined;
  try {
    const response = await fetch(joinUrl(apiBase, "/api/model-info"));
    if (response.status >= 300) return undefined;
    const data = (await response.json()) as ChatterboxModelInfo;
    return data;
  } catch {
    return undefined;
  }
}

/**
 * Set the active Chatterbox model by writing to the server's config and
 * triggering a model hot-swap. This is a two-step operation:
 *   1. POST /save_settings with `{model: {repo_id: ...}}`
 *   2. POST /restart_server to actually reload the model on GPU
 *
 * The hot-swap is server-global — every client of this Chatterbox server
 * will see the new model after the swap completes. Callers should warn
 * users before invoking this.
 *
 * Returns undefined on success, or an error message string on failure.
 */
export async function setChatterboxModelRepo(
  apiBase: string,
  repoId: string,
): Promise<string | undefined> {
  if (!apiBase) return "Chatterbox API base URL is not configured";

  try {
    const saveResp = await fetch(joinUrl(apiBase, "/save_settings"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: { repo_id: repoId } }),
    });
    if (saveResp.status >= 300) {
      return `save_settings returned HTTP ${saveResp.status}`;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return `Failed to save Chatterbox settings: ${message}`;
  }

  try {
    const restartResp = await fetch(joinUrl(apiBase, "/restart_server"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (restartResp.status >= 300) {
      return `restart_server returned HTTP ${restartResp.status}`;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return `Failed to restart Chatterbox model: ${message}`;
  }

  return undefined;
}

/**
 * Map the value returned by `/api/model-info` to one of our two known
 * model choices, or undefined if it's something we don't recognize.
 */
export function modelInfoTypeToChoice(
  type: string | undefined,
): ChatterboxModelChoice | undefined {
  if (!type) return undefined;
  const lower = type.toLowerCase();
  if (lower === "turbo") return "turbo";
  if (lower === "original" || lower === "full") return "full";
  return undefined;
}
