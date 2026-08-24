import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Worker } from "@1122/worker-protocol";
import { workforceApi, type ChatTask, type Message } from "./api.js";
import { Dashboard } from "./Dashboard.js";
import { WorkerDetail } from "./WorkerDetail.js";
import { WorkerWizard } from "./WorkerWizard.js";
import { WorkerRecruitment } from "./WorkerRecruitment.js";
import { CodexSettings } from "./CodexSettings.js";
import { AvatarConversation } from "./AvatarConversation.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function App() {
  const query = new URLSearchParams(window.location.search);
  if (query.get("view") === "create-worker") return <WorkerWizard />;
  if (query.get("view") === "recruit-worker") return <WorkerRecruitment />;
  if (query.get("view") === "settings") return <CodexSettings />;
  if (query.get("view") === "voice") return <AvatarConversation />;
  if (query.get("view") === "worker") return <WorkerDetail />;
  if (query.get("view") === "chat" || query.has("conversation"))
    return <WorkerChat />;
  return <Dashboard />;
}

export function WorkerChat({
  initialWorker,
  embedded = false,
}: {
  readonly initialWorker?: Worker;
  readonly embedded?: boolean;
} = {}) {
  const [worker, setWorker] = useState<Worker | undefined>(initialWorker);
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [tasks, setTasks] = useState<readonly ChatTask[]>([]);
  const [content, setContent] = useState("");
  const [attachment, setAttachment] = useState("");
  const [attachmentIds, setAttachmentIds] = useState<readonly string[]>([]);
  const [pendingResponse, setPendingResponse] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const requested = new URLSearchParams(window.location.search).get(
          "worker",
        );
        const workers = initialWorker ? [] : await workforceApi.workers();
        const selected =
          initialWorker ??
          workers.find(({ id }) => id === requested) ??
          workers[0];
        if (!selected) throw new Error("No workers are available");
        setWorker(selected);
        const conversation = new URLSearchParams(window.location.search).get(
          "conversation",
        );
        const [loadedTasks, context] = await Promise.all([
          workforceApi.tasks(selected.id),
          conversation
            ? workforceApi.context(selected.id, conversation)
            : undefined,
        ]);
        setTasks(loadedTasks);
        if (context) {
          setConversationId(context.conversation.id);
          setMessages(context.messages);
          const last = context.messages.at(-1);
          setPendingResponse(last?.role === "user" && !last.relatedTaskId);
        }
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : "Unable to load workforce",
        );
      } finally {
        setBusy(false);
      }
    })();
  }, [initialWorker]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, tasks, pendingResponse]);

  const addAttachment = () => {
    const value = attachment.trim();
    if (!UUID.test(value)) {
      setError("Workspace attachment ID must be a UUID");
      return;
    }
    setAttachmentIds((current) =>
      current.includes(value) ? current : [...current, value],
    );
    setAttachment("");
    setError("");
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!worker || !content.trim() || busy) return;
    setBusy(true);
    setError("");
    setPendingResponse(false);
    try {
      const result = await workforceApi.send(worker.id, {
        ...(conversationId ? { conversationId } : {}),
        content,
        attachmentIds,
      });
      setConversationId(result.conversation.id);
      const url = new URL(window.location.href);
      url.searchParams.set("worker", worker.id);
      url.searchParams.set("conversation", result.conversation.id);
      window.history.replaceState({}, "", url);
      setContent("");
      setAttachmentIds([]);
      if (result.outcome === "task")
        setTasks((current) => [
          ...current.filter(({ id }) => id !== result.task.id),
          result.task,
        ]);
      else setPendingResponse(result.responseStatus === "requested");
      const context = await workforceApi.context(
        worker.id,
        result.conversation.id,
      );
      setMessages(context.messages);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Message could not be sent",
      );
    } finally {
      setBusy(false);
    }
  };

  if (busy && !worker)
    return <main className="loading">Loading workforce…</main>;
  if (!worker)
    return (
      <main className="loading error">{error || "Worker unavailable"}</main>
    );
  const workerLanguage = worker.languageCode ?? "en";
  const chat = (
    <section
      className={`chat-panel${embedded ? " embedded-chat" : ""}`}
      aria-label={`Chat with ${worker.name}`}
    >
      <div className="conversation">
        {messages.length === 0 && (
          <div className="empty">
            <span>11:22</span>
            <h2>Start a conversation with {worker.name}</h2>
            <p>
              Ask a question, attach a workspace file, or assign a concrete
              objective.
            </p>
          </div>
        )}
        {messages.map((message) => (
          <article className={`message ${message.role}`} key={message.id}>
            <div className="message-meta">
              <strong>{message.author.displayName}</strong>
              <time>
                {new Date(message.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>
            <p lang={workerLanguage} dir="auto">
              {message.content}
            </p>
            {message.role === "assistant" && "speechSynthesis" in window && (
              <button
                className="speak-message"
                type="button"
                aria-label={`Speak response from ${message.author.displayName}`}
                onClick={() => {
                  window.speechSynthesis.cancel();
                  const utterance = new SpeechSynthesisUtterance(
                    message.content,
                  );
                  utterance.lang = workerLanguage;
                  window.speechSynthesis.speak(utterance);
                }}
              >
                Speak
              </button>
            )}
            {message.attachments.map((item) => (
              <span className="attachment" key={item.id}>
                Workspace file · {item.workspaceFileId.slice(0, 8)}
              </span>
            ))}
          </article>
        ))}
        {tasks
          .filter((task) =>
            messages.some(({ relatedTaskId }) => relatedTaskId === task.id),
          )
          .map((task) => (
            <div
              className="task-card"
              data-testid="task-indicator"
              key={task.id}
            >
              <span>Task</span>
              <strong>{task.title}</strong>
              <b>{task.status}</b>
            </div>
          ))}
        {pendingResponse && (
          <div className="response-pending" role="status">
            <i /> Response requested from {worker.name}
          </div>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={(event) => void send(event)}>
        {attachmentIds.length > 0 && (
          <div className="attachment-list">
            {attachmentIds.map((id) => (
              <button
                type="button"
                key={id}
                onClick={() =>
                  setAttachmentIds((current) =>
                    current.filter((item) => item !== id),
                  )
                }
              >
                File {id.slice(0, 8)} ×
              </button>
            ))}
          </div>
        )}
        <textarea
          aria-label={`Message ${worker.name}`}
          placeholder={`Message ${worker.name}…`}
          lang={workerLanguage}
          dir="auto"
          inputMode="text"
          spellCheck
          value={content}
          onChange={(event) => setContent(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="composer-actions">
          <div>
            <input
              aria-label="Workspace file ID"
              placeholder="Workspace file UUID"
              value={attachment}
              onChange={(event) => setAttachment(event.target.value)}
            />
            <button type="button" onClick={addAttachment}>
              Attach
            </button>
          </div>
          <button
            className="send"
            disabled={busy || !content.trim()}
            type="submit"
          >
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  );
  if (embedded) return chat;
  return (
    <main className="workforce-shell">
      <header className="topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>
          Workers <b>/</b> {worker.name} <b>/</b> Chat
        </nav>
        <button aria-label="Operator account">OP</button>
      </header>
      <section className="worker-rail">
        {worker.avatarId === "mounir" ? (
          <img
            src="/avatars/mounir/previews/front.png"
            alt={`${worker.name} avatar`}
          />
        ) : (
          <div
            className="avatar-fallback"
            role="img"
            aria-label={`${worker.name} avatar`}
          >
            {worker.name
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase())
              .join("")}
          </div>
        )}
        <div>
          <span className={`status status-${worker.status}`}>
            {worker.status}
          </span>
          <h1>{worker.name}</h1>
          <p>{worker.role}</p>
        </div>
      </section>
      {chat}
    </main>
  );
}
