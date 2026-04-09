import { MarkdownView, Plugin, WorkspaceLeaf } from "obsidian";
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { autorun, IReactionDisposer } from "mobx";
import { AudioStore } from "../player/AudioStore";
import { AudioSink } from "../player/AudioSink";
import { TTSPluginSettingsStore } from "../player/TTSPluginSettings";
import { ObsidianBridge } from "./ObsidianBridge";
import { TTSActions, createTTSActions } from "../player/TTSActions";
import { EditorActionIcon } from "../components/EditorActionIcon";
import { TTSControlMenuContent } from "../components/TTSControlMenu";
import { PlayerView } from "../components/PlayerView";
import { ReadingModeProgressBar } from "../components/ReadingModeProgressBar";

const EDITOR_ACTION_ATTR = "data-aloud-action";
const READING_TOOLBAR_ATTR = "data-aloud-reading-toolbar";

interface ActionButtonState {
  root?: Root;
  disposer?: IReactionDisposer;
  readingRoot?: Root;
  readingEl?: HTMLElement;
}

/**
 * Manages the editor action button.
 *
 * Behavior differs by platform:
 * - Desktop/tablets: Static icon, click always plays selection
 * - Mobile phones: Visualizer when playing, menu on click when active
 */
export class TTSEditorAction {
  private actions: TTSActions;
  private leafStates = new Map<WorkspaceLeaf, ActionButtonState>();
  private menuRoot: Root | null = null;
  private menuContainer: HTMLElement | null = null;

  constructor(
    private plugin: Plugin,
    private player: AudioStore,
    private settings: TTSPluginSettingsStore,
    private bridge: ObsidianBridge,
    private sink: AudioSink,
  ) {
    this.actions = createTTSActions(player, settings, bridge);
  }

  private get isMobilePhone(): boolean {
    return isMobilePhone(this.bridge);
  }

  /**
   * Register the editor action button handlers.
   * Should be called during plugin onload().
   */
  register(): void {
    // Add to newly opened leaves
    this.plugin.registerEvent(
      this.plugin.app.workspace.on("active-leaf-change", (leaf) => {
        this.addToLeaf(leaf);
        this.pruneLeafStates();
      }),
    );

    // Re-run addToLeaf on layout changes so the reading-mode toolbar is
    // re-attached when the user toggles edit <-> reading (which recreates
    // the preview container) or when split views are rearranged.
    this.plugin.registerEvent(
      this.plugin.app.workspace.on("layout-change", () => {
        this.pruneLeafStates();
        this.plugin.app.workspace.iterateAllLeaves((leaf) => {
          this.addToLeaf(leaf);
        });
      }),
    );

    // Add to all existing leaves
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      this.addToLeaf(leaf);
    });
  }

  /**
   * Clean up all action buttons.
   * Should be called during plugin onunload().
   */
  destroy(): void {
    this.closeMenu();
    for (const [, state] of this.leafStates) {
      this.cleanupState(state);
    }
    this.leafStates.clear();
  }

  private cleanupState(state: ActionButtonState): void {
    if (state.disposer) state.disposer();
    if (state.root) state.root.unmount();
    if (state.readingRoot) {
      try {
        state.readingRoot.unmount();
      } catch {
        // Already unmounted; ignore.
      }
    }
    if (state.readingEl) state.readingEl.remove();
  }

  private addToLeaf(leaf: WorkspaceLeaf | null): void {
    const view = leaf?.view;
    if (!(view instanceof MarkdownView)) return;

    // Prevent duplicates (leaf can be re-used)
    const container = view.containerEl as HTMLElement;
    const existing = container.querySelector(`[${EDITOR_ACTION_ATTR}="1"]`);
    if (existing) {
      existing.remove();
    }

    // Create action button
    const action = view.addAction("audio-lines", "Aloud TTS", (evt) => {
      this.handleClick(evt);
    });
    action.setAttr(EDITOR_ACTION_ATTR, "1");

    // On mobile phones, mount React for reactive visualizer icon
    // On desktop/tablets, keep the default static icon
    if (this.isMobilePhone) {
      const { root, disposer } = this.mountReactIcon(action);

      // Store state for cleanup
      if (leaf) {
        this.leafStates.set(leaf, {
          ...(this.leafStates.get(leaf) ?? {}),
          root,
          disposer,
        });
      }
    }

    // Mount a PlayerView toolbar into the reading-mode container so that
    // playback controls and a sentence-progress indicator are available
    // when the user is reading a note in preview mode (upstream Aloud
    // renders the toolbar only inside the CodeMirror editor panel, which
    // does not exist in reading mode).
    this.addReadingModeToolbar(view, leaf);
  }

  private addReadingModeToolbar(
    view: MarkdownView,
    leaf: WorkspaceLeaf | null,
  ): void {
    // Mobile phones already have no PlayerView in edit mode (broken in
    // Obsidian 1.11), so the reading-mode toolbar should follow suit.
    if (this.isMobilePhone) return;

    const readingContainer = view.previewMode?.containerEl;
    if (!readingContainer) return;

    // Idempotency: if a toolbar already exists in this container from a
    // previous leaf activation, leave it alone. PlayerView reads MobX
    // observables, so it updates reactively without remount.
    if (
      readingContainer.querySelector(`[${READING_TOOLBAR_ATTR}="1"]`) !== null
    ) {
      return;
    }

    // If the leaf has a stale readingRoot from a previous container
    // (e.g. the user toggled edit <-> reading and the preview element was
    // recreated), unmount it before creating a new one.
    const prev = leaf ? this.leafStates.get(leaf) : undefined;
    if (prev?.readingRoot) {
      try {
        prev.readingRoot.unmount();
      } catch {
        // Already unmounted; ignore.
      }
    }
    if (prev?.readingEl) {
      prev.readingEl.remove();
    }

    const toolbarEl = document.createElement("div");
    toolbarEl.addClass("tts-toolbar");
    toolbarEl.addClass("tts-reading-toolbar");
    toolbarEl.setAttr(READING_TOOLBAR_ATTR, "1");
    readingContainer.prepend(toolbarEl);

    const readingRoot = createRoot(toolbarEl);
    readingRoot.render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(PlayerView, {
          player: this.player,
          settings: this.settings,
          sink: this.sink,
          obsidian: this.bridge,
          alwaysShow: true,
        }),
        React.createElement(ReadingModeProgressBar, {
          player: this.player,
        }),
      ),
    );

    if (leaf) {
      this.leafStates.set(leaf, {
        ...(this.leafStates.get(leaf) ?? {}),
        readingRoot,
        readingEl: toolbarEl,
      });
    }
  }

  private mountReactIcon(actionButton: HTMLElement): {
    root: Root;
    disposer: IReactionDisposer;
  } {
    // Clear default icon content
    actionButton.empty();

    // Create React root
    const root = createRoot(actionButton);

    // Use MobX autorun to re-render on state changes
    const disposer = autorun(() => {
      root.render(
        React.createElement(EditorActionIcon, {
          player: this.player,
          sink: this.sink,
        }),
      );
    });

    return { root, disposer };
  }

  private handleClick(evt: MouseEvent): void {
    // Stop propagation to prevent immediate close of menu
    evt.stopPropagation();
    evt.preventDefault();

    // Desktop/tablets: always just play selection (like old ribbon icon)
    if (!this.isMobilePhone) {
      this.actions.playSelection();
      return;
    }

    // Mobile phones: play if idle, show menu if active
    if (!this.player.activeText) {
      this.actions.playSelection();
      return;
    }

    // If playing, show control menu
    this.showMenu(evt);
  }

  private showMenu(_evt: MouseEvent): void {
    // Close any existing menu
    this.closeMenu();

    // Create backdrop like Obsidian does
    const backdrop = document.createElement("div");
    backdrop.addClass("suggestion-bg");
    backdrop.style.opacity = "0.85";
    backdrop.addEventListener("click", () => this.closeMenu());
    document.body.appendChild(backdrop);

    // Create the menu container - no positioning, let Obsidian CSS handle it
    this.menuContainer = document.createElement("div");
    this.menuContainer.addClass("menu");
    document.body.appendChild(this.menuContainer);

    // Store backdrop for cleanup
    (this.menuContainer as any)._backdrop = backdrop;

    // Mount the React menu content (without outer .menu wrapper since container already has it)
    this.menuRoot = createRoot(this.menuContainer);
    this.menuRoot.render(
      React.createElement(TTSControlMenuContent, {
        actions: this.actions,
        player: this.player,
        settings: this.settings,
        onClose: () => this.closeMenu(),
      }),
    );
  }

  private closeMenu(): void {
    if (this.menuRoot) {
      this.menuRoot.unmount();
      this.menuRoot = null;
    }
    if (this.menuContainer) {
      // Remove backdrop if it exists
      const backdrop = (this.menuContainer as any)._backdrop as HTMLElement;
      backdrop?.remove();
      this.menuContainer.remove();
      this.menuContainer = null;
    }
  }

  private pruneLeafStates(): void {
    for (const [leaf, state] of this.leafStates) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) {
        this.disposeLeafState(leaf, state);
        continue;
      }
      const isConnected = view.containerEl?.isConnected;
      if (!isConnected) {
        this.disposeLeafState(leaf, state);
      }
    }
  }

  private disposeLeafState(
    leaf: WorkspaceLeaf,
    state: ActionButtonState,
  ): void {
    this.cleanupState(state);
    this.leafStates.delete(leaf);
  }
}

/**
 * Check if the current device is a mobile phone (not tablet).
 * Mobile phone is detected when BOTH conditions are true:
 * - app.isMobile === true
 * - window.innerWidth < 600
 */
export function isMobilePhone(bridge: ObsidianBridge): boolean {
  return bridge.isMobile() && window.innerWidth < 600;
}
