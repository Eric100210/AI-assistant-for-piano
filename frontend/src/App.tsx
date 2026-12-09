import { useEffect, useRef, useState } from "react";

import { analyzeAudio, analyzeManual, refreshSuggestions, saveChordEdit, sendMessage } from "./api/client";
import { AnalysisPanel } from "./components/AnalysisPanel";
import { AnalyzingPanel } from "./components/AnalyzingPanel";
import { AppHeader } from "./components/AppHeader";
import { ChatPanel } from "./components/ChatPanel";
import { ContinuationExplorer } from "./components/ContinuationExplorer";
import { ManualPanel } from "./components/ManualPanel";
import { PredictionControls } from "./components/PredictionControls";
import { UploadPanel } from "./components/UploadPanel";
import { pages, useNavigation } from "./navigation";
import { Practice } from "./practice/Practice";
import { ProfilePage } from "./practice/ProfilePage";
import { sameChords, type Favorite } from "./practice/progress";
import { usePracticeData } from "./practice/usePracticeData";
import type { Analysis, ChatMessage, ChordEdit, PredictionBranch, PredictionFilters } from "./types";
import styles from "./App.module.css";
import practiceStyles from "./practice/Workspace.module.css";

let messageCounter = 0;
type InputMode = "audio" | "manual";
function nextMessageId(): string {
  messageCounter += 1;
  return `m-${messageCounter}`;
}

function welcomeMessage(analysis: Analysis, file?: File): ChatMessage {
  const content = file && analysis.progression.every((event) => event.chord === null)
    ? "I found no clear chords in this recording. You can still ask me a music theory question."
    : "Ask me about your progression or what you could play next.";
  return {
    id: nextMessageId(),
    role: "assistant",
    content,
  };
}

function scrollToExplorer(explorer: HTMLDivElement): void {
  explorer.focus({ preventScroll: true });
  explorer.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "start",
  });
}

export default function App(): JSX.Element {
  const { page, navigate } = useNavigation();
  const practice = usePracticeData();
  const [mode, setMode] = useState<InputMode | null>(null);
  const [manualChords, setManualChords] = useState<string[]>([]);
  const [filters, setFilters] = useState<PredictionFilters>({ genre: null, decade: null });
  const [continuationLength, setContinuationLength] = useState(1);
  const [result, setResult] = useState<{
    analysis: Analysis;
    file?: File;
    exploredBranches?: PredictionBranch[];
  } | null>(null);
  const analysis = result?.analysis;
  const exploredBranches = result?.exploredBranches ?? [];
  const [isExplorerOpen, setIsExplorerOpen] = useState(false);
  const canExplore = analysis?.suggestion.branches.some(({ prefix, choices }) => !prefix.length && choices.length);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isEditingChord, setIsEditingChord] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingAnalysis = useRef<AbortController | null>(null);
  const pendingChat = useRef<AbortController | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  const pendingEditorFocus = useRef(false);

  useEffect(() => {
    document.title = `MusAIc · ${pages[page].label}`;
    if (previousPage.current === page) return;
    previousPage.current = page;
    window.scrollTo(0, 0);
    if (page === "chords" && pendingEditorFocus.current) {
      pendingEditorFocus.current = false;
      const progression = mainRef.current?.querySelector<HTMLElement>("[aria-label='Selected progression']");
      progression?.scrollIntoView({ block: "center" });
      progression?.focus({ preventScroll: true });
    } else {
      mainRef.current?.querySelector<HTMLElement>(`[data-page="${page}"] h1`)?.focus({ preventScroll: true });
    }
  }, [page]);

  useEffect(() => {
    if (isExplorerOpen && explorerRef.current) scrollToExplorer(explorerRef.current);
  }, [isExplorerOpen]);

  function openExplorer(): void {
    if (explorerRef.current) scrollToExplorer(explorerRef.current);
    else setIsExplorerOpen(true);
  }

  async function runAnalysis(
    request: (signal: AbortSignal) => Promise<Analysis>, file?: File, refresh = false,
  ): Promise<void> {
    pendingAnalysis.current?.abort();
    const controller = new AbortController();
    pendingAnalysis.current = controller;
    setError(null);
    if (!refresh) {
      clearChat();
      setSelectedFileName(file?.name ?? null);
      setResult(null);
      setIsExplorerOpen(false);
    }
    setIsAnalyzing(true);

    try {
      const updated = await request(controller.signal);
      if (controller.signal.aborted) return;
      setResult({ analysis: updated, file });
      if (!refresh) setMessages([welcomeMessage(updated, file)]);
      // Amène l'utilisateur vers les résultats une fois le DOM mis à jour.
      requestAnimationFrame(() =>
        workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Analysis failed.");
      }
    } finally {
      if (pendingAnalysis.current === controller) {
        pendingAnalysis.current = null;
        setIsAnalyzing(false);
      }
    }
  }

  async function handleChordEdit(edit: ChordEdit): Promise<Analysis> {
    if (!result?.file) throw new Error("Select a recording to edit its chords.");
    if (pendingAnalysis.current || isEditingChord) throw new Error("Wait for the current update to finish.");
    setIsEditingChord(true);
    try {
      const updated = await saveChordEdit(result.analysis, edit);
      setResult((current) => current?.analysis === result.analysis ? { analysis: updated, file: result.file } : current);
      return updated;
    } finally {
      setIsEditingChord(false);
    }
  }

  const predictionSettingsChanged = (
    filters.genre !== (analysis?.filters?.genre ?? null)
    || filters.decade !== (analysis?.filters?.decade ?? null)
    || continuationLength !== analysis?.continuationLength
  );

  function applyPredictionSettings(): void {
    if (!result || isEditingChord || pendingAnalysis.current) return;
    void runAnalysis(
      (signal) => refreshSuggestions({ analysis: result.analysis, filters, continuationLength }, signal),
      result.file, true,
    );
  }

  async function handleSend(query: string): Promise<void> {
    if (!analysis || pendingChat.current) return;
    const request = new AbortController();
    pendingChat.current = request;
    setMessages((previous) => [
      ...previous,
      { id: nextMessageId(), role: "user", content: query },
    ]);
    setIsThinking(true);

    try {
      const reply = await sendMessage(query, messages.slice(1), {
        ...analysis,
        suggestion: {
          ...analysis.suggestion,
          branches: [...analysis.suggestion.branches, ...exploredBranches],
        },
      }, request.signal);
      if (request.signal.aborted) return;
      setMessages((previous) => [
        ...previous,
        { id: nextMessageId(), role: "assistant", content: reply },
      ]);
    } catch {
      if (request.signal.aborted) return;
      setMessages((previous) => [
        ...previous,
        {
          id: nextMessageId(),
          role: "assistant",
          content: "The assistant is temporarily unavailable.",
        },
      ]);
    } finally {
      if (pendingChat.current === request) {
        pendingChat.current = null;
        setIsThinking(false);
      }
    }
  }

  function clearChat(): void {
    pendingChat.current?.abort();
    pendingChat.current = null;
    setMessages([]);
    setIsThinking(false);
  }

  function handleReset(): void {
    pendingAnalysis.current?.abort();
    pendingAnalysis.current = null;
    clearChat();
    setResult(null);
    setIsExplorerOpen(false);
    setSelectedFileName(null);
    setError(null);
    setIsAnalyzing(false);
  }

  function chooseMode(next: InputMode): void {
    if (next === mode) return;
    handleReset();
    setMode(next);
  }

  function isFavorite(chords: string[]): boolean {
    return practice.data.favorites.some((favorite) => sameChords(favorite.chords, chords));
  }

  function saveFavorite(chords: string[], continuation = false): void {
    const preview = chords.slice(0, 4).join(" → ") + (chords.length > 4 ? " …" : "");
    practice.addFavorite(chords, continuation ? `Continuation · ${preview}` : preview);
  }

  function openFavorite(favorite: Favorite): void {
    if (!sameChords(manualChords, favorite.chords)) {
      if (manualChords.length && !window.confirm("Replace the progression in your manual editor?")) return;
      handleReset();
      setManualChords(favorite.chords);
    } else if (mode !== "manual") {
      handleReset();
    }
    setMode("manual");
    pendingEditorFocus.current = true;
    navigate("chords");
  }

  return (
    <div className={styles.app}>
      <AppHeader page={page} onNavigate={navigate} />

      <main className={styles.main} ref={mainRef}>
        {practice.storageError && (
          <div className={practiceStyles.notice}>
            <p role="alert">Browser storage is unavailable or full. Your changes are still available in this tab.</p>
            <button type="button" onClick={practice.retry}>Retry saving</button>
          </div>
        )}
        <div className={styles.page} data-page="chords" hidden={page !== "chords"}>
          <section className={styles.hero}>
            <h1 className={styles.title} tabIndex={-1}>
              MusAIc: your piano improvisation assistant
            </h1>
            <p className={styles.subtitle}>
              Upload a short piano clip or enter your chords to find out what you could play next.
            </p>

            <ul className={styles.features}>
              <li className={styles.feature}>Key</li>
              <li className={styles.feature}>Chords</li>
              <li className={styles.feature}>Next chords</li>
              <li className={styles.feature}>Direct chat</li>
            </ul>
          </section>

          <section className={styles.modePicker} aria-labelledby="input-mode-title">
            <h2 id="input-mode-title">Choose a mode</h2>
            <div className={styles.modeChoices}>
              <button type="button" aria-pressed={mode === "audio"} onClick={() => chooseMode("audio")}>
                Audio recognition
              </button>
              <button type="button" aria-pressed={mode === "manual"} onClick={() => chooseMode("manual")}>
                Manual
              </button>
            </div>
          </section>

          {mode && (
            <PredictionControls
              filters={filters}
              length={continuationLength}
              disabled={isAnalyzing || isEditingChord}
              onChange={setFilters}
              onLengthChange={setContinuationLength}
              onApply={result && predictionSettingsChanged ? applyPredictionSettings : undefined}
            />
          )}
          {mode === "audio" && (
            <UploadPanel
              onFileSelected={(file) => {
                void runAnalysis((signal) => analyzeAudio(file, filters, continuationLength, signal), file);
              }}
              selectedFileName={selectedFileName}
              isAnalyzing={isAnalyzing}
              onReset={handleReset}
            />
          )}
          {mode === "manual" && (
            <ManualPanel
              chords={manualChords}
              isFavorite={isFavorite(manualChords)}
              onSaveFavorite={() => saveFavorite(manualChords)}
              onChange={(chords) => {
                setManualChords(chords);
                if (result || error) handleReset();
              }}
              onAnalyze={() => {
                void runAnalysis((signal) => analyzeManual({ chords: manualChords, filters, continuationLength }, signal));
              }}
              isAnalyzing={isAnalyzing}
            />
          )}

          {error ? <p className={styles.error} role="alert">{error}</p> : null}

          {isAnalyzing ? <AnalyzingPanel transcribing={mode === "audio" && !result} /> : null}

          {result ? (
            <div ref={workspaceRef} className={styles.workspace}>
              <AnalysisPanel
                analysis={result.analysis}
                active={page === "chords"}
                file={result.file}
                onChordEdit={handleChordEdit}
                onExplore={canExplore ? openExplorer : undefined}
                isUpdating={isAnalyzing || isEditingChord}
                isFavorite={isFavorite}
                onSaveFavorite={saveFavorite}
              />
              <ChatPanel messages={messages} onSend={handleSend} isThinking={isThinking} />
            </div>
          ) : null}
          {analysis && canExplore && isExplorerOpen && (
            <div className={styles.explorer} ref={explorerRef} tabIndex={-1} role="region" aria-label="Improvisation explorer">
              <ContinuationExplorer
                key={JSON.stringify([analysis.progression.map(({ chord }) => chord), analysis.filters, analysis.continuationLength])}
                analysis={analysis}
                exploredBranches={exploredBranches}
                onBranchLoaded={(branch) => setResult((current) => current?.analysis === analysis
                  ? { ...current, exploredBranches: [...(current.exploredBranches ?? []), branch] }
                  : current)}
              />
            </div>
          )}
        </div>
        <div data-page="practice" hidden={page !== "practice"}>
          <Practice active={page === "practice"} sessions={practice.data.sessions} onComplete={practice.saveSession} />
        </div>
        <div data-page="profile" hidden={page !== "profile"}>
          <ProfilePage
            profile={practice.data.profile}
            favorites={practice.data.favorites}
            sessions={practice.data.sessions}
            onSaveProfile={practice.saveProfile}
            onSaveFavorite={practice.saveFavorite}
            onDeleteFavorite={practice.deleteFavorite}
            onOpenFavorite={openFavorite}
            onOpenChords={() => navigate("chords")}
          />
        </div>
      </main>

      <footer className={styles.footer}>
        <span>MusAIc</span>
        <span>
          ChordSeqAI © 2023 Student Trainee Center{" "}
          (<a href="https://github.com/PetrIvan/chord-seq-ai-app/blob/main/LICENSE.txt">MIT License</a>)
        </span>
        <a href="https://www.llama.com/llama3_2/license/">Built with Llama</a>
        <span>
          Piano{" "}
          <a href="https://github.com/sfzinstruments/SalamanderGrandPiano">Salamander by Alexander Holm</a>
          {" "}(<a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>)
        </span>
      </footer>
    </div>
  );
}
