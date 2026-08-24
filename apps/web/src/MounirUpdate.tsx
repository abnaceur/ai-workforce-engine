import { useCallback, useEffect, useRef, useState } from "react";
import type { Worker } from "@1122/worker-protocol";
import type {
  AvatarControllerApi,
  AvatarLipSyncSession,
} from "@1122/avatar-core";
import type { WorkerDefinition } from "@1122/avatar-protocol";
import { AvatarRuntime } from "@1122/avatar-react";
import { workforceApi } from "./api.js";
import { ServerAudioPlayer } from "./server-audio.js";

function preferredVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  return (
    voices.find(
      ({ lang, name }) =>
        /^en(-|_)/i.test(lang) && /male|david|daniel|george/i.test(name),
    ) ?? voices.find(({ lang }) => /^en(-|_)/i.test(lang))
  );
}

export function MounirUpdate({ worker }: { readonly worker: Worker }) {
  const controller = useRef<AvatarControllerApi | null>(null);
  const lipSync = useRef<AvatarLipSyncSession | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const utterance = useRef<SpeechSynthesisUtterance | undefined>(undefined);
  const serverAudio = useRef(new ServerAudioPlayer());
  const [conversationId, setConversationId] = useState<string>();
  const [update, setUpdate] = useState("");
  const [status, setStatus] = useState(`${worker.name} avatar loading`);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  const stopSpeaking = useCallback(() => {
    serverAudio.current.stop();
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    lipSync.current?.stop();
    lipSync.current = undefined;
    utterance.current = undefined;
    controller.current?.setState("idle");
    setStatus(`${worker.name} ready`);
  }, [worker.name]);

  const animateSpeech = useCallback(
    async (text: string) => {
      window.speechSynthesis?.cancel();
      lipSync.current?.stop();
      controller.current?.setState("speaking");
      controller.current?.playGesture("explain");
      lipSync.current = controller.current?.startLipSync();
      const startedAt = performance.now();
      const tick = () => {
        lipSync.current?.update(performance.now() - startedAt);
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
      setStatus(`${worker.name} speaking`);

      try {
        const status = await workforceApi.speechSynthesisStatus();
        if (status.ready) {
          const audio = await workforceApi.synthesizeSpeech(worker.id, text);
          await serverAudio.current.play(audio);
          return;
        }
        const synthesis = window.speechSynthesis;
        const voice = preferredVoice();
        if (!synthesis || !voice)
          throw new Error(
            `${worker.name}'s voice service is unavailable and this browser has no fallback voice.`,
          );
        await new Promise<void>((resolve, reject) => {
          const speech = new SpeechSynthesisUtterance(text);
          speech.lang = voice.lang || "en-GB";
          speech.rate = 0.96;
          speech.pitch = 0.92;
          speech.volume = 1;
          speech.voice = voice;
          speech.onend = () => resolve();
          speech.onerror = () =>
            reject(
              new Error(
                `The browser voice could not play ${worker.name}'s update.`,
              ),
            );
          utterance.current = speech;
          synthesis.speak(speech);
        });
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : `${worker.name}'s voice could not be played.`,
        );
      } finally {
        stopSpeaking();
      }
    },
    [stopSpeaking, worker.id, worker.name],
  );

  const ask = async () => {
    if (asking) return;
    setAsking(true);
    setError("");
    setStatus(`Asking ${worker.name} for an update`);
    controller.current?.setState("thinking");
    try {
      const result = await workforceApi.askForUpdate(worker.id, conversationId);
      setConversationId(result.conversation.id);
      setUpdate(result.message.content);
      void animateSpeech(result.message.content);
    } catch (reason) {
      controller.current?.setState("idle");
      setStatus(`${worker.name} ready`);
      setError(
        reason instanceof Error ? reason.message : "Update request failed",
      );
    } finally {
      setAsking(false);
    }
  };

  useEffect(
    () => () => {
      window.speechSynthesis?.cancel();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      lipSync.current?.stop();
    },
    [],
  );

  const avatarWorker: WorkerDefinition = {
    id: worker.id,
    name: worker.name,
    role: worker.role,
    avatar: {
      id: worker.avatarId ?? "mounir",
      ...(worker.avatarId === "mounir" ? { outfit: "white-thobe" } : {}),
    },
  };

  return (
    <section
      className="mounir-update"
      aria-label={`${worker.name} live update`}
    >
      <div className="mounir-live-stage">
        <AvatarRuntime
          worker={avatarWorker}
          className="mounir-live-avatar"
          onReady={(api) => {
            controller.current = api;
            api.setCamera("meeting");
            api.lookAt("camera");
            setStatus(`${worker.name} ready`);
          }}
          onEvent={(event) => {
            if (event.type === "avatar.error") {
              setError(event.message);
              setStatus("Avatar unavailable");
            }
          }}
        />
        <span
          className={status === `${worker.name} speaking` ? "speaking" : ""}
        >
          {status}
        </span>
      </div>
      <div className="mounir-update-dialogue">
        <button
          className="primary-action"
          type="button"
          disabled={asking}
          onClick={() => void ask()}
        >
          {asking ? "Requesting update…" : `Ask ${worker.name} for an update`}
        </button>
        {update && <p role="status">{update}</p>}
        {error && <small role="alert">{error}</small>}
      </div>
    </section>
  );
}
