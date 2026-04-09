import { ModelProvider } from "../player/TTSPluginSettings";
import { TTSModel } from "./tts-model";
import { openAITextToSpeech } from "./openai";
import { geminiTextToSpeech } from "./gemini";
import { humeTextToSpeech } from "./hume";
import { openAILikeTextToSpeech } from "./openai-like";
import { elevenLabsTextToSpeech } from "./elevenlabs";
import { azureTextToSpeech } from "./azure";
import { minimaxTextToSpeech } from "./minimax";
import { inworldTextToSpeech } from "./inworld";
import { pollyTextToSpeech } from "./polly";
import { chatterboxTextToSpeech } from "./chatterbox";

export const REGISTRY: Record<ModelProvider, TTSModel> = {
  openai: openAITextToSpeech,
  gemini: geminiTextToSpeech,
  hume: humeTextToSpeech,
  openaicompat: openAILikeTextToSpeech,
  elevenlabs: elevenLabsTextToSpeech,
  azure: azureTextToSpeech,
  minimax: minimaxTextToSpeech,
  inworld: inworldTextToSpeech,
  polly: pollyTextToSpeech,
  chatterbox: chatterboxTextToSpeech,
};

export function hasNamedVoice(provider: ModelProvider): boolean {
  // Chatterbox uses a filename, not a free-form voice string, but it
  // does have an explicit voice choice that must match a file on the
  // server, so it counts as "named".
  return provider !== "hume" && provider !== "openaicompat";
}
