export type Bp3dPart = {
  id: string;
  label: string;
  layer: string;
  color: string;
  centroid: [number, number, number];
  blurb: string;
};

export type Bp3dKit = {
  id: string;
  title: string;
  tip: string;
  file: string | null;
  layers: Array<{ id: string; label: string }>;
  parts: Bp3dPart[];
  camera: [number, number, number];
};

export type Bp3dStructure = {
  id: string;
  tree: string;
  conceptId: string;
  representationId?: string | null;
  name: string;
  system: string;
  elements: string[];
  kits: string[];
};

export type Bp3dMesh = {
  id: string;
  file: string;
  label: string;
  centroid: [number, number, number];
};

export type Bp3dCatalog = {
  source: string;
  version: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  meshCount: number;
  structureCount: number;
  meshes: Record<string, Bp3dMesh>;
  structures: Bp3dStructure[];
  kits: Bp3dKit[];
};

export function anatomyAssetUrl(rel: string): string {
  const base = window.location.href.split("#")[0];
  return new URL(`anatomy/bp3d/${rel.replace(/^\/+/, "")}`, base).href;
}

export async function loadBp3dCatalog(): Promise<Bp3dCatalog | null> {
  try {
    const res = await fetch(anatomyAssetUrl("catalog.json"));
    if (!res.ok) return null;
    return (await res.json()) as Bp3dCatalog;
  } catch {
    return null;
  }
}

export function kitById(catalog: Bp3dCatalog, id: string): Bp3dKit | undefined {
  return catalog.kits.find((k) => k.id === id);
}
