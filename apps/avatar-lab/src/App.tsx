import { useCallback, useEffect, useRef, useState } from "react";
import type { AvatarControllerApi } from "@1122/avatar-core";
import {
  AVATAR_EXPRESSIONS,
  CAMERA_MODES,
  type AvatarEvent,
  type AvatarExpression,
  type AvatarGesture,
  type AvatarState,
  type AvatarValidationResult,
  type CameraMode,
  type WorkerDefinition,
} from "@1122/avatar-protocol";
import { AvatarRuntime } from "@1122/avatar-react";
import { validateAvatarGLB } from "@1122/avatar-three";
import { MeetingVideoPreview } from "./MeetingVideoPreview";

const mounir: WorkerDefinition = {
  id: "digital-marketing-agent",
  name: "Moneer",
  role: "Digital Marketing Agent",
  avatar: { id: "mounir", outfit: "white-thobe" },
};

const STATES: AvatarState[] = [
  "idle",
  "listening",
  "thinking",
  "speaking",
  "presenting",
  "walking",
  "sitting",
];
const GESTURES: AvatarGesture[] = [
  "explain",
  "present",
  "agree",
  "disagree",
  "success",
];
const label = (value: string) =>
  value.charAt(0).toUpperCase() +
  value.slice(1).replaceAll("-", " ").replaceAll("_", " ");
interface LogEntry {
  id: number;
  text: string;
  time: string;
}

export function App() {
  return window.location.pathname.endsWith("/validator") ? (
    <ValidatorPage />
  ) : (
    <MounirPage />
  );
}

function MounirPage() {
  const controller = useRef<AvatarControllerApi | null>(null);
  const [status, setStatus] = useState("Loading runtime");
  const [fps, setFps] = useState(0);
  const [state, setStateValue] = useState<AvatarState>("idle");
  const [expression, setExpressionValue] =
    useState<AvatarExpression>("neutral");
  const [gesture, setGestureValue] = useState<AvatarGesture>("explain");
  const [camera, setCameraValue] = useState<CameraMode>("full-body");
  const [look, setLookValue] = useState("camera");
  const [validation, setValidation] = useState<AvatarValidationResult>();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [avatarCanvas, setAvatarCanvas] = useState<HTMLCanvasElement | null>(
    null,
  );
  const stopLipPreview = useRef<() => void>(() => undefined);

  const log = useCallback((text: string) => {
    setLogs((current) =>
      [
        {
          id: Date.now() + Math.random(),
          text,
          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        },
        ...current,
      ].slice(0, 6),
    );
  }, []);

  const onEvent = useCallback(
    (event: AvatarEvent) => {
      if (event.type === "avatar.loaded") {
        setValidation(event.validation);
        setStatus(
          event.validation.valid
            ? `Connected · ${event.validation.compatibilityLevel}`
            : "Validation issues",
        );
        log(
          `Moneer White Thobe Avatar v3 loaded · ${event.validation.animations.count} clips`,
        );
      } else if (event.type === "avatar.state.changed") {
        setStateValue(event.to);
        log(`${label(event.from)} → ${label(event.to)}`);
      } else if (event.type === "avatar.gesture.started")
        log(`${label(event.gesture)} gesture started`);
      else if (event.type === "avatar.gesture.completed")
        log(`${label(event.gesture)} gesture complete`);
      else if (event.type === "avatar.error") {
        setStatus("Runtime error");
        log(event.message);
      }
    },
    [log],
  );

  const setState = (value: AvatarState) => {
    setStateValue(value);
    controller.current?.setState(value);
  };
  const playGesture = (value: AvatarGesture) => {
    setGestureValue(value);
    controller.current?.playGesture(value);
  };
  const lookAt = (value: string) => {
    setLookValue(value);
    controller.current?.lookAt(value);
    log(`Gaze set to ${label(value)}`);
  };
  const previewSpeech = () => {
    stopLipPreview.current();
    const runtime = controller.current;
    if (!runtime) return;
    setState("speaking");
    const lipSync = runtime.startLipSync();
    let cancelled = false;
    const startedAt = performance.now();
    log(`Lip sync active · ${label(lipSync.source)} source`);
    stopLipPreview.current = () => {
      if (cancelled) return;
      cancelled = true;
      lipSync.stop();
    };
    const frame = () => {
      if (cancelled) return;
      const elapsed = performance.now() - startedAt;
      lipSync.update(elapsed);
      if (elapsed < 3_000) requestAnimationFrame(frame);
      else {
        lipSync.stop();
        cancelled = true;
        setState("idle");
        log("Lip sync complete · face neutral");
      }
    };
    requestAnimationFrame(frame);
  };
  useEffect(() => () => stopLipPreview.current(), []);

  return (
    <main className="shell">
      <LabHeader status={status} />
      <section className="workspace">
        <div className="stage-panel">
          <div className="stage-meta">
            <span>RocketBox realistic character runtime</span>
            <span>CASUAL HUMAN V2</span>
          </div>
          <div className="stage-grid" />
          <AvatarRuntime
            worker={mounir}
            className="avatar-canvas"
            onReady={(api) => {
              controller.current = api;
              api.setCamera(camera);
              api.lookAt("camera");
            }}
            onEvent={onEvent}
            onFps={setFps}
            onCanvasReady={setAvatarCanvas}
          />
          <MeetingVideoPreview
            canvas={avatarCanvas}
            renderFps={fps}
            onActiveChange={(active) => {
              if (active) {
                controller.current?.setCamera("meeting");
                log("Meeting avatar video active");
              } else {
                controller.current?.setCamera(camera);
              }
            }}
          />
          <div className="identity-card">
            <div className="avatar-index">01</div>
            <div>
              <h1>Moneer</h1>
              <p>AI Digital Marketing Agent</p>
            </div>
            <span className="identity-tag">
              1122 HUMANOID V1 · {validation?.compatibilityLevel ?? "—"}
            </span>
          </div>
          <div className="stage-hint">
            Official MIT model <span>•</span> Transparent WebGL
          </div>
        </div>

        <aside className="controls">
          <div className="controls-heading">
            <div>
              <span>Developer controls</span>
              <h2>Direct Moneer</h2>
            </div>
            <a className="validator-link" href="/avatar-lab/validator">
              Validator
            </a>
          </div>
          <Control
            label="State"
            value={state}
            values={STATES}
            onChange={(value) => setState(value as AvatarState)}
          />
          <Control
            label="Expression"
            value={expression}
            values={AVATAR_EXPRESSIONS}
            onChange={(value) => {
              const next = value as AvatarExpression;
              setExpressionValue(next);
              controller.current?.setExpression(next);
              log(`Expression set to ${label(next)}`);
            }}
          />
          <Control
            label="Gesture"
            value={gesture}
            values={GESTURES}
            onChange={(value) => playGesture(value as AvatarGesture)}
            action="Play"
          />
          <Control
            label="Gaze"
            value={look}
            values={["camera", "left", "right"]}
            onChange={lookAt}
          />
          <Control
            label="Camera"
            value={camera}
            values={CAMERA_MODES}
            onChange={(value) => {
              const mode = value as CameraMode;
              setCameraValue(mode);
              controller.current?.setCamera(mode);
            }}
          />

          <div className="quick-actions">
            <div className="section-label">Acceptance sequence</div>
            <div className="action-grid">
              <Action
                label="Think"
                onClick={() => setState("thinking")}
                icon={<IconThink />}
              />
              <Action
                label="Speak"
                onClick={previewSpeech}
                icon={<IconSpeak />}
              />
              <Action
                label="Explain"
                onClick={() => playGesture("explain")}
                icon={<IconExplain />}
              />
              <Action
                label="Agree"
                onClick={() => playGesture("agree")}
                icon={<IconAgree />}
              />
              <Action
                label="Success"
                onClick={() => playGesture("success")}
                icon={<IconSuccess />}
              />
              <Action
                label="Look at me"
                onClick={() => lookAt("camera")}
                icon={<IconCamera />}
              />
            </div>
          </div>
          <CapabilityList validation={validation} />
        </aside>
      </section>

      <footer className="telemetry">
        <div className="metrics">
          <Metric
            value={fps ? String(fps) : "—"}
            label="FPS"
            good={fps >= 30}
          />
          <Metric value="12.3 MB" label="Runtime GLB" />
          <Metric
            value={String(validation?.animations.count ?? "—")}
            label="Embedded clips"
          />
          <Metric value={label(camera).toUpperCase()} label="Camera" />
        </div>
        <div className="event-log">
          <div className="section-label">Runtime events</div>
          {logs.length ? (
            logs.slice(0, 3).map((entry) => (
              <div className="event" key={entry.id}>
                <time>{entry.time}</time>
                <span>{entry.text}</span>
              </div>
            ))
          ) : (
            <div className="event empty">Waiting for avatar events…</div>
          )}
        </div>
      </footer>
    </main>
  );
}

function ValidatorPage() {
  const [result, setResult] = useState<AvatarValidationResult>();
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const inspect = async (file?: File) => {
    if (!file) return;
    setFileName(file.name);
    setError("");
    setResult(undefined);
    try {
      setResult(await validateAvatarGLB(file));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return (
    <main className="shell validator-shell">
      <LabHeader
        status={
          result ? `Validated · ${result.compatibilityLevel}` : "Awaiting GLB"
        }
      />
      <section className="validator-page">
        <div className="validator-intro">
          <span>1122 avatar validation</span>
          <h1>Inspect a character</h1>
          <p>
            Check a GLB against the 1122 humanoid, facial, and speech-morph
            standards.
          </p>
        </div>
        <label className="drop-zone">
          <input
            type="file"
            accept=".glb,model/gltf-binary"
            onChange={(event) => void inspect(event.target.files?.[0])}
          />
          <strong>{fileName || "Choose a GLB"}</strong>
          <span>Local inspection only · the file is not uploaded</span>
        </label>
        {error && <p className="validator-error">{error}</p>}
        {result && (
          <div className="validation-card">
            <div className="validation-title">
              <div>
                <span>Compatibility</span>
                <strong>1122 AVATAR {result.compatibilityLevel}</strong>
              </div>
              <b className={result.valid ? "pass" : "fail"}>
                {result.valid ? "READY" : "INCOMPLETE"}
              </b>
            </div>
            <ValidationRow
              label="GLB model"
              value={result.model.valid}
              detail={result.model.format}
            />
            <ValidationRow
              label="Skinned mesh"
              value={result.mesh.valid}
              detail={`${result.mesh.skinnedMeshCount} found`}
            />
            <ValidationRow
              label="Humanoid skeleton"
              value={result.skeleton.valid}
              detail={
                result.skeleton.valid
                  ? "1122 mapping complete"
                  : `${result.skeleton.missing.length} missing`
              }
            />
            <ValidationRow
              label="Head / hands / feet"
              value={
                result.head.valid && result.hands.valid && result.feet.valid
              }
            />
            <ValidationRow
              label="Animations"
              value={result.animations.valid}
              detail={`${result.animations.count} compatible`}
            />
            <ValidationRow
              label="Face"
              value={result.face.available}
              optional
            />
            <ValidationRow
              label="Visemes"
              value={result.visemes.available}
              optional
            />
            {result.skeleton.missing.length > 0 && (
              <p className="missing-list">
                Missing: {result.skeleton.missing.join(", ")}
              </p>
            )}
          </div>
        )}
        <a className="back-link" href="/avatar-lab/mounir">
          ← Back to Moneer
        </a>
      </section>
    </main>
  );
}

function LabHeader({ status }: { status: string }) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">
          11<span>22</span>
        </span>
        <span className="brand-divider" />
        <span className="brand-title">
          AI Workforce — Avatar Lab <small>Phase 1</small>
        </span>
      </div>
      <div className="runtime-status">
        <i
          className={
            status.includes("Connected") || status.includes("Validated")
              ? "ready"
              : ""
          }
        />
        {status}
      </div>
    </header>
  );
}

function CapabilityList({
  validation,
}: {
  validation?: AvatarValidationResult;
}) {
  const rows: [string, boolean][] = [
    ["Full body", validation?.capabilities.body ?? false],
    ["Humanoid rig", validation?.capabilities.humanoidRig ?? false],
    ["Animations", validation?.capabilities.animations ?? false],
    ["Gestures", validation?.capabilities.gestures ?? false],
    ["Head tracking", validation?.capabilities.headTracking ?? false],
    ["Eye tracking", false],
    ["Facial expressions", false],
    ["Lip sync", validation?.capabilities.speech ?? false],
  ];
  return (
    <div className="capabilities">
      <div className="section-label">Moneer V3 capabilities</div>
      {rows.map(([name, enabled]) => (
        <div key={name}>
          <span>{name}</span>
          <b className={enabled ? "enabled" : ""}>{enabled ? "✓" : "—"}</b>
        </div>
      ))}
    </div>
  );
}

function ValidationRow({
  label: title,
  value,
  detail,
  optional,
}: {
  label: string;
  value: boolean;
  detail?: string;
  optional?: boolean;
}) {
  return (
    <div className="validation-row">
      <span>{title}</span>
      <small>
        {detail ??
          (value ? "Available" : optional ? "Not available" : "Missing")}
      </small>
      <b className={value ? "pass" : optional ? "optional" : "fail"}>
        {value ? "✓" : "—"}
      </b>
    </div>
  );
}
function Control({
  label: title,
  value,
  values,
  onChange,
  action,
}: {
  label: string;
  value: string;
  values: readonly string[];
  onChange: (value: string) => void;
  action?: string;
}) {
  return (
    <label className="control">
      <span>{title}</span>
      <div>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {values.map((item) => (
            <option key={item} value={item}>
              {label(item)}
            </option>
          ))}
        </select>
        {action && (
          <button type="button" onClick={() => onChange(value)}>
            {action}
          </button>
        )}
      </div>
    </label>
  );
}
function Metric({
  value,
  label: title,
  good,
}: {
  value: string;
  label: string;
  good?: boolean;
}) {
  return (
    <div className="metric">
      <strong className={good ? "good" : ""}>{value}</strong>
      <span>{title}</span>
    </div>
  );
}
function Action({
  label: title,
  onClick,
  icon,
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
}) {
  return (
    <button onClick={onClick}>
      {icon}
      {title}
    </button>
  );
}

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);
const IconThink = () => (
  <Svg>
    <path d="M9 18h6M10 22h4M8.4 15.4A7 7 0 1 1 15.6 15.4C14.7 16.1 14.3 17 14.3 18h-4.6c0-1-.4-1.9-1.3-2.6Z" />
  </Svg>
);
const IconSpeak = () => (
  <Svg>
    <path d="M5 9v6M9 6v12M13 4v16M17 7v10M21 10v4" />
  </Svg>
);
const IconExplain = () => (
  <Svg>
    <path d="M4 18c3-5 6-7 9-7h7M16 7l4 4-4 4M4 6h6" />
  </Svg>
);
const IconAgree = () => (
  <Svg>
    <path d="m5 12 4 4L19 6" />
  </Svg>
);
const IconSuccess = () => (
  <Svg>
    <path d="M12 3v12M7 8l5-5 5 5M5 20h14" />
  </Svg>
);
const IconCamera = () => (
  <Svg>
    <path d="M4 8h3l1.5-2h7L17 8h3v10H4V8Z" />
    <circle cx="12" cy="13" r="3" />
  </Svg>
);
