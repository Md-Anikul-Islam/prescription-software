import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls, ContactShadows } from "@react-three/drei";
import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as THREE from "three";
import {
  ANATOMY_KITS,
  isPrimitiveAnatomyKitId,
  type AnatomyKitId,
  type AnatomyPart,
} from "./kits";
import { loadBp3dCatalog, type Bp3dCatalog } from "./bp3d";
import { MeshAnatomyStudio } from "./MeshAnatomyStudio";

type Props = {
  kitId?: string | null;
  title?: string;
  onClose?: () => void;
};

type LightPreset = "clinic" | "or" | "soft";

class StudioErrorBoundary extends Component<
  { children: ReactNode; onReset?: () => void },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(err: Error) {
    return { error: err.message || "3D view failed" };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="anat-error">
          <p>3D view hit a snag: {this.state.error}</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset?.();
            }}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function PartMesh({
  part,
  explode,
  visible,
  selected,
  dimmed,
  showLabel,
  xray,
  wireframe,
  pulse,
  onSelect,
}: {
  part: AnatomyPart;
  explode: number;
  visible: boolean;
  selected: boolean;
  dimmed: boolean;
  showLabel: boolean;
  xray: boolean;
  wireframe: boolean;
  pulse: boolean;
  onSelect: (id: string) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const pos = useMemo<[number, number, number]>(() => {
    return [
      part.position[0] + part.explode[0] * explode,
      part.position[1] + part.explode[1] * explode,
      part.position[2] + part.explode[2] * explode,
    ];
  }, [part, explode]);

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    if (!pulse) {
      if (part.shape === "sphere") meshRef.current.scale.set(...part.scale);
      else meshRef.current.scale.set(1, 1, 1);
      return;
    }
    const s = 1 + Math.sin(clock.elapsedTime * 3.2) * 0.04;
    if (part.shape === "sphere") {
      meshRef.current.scale.set(part.scale[0] * s, part.scale[1] * s, part.scale[2] * s);
    } else {
      meshRef.current.scale.setScalar(s);
    }
  });

  if (!visible) return null;

  const opacity = xray ? (selected ? 0.58 : 0.2) : selected ? 1 : dimmed ? 0.26 : 0.94;
  const emissive = selected ? part.color : "#000000";
  const emissiveIntensity = selected ? 0.45 : 0;

  const geo =
    part.shape === "box" ? (
      <boxGeometry args={part.scale} />
    ) : part.shape === "capsule" ? (
      <capsuleGeometry args={[part.scale[0], part.scale[1], 10, 20]} />
    ) : part.shape === "torus" ? (
      <torusGeometry args={[part.scale[0], part.scale[0] * 0.22, 16, 48]} />
    ) : (
      <sphereGeometry args={[1, 56, 40]} />
    );

  return (
    <group position={pos}>
      <mesh
        ref={meshRef}
        scale={part.shape === "sphere" ? part.scale : [1, 1, 1]}
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelect(part.id);
        }}
        onPointerOver={(e) => e.stopPropagation()}
        onPointerOut={(e) => e.stopPropagation()}
      >
        {geo}
        <meshPhysicalMaterial
          color={part.color}
          transparent
          opacity={opacity}
          roughness={xray ? 0.12 : 0.38}
          metalness={xray ? 0.04 : 0.16}
          transmission={xray ? 0.42 : 0}
          thickness={xray ? 0.7 : 0}
          clearcoat={selected ? 0.55 : 0.18}
          clearcoatRoughness={0.35}
          emissive={emissive}
          emissiveIntensity={emissiveIntensity}
          wireframe={wireframe}
          side={THREE.DoubleSide}
        />
      </mesh>
      {showLabel && (
        <Html distanceFactor={6} position={[0, part.scale[1] * 0.65 + 0.18, 0]} center>
          <div className={`anat-label ${selected ? "active" : ""}`}>{part.label}</div>
        </Html>
      )}
    </group>
  );
}

function SnapshotHelper({ requestId }: { requestId: number }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    if (!requestId) return;
    const t = window.setTimeout(() => {
      gl.render(scene, camera);
      const url = gl.domElement.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `anatomy-studio-${Date.now()}.png`;
      a.click();
    }, 120);
    return () => window.clearTimeout(t);
  }, [requestId, gl, scene, camera]);
  return null;
}

function CameraRig({
  targetId,
  kitId,
  explode,
}: {
  targetId: string | null;
  kitId: AnatomyKitId;
  explode: number;
}) {
  const { camera } = useThree();
  const kit = ANATOMY_KITS[kitId];
  useFrame(() => {
    if (!targetId) return;
    const part = kit.parts.find((p) => p.id === targetId);
    if (!part) return;
    const aim = new THREE.Vector3(
      part.position[0] + part.explode[0] * explode,
      part.position[1] + part.explode[1] * explode,
      part.position[2] + part.explode[2] * explode
    );
    camera.position.lerp(
      new THREE.Vector3(aim.x + 1.6, aim.y + 1.1, aim.z + 2.6),
      0.045
    );
    camera.lookAt(aim);
  });
  return null;
}

function Scene({
  kitId,
  explode,
  layersOn,
  selectedId,
  isolate,
  showLabels,
  autoRotate,
  clipY,
  xray,
  wireframe,
  lightPreset,
  focusCamera,
  snapshotId,
  onSelect,
}: {
  kitId: AnatomyKitId;
  explode: number;
  layersOn: Record<string, boolean>;
  selectedId: string | null;
  isolate: boolean;
  showLabels: boolean;
  autoRotate: boolean;
  clipY: number | null;
  xray: boolean;
  wireframe: boolean;
  lightPreset: LightPreset;
  focusCamera: boolean;
  snapshotId: number;
  onSelect: (id: string | null) => void;
}) {
  const kit = ANATOMY_KITS[kitId];
  const key =
    lightPreset === "or"
      ? { pos: [3.2, 7.2, 2.2] as const, i: 1.5, amb: 0.42 }
      : lightPreset === "soft"
        ? { pos: [2.2, 4.2, 4] as const, i: 0.9, amb: 0.78 }
        : { pos: [4, 6, 3] as const, i: 1.2, amb: 0.55 };

  return (
    <>
      <color attach="background" args={[lightPreset === "or" ? "#10161a" : "#0c1820"]} />
      <fog attach="fog" args={["#0c1820", 7, 16]} />
      <ambientLight intensity={key.amb} />
      <directionalLight
        position={key.pos}
        intensity={key.i}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-3.2, 2.4, -2.2]} intensity={lightPreset === "or" ? 0.55 : 0.3} />
      <hemisphereLight args={["#c5dff0", "#14241e", 0.4]} />
      <pointLight position={[0, 1.2, 2]} intensity={0.35} color="#7ee0c8" />

      <group onClick={() => onSelect(null)}>
        {clipY != null && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, clipY, 0]}>
            <planeGeometry args={[7, 7]} />
            <meshBasicMaterial color="#4ecdc4" transparent opacity={0.12} side={THREE.DoubleSide} />
          </mesh>
        )}
        {kit.parts.map((part) => {
          const layerOk = layersOn[part.layer] !== false;
          const hideByIsolate = isolate && selectedId && selectedId !== part.id;
          const explodedY = part.position[1] + part.explode[1] * explode;
          const hideByClip = clipY != null && explodedY > clipY;
          return (
            <PartMesh
              key={part.id}
              part={part}
              explode={explode}
              visible={layerOk && !hideByIsolate && !hideByClip}
              selected={selectedId === part.id}
              dimmed={!!selectedId && selectedId !== part.id && !isolate}
              showLabel={showLabels}
              xray={xray}
              wireframe={wireframe}
              pulse={selectedId === part.id}
              onSelect={onSelect}
            />
          );
        })}
      </group>

      <ContactShadows position={[0, -1.35, 0]} opacity={0.45} scale={11} blur={2.6} far={4.2} />
      <gridHelper args={[9, 18, "#244853", "#152830"]} position={[0, -1.36, 0]} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={1.4}
        maxDistance={11}
        autoRotate={autoRotate && !focusCamera}
        autoRotateSpeed={0.65}
        target={[0, 0, 0]}
      />
      {focusCamera && (
        <CameraRig targetId={selectedId} kitId={kitId} explode={explode} />
      )}
      <SnapshotHelper requestId={snapshotId} />
    </>
  );
}

export function AnatomyStudio(props: Props) {
  const [catalog, setCatalog] = useState<Bp3dCatalog | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadBp3dCatalog().then((data) => {
      if (alive) setCatalog(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (catalog === undefined) {
    return <div className="anat-loading">Loading BodyParts3D atlas…</div>;
  }
  if (catalog) {
    return <MeshAnatomyStudio catalog={catalog} kitId={props.kitId} title={props.title} onClose={props.onClose} />;
  }
  return <PrimitiveAnatomyStudio {...props} />;
}

function PrimitiveAnatomyStudio({ kitId, title, onClose }: Props) {
  const initial = isPrimitiveAnatomyKitId(kitId) ? kitId : "heart";
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeKit, setActiveKit] = useState<AnatomyKitId>(initial);
  const kit = ANATOMY_KITS[activeKit];
  const [explode, setExplode] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isolate, setIsolate] = useState(false);
  const [clipOn, setClipOn] = useState(false);
  const [clipY, setClipY] = useState(0.4);
  const [xray, setXray] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [lightPreset, setLightPreset] = useState<LightPreset>("clinic");
  const [focusCamera, setFocusCamera] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [snapshotId, setSnapshotId] = useState(0);
  const [canvasKey, setCanvasKey] = useState(0);
  const [teachOn, setTeachOn] = useState(false);
  const [tourIdx, setTourIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(kit.parts[0]?.id || null);
  const [layersOn, setLayersOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(kit.layers.map((l) => [l.id, true]))
  );

  const selected = kit.parts.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!isPrimitiveAnatomyKitId(kitId)) return;
    if (kitId === activeKit) return;
    switchKit(kitId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kitId]);

  function switchKit(next: AnatomyKitId) {
    setActiveKit(next);
    const k = ANATOMY_KITS[next];
    setSelectedId(k.parts[0]?.id || null);
    setLayersOn(Object.fromEntries(k.layers.map((l) => [l.id, true])));
    setExplode(0);
    setIsolate(false);
    setClipOn(false);
    setTeachOn(false);
    setTourIdx(0);
  }

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(() => {
    if (!teachOn) return;
    const id = kit.tour[tourIdx] || kit.tour[0];
    if (id) {
      setSelectedId(id);
      setIsolate(true);
      setExplode(0.35);
    }
  }, [teachOn, tourIdx, kit]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "TEXTAREA" ||
          t.tagName === "INPUT" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.key === "x" || e.key === "X") setXray((v) => !v);
      if (e.key === "l" || e.key === "L") setShowLabels((v) => !v);
      if (e.key === "r" || e.key === "R") setAutoRotate((v) => !v);
      if (e.key === "i" || e.key === "I") setIsolate((v) => !v);
      if (e.key === "e" || e.key === "E") setExplode((v) => (v > 0.05 ? 0 : 0.85));
      if (e.key === "t" || e.key === "T") setTeachOn((v) => !v);
      if (e.key === "n" || e.key === "N") {
        setTeachOn(true);
        setTourIdx((i) => (i + 1) % Math.max(kit.tour.length, 1));
      }
      if (e.key === "f" || e.key === "F") {
        const el = rootRef.current;
        if (!el) return;
        if (!document.fullscreenElement) void el.requestFullscreen().catch(() => undefined);
        else void document.exitFullscreen().catch(() => undefined);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kit]);

  async function toggleFullscreen() {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      /* permission / unsupported */
    }
  }

  const tourPart = teachOn ? kit.parts.find((p) => p.id === kit.tour[tourIdx]) : null;

  return (
    <div className={`anat-studio ${fullscreen ? "anat-studio-fs" : ""}`} ref={rootRef}>
      <header className="anat-studio-head">
        <div>
          <p className="anat-kicker">3D anatomy studio</p>
          <h3>{title || kit.title}</h3>
          <p className="muted small">{kit.tip}</p>
        </div>
        <div className="anat-head-actions">
          <select
            aria-label="Anatomy kit"
            value={activeKit}
            onChange={(e) => switchKit(e.target.value as AnatomyKitId)}
          >
            {(Object.keys(ANATOMY_KITS) as AnatomyKitId[]).map((id) => (
              <option key={id} value={id}>
                {ANATOMY_KITS[id].title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSnapshotId((n) => n + 1)}
          >
            Snapshot
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void toggleFullscreen()}>
            {fullscreen ? "Exit full" : "Fullscreen"}
          </button>
          {onClose && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Close studio
            </button>
          )}
        </div>
      </header>

      <div className="anat-studio-body">
        <div className="anat-canvas-wrap">
          <StudioErrorBoundary onReset={() => setCanvasKey((k) => k + 1)}>
            <Suspense fallback={<div className="anat-loading">Loading 3D scene…</div>}>
              <Canvas
                key={`${activeKit}-${canvasKey}`}
                camera={{ position: kit.camera, fov: 42 }}
                dpr={[1, 1.75]}
                shadows
                gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
              >
                <Scene
                  kitId={activeKit}
                  explode={explode}
                  layersOn={layersOn}
                  selectedId={selectedId}
                  isolate={isolate}
                  showLabels={showLabels}
                  autoRotate={autoRotate}
                  clipY={clipOn ? clipY : null}
                  xray={xray}
                  wireframe={wireframe}
                  lightPreset={lightPreset}
                  focusCamera={focusCamera}
                  snapshotId={snapshotId}
                  onSelect={setSelectedId}
                />
              </Canvas>
            </Suspense>
          </StudioErrorBoundary>
          <div className="anat-canvas-toolbar">
            <button type="button" className={xray ? "active" : ""} onClick={() => setXray((v) => !v)}>
              X-ray
            </button>
            <button
              type="button"
              className={wireframe ? "active" : ""}
              onClick={() => setWireframe((v) => !v)}
            >
              Wire
            </button>
            <button
              type="button"
              className={explode > 0.05 ? "active" : ""}
              onClick={() => setExplode((v) => (v > 0.05 ? 0 : 0.85))}
            >
              Explode
            </button>
            <button
              type="button"
              className={isolate ? "active" : ""}
              onClick={() => setIsolate((v) => !v)}
            >
              Isolate
            </button>
            <button
              type="button"
              className={teachOn ? "active" : ""}
              onClick={() => {
                setTeachOn((v) => !v);
                setTourIdx(0);
              }}
            >
              Teach tour
            </button>
          </div>
          {teachOn && tourPart && (
            <div className="anat-tour-banner">
              <span>
                Beat {tourIdx + 1}/{kit.tour.length}: <strong>{tourPart.label}</strong>
              </span>
              <button
                type="button"
                onClick={() => setTourIdx((i) => (i + 1) % kit.tour.length)}
              >
                Next (N)
              </button>
            </div>
          )}
          <div className="anat-canvas-hint">
            Drag orbit · scroll zoom · E explode · T teach · N next · F fullscreen
          </div>
        </div>

        <aside className="anat-side">
          <section className="anat-side-card">
            <h4>Layers</h4>
            {kit.layers.map((layer) => (
              <label key={layer.id} className="anat-check">
                <input
                  type="checkbox"
                  checked={layersOn[layer.id] !== false}
                  onChange={(e) =>
                    setLayersOn((prev) => ({ ...prev, [layer.id]: e.target.checked }))
                  }
                />
                {layer.label}
              </label>
            ))}
          </section>

          <section className="anat-side-card">
            <h4>View tools</h4>
            <label className="anat-slider">
              <span>Explode {Math.round(explode * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={explode}
                onChange={(e) => setExplode(Number(e.target.value))}
              />
            </label>
            <label className="anat-field">
              <span>Lighting</span>
              <select
                value={lightPreset}
                onChange={(e) => setLightPreset(e.target.value as LightPreset)}
              >
                <option value="clinic">Clinic</option>
                <option value="or">OR harsh</option>
                <option value="soft">Soft teaching</option>
              </select>
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={showLabels}
                onChange={(e) => setShowLabels(e.target.checked)}
              />
              Part labels
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={autoRotate}
                onChange={(e) => setAutoRotate(e.target.checked)}
              />
              Auto-rotate
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={focusCamera}
                onChange={(e) => setFocusCamera(e.target.checked)}
              />
              Camera follows selection
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={isolate}
                onChange={(e) => setIsolate(e.target.checked)}
              />
              Isolate selection
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} />
              X-ray / translucent
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={wireframe}
                onChange={(e) => setWireframe(e.target.checked)}
              />
              Wireframe
            </label>
            <label className="anat-check">
              <input
                type="checkbox"
                checked={clipOn}
                onChange={(e) => setClipOn(e.target.checked)}
              />
              Cross-section clip
            </label>
            {clipOn && (
              <label className="anat-slider">
                <span>Clip height</span>
                <input
                  type="range"
                  min={-1}
                  max={1.2}
                  step={0.02}
                  value={clipY}
                  onChange={(e) => setClipY(Number(e.target.value))}
                />
              </label>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setExplode(0);
                setIsolate(false);
                setClipOn(false);
                setAutoRotate(false);
                setShowLabels(true);
                setXray(false);
                setWireframe(false);
                setTeachOn(false);
                setTourIdx(0);
                setLightPreset("clinic");
                setFocusCamera(false);
                setSelectedId(kit.parts[0]?.id || null);
              }}
            >
              Reset view tools
            </button>
          </section>

          <section className="anat-side-card anat-focus">
            <h4>Clinical focus</h4>
            {selected ? (
              <>
                <strong>{selected.label}</strong>
                <p>{selected.blurb}</p>
              </>
            ) : (
              <p className="muted">Click any structure — or start Teach tour.</p>
            )}
          </section>

          <section className="anat-side-card">
            <h4>Parts</h4>
            <ul className="anat-part-list">
              {kit.parts.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={selectedId === p.id ? "active" : ""}
                    onClick={() => setSelectedId(p.id)}
                  >
                    <i style={{ background: p.color }} />
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
