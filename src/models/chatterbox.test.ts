import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  chatterboxTextToSpeech,
  chatterboxCallTextToSpeech,
  validateChatterboxConnection,
  getChatterboxModelInfo,
  setChatterboxModelRepo,
  modelInfoTypeToChoice,
  CHATTERBOX_MODEL_REPOS,
} from "./chatterbox";
import {
  DEFAULT_SETTINGS,
  TTSPluginSettings,
} from "../player/TTSPluginSettings";
import { TTSModelOptions } from "./tts-model";

global.fetch = vi.fn();

function settingsFor(
  overrides: Partial<TTSPluginSettings> = {},
): TTSPluginSettings {
  return {
    ...DEFAULT_SETTINGS,
    chatterbox_apiBase: "http://chatterbox.test",
    chatterbox_voiceMode: "predefined",
    chatterbox_predefinedVoice: "Emily.wav",
    ...overrides,
  };
}

describe("Chatterbox TTS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("convertToOptions", () => {
    it("reports the predefined voice when voiceMode is 'predefined'", () => {
      const opts = chatterboxTextToSpeech.convertToOptions(
        settingsFor({ chatterbox_predefinedVoice: "Narrator.wav" }),
      );
      expect(opts.voice).toBe("Narrator.wav");
      expect(opts.model).toBe("chatterbox:predefined");
      expect(opts.apiUri).toBe("http://chatterbox.test");
    });

    it("reports the reference audio when voiceMode is 'clone'", () => {
      const opts = chatterboxTextToSpeech.convertToOptions(
        settingsFor({
          chatterbox_voiceMode: "clone",
          chatterbox_referenceAudio: "Friede.mp3",
        }),
      );
      expect(opts.voice).toBe("Friede.mp3");
      expect(opts.model).toBe("chatterbox:clone");
    });

    it("reports the configured output format", () => {
      const opts = chatterboxTextToSpeech.convertToOptions(
        settingsFor({ chatterbox_outputFormat: "wav" }),
      );
      expect(opts.responseFormat).toBe("wav");
    });
  });

  describe("chatterboxCallTextToSpeech", () => {
    const baseOptions: TTSModelOptions = {
      apiUri: "http://chatterbox.test",
      voice: "Emily.wav",
      model: "chatterbox:predefined",
      responseFormat: "mp3",
    };

    it("POSTs to /tts with the predefined voice body", async () => {
      const audio = new ArrayBuffer(128);
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: vi.fn().mockResolvedValue(audio),
      } as unknown as Response);

      const result = await chatterboxCallTextToSpeech(
        "Hello world",
        baseOptions,
        settingsFor(),
      );

      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe("http://chatterbox.test/tts");
      const body = JSON.parse((init as RequestInit).body as string);
      expect(body.text).toBe("Hello world");
      expect(body.voice_mode).toBe("predefined");
      expect(body.predefined_voice_id).toBe("Emily.wav");
      expect(body.reference_audio_filename).toBeUndefined();
      expect(body.output_format).toBe("mp3");
      expect(body.split_text).toBe(false);
      expect(body.temperature).toBe(DEFAULT_SETTINGS.chatterbox_temperature);
      expect(body.exaggeration).toBe(DEFAULT_SETTINGS.chatterbox_exaggeration);
      expect(body.cfg_weight).toBe(DEFAULT_SETTINGS.chatterbox_cfgWeight);
      expect(result.data).toBe(audio);
      expect(result.format).toBe("mp3");
    });

    it("POSTs with reference audio when voiceMode is 'clone'", async () => {
      const audio = new ArrayBuffer(32);
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: vi.fn().mockResolvedValue(audio),
      } as unknown as Response);

      await chatterboxCallTextToSpeech(
        "Clone test",
        baseOptions,
        settingsFor({
          chatterbox_voiceMode: "clone",
          chatterbox_referenceAudio: "Friede.mp3",
        }),
      );

      const [, init] = vi.mocked(fetch).mock.calls[0];
      const body = JSON.parse((init as RequestInit).body as string);
      expect(body.voice_mode).toBe("clone");
      expect(body.reference_audio_filename).toBe("Friede.mp3");
      expect(body.predefined_voice_id).toBeUndefined();
    });

    it("tolerates trailing slash on apiUri", async () => {
      const audio = new ArrayBuffer(16);
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: vi.fn().mockResolvedValue(audio),
      } as unknown as Response);

      await chatterboxCallTextToSpeech(
        "test",
        { ...baseOptions, apiUri: "http://chatterbox.test/" },
        settingsFor(),
      );

      const [url] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe("http://chatterbox.test/tts");
    });

    it("throws a clear error when apiUri is missing", async () => {
      await expect(
        chatterboxCallTextToSpeech(
          "test",
          { ...baseOptions, apiUri: undefined },
          settingsFor(),
        ),
      ).rejects.toThrow(/API base URL/);
    });

    it("throws when predefined voice is not set in predefined mode", async () => {
      await expect(
        chatterboxCallTextToSpeech(
          "test",
          baseOptions,
          settingsFor({ chatterbox_predefinedVoice: "" }),
        ),
      ).rejects.toThrow(/predefined voice/);
    });

    it("throws when reference audio is not set in clone mode", async () => {
      await expect(
        chatterboxCallTextToSpeech(
          "test",
          baseOptions,
          settingsFor({
            chatterbox_voiceMode: "clone",
            chatterbox_referenceAudio: "",
          }),
        ),
      ).rejects.toThrow(/reference audio/);
    });

    it("surfaces server error detail via TTSErrorInfo", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 404,
        json: vi
          .fn()
          .mockResolvedValue({ detail: "Predefined voice file not found." }),
      } as unknown as Response);

      await expect(
        chatterboxCallTextToSpeech("test", baseOptions, settingsFor()),
      ).rejects.toThrow(/HTTP 404/);
    });

    it("propagates network errors", async () => {
      vi.mocked(fetch).mockRejectedValue(new Error("ECONNREFUSED"));

      await expect(
        chatterboxCallTextToSpeech("test", baseOptions, settingsFor()),
      ).rejects.toThrow("ECONNREFUSED");
    });
  });

  describe("validateChatterboxConnection", () => {
    it("returns undefined on a healthy server", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ model: "chatterbox" }),
      } as unknown as Response);

      const result = await validateChatterboxConnection(
        "http://chatterbox.test",
      );
      expect(result).toBeUndefined();
      const [url] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe("http://chatterbox.test/api/model-info");
    });

    it("returns an error string on HTTP failure", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
      } as unknown as Response);

      const result = await validateChatterboxConnection(
        "http://chatterbox.test",
      );
      expect(result).toMatch(/HTTP 500/);
    });

    it("returns an error string on network failure", async () => {
      vi.mocked(fetch).mockRejectedValue(new Error("ECONNREFUSED"));

      const result = await validateChatterboxConnection(
        "http://chatterbox.test",
      );
      expect(result).toMatch(/Cannot connect/);
      expect(result).toMatch(/ECONNREFUSED/);
    });
  });

  describe("validateConnection (TTSModel entry point)", () => {
    it("returns a helpful message when apiBase is empty", async () => {
      const result = await chatterboxTextToSpeech.validateConnection(
        settingsFor({ chatterbox_apiBase: "" }),
      );
      expect(result).toMatch(/API base URL/);
    });
  });

  describe("modelInfoTypeToChoice", () => {
    it("maps 'original' to 'full'", () => {
      expect(modelInfoTypeToChoice("original")).toBe("full");
    });
    it("maps 'full' to 'full'", () => {
      expect(modelInfoTypeToChoice("full")).toBe("full");
    });
    it("maps 'turbo' to 'turbo'", () => {
      expect(modelInfoTypeToChoice("turbo")).toBe("turbo");
    });
    it("returns undefined for unknown types", () => {
      expect(modelInfoTypeToChoice("xtts")).toBeUndefined();
      expect(modelInfoTypeToChoice("")).toBeUndefined();
      expect(modelInfoTypeToChoice(undefined)).toBeUndefined();
    });
  });

  describe("getChatterboxModelInfo", () => {
    it("returns parsed model info on success", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({
          loaded: true,
          type: "original",
          turbo_available_in_package: true,
        }),
      } as unknown as Response);

      const info = await getChatterboxModelInfo("http://chatterbox.test");
      expect(info).toEqual({
        loaded: true,
        type: "original",
        turbo_available_in_package: true,
      });
      const [url] = vi.mocked(fetch).mock.calls[0];
      expect(url).toBe("http://chatterbox.test/api/model-info");
    });

    it("returns undefined on HTTP error", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
      } as unknown as Response);

      const info = await getChatterboxModelInfo("http://chatterbox.test");
      expect(info).toBeUndefined();
    });

    it("returns undefined on network error", async () => {
      vi.mocked(fetch).mockRejectedValue(new Error("ECONNREFUSED"));
      const info = await getChatterboxModelInfo("http://chatterbox.test");
      expect(info).toBeUndefined();
    });

    it("returns undefined when apiBase is empty", async () => {
      const info = await getChatterboxModelInfo("");
      expect(info).toBeUndefined();
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("setChatterboxModelRepo", () => {
    it("POSTs to save_settings then restart_server with the chosen repo", async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        status: 200,
      } as unknown as Response);

      const result = await setChatterboxModelRepo(
        "http://chatterbox.test",
        CHATTERBOX_MODEL_REPOS.turbo,
      );

      expect(result).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(2);
      const [saveUrl, saveInit] = vi.mocked(fetch).mock.calls[0];
      const [restartUrl] = vi.mocked(fetch).mock.calls[1];
      expect(saveUrl).toBe("http://chatterbox.test/save_settings");
      expect(restartUrl).toBe("http://chatterbox.test/restart_server");
      const body = JSON.parse((saveInit as RequestInit).body as string);
      expect(body).toEqual({ model: { repo_id: "chatterbox-turbo" } });
    });

    it("returns an error message when save_settings fails", async () => {
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: false,
        status: 500,
      } as unknown as Response);

      const result = await setChatterboxModelRepo(
        "http://chatterbox.test",
        CHATTERBOX_MODEL_REPOS.full,
      );
      expect(result).toMatch(/save_settings/);
      expect(fetch).toHaveBeenCalledTimes(1); // didn't reach restart
    });

    it("returns an error message when restart_server fails", async () => {
      vi.mocked(fetch)
        .mockResolvedValueOnce({ ok: true, status: 200 } as unknown as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
        } as unknown as Response);

      const result = await setChatterboxModelRepo(
        "http://chatterbox.test",
        CHATTERBOX_MODEL_REPOS.full,
      );
      expect(result).toMatch(/restart_server/);
    });

    it("returns an error message when apiBase is empty", async () => {
      const result = await setChatterboxModelRepo(
        "",
        CHATTERBOX_MODEL_REPOS.full,
      );
      expect(result).toMatch(/not configured/);
    });
  });
});
