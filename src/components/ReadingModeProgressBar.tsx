import { observer } from "mobx-react-lite";
import * as React from "react";
import { AudioStore } from "../player/AudioStore";

/**
 * Reading-mode progress indicator: "Sentence N of M" label plus a thin
 * accent-colored progress bar. Rendered beneath the reading-mode player
 * toolbar to give users a sense of playback position since the
 * CodeMirror-based sentence highlight is not available in reading mode.
 *
 * Renders nothing when there is no active playback.
 */
export const ReadingModeProgressBar = observer(
  ({ player }: { player: AudioStore }): React.ReactNode => {
    const active = player.activeText;
    if (!active) return null;
    const total = active.audio.chunks.length;
    if (total <= 0) return null;
    const position = active.position;
    // Clamp in case position briefly exceeds bounds during transitions
    const displayPosition = Math.min(Math.max(position, 0), total - 1);
    const pct = ((displayPosition + 1) / total) * 100;
    return (
      <div className="tts-reading-progress">
        <span className="tts-reading-progress-label">
          {`Sentence ${displayPosition + 1} of ${total}`}
        </span>
        <div className="tts-reading-progress-track">
          <div
            className="tts-reading-progress-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  },
);
