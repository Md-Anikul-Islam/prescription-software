import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, Html, OrbitControls } from "@react-three/drei";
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
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  anatomyAssetUrl,
  kitById,
  type Bp3dCatalog,
  type Bp3dPart,
} from "./bp3d";
import type { AnatomyStudioKitId } from "./kits";

type Props = {
  catalog: Bp3dCatalog;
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

function LoadedMeshes({
  parts,
  explode,
  layersOn,
  selectedId,
  isolate,
  showLabels,
  clipY,
  xray,
  wireframe,
  onSelect,
  onProgress,
}: {
  parts: Bp3dPart[];
  explode: number;
  layersOn: Record<string, boolean>;
  selectedId: string | null;
  isolate: boolean;
  showLabels: boolean;
  clipY: number | null;
  xray: boolean;
  wireframe: boolean;
  onSelect: (id: string | null) => void;
  onProgress: (loaded: number, total: number) => void;
}) {
  const [objects, setObjects] = useState<Array<{ part: Bp3dPart; object: THREE.Object3D }>>([]);

  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader();
    const loaded: Array<{ part: Bp3dPart; object: THREE.Object3D }> = [];
    setObjects([]);
    onProgress(0, parts.length);

    async function run() {
      const queue = [...parts];
      const workers = Array.from({ length: 8 }, async () => {
        while (queue.length && !cancelled) {
          const part = queue.shift();
          if (!part) return;
          try {
            const gltf = await loader.loadAsync(anatomyAssetUrl(`meshes/${part.id}.glb`));
            const root = gltf.scene;
            root.traverse((child) => {
              const mesh = child as THREE.Mesh;
              if (!mesh.isMesh) return;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              mesh.userData.partId = part.id;
            });
            loaded.push({ part, object: root });
            if (!cancelled) {
              setObjects([...loaded]);
              onProgress(loaded.length, parts.length);
            }
          } catch {
            if (!cancelled) onProgress(loaded.length, parts.length);
          }
        }
      });
      await Promise.all(workers);
    }

    void run();
    return () => {
      cancelled = true;
    };
    // Reload when the part id list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts.map((p) => p.id).join("|")]);

  return (
    <group
      onClick={(e) => {
        e.stopPropagation();
        const id = (e.object as THREE.Object3D).userData?.partId as string | undefined;
        onSelect(id || null);
      }}
    >
      {objects.map(({ part, object }) => {
        const layerOk = layersOn[part.layer] !== false;
        const hideByIsolate = Boolean(isolate && selectedId && selectedId !== part.id);
        const hideByClip = clipY != null && part.centroid[1] > clipY;
        const visible = layerOk && !hideByIsolate && !hideByClip;
        const selected = selectedId === part.id;
        const dimmed = Boolean(selectedId && selectedId !== part.id && !isolate);
        const offset: [number, number, number] = [
          part.centroid[0] * explode * 0.85,
          part.centroid[1] * explode * 0.85,
          part.centroid[2] * explode * 0.85,
        ];
        return (
          <MeshInstance
            key={part.id}
            part={part}
            source={object}
            offset={offset}
            visible={visible}
            selected={selected}
            dimmed={dimmed}
            showLabel={showLabels && visible}
            xray={xray}
            wireframe={wireframe}
          />
        );
      })}
    </group>
  );
}

function MeshInstance({
  part,
  source,
  offset,
  visible,
  selected,
  dimmed,
  showLabel,
  xray,
  wireframe,
}: {
  part: Bp3dPart;
  source: THREE.Object3D;
  offset: [number, number, number];
  visible: boolean;
  selected: boolean;
  dimmed: boolean;
  showLabel: boolean;
  xray: boolean;
  wireframe: boolean;
}) {
  const cloned = useMemo(() => source.clone(true), [source]);
  useEffect(() => {
    cloned.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const opacity = xray ? (selected ? 0.58 : 0.22) : selected ? 1 : dimmed ? 0.28 : 0.96;
      mesh.material = new THREE.MeshPhysicalMaterial({
        color: part.color,
        transparent: opacity < 0.99,
        opacity,
        roughness: xray ? 0.12 : 0.4,
        metalness: 0.08,
        transmission: xray ? 0.35 : 0,
        emissive: selected ? part.color : "#000000",
        emissiveIntensity: selected ? 0.35 : 0,
        wireframe,
        side: THREE.DoubleSide,
      });
      mesh.userData.partId = part.id;
    });
  }, [cloned, part, selected, dimmed, xray, wireframe]);

  if (!visible) return null;
  return (
    <group position={offset}>
      <primitive object={cloned} />
      {showLabel && (
        <Html distanceFactor={1.6} position={part.centroid} center>
          <div className={`anat-label ${selected ? "active" : ""}`}>{part.label}</div>
        </Html>
      )}
    </group>
  );
}

function FitView({ parts }: { parts: Bp3dPart[] }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    if (!parts.length) return;
    const box = new THREE.Box3();
    const pad = 0.09;
    for (const part of parts) {
      const c = new THREE.Vector3(...part.centroid);
      box.expandByPoint(c.clone().addScalar(pad));
      box.expandByPoint(c.clone().addScalar(-pad));
    }
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.85, 0.12);
    camera.position.set(center.x + radius * 0.35, center.y + radius * 0.2, center.z + radius * 2.6);
    camera.near = 0.005;
    camera.far = 40;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    const orbit = controls as { target: THREE.Vector3; update: () => void } | null;
    if (orbit) {
      orbit.target.copy(center);
      orbit.update();
    }
  }, [parts, camera, controls]);
  return null;
}

function SceneLights({ lightPreset }: { lightPreset: LightPreset }) {
  const key =
    lightPreset === "or"
      ? { pos: [1.4, 2.4, 1.1] as const, i: 1.5, amb: 0.42 }
      : lightPreset === "soft"
        ? { pos: [1.1, 1.8, 1.6] as const, i: 0.9, amb: 0.78 }
        : { pos: [1.6, 2.2, 1.3] as const, i: 1.2, amb: 0.55 };
  return (
    <>
      <color attach="background" args={[lightPreset === "or" ? "#10161a" : "#0c1820"]} />
      <ambientLight intensity={key.amb} />
      <directionalLight position={key.pos} intensity={key.i} castShadow />
      <directionalLight position={[-1.4, 1.1, -1]} intensity={0.35} />
      <hemisphereLight args={["#c5dff0", "#14241e", 0.4]} />
    </>
  );
}

export function MeshAnatomyStudio({ catalog, kitId, title, onClose }: Props) {
  const initial = (kitById(catalog, kitId || "")?.id || "heart") as AnatomyStudioKitId;
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeKit, setActiveKit] = useState<string>(initial);
  const kit = kitById(catalog, activeKit) || catalog.kits[0];
  const [explode, setExplode] = useState(0);
  const [showLabels, setShowLabels] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isolate, setIsolate] = useState(false);
  const [clipOn, setClipOn] = useState(false);
  const [clipY, setClipY] = useState(0.2);
  const [xray, setXray] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [lightPreset, setLightPreset] = useState<LightPreset>("clinic");
  const [fullscreen, setFullscreen] = useState(false);
  const [snapshotId, setSnapshotId] = useState(0);
  const [canvasKey, setCanvasKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(kit.parts[0]?.id || null);
  const [layersOn, setLayersOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(kit.layers.map((l) => [l.id, true]))
  );
  const [partQuery, setPartQuery] = useState("");
  const [atlasQuery, setAtlasQuery] = useState("");
  const [atlasParts, setAtlasParts] = useState<Bp3dPart[]>([]);
  const [loadState, setLoadState] = useState({ loaded: 0, total: 0 });

  const parts = activeKit === "atlas" ? atlasParts : kit.parts;
  const selected = parts.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!kitId || !kitById(catalog, kitId) || kitId === activeKit) return;
    switchKit(kitId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kitId]);

  function switchKit(next: string) {
    const k = kitById(catalog, next);
    if (!k) return;
    setActiveKit(next);
    setSelectedId(next === "atlas" ? null : k.parts[0]?.id || null);
    setLayersOn(Object.fromEntries(k.layers.map((l) => [l.id, true])));
    setExplode(0);
    setIsolate(false);
    setClipOn(false);
    setShowLabels(k.parts.length > 0 && k.parts.length <= 18);
    setPartQuery("");
    if (next !== "atlas") setAtlasParts([]);
  }

  const atlasHits = useMemo(() => {
    const q = atlasQuery.trim().toLowerCase();
    if (!q) return catalog.structures.slice(0, 40);
    return catalog.structures.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 40);
  }, [atlasQuery, catalog.structures]);

  function addStructure(structureId: string) {
    const row = catalog.structures.find((s) => s.id === structureId);
    if (!row) return;
    setAtlasParts((prev) => {
      const have = new Set(prev.map((p) => p.id));
      const next = [...prev];
      for (const fj of row.elements) {
        if (have.has(fj) || next.length >= 80) continue;
        const mesh = catalog.meshes[fj];
        if (!mesh) continue;
        next.push({
          id: fj,
          label: mesh.label || row.name,
          layer: row.system || "other",
          color: "#7eb8a0",
          centroid: mesh.centroid,
          blurb: `${row.name} (${row.conceptId}, ${row.tree} tree). ${catalog.attribution}`,
        });
        have.add(fj);
      }
      return next;
    });
    const first = row.elements[0];
    if (first) setSelectedId(first);
  }

  const visibleParts = parts.filter((p) => {
    const q = partQuery.trim().toLowerCase();
    return !q || p.label.toLowerCase().includes(q);
  });

  async function toggleFullscreen() {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const camera = kit.camera || [0, 0.2, 2.4];

  return (
    <div className={`anat-studio ${fullscreen ? "anat-studio-fs" : ""}`} ref={rootRef}>
      <header className="anat-studio-head">
        <div>
          <p className="anat-kicker">3D anatomy studio · BodyParts3D</p>
          <h3>{title || kit.title}</h3>
          <p className="muted small">{kit.tip}</p>
        </div>
        <div className="anat-head-actions">
          <select aria-label="Anatomy kit" value={activeKit} onChange={(e) => switchKit(e.target.value)}>
            {catalog.kits.map((k) => (
              <option key={k.id} value={k.id}>
                {k.title}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSnapshotId((n) => n + 1)}>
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
                camera={{ position: camera, fov: 42, near: 0.005, far: 40 }}
                dpr={[1, 1.75]}
                shadows
                gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
                onPointerMissed={() => setSelectedId(null)}
              >
                <SceneLights lightPreset={lightPreset} />
                <FitView parts={parts} />
                <LoadedMeshes
                  parts={parts}
                  explode={explode}
                  layersOn={layersOn}
                  selectedId={selectedId}
                  isolate={isolate}
                  showLabels={showLabels}
                  clipY={clipOn ? clipY : null}
                  xray={xray}
                  wireframe={wireframe}
                  onSelect={setSelectedId}
                  onProgress={(loaded, total) => setLoadState({ loaded, total })}
                />
                <ContactShadows position={[0, -0.05, 0]} opacity={0.35} scale={3} blur={2.2} far={1.6} />
                <OrbitControls makeDefault enableDamping autoRotate={autoRotate} autoRotateSpeed={0.65} minDistance={0.04} maxDistance={8} />
                <SnapshotHelper requestId={snapshotId} />
              </Canvas>
            </Suspense>
          </StudioErrorBoundary>
          <div className="anat-canvas-toolbar">
            <button type="button" className={xray ? "active" : ""} onClick={() => setXray((v) => !v)}>
              X-ray
            </button>
            <button type="button" className={wireframe ? "active" : ""} onClick={() => setWireframe((v) => !v)}>
              Wire
            </button>
            <button
              type="button"
              className={explode > 0.05 ? "active" : ""}
              onClick={() => setExplode((v) => (v > 0.05 ? 0 : 0.85))}
            >
              Explode
            </button>
            <button type="button" className={isolate ? "active" : ""} onClick={() => setIsolate((v) => !v)}>
              Isolate
            </button>
          </div>
          <div className="anat-canvas-hint">
            {loadState.total
              ? `Loaded ${loadState.loaded}/${loadState.total} meshes · `
              : ""}
            Drag orbit · scroll zoom · BodyParts3D CC BY 4.0
          </div>
        </div>

        <aside className="anat-side">
          {activeKit === "atlas" && (
            <section className="anat-side-card">
              <h4>Search atlas</h4>
              <p className="muted small">
                {catalog.structureCount} named structures · {catalog.meshCount} meshes
              </p>
              <label className="anat-field">
                <span>Find a structure</span>
                <input
                  value={atlasQuery}
                  onChange={(e) => setAtlasQuery(e.target.value)}
                  placeholder="e.g. left ventricle, femur, trachea"
                />
              </label>
              <ul className="anat-part-list">
                {atlasHits.map((hit) => (
                  <li key={hit.id}>
                    <button type="button" onClick={() => addStructure(hit.id)}>
                      {hit.name}
                    </button>
                  </li>
                ))}
              </ul>
              {atlasParts.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAtlasParts([])}>
                  Clear loaded structures
                </button>
              )}
            </section>
          )}

          <section className="anat-side-card">
            <h4>Layers</h4>
            {kit.layers.map((layer) => (
              <label key={layer.id} className="anat-check">
                <input
                  type="checkbox"
                  checked={layersOn[layer.id] !== false}
                  onChange={(e) => setLayersOn((prev) => ({ ...prev, [layer.id]: e.target.checked }))}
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
              <select value={lightPreset} onChange={(e) => setLightPreset(e.target.value as LightPreset)}>
                <option value="clinic">Clinic</option>
                <option value="or">OR harsh</option>
                <option value="soft">Soft teaching</option>
              </select>
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
              Part labels
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={autoRotate} onChange={(e) => setAutoRotate(e.target.checked)} />
              Auto-rotate
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={isolate} onChange={(e) => setIsolate(e.target.checked)} />
              Isolate selection
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} />
              X-ray / translucent
            </label>
            <label className="anat-check">
              <input type="checkbox" checked={clipOn} onChange={(e) => setClipOn(e.target.checked)} />
              Cross-section clip
            </label>
            {clipOn && (
              <label className="anat-slider">
                <span>Clip height</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.02}
                  value={clipY}
                  onChange={(e) => setClipY(Number(e.target.value))}
                />
              </label>
            )}
          </section>

          <section className="anat-side-card anat-focus">
            <h4>Clinical focus</h4>
            {selected ? (
              <>
                <strong>{selected.label}</strong>
                <p>{selected.blurb}</p>
              </>
            ) : (
              <p className="muted">Click a structure, or search the atlas to load one.</p>
            )}
          </section>

          <section className="anat-side-card">
            <h4>Parts</h4>
            <label className="anat-field">
              <span>Filter parts</span>
              <input value={partQuery} onChange={(e) => setPartQuery(e.target.value)} placeholder="Filter visible parts" />
            </label>
            <ul className="anat-part-list">
              {visibleParts.map((p) => (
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

          <section className="anat-side-card">
            <h4>Attribution</h4>
            <p className="muted small">{catalog.attribution}</p>
            <p className="muted small">
              License:{" "}
              <a href={catalog.licenseUrl} target="_blank" rel="noreferrer">
                CC BY 4.0
              </a>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
