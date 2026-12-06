import { useRef, useState } from "react";

import { analyzeAudio, correctChord, sendMessage } from "./api/client";
import { AnalysisPanel } from "./components/AnalysisPanel";
import { AnalyzingPanel } from "./components/AnalyzingPanel";
import { AppHeader } from "./components/AppHeader";
import { ChatPanel } from "./components/ChatPanel";
import { UploadPanel } from "./components/UploadPanel";
import type { Analysis, ChatMessage } from "./types";
import styles from "./App.module.css";

let messageCounter = 0;
function nextMessageId(): string {
  messageCounter += 1;
  return `m-${messageCounter}`;
}

function welcomeMessage(analysis: Analysis): ChatMessage {
  const content = analysis.progression.every((event) => event.chord === null)
    ? "I found no clear chords in this recording. You can still ask me a music theory question."
    : "Ask me about the detected progression or what you could play next.";
  return {
    id: nextMessageId(),
    role: "assistant",
    content,
  };
}

/**
 * Point d'entrée de l'interface.
 *
 * Le parcours : tant qu'aucun fichier n'est déposé, seuls le hero et la zone
 * d'import sont affichés. Dès qu'un audio est choisi, on lance l'analyse puis
 * on révèle les panneaux « Analyse » et « Assistant MusAIc ».
 *
 * Les appels réseau passent par `src/api/client.ts` (API FastAPI, proxyfée par
 * le serveur de dev Vite sur `/api`).
 */
export default function App(): JSX.Element {
  const [recording, setRecording] = useState<{ analysis: Analysis; file: File } | null>(null);
  const analysis = recording?.analysis;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingChat = useRef<AbortController | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);

  async function handleFileSelected(file: File): Promise<void> {
    clearChat();
    setError(null);
    setSelectedFileName(file.name);
    setRecording(null);
    setIsAnalyzing(true);

    try {
      const result = await analyzeAudio(file);
      setRecording({ analysis: result, file });
      setMessages([welcomeMessage(result)]);
      // Amène l'utilisateur vers les résultats une fois le DOM mis à jour.
      requestAnimationFrame(() =>
        workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Analysis failed.");
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function handleCorrectChord(index: number, chord: string | null): Promise<Analysis> {
    if (!recording) throw new Error("Select a recording to edit its chords.");
    const updated = await correctChord({ analysis: recording.analysis, index, chord });
    setRecording((current) => current === recording ? { ...current, analysis: updated } : current);
    return updated;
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
      const reply = await sendMessage(query, messages.slice(1), analysis, request.signal);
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
    clearChat();
    setRecording(null);
    setSelectedFileName(null);
    setError(null);
    setIsAnalyzing(false);
  }

  return (
    <div className={styles.app}>
      <AppHeader />

      <main className={styles.main}>
        <section className={styles.hero}>
          <h1 className={styles.title}>
            MusAIc: your piano improvisation assistant
          </h1>
          <p className={styles.subtitle}>
            A short piano clip is enough. MusAIc detects the key and chords, suggests the
            most natural continuation, and discusses it with you.
          </p>

          <ul className={styles.features}>
            <li className={styles.feature}>Key</li>
            <li className={styles.feature}>Chords</li>
            <li className={styles.feature}>Next chords</li>
            <li className={styles.feature}>Direct chat</li>
          </ul>
        </section>

        <UploadPanel
          onFileSelected={handleFileSelected}
          selectedFileName={selectedFileName}
          isAnalyzing={isAnalyzing}
          onReset={handleReset}
        />

        {error ? <p className={styles.error}>{error}</p> : null}

        {isAnalyzing ? <AnalyzingPanel /> : null}

        {recording ? (
          <div ref={workspaceRef} className={styles.workspace}>
            <AnalysisPanel
              analysis={recording.analysis}
              file={recording.file}
              onCorrectChord={handleCorrectChord}
            />
            <ChatPanel messages={messages} onSend={handleSend} isThinking={isThinking} />
          </div>
        ) : null}
      </main>

      <footer className={styles.footer}>
        <span>MusAIc</span>
        <span className={styles.footerDot} />
        <span>ericdesaintchamas@gmail.com</span>
      </footer>
    </div>
  );
}
