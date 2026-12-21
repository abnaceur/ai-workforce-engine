import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  AvatarControllerApi,
  AvatarLipSyncSession,
} from "@1122/avatar-core";
import type { WorkerDefinition } from "@1122/avatar-protocol";
import { AvatarRuntime } from "@1122/avatar-react";
import {
  workforceApi,
  type ChatResult,
  type SpeechVoiceView,
  type WorkerDetailView,
} from "./api.js";
import {
  preferredSpeechVoice,
  prepareOnDeviceRecognition,
  recognitionConstructor,
  recognitionErrorMessage,
  speechChunks,
  type BrowserSpeechRecognition,
} from "./voice.js";
import { ServerAudioPlayer } from "./server-audio.js";
import {
  LiveKitVoiceSession,
  type RealtimeAgentState,
  type RealtimeTranscript,
} from "./livekit-voice.js";

type VoicePhase =
  | "loading"
  | "preparing"
  | "ready"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "error";

interface VoiceMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}

function phaseLabel(phase: VoicePhase, workerName = "Worker"): string {
  if (phase === "loading") return `Loading ${workerName}`;
  if (phase === "preparing") return "Connecting voice recognition…";
  if (phase === "listening") return "Listening…";
  if (phase === "transcribing") return "Transcribing your voice…";
  if (phase === "thinking") return `${workerName} is thinking…`;
  if (phase === "speaking") return `${workerName} is speaking`;
  if (phase === "error") return "Needs attention";
  return "Ready to talk";
}

function taskAcknowledgement(
  result: Extract<ChatResult, { outcome: "task" }>,
): string {
  return `I've created the task “${result.task.title}”. It is ${result.task.status}.`;
}

export function AvatarConversation() {
  const workerId =
    new URLSearchParams(window.location.search).get("worker") ?? "";
  const [detail, setDetail] = useState<WorkerDetailView>();
  const [phase, setPhase] = useState<VoicePhase>("loading");
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<readonly VoiceMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
  const [voices, setVoices] = useState<readonly SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState("");
  const [serverVoices, setServerVoices] = useState<readonly SpeechVoiceView[]>(
    [],
  );
  const [selectedServerVoiceId, setSelectedServerVoiceId] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [microphoneMuted, setMicrophoneMuted] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [chatVisible, setChatVisible] = useState(true);
  const [cameraControlsVisible, setCameraControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(
    Boolean(document.fullscreenElement),
  );
  const controller = useRef<AvatarControllerApi | null>(null);
  const recognition = useRef<BrowserSpeechRecognition | undefined>(undefined);
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const recorderStream = useRef<MediaStream | undefined>(undefined);
  const recorderChunks = useRef<Blob[]>([]);
  const recordingTimeout = useRef<number | undefined>(undefined);
  const serverAudio = useRef(new ServerAudioPlayer());
  const realtimeVoice = useRef<LiveKitVoiceSession | undefined>(undefined);
  const realtimeConnectedRef = useRef(false);
  const microphoneMutedRef = useRef(false);
  const recognizedFinal = useRef("");
  const speechGeneration = useRef(0);
  const lipSync = useRef<AvatarLipSyncSession | undefined>(undefined);
  const animationFrame = useRef<number | undefined>(undefined);
  const transcriptEnd = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(true);

  const worker = detail?.worker;
  const selectedLanguage = worker?.languageCode ?? "en";
  const voice = useMemo(
    () =>
      voices.find(({ voiceURI }) => voiceURI === selectedVoiceUri) ??
      preferredSpeechVoice(voices, selectedLanguage),
    [selectedLanguage, selectedVoiceUri, voices],
  );

  const stopLipSync = useCallback(() => {
    if (animationFrame.current !== undefined)
      cancelAnimationFrame(animationFrame.current);
    animationFrame.current = undefined;
    lipSync.current?.stop();
    lipSync.current = undefined;
  }, []);

  const startLipSync = useCallback(() => {
    stopLipSync();
    lipSync.current = controller.current?.startLipSync();
    const startedAt = performance.now();
    const animate = () => {
      lipSync.current?.update(performance.now() - startedAt);
      animationFrame.current = requestAnimationFrame(animate);
    };
    animationFrame.current = requestAnimationFrame(animate);
  }, [stopLipSync]);

  const stopSpeech = useCallback(
    (returnToReady = true) => {
      speechGeneration.current += 1;
      serverAudio.current.stop();
      window.speechSynthesis?.cancel();
      stopLipSync();
      if (returnToReady && mounted.current) {
        controller.current?.setState("idle");
        controller.current?.setExpression("neutral");
        setPhase("ready");
      }
    },
    [stopLipSync],
  );

  const speak = useCallback(
    async (text: string) => {
      const synthesis = window.speechSynthesis;
      if (!autoSpeak || speechChunks(text).length === 0) {
        controller.current?.setState("idle");
        setPhase("ready");
        return;
      }
      stopSpeech(false);
      const generation = speechGeneration.current;
      const beginSpeaking = () => {
        if (generation !== speechGeneration.current || !mounted.current) return;
        controller.current?.setState("speaking");
        controller.current?.setExpression("positive");
        controller.current?.playGesture("explain");
        startLipSync();
        setPhase("speaking");
      };
      controller.current?.setState("thinking");
      controller.current?.setExpression("thinking");
      setPhase("thinking");
      setError("");
      const keepAlive = window.setInterval(() => synthesis?.resume(), 10_000);
      try {
        let serverVoiceFailure: unknown;
        try {
          const status = await workforceApi.speechSynthesisStatus();
          if (status.ready) {
            for (const chunk of speechChunks(text, 500)) {
              if (generation !== speechGeneration.current) return;
              const audio = await workforceApi.synthesizeSpeech(
                workerId,
                chunk,
                selectedServerVoiceId || undefined,
              );
              if (generation !== speechGeneration.current) return;
              await serverAudio.current.play(audio, beginSpeaking);
            }
            return;
          }
        } catch (reason) {
          serverVoiceFailure = reason;
        }
        if (!synthesis || voices.length === 0)
          throw new Error(
            serverVoiceFailure instanceof Error
              ? serverVoiceFailure.message
              : `${worker?.name ?? "Worker"}'s voice service is unavailable and this browser has no fallback voice.`,
          );
        for (const chunk of speechChunks(text)) {
          if (generation !== speechGeneration.current) return;
          await new Promise<void>((resolve, reject) => {
            const utterance = new SpeechSynthesisUtterance(chunk);
            utterance.lang = voice?.lang || selectedLanguage;
            utterance.rate = 0.96;
            utterance.pitch = 0.94;
            utterance.volume = 1;
            if (voice) utterance.voice = voice;
            utterance.onstart = beginSpeaking;
            const timeout = window.setTimeout(
              resolve,
              Math.min(20_000, Math.max(4_000, chunk.length * 95)),
            );
            utterance.onend = () => {
              clearTimeout(timeout);
              resolve();
            };
            utterance.onerror = () => {
              clearTimeout(timeout);
              reject(
                new Error(
                  `The browser voice could not play ${worker?.name ?? "the worker"}'s response.`,
                ),
              );
            };
            synthesis.speak(utterance);
          });
        }
      } finally {
        clearInterval(keepAlive);
        if (generation === speechGeneration.current && mounted.current) {
          stopLipSync();
          controller.current?.setState("idle");
          controller.current?.setExpression("neutral");
          setPhase("ready");
        }
      }
    },
    [
      autoSpeak,
      startLipSync,
      stopLipSync,
      stopSpeech,
      voice,
      voices.length,
      workerId,
      selectedServerVoiceId,
      selectedLanguage,
      worker?.name,
    ],
  );

  const responseFor = useCallback(
    async (result: ChatResult): Promise<string> => {
      if (result.outcome === "task") return taskAcknowledgement(result);
      if (result.response) return result.response.content;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 750));
        const context = await workforceApi.context(
          workerId,
          result.conversation.id,
        );
        const response = [...context.messages]
          .reverse()
          .find(
            (message) =>
              message.role === "assistant" &&
              new Date(message.createdAt).getTime() >=
                new Date(result.message.createdAt).getTime(),
          );
        if (response) return response.content;
      }
      return "Your question is saved. I’m still working on the response, so you can check the chat shortly.";
    },
    [workerId],
  );

  const send = useCallback(
    async (text: string) => {
      const normalized = text.trim();
      if (
        !worker ||
        !normalized ||
        (phase === "thinking" && !realtimeConnectedRef.current)
      )
        return;
      if (realtimeConnectedRef.current && realtimeVoice.current) {
        setError("");
        setHeard("");
        setDraft("");
        setPhase("thinking");
        controller.current?.setState("thinking");
        setMessages((current) => [
          ...current,
          { id: crypto.randomUUID(), role: "user", text: normalized },
        ]);
        try {
          await realtimeVoice.current.sendText(normalized);
        } catch (reason) {
          setPhase("error");
          setError(
            reason instanceof Error
              ? reason.message
              : "The realtime message could not be sent.",
          );
        }
        return;
      }
      stopSpeech(false);
      setError("");
      setHeard("");
      setDraft("");
      setPhase("thinking");
      controller.current?.setState("thinking");
      controller.current?.setExpression("thinking");
      setMessages((current) => [
        ...current,
        { id: crypto.randomUUID(), role: "user", text: normalized },
      ]);
      try {
        const result = await workforceApi.send(worker.id, {
          ...(conversationId ? { conversationId } : {}),
          content: normalized,
          attachmentIds: [],
        });
        setConversationId(result.conversation.id);
        const response = await responseFor(result);
        if (!mounted.current) return;
        setMessages((current) => [
          ...current,
          { id: crypto.randomUUID(), role: "assistant", text: response },
        ]);
        await speak(response);
      } catch (reason) {
        if (!mounted.current) return;
        controller.current?.setState("idle");
        controller.current?.setExpression("concerned");
        setPhase("error");
        setError(
          reason instanceof Error
            ? reason.message
            : "The conversation could not be completed.",
        );
      }
    },
    [conversationId, phase, responseFor, speak, stopSpeech, worker],
  );

  const stopRecording = useCallback(() => {
    if (recordingTimeout.current !== undefined)
      window.clearTimeout(recordingTimeout.current);
    recordingTimeout.current = undefined;
    if (recorder.current?.state === "recording") recorder.current.stop();
    else recognition.current?.stop();
  }, []);

  const applyRealtimeAgentState = useCallback(
    (state: RealtimeAgentState) => {
      if (!mounted.current) return;
      if (state === "speaking") {
        controller.current?.setState("speaking");
        controller.current?.setEmotion("confident");
        controller.current?.setExpression("positive");
        controller.current?.lookAt("camera");
        controller.current?.playGesture("explain");
        startLipSync();
        setPhase("speaking");
        return;
      }
      stopLipSync();
      if (state === "thinking") {
        controller.current?.setState("thinking");
        controller.current?.setEmotion("serious");
        controller.current?.setExpression("thinking");
        setPhase("thinking");
      } else if (state === "initializing") {
        controller.current?.setState("idle");
        setPhase("preparing");
      } else {
        controller.current?.setState(
          microphoneMutedRef.current ? "idle" : "listening",
        );
        controller.current?.setExpression(
          microphoneMutedRef.current ? "neutral" : "listening",
        );
        controller.current?.setEmotion(
          microphoneMutedRef.current ? "neutral" : "friendly",
        );
        controller.current?.lookAt("camera");
        setPhase(microphoneMutedRef.current ? "ready" : "listening");
      }
    },
    [startLipSync, stopLipSync],
  );

  const applyRealtimeTranscript = useCallback(
    (transcript: RealtimeTranscript) => {
      if (!mounted.current) return;
      if (transcript.role === "user" && !transcript.final) {
        setHeard(transcript.text);
        return;
      }
      if (transcript.role === "user") setHeard("");
      setMessages((current) => {
        const index = current.findIndex(({ id }) => id === transcript.id);
        const message: VoiceMessage = {
          id: transcript.id,
          role: transcript.role,
          text: transcript.text,
        };
        if (index < 0) return [...current, message];
        return current.map((item, itemIndex) =>
          itemIndex === index ? message : item,
        );
      });
    },
    [],
  );

  const startRealtimeVoice = useCallback(async (): Promise<boolean> => {
    let status;
    try {
      status = await workforceApi.realtimeVoiceStatus();
    } catch {
      return false;
    }
    if (!status.ready) return false;
    setPhase("preparing");
    setError("");
    recognition.current?.abort();
    stopSpeech(false);
    const session = new LiveKitVoiceSession({
      onAgentState: applyRealtimeAgentState,
      onTranscript: applyRealtimeTranscript,
      onDisconnected: () => {
        if (!mounted.current) return;
        realtimeConnectedRef.current = false;
        realtimeVoice.current = undefined;
        microphoneMutedRef.current = false;
        setRealtimeConnected(false);
        setMicrophoneMuted(false);
        stopLipSync();
        controller.current?.setState("idle");
        controller.current?.setExpression("neutral");
        setPhase("ready");
      },
      onError: (reason) => {
        if (!mounted.current) return;
        setError(
          reason.message || "Realtime voice encountered an audio error.",
        );
        setPhase("error");
      },
      onAudioPlaybackBlocked: (reason) => {
        if (!mounted.current) return;
        setSoundBlocked(true);
        setError(reason.message);
      },
    });
    realtimeVoice.current = session;
    try {
      const credentials = await workforceApi.createRealtimeVoiceSession(
        workerId,
        selectedServerVoiceId || undefined,
      );
      await session.connect(credentials);
      if (!mounted.current) {
        await session.disconnect();
        return true;
      }
      realtimeConnectedRef.current = true;
      microphoneMutedRef.current = false;
      setRealtimeConnected(true);
      setMicrophoneMuted(false);
      setSoundBlocked(false);
      setPhase("listening");
      controller.current?.setState("listening");
      controller.current?.setExpression("listening");
    } catch (reason) {
      realtimeVoice.current = undefined;
      realtimeConnectedRef.current = false;
      setRealtimeConnected(false);
      setPhase("error");
      setError(
        reason instanceof Error
          ? reason.message
          : "Continuous voice could not connect.",
      );
    }
    return true;
  }, [
    applyRealtimeAgentState,
    applyRealtimeTranscript,
    stopLipSync,
    stopSpeech,
    workerId,
    selectedServerVoiceId,
  ]);

  const toggleRealtimeMicrophone = useCallback(async () => {
    const session = realtimeVoice.current;
    if (!session) return;
    const nextMuted = !microphoneMutedRef.current;
    try {
      await session.setMuted(nextMuted);
      microphoneMutedRef.current = nextMuted;
      setMicrophoneMuted(nextMuted);
      setPhase(nextMuted ? "ready" : "listening");
      controller.current?.setState(nextMuted ? "idle" : "listening");
      controller.current?.setExpression(nextMuted ? "neutral" : "listening");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The microphone could not be changed.",
      );
      setPhase("error");
    }
  }, []);

  const enableRealtimeSound = useCallback(async () => {
    try {
      await realtimeVoice.current?.resumeAudio();
      setSoundBlocked(false);
      setError("");
    } catch (reason) {
      setSoundBlocked(true);
      setError(
        reason instanceof Error
          ? reason.message
          : "Sound could not be enabled in this browser.",
      );
    }
  }, []);

  const endRealtimeConversation = useCallback(async () => {
    const session = realtimeVoice.current;
    if (!session) return;
    try {
      await session.disconnect();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The realtime conversation could not be closed cleanly.",
      );
    }
  }, []);

  const startServerListening = useCallback(
    async (language: string): Promise<boolean> => {
      if (!navigator.mediaDevices?.getUserMedia || !("MediaRecorder" in window))
        return false;
      let status;
      try {
        status = await workforceApi.speechStatus();
      } catch {
        return false;
      }
      if (!status.ready) return false;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        const supported = [
          "audio/webm;codecs=opus",
          "audio/webm",
          "audio/ogg;codecs=opus",
        ].find((type) => MediaRecorder.isTypeSupported(type));
        const session = new MediaRecorder(
          stream,
          supported ? { mimeType: supported } : undefined,
        );
        recorder.current = session;
        recorderStream.current = stream;
        recorderChunks.current = [];
        session.ondataavailable = (event) => {
          if (event.data.size > 0) recorderChunks.current.push(event.data);
        };
        session.onerror = () => {
          recorder.current = undefined;
          stream.getTracks().forEach((track) => track.stop());
          setError("The microphone recording could not be completed.");
          setPhase("error");
          controller.current?.setState("idle");
        };
        session.onstop = () => {
          if (recordingTimeout.current !== undefined)
            window.clearTimeout(recordingTimeout.current);
          recordingTimeout.current = undefined;
          recorder.current = undefined;
          recorderStream.current = undefined;
          stream.getTracks().forEach((track) => track.stop());
          const audio = new Blob(recorderChunks.current, {
            type: session.mimeType || supported || "audio/webm",
          });
          recorderChunks.current = [];
          if (!mounted.current) return;
          setPhase("transcribing");
          controller.current?.setState("thinking");
          void workforceApi
            .transcribeSpeech(workerId, audio, language)
            .then(({ text }) => {
              if (!mounted.current) return;
              setHeard(text);
              return send(text);
            })
            .catch((reason) => {
              if (!mounted.current) return;
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Voice transcription could not be completed.",
              );
              setPhase("error");
              controller.current?.setState("idle");
              controller.current?.setExpression("concerned");
            });
        };
        session.start(250);
        setPhase("listening");
        controller.current?.setState("listening");
        controller.current?.setExpression("listening");
        controller.current?.playGesture("listen");
        recordingTimeout.current = window.setTimeout(stopRecording, 20_000);
        return true;
      } catch {
        return false;
      }
    },
    [send, stopRecording, workerId],
  );

  const startListening = useCallback(async () => {
    serverAudio.current.unlock();
    recognition.current?.abort();
    stopSpeech(false);
    recognizedFinal.current = "";
    setHeard("");
    setError("");
    setPhase("preparing");
    if (await startRealtimeVoice()) return;
    const requestedLanguage = selectedLanguage;
    if (await startServerListening(requestedLanguage)) return;
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setError(
        "Server speech recognition is unavailable and this browser has no local recognition. Type your message below while the speech service starts.",
      );
      setPhase("error");
      return;
    }
    const localLanguage = await prepareOnDeviceRecognition(
      Recognition,
      requestedLanguage,
    );
    if (!mounted.current) return;
    const session = new Recognition();
    let recognitionFailed = false;
    recognition.current = session;
    session.lang = localLanguage ?? requestedLanguage;
    if (localLanguage) session.processLocally = true;
    session.continuous = false;
    session.interimResults = true;
    session.maxAlternatives = 1;
    session.onstart = () => {
      if (!mounted.current) return;
      setPhase("listening");
      controller.current?.setState("listening");
      controller.current?.setExpression("listening");
      controller.current?.playGesture("listen");
    };
    session.onresult = (event) => {
      let finalText = recognizedFinal.current;
      let interim = "";
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      ) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript?.trim() ?? "";
        if (!transcript) continue;
        if (result?.isFinal) finalText = `${finalText} ${transcript}`.trim();
        else interim = `${interim} ${transcript}`.trim();
      }
      recognizedFinal.current = finalText;
      setHeard([finalText, interim].filter(Boolean).join(" "));
    };
    session.onerror = (event) => {
      if (event.error === "aborted" || !mounted.current) return;
      recognitionFailed = true;
      setError(recognitionErrorMessage(event.error));
      setPhase("error");
      controller.current?.setState("idle");
      controller.current?.setExpression("concerned");
    };
    session.onend = () => {
      recognition.current = undefined;
      if (!mounted.current) return;
      const finalText = recognizedFinal.current.trim();
      if (finalText) void send(finalText);
      else if (!recognitionFailed) {
        setPhase("ready");
        controller.current?.setState("idle");
      }
    };
    try {
      session.start();
    } catch {
      setError(
        "The microphone is already in use. Wait a moment and try again.",
      );
      setPhase("error");
    }
  }, [
    selectedLanguage,
    send,
    startRealtimeVoice,
    startServerListening,
    stopSpeech,
  ]);

  useEffect(() => {
    if (!workerId) {
      setError("A worker must be selected.");
      setPhase("error");
      return;
    }
    void workforceApi
      .detail(workerId)
      .then((value) => {
        if (!value.worker.avatarId)
          throw new Error("This worker does not have an interactive avatar.");
        setDetail(value);
        setPhase("ready");
      })
      .catch((reason) => {
        setError(
          reason instanceof Error ? reason.message : "Worker unavailable",
        );
        setPhase("error");
      });
  }, [workerId]);

  useEffect(() => {
    const synthesis = window.speechSynthesis;
    const refresh = () => {
      const available = synthesis?.getVoices() ?? [];
      setVoices(available);
      const stored = window.localStorage.getItem("1122.avatar.voice");
      const preferred = preferredSpeechVoice(available);
      setSelectedVoiceUri(
        (current) => current || stored || preferred?.voiceURI || "",
      );
    };
    refresh();
    synthesis?.addEventListener("voiceschanged", refresh);
    return () => synthesis?.removeEventListener("voiceschanged", refresh);
  }, []);

  useEffect(() => {
    void workforceApi
      .speechSynthesisStatus()
      .then((status) => {
        const available = status.voices.length
          ? status.voices
          : [{ id: status.voiceId, description: "Default professional voice" }];
        setServerVoices(available);
        const stored = window.localStorage.getItem("1122.avatar.serverVoice");
        setSelectedServerVoiceId(
          available.some(({ id }) => id === stored)
            ? String(stored)
            : status.voiceId,
        );
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [heard, messages, phase]);

  useEffect(() => {
    const change = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recognition.current?.abort();
      if (recordingTimeout.current !== undefined)
        window.clearTimeout(recordingTimeout.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      recorderStream.current?.getTracks().forEach((track) => track.stop());
      void realtimeVoice.current?.disconnect();
      stopSpeech(false);
    };
  }, [stopSpeech]);

  const avatarWorker: WorkerDefinition | undefined = worker?.avatarId
    ? {
        id: worker.id,
        name: worker.name,
        role: worker.role,
        avatar: {
          id: worker.avatarId,
          ...(worker.avatarId === "mounir" ? { outfit: "white-thobe" } : {}),
        },
      }
    : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    serverAudio.current.unlock();
    void send(draft);
  };

  return (
    <main className="avatar-conversation">
      {avatarWorker && (
        <AvatarRuntime
          worker={avatarWorker}
          environment={worker?.environmentId ?? "workspace-1122"}
          interactiveCamera
          className="avatar-conversation-runtime"
          onReady={(api) => {
            controller.current = api;
            api.setCamera("meeting");
            api.lookAt("camera");
            api.setEmotion("friendly");
            api.setExpression("positive");
            setPhase("ready");
          }}
          onEvent={(event) => {
            if (event.type !== "avatar.error") return;
            setError(event.message);
            setPhase("error");
          }}
        />
      )}
      <div className="avatar-conversation-shade" />
      <header className="avatar-conversation-header">
        <a
          className="avatar-conversation-close"
          href={`/?view=worker&worker=${encodeURIComponent(workerId)}`}
        >
          <span aria-hidden="true">←</span> Back to worker
        </a>
        <div className="voice-phase-status">
          <span className={`voice-state voice-state-${phase}`} />
          <strong>{phaseLabel(phase, worker?.name)}</strong>
        </div>
        <div className="avatar-conversation-header-actions">
          {realtimeConnected && soundBlocked && (
            <button type="button" onClick={() => void enableRealtimeSound()}>
              Enable sound
            </button>
          )}
          {realtimeConnected && (
            <button
              className={`voice-mute-action${microphoneMuted ? " muted" : ""}`}
              type="button"
              aria-pressed={microphoneMuted}
              onClick={() => void toggleRealtimeMicrophone()}
            >
              <span aria-hidden="true">{microphoneMuted ? "◯" : "●"}</span>
              {microphoneMuted ? "Unmute microphone" : "Mute microphone"}
            </button>
          )}
          <button
            className="view-toggle-action chat-toggle-action"
            type="button"
            aria-label={chatVisible ? "Hide chat" : "Show chat"}
            aria-expanded={chatVisible}
            title={chatVisible ? "Hide chat" : "Show chat"}
            onClick={() => setChatVisible((visible) => !visible)}
          >
            {chatVisible ? "Hide chat" : "Show chat"}
          </button>
          {avatarWorker && (
            <button
              className="view-toggle-action camera-toggle-action"
              type="button"
              aria-label={
                cameraControlsVisible
                  ? "Hide camera controls"
                  : "Show camera controls"
              }
              aria-expanded={cameraControlsVisible}
              title={
                cameraControlsVisible
                  ? "Hide camera controls"
                  : "Show camera controls"
              }
              onClick={() => setCameraControlsVisible((visible) => !visible)}
            >
              {cameraControlsVisible ? "Hide camera" : "Show camera"}
            </button>
          )}
          <button
            className="fullscreen-action"
            type="button"
            aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            title={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={() => {
              const request = document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen();
              void request.catch(() =>
                setError("Full screen is unavailable in this browser window."),
              );
            }}
          >
            {fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          </button>
        </div>
      </header>

      {avatarWorker && cameraControlsVisible && (
        <div
          className="environment-camera-controls"
          aria-label="Environment camera controls"
        >
          <span>
            {worker?.environmentId === "studio"
              ? "Portrait Studio"
              : "1122 Workspace"}
          </span>
          <div>
            <button
              type="button"
              aria-label="Zoom in"
              title="Zoom in"
              onClick={() => controller.current?.zoomCamera(-0.45)}
            >
              ＋
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              title="Zoom out"
              onClick={() => controller.current?.zoomCamera(0.45)}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset camera"
              title="Reset camera"
              onClick={() => controller.current?.resetCameraInteraction()}
            >
              Reset
            </button>
          </div>
          <small>Drag to rotate · right-drag to move · wheel to zoom</small>
        </div>
      )}

      <section className="avatar-conversation-identity">
        <span>Live conversation</span>
        <h1>{worker?.name ?? "Loading worker…"}</h1>
        <p>{worker?.role}</p>
      </section>

      {chatVisible && (
        <aside
          className="avatar-conversation-panel"
          aria-label="Conversation transcript"
        >
          <div className="voice-transcript" aria-live="polite">
            {messages.length === 0 && !heard && (
              <div className="voice-welcome">
                <strong>Talk naturally</strong>
                <p>
                  Start once, then speak naturally. Your worker keeps listening,
                  and you can interrupt while they answer.
                </p>
              </div>
            )}
            {messages.map((message) => (
              <article
                className={`voice-message ${message.role}`}
                key={message.id}
              >
                <span>{message.role === "user" ? "You" : worker?.name}</span>
                <p lang={selectedLanguage} dir="auto">
                  {message.text}
                </p>
              </article>
            ))}
            {heard && phase === "listening" && (
              <article className="voice-message user interim">
                <span>Listening</span>
                <p lang={selectedLanguage} dir="auto">
                  {heard}
                </p>
              </article>
            )}
            {phase === "thinking" && (
              <div className="voice-thinking" role="status">
                <i /> <i /> <i />
                <span>{worker?.name} is preparing a response</span>
              </div>
            )}
            <div ref={transcriptEnd} />
          </div>

          <div className="voice-controls">
            {error && (
              <p className="voice-error" role="alert">
                {error}
              </p>
            )}
            {realtimeConnected ? (
              <div className="voice-live-control" role="status">
                <div>
                  <span
                    className={`voice-live-dot${microphoneMuted ? " muted" : ""}`}
                    aria-hidden="true"
                  />
                  <strong>
                    {microphoneMuted
                      ? "Microphone paused"
                      : "Microphone open — speak anytime"}
                  </strong>
                  {!microphoneMuted && (
                    <small>
                      Just start speaking to interrupt {worker?.name}. No button
                      press is needed.
                    </small>
                  )}
                </div>
                <div className="voice-live-actions">
                  <button
                    type="button"
                    aria-pressed={microphoneMuted}
                    onClick={() => void toggleRealtimeMicrophone()}
                  >
                    {microphoneMuted ? "Unmute microphone" : "Mute microphone"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void endRealtimeConversation()}
                  >
                    End
                  </button>
                </div>
              </div>
            ) : (
              <button
                className={`voice-microphone${phase === "listening" ? " listening" : ""}`}
                type="button"
                disabled={
                  !worker ||
                  phase === "loading" ||
                  phase === "preparing" ||
                  phase === "transcribing" ||
                  phase === "thinking"
                }
                aria-label={
                  phase === "listening"
                    ? "Stop listening"
                    : `Start talking to ${worker?.name ?? "worker"}`
                }
                onClick={() => {
                  if (phase === "listening") stopRecording();
                  else void startListening();
                }}
              >
                <span aria-hidden="true">
                  {phase === "listening" ? "■" : "●"}
                </span>
                {phase === "listening"
                  ? "Finish speaking"
                  : "Start conversation"}
              </button>
            )}
            <form className="voice-text-input" onSubmit={submit}>
              <input
                aria-label={`Type a message to ${worker?.name ?? "worker"}`}
                placeholder="Or type a message…"
                lang={selectedLanguage}
                dir="auto"
                inputMode="text"
                spellCheck
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button
                type="submit"
                disabled={
                  !draft.trim() || (phase === "thinking" && !realtimeConnected)
                }
              >
                Send
              </button>
            </form>
            <div className="voice-options">
              <label>
                {worker?.name ?? "Worker"} voice
                <select
                  aria-label={`${worker?.name ?? "Worker"} voice`}
                  value={selectedServerVoiceId}
                  onChange={(event) => {
                    setSelectedServerVoiceId(event.target.value);
                    window.localStorage.setItem(
                      "1122.avatar.serverVoice",
                      event.target.value,
                    );
                  }}
                  disabled={serverVoices.length === 0 || realtimeConnected}
                >
                  {serverVoices.length === 0 && (
                    <option value="">Professional default</option>
                  )}
                  {serverVoices.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.description} · {item.id}
                    </option>
                  ))}
                </select>
              </label>
              {serverVoices.length === 0 && voices.length > 0 && (
                <label>
                  Browser fallback
                  <select
                    aria-label="Avatar voice"
                    value={selectedVoiceUri}
                    onChange={(event) => {
                      setSelectedVoiceUri(event.target.value);
                      window.localStorage.setItem(
                        "1122.avatar.voice",
                        event.target.value,
                      );
                    }}
                    disabled={realtimeConnected}
                  >
                    {voices.map((item) => (
                      <option value={item.voiceURI} key={item.voiceURI}>
                        {item.name} · {item.lang}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="voice-toggle">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  disabled={realtimeConnected}
                  onChange={(event) => {
                    setAutoSpeak(event.target.checked);
                    if (!event.target.checked) stopSpeech();
                  }}
                />
                Speak responses
              </label>
            </div>
          </div>
        </aside>
      )}
    </main>
  );
}
