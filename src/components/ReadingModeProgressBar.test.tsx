import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { ReadingModeProgressBar } from "./ReadingModeProgressBar";
import { AudioStore } from "../player/AudioStore";

function makePlayer(position: number | null, chunkCount: number): AudioStore {
  if (position === null) {
    return { activeText: null } as unknown as AudioStore;
  }
  return {
    activeText: {
      position,
      audio: {
        chunks: new Array(chunkCount).fill({}),
      },
    },
  } as unknown as AudioStore;
}

describe("ReadingModeProgressBar", () => {
  it("renders nothing when there is no active playback", () => {
    const { container } = render(
      <ReadingModeProgressBar player={makePlayer(null, 0)} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when there are zero chunks", () => {
    const { container } = render(
      <ReadingModeProgressBar player={makePlayer(0, 0)} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders 'Sentence 1 of N' at the first chunk", () => {
    render(<ReadingModeProgressBar player={makePlayer(0, 10)} />);
    expect(screen.getByText("Sentence 1 of 10")).toBeInTheDocument();
  });

  it("renders 'Sentence N of N' at the last chunk", () => {
    render(<ReadingModeProgressBar player={makePlayer(9, 10)} />);
    expect(screen.getByText("Sentence 10 of 10")).toBeInTheDocument();
  });

  it("clamps a negative position to the first chunk", () => {
    render(<ReadingModeProgressBar player={makePlayer(-1, 5)} />);
    expect(screen.getByText("Sentence 1 of 5")).toBeInTheDocument();
  });

  it("clamps an out-of-range position to the last chunk", () => {
    render(<ReadingModeProgressBar player={makePlayer(99, 5)} />);
    expect(screen.getByText("Sentence 5 of 5")).toBeInTheDocument();
  });

  it("sets the progress fill width proportionally", () => {
    const { container } = render(
      <ReadingModeProgressBar player={makePlayer(4, 10)} />,
    );
    const fill = container.querySelector(
      ".tts-reading-progress-fill",
    ) as HTMLElement | null;
    expect(fill).not.toBeNull();
    // Position 4 is the 5th sentence of 10 -> 50%.
    expect(fill!.style.width).toBe("50%");
  });
});
