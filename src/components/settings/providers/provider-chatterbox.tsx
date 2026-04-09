import { observer } from "mobx-react-lite";
import React from "react";
import { TTSPluginSettingsStore } from "../../../player/TTSPluginSettings";
import { OptionSelectSetting, TextInputSetting } from "../setting-components";
import {
  CHATTERBOX_MODEL_REPOS,
  ChatterboxModelChoice,
  ChatterboxModelInfo,
  getChatterboxModelInfo,
  modelInfoTypeToChoice,
  setChatterboxModelRepo,
} from "../../../models/chatterbox";

const VOICE_MODE_OPTIONS = [
  { label: "Predefined voice", value: "predefined" },
  { label: "Voice clone (reference audio)", value: "clone" },
] as const;

const OUTPUT_FORMAT_OPTIONS = [
  { label: "MP3", value: "mp3" },
  { label: "WAV", value: "wav" },
] as const;

function isValidURL(url: string): boolean {
  if (!url) return true;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

export const ChatterboxSettings = observer(
  ({ store }: { store: TTSPluginSettingsStore }) => {
    const [advancedOpen, setAdvancedOpen] = React.useState(false);
    return (
      <>
        <TextInputSetting
          name="API URL"
          description="Base URL of your self-hosted Chatterbox TTS server (e.g. http://chatterbox.homelab)."
          store={store}
          fieldName="chatterbox_apiBase"
          placeholder="http://localhost:8004"
          validation={{
            validate: isValidURL,
            errorMessage:
              "Please enter a valid URL (e.g. http://chatterbox.homelab)",
          }}
        />
        <ChatterboxModelSelector store={store} />
        <OptionSelectSetting
          name="Voice Mode"
          description="'Predefined' uses a built-in voice file on the server. 'Voice clone' uses a reference audio file for cloning."
          store={store}
          provider="chatterbox"
          fieldName="chatterbox_voiceMode"
          options={VOICE_MODE_OPTIONS}
        />
        {store.settings.chatterbox_voiceMode === "predefined" && (
          <TextInputSetting
            name="Predefined Voice File"
            description="Filename of the predefined voice on the server (e.g. Emily.wav)."
            store={store}
            provider="chatterbox"
            fieldName="chatterbox_predefinedVoice"
            placeholder="Emily.wav"
          />
        )}
        {store.settings.chatterbox_voiceMode === "clone" && (
          <TextInputSetting
            name="Reference Audio File"
            description="Filename of the reference audio to clone from (e.g. Friede.mp3). Must already be uploaded to the server's reference_audio folder."
            store={store}
            provider="chatterbox"
            fieldName="chatterbox_referenceAudio"
            placeholder="Friede.mp3"
          />
        )}
        <OptionSelectSetting
          name="Audio Format"
          description="Audio format to request from the Chatterbox server."
          store={store}
          provider="chatterbox"
          fieldName="chatterbox_outputFormat"
          options={OUTPUT_FORMAT_OPTIONS}
        />
        <div className="setting-item">
          <div className="setting-item-info">
            <div className="setting-item-name">
              Advanced Generation Parameters
            </div>
            <div className="setting-item-description">
              Fine-tune Chatterbox's voice synthesis. Defaults match the
              server's config.yaml defaults.
            </div>
          </div>
          <div className="setting-item-control">
            <button onClick={() => setAdvancedOpen(!advancedOpen)}>
              {advancedOpen ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        {advancedOpen && <AdvancedChatterboxSettings store={store} />}
      </>
    );
  },
);

const AdvancedChatterboxSettings: React.FC<{
  store: TTSPluginSettingsStore;
}> = observer(({ store }) => {
  const s = store.settings;
  const set = <K extends keyof typeof s>(key: K, value: (typeof s)[K]) =>
    store.updateModelSpecificSettings("chatterbox", { [key]: value });
  return (
    <>
      <NumberSlider
        label="Temperature"
        description="Sampling temperature. Lower values are more deterministic; higher values are more varied."
        min={0}
        max={1}
        step={0.05}
        value={s.chatterbox_temperature}
        onChange={(v) => set("chatterbox_temperature", v)}
      />
      <NumberSlider
        label="Exaggeration"
        description="Emotional expressiveness. Higher values produce more dramatic prosody."
        min={0}
        max={1}
        step={0.05}
        value={s.chatterbox_exaggeration}
        onChange={(v) => set("chatterbox_exaggeration", v)}
      />
      <NumberSlider
        label="CFG Weight"
        description="Classifier-free guidance weight. Controls how strongly the model follows the prompt."
        min={0}
        max={1}
        step={0.05}
        value={s.chatterbox_cfgWeight}
        onChange={(v) => set("chatterbox_cfgWeight", v)}
      />
      <NumberSlider
        label="Speed Factor"
        description="Playback speed multiplier applied during synthesis."
        min={0.5}
        max={2}
        step={0.05}
        value={s.chatterbox_speedFactor}
        onChange={(v) => set("chatterbox_speedFactor", v)}
      />
      <div className="setting-item">
        <div className="setting-item-info">
          <div className="setting-item-name">Seed</div>
          <div className="setting-item-description">
            Random seed for reproducible output. 0 means a new random seed each
            call.
          </div>
        </div>
        <div className="setting-item-control">
          <input
            type="number"
            value={s.chatterbox_seed}
            onChange={(e) =>
              set("chatterbox_seed", parseInt(e.target.value, 10) || 0)
            }
          />
        </div>
      </div>
      <div className="setting-item">
        <div className="setting-item-info">
          <div className="setting-item-name">Language</div>
          <div className="setting-item-description">
            Language code for synthesis (e.g. en, es, fr).
          </div>
        </div>
        <div className="setting-item-control">
          <input
            type="text"
            value={s.chatterbox_language}
            onChange={(e) => set("chatterbox_language", e.target.value)}
          />
        </div>
      </div>
    </>
  );
});

const NumberSlider: React.FC<{
  label: string;
  description: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, description, min, max, step, value, onChange }) => {
  return (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">{label}</div>
        <div className="setting-item-description">{description}</div>
      </div>
      <div
        className="setting-item-control"
        style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
      >
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
        <span style={{ minWidth: "2.5rem", textAlign: "right" }}>
          {value.toFixed(2)}
        </span>
      </div>
    </div>
  );
};

const MODEL_LABELS: Record<ChatterboxModelChoice, string> = {
  full: "Full (ResembleAI/chatterbox)",
  turbo: "Turbo (chatterbox-turbo)",
};

const ChatterboxModelSelector: React.FC<{
  store: TTSPluginSettingsStore;
}> = observer(({ store }) => {
  const apiBase = store.settings.chatterbox_apiBase;
  const [info, setInfo] = React.useState<ChatterboxModelInfo | undefined>(
    undefined,
  );
  const [pendingChoice, setPendingChoice] = React.useState<
    ChatterboxModelChoice | undefined
  >(undefined);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [info404, setInfo404] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setError(undefined);
    setInfo404(false);
    if (!apiBase) {
      setInfo(undefined);
      return;
    }
    const result = await getChatterboxModelInfo(apiBase);
    if (!result) {
      setInfo(undefined);
      setInfo404(true);
      return;
    }
    setInfo(result);
    setPendingChoice(modelInfoTypeToChoice(result.type));
  }, [apiBase]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const currentChoice = info ? modelInfoTypeToChoice(info.type) : undefined;
  const turboAvailable = info?.turbo_available_in_package ?? true;
  const isDirty =
    pendingChoice !== undefined && pendingChoice !== currentChoice;

  const onApply = React.useCallback(async () => {
    if (!pendingChoice) return;
    setBusy(true);
    setError(undefined);
    const repoId = CHATTERBOX_MODEL_REPOS[pendingChoice];
    const errMsg = await setChatterboxModelRepo(apiBase, repoId);
    if (errMsg) {
      setError(errMsg);
      setBusy(false);
      return;
    }
    // Poll model-info every 2s for up to 60s waiting for the new model
    // to load before we re-enable the controls.
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      const updated = await getChatterboxModelInfo(apiBase);
      if (updated && modelInfoTypeToChoice(updated.type) === pendingChoice) {
        setInfo(updated);
        setBusy(false);
        return;
      }
    }
    setError(
      "Model swap timed out after 60s. Check the Chatterbox server logs.",
    );
    setBusy(false);
  }, [apiBase, pendingChoice]);

  return (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">Loaded Model</div>
        <div className="setting-item-description">
          {info404
            ? "Couldn't reach the Chatterbox server. Check the API URL above."
            : info
              ? `Currently loaded: ${info.type}${
                  info.loaded ? "" : " (not loaded)"
                }. Switching the model writes to the server's config.yaml and triggers a hot-swap, which affects every client of this server.`
              : "Loading model info..."}
        </div>
        {error && (
          <div
            className="setting-item-description tts-error-text"
            style={{ marginTop: "0.25rem" }}
          >
            {error}
          </div>
        )}
      </div>
      <div
        className="setting-item-control"
        style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
      >
        <select
          value={pendingChoice ?? ""}
          disabled={busy || !info}
          onChange={(e) =>
            setPendingChoice(
              e.target.value === ""
                ? undefined
                : (e.target.value as ChatterboxModelChoice),
            )
          }
        >
          <option value="">—</option>
          <option value="full">{MODEL_LABELS.full}</option>
          <option value="turbo" disabled={!turboAvailable}>
            {MODEL_LABELS.turbo}
            {!turboAvailable && " (not installed)"}
          </option>
        </select>
        <button onClick={onApply} disabled={busy || !isDirty}>
          {busy ? "Applying..." : "Apply"}
        </button>
        <button onClick={() => void refresh()} disabled={busy}>
          Refresh
        </button>
      </div>
    </div>
  );
});
