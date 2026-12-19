export type AnatomyPart = {
  id: string;
  label: string;
  layer: string;
  color: string;
  /** Base position */
  position: [number, number, number];
  /** Explode offset direction * distance */
  explode: [number, number, number];
  /** Primitive shape */
  shape: "sphere" | "box" | "capsule" | "torus";
  scale: [number, number, number];
  blurb: string;
};

export type AnatomyKitId = "heart" | "lungs" | "abdomen" | "brain" | "coronary";

export type AnatomyStudioKitId =
  | AnatomyKitId
  | "body"
  | "cardiovascular"
  | "respiratory"
  | "digestive"
  | "nervous"
  | "musculoskeletal"
  | "urinary"
  | "endocrine"
  | "genital"
  | "integumentary"
  | "atlas";

export const ANATOMY_KIT_IDS: AnatomyStudioKitId[] = [
  "heart",
  "coronary",
  "lungs",
  "abdomen",
  "brain",
  "body",
  "cardiovascular",
  "respiratory",
  "digestive",
  "nervous",
  "musculoskeletal",
  "urinary",
  "endocrine",
  "genital",
  "integumentary",
  "atlas",
];

export type AnatomyKit = {
  id: AnatomyKitId;
  title: string;
  subtitle: string;
  layers: Array<{ id: string; label: string }>;
  parts: AnatomyPart[];
  camera: [number, number, number];
  /** Guided teach-mode beat sheet (part ids in order) */
  tour: string[];
  tip: string;
};

export const ANATOMY_KITS: Record<AnatomyKitId, AnatomyKit> = {
  heart: {
    id: "heart",
    title: "Heart — chambers & great vessels",
    subtitle: "Interactive teaching model · select a part for clinical notes",
    layers: [
      { id: "chambers", label: "Chambers" },
      { id: "vessels", label: "Great vessels" },
      { id: "valves", label: "Valve plane" },
    ],
    camera: [0, 0.4, 4.2],
    tip: "Walk chambers → vessels → valve; explode between beats for juniors.",
    tour: ["ra", "la", "rv", "lv", "pa", "aorta", "av"],
    parts: [
      {
        id: "ra",
        label: "Right atrium",
        layer: "chambers",
        color: "#5b8def",
        position: [-0.55, 0.35, 0.15],
        explode: [-0.55, 0.25, 0.2],
        shape: "sphere",
        scale: [0.55, 0.45, 0.5],
        blurb: "Receives systemic venous return via IVC/SVC. Watch for RA enlargement in pulmonary hypertension.",
      },
      {
        id: "la",
        label: "Left atrium",
        layer: "chambers",
        color: "#e87878",
        position: [0.5, 0.4, -0.1],
        explode: [0.55, 0.3, -0.15],
        shape: "sphere",
        scale: [0.5, 0.42, 0.48],
        blurb: "Pulmonary venous return. LA size matters in AF stroke risk stratification.",
      },
      {
        id: "rv",
        label: "Right ventricle",
        layer: "chambers",
        color: "#6ea8fe",
        position: [-0.35, -0.35, 0.35],
        explode: [-0.45, -0.45, 0.4],
        shape: "sphere",
        scale: [0.65, 0.55, 0.6],
        blurb: "Pumps to pulmonary artery. Thin wall — sensitive to afterload (PE, hypoxia).",
      },
      {
        id: "lv",
        label: "Left ventricle",
        layer: "chambers",
        color: "#d94a4a",
        position: [0.25, -0.4, 0.1],
        explode: [0.4, -0.5, 0.15],
        shape: "sphere",
        scale: [0.72, 0.7, 0.65],
        blurb: "Systemic pump. Wall thickness and EF drive HF phenotyping (HFrEF / HFpEF).",
      },
      {
        id: "aorta",
        label: "Ascending aorta",
        layer: "vessels",
        color: "#c44",
        position: [0.15, 0.95, -0.05],
        explode: [0.1, 0.9, -0.05],
        shape: "capsule",
        scale: [0.22, 0.55, 0.22],
        blurb: "Leaves LV via aortic valve. Note root diameter when screening aortopathy.",
      },
      {
        id: "pa",
        label: "Pulmonary trunk",
        layer: "vessels",
        color: "#4a7fd4",
        position: [-0.1, 0.85, 0.35],
        explode: [-0.2, 0.75, 0.45],
        shape: "capsule",
        scale: [0.2, 0.4, 0.2],
        blurb: "RV outflow. Bifurcates to R/L PA — PE lodges here and distally.",
      },
      {
        id: "av",
        label: "Aortic valve plane",
        layer: "valves",
        color: "#f0c36a",
        position: [0.12, 0.35, 0.05],
        explode: [0.15, 0.2, 0.1],
        shape: "torus",
        scale: [0.28, 0.28, 0.28],
        blurb: "Three cusps. Stenosis → slow rise pulse; regurgitation → wide pulse pressure.",
      },
    ],
  },
  coronary: {
    id: "coronary",
    title: "Coronary territories",
    subtitle: "LAD · LCx · RCA mapped to wall regions",
    layers: [
      { id: "myocardium", label: "Myocardium" },
      { id: "coronaries", label: "Coronaries" },
    ],
    camera: [0.2, 0.3, 3.8],
    tip: "Match ECG leads to walls, then reveal vessel courses on the coronary layer.",
    tour: ["ant", "lat", "inf", "lad", "lcx", "rca"],
    parts: [
      {
        id: "ant",
        label: "Anterior wall (LAD)",
        layer: "myocardium",
        color: "#e85d5d",
        position: [0.05, 0.05, 0.45],
        explode: [0, 0.1, 0.55],
        shape: "box",
        scale: [0.9, 0.85, 0.35],
        blurb: "LAD territory — V1–V4 STEMI pattern; septum and apex often involved.",
      },
      {
        id: "lat",
        label: "Lateral wall (LCx)",
        layer: "myocardium",
        color: "#d4894a",
        position: [0.55, -0.05, 0],
        explode: [0.7, 0, 0],
        shape: "box",
        scale: [0.35, 0.8, 0.7],
        blurb: "LCx — I, aVL, V5–V6. May present atypically; check posterior leads.",
      },
      {
        id: "inf",
        label: "Inferior wall (RCA)",
        layer: "myocardium",
        color: "#5b8def",
        position: [0, -0.55, 0.05],
        explode: [0, -0.7, 0.1],
        shape: "box",
        scale: [0.85, 0.35, 0.7],
        blurb: "RCA (usually) — II, III, aVF. Watch bradycardia / AV block.",
      },
      {
        id: "lad",
        label: "LAD course",
        layer: "coronaries",
        color: "#ff6b6b",
        position: [0, 0.35, 0.55],
        explode: [0, 0.5, 0.7],
        shape: "capsule",
        scale: [0.08, 0.7, 0.08],
        blurb: "Runs in anterior interventricular groove toward apex.",
      },
      {
        id: "rca",
        label: "RCA course",
        layer: "coronaries",
        color: "#74a0ff",
        position: [-0.45, 0.1, 0.2],
        explode: [-0.65, 0.15, 0.25],
        shape: "capsule",
        scale: [0.08, 0.55, 0.08],
        blurb: "Right AV groove; PDA often from RCA (right-dominant).",
      },
      {
        id: "lcx",
        label: "LCx course",
        layer: "coronaries",
        color: "#f0a05a",
        position: [0.45, 0.15, -0.15],
        explode: [0.65, 0.2, -0.2],
        shape: "capsule",
        scale: [0.08, 0.5, 0.08],
        blurb: "Left AV groove; obtuse marginal branches supply lateral wall.",
      },
    ],
  },
  lungs: {
    id: "lungs",
    title: "Lungs & airways",
    subtitle: "Lobes with auscultation-oriented layout",
    layers: [
      { id: "parenchyma", label: "Parenchyma" },
      { id: "airway", label: "Airway" },
    ],
    camera: [0, 0.2, 4.5],
    tip: "Auscultation order: upper → middle/lingula → bases; finish on trachea.",
    tour: ["rul", "rml", "rll", "lul", "lll", "trachea"],
    parts: [
      {
        id: "rul",
        label: "Right upper lobe",
        layer: "parenchyma",
        color: "#7eb8e8",
        position: [0.7, 0.55, 0],
        explode: [0.85, 0.65, 0],
        shape: "sphere",
        scale: [0.7, 0.55, 0.6],
        blurb: "Auscultate anterior upper chest. TB apical preference historically.",
      },
      {
        id: "rml",
        label: "Right middle lobe",
        layer: "parenchyma",
        color: "#5fa0d4",
        position: [0.75, 0.05, 0.25],
        explode: [0.95, 0, 0.35],
        shape: "sphere",
        scale: [0.55, 0.4, 0.5],
        blurb: "Anterior mid-chest. Aspiration / atelectasis common here.",
      },
      {
        id: "rll",
        label: "Right lower lobe",
        layer: "parenchyma",
        color: "#4a88c0",
        position: [0.65, -0.55, -0.1],
        explode: [0.85, -0.7, -0.15],
        shape: "sphere",
        scale: [0.75, 0.6, 0.65],
        blurb: "Posterior bases — ask patient to cross arms. Pneumonia hotspot.",
      },
      {
        id: "lul",
        label: "Left upper lobe",
        layer: "parenchyma",
        color: "#9ad0c2",
        position: [-0.7, 0.45, 0],
        explode: [-0.9, 0.55, 0],
        shape: "sphere",
        scale: [0.7, 0.65, 0.6],
        blurb: "Includes lingula anteriorly — analogous to RML clinically.",
      },
      {
        id: "lll",
        label: "Left lower lobe",
        layer: "parenchyma",
        color: "#6fb5a4",
        position: [-0.65, -0.5, -0.1],
        explode: [-0.85, -0.65, -0.15],
        shape: "sphere",
        scale: [0.72, 0.58, 0.62],
        blurb: "Posterior base left. Compare sides for asymmetry.",
      },
      {
        id: "trachea",
        label: "Trachea",
        layer: "airway",
        color: "#e8d9a8",
        position: [0.05, 0.85, 0.1],
        explode: [0, 1.0, 0.15],
        shape: "capsule",
        scale: [0.16, 0.55, 0.16],
        blurb: "Carina ~ T4/T5. Deviate away from tension pneumothorax.",
      },
    ],
  },
  abdomen: {
    id: "abdomen",
    title: "Abdominal quadrants",
    subtitle: "OPD localization anchors",
    layers: [
      { id: "solid", label: "Solid organs" },
      { id: "hollow", label: "Hollow viscera" },
    ],
    camera: [0, 0.1, 4.2],
    tip: "Localize pain: solid organs first, then hollow frame + appendix story.",
    tour: ["liver", "spleen", "stomach", "colon", "appendix"],
    parts: [
      {
        id: "liver",
        label: "Liver (RUQ)",
        layer: "solid",
        color: "#a65d4a",
        position: [0.55, 0.35, 0.1],
        explode: [0.7, 0.45, 0.15],
        shape: "sphere",
        scale: [0.9, 0.55, 0.7],
        blurb: "RUQ — hepatitis, cholangitis, congestion. Percuss span clinically.",
      },
      {
        id: "spleen",
        label: "Spleen (LUQ)",
        layer: "solid",
        color: "#8b4a6b",
        position: [-0.65, 0.25, 0.05],
        explode: [-0.85, 0.35, 0.1],
        shape: "sphere",
        scale: [0.45, 0.4, 0.35],
        blurb: "LUQ — trauma, portal HTN. Not normally palpable.",
      },
      {
        id: "stomach",
        label: "Stomach",
        layer: "hollow",
        color: "#d4a574",
        position: [-0.2, 0.35, 0.25],
        explode: [-0.25, 0.5, 0.4],
        shape: "sphere",
        scale: [0.7, 0.4, 0.45],
        blurb: "Epigastrium — ulcer, gastritis. Relate pain to meals.",
      },
      {
        id: "colon",
        label: "Colon frame",
        layer: "hollow",
        color: "#c4a882",
        position: [0, -0.35, 0],
        explode: [0, -0.55, 0],
        shape: "torus",
        scale: [1.1, 1.1, 1.1],
        blurb: "LLQ diverticulitis; RLQ appendicitis differential nearby.",
      },
      {
        id: "appendix",
        label: "Appendix region (RLQ)",
        layer: "hollow",
        color: "#e8b86d",
        position: [0.55, -0.55, 0.2],
        explode: [0.75, -0.7, 0.3],
        shape: "capsule",
        scale: [0.12, 0.35, 0.12],
        blurb: "McBurney point. Migration of pain is a classic story.",
      },
    ],
  },
  brain: {
    id: "brain",
    title: "Brain overview",
    subtitle: "Cerebrum · cerebellum · brainstem",
    layers: [
      { id: "cortex", label: "Cerebrum" },
      { id: "post", label: "Posterior fossa" },
    ],
    camera: [0, 0.2, 3.6],
    tip: "Cortex first for stroke talk; drop to posterior fossa for ataxia / CN stories.",
    tour: ["frontal", "parietal", "temporal", "cerebellum", "brainstem"],
    parts: [
      {
        id: "frontal",
        label: "Frontal lobes",
        layer: "cortex",
        color: "#e8a0b8",
        position: [0, 0.35, 0.45],
        explode: [0, 0.45, 0.6],
        shape: "sphere",
        scale: [0.95, 0.55, 0.55],
        blurb: "Executive function, motor cortex. Stroke → contralateral weakness.",
      },
      {
        id: "parietal",
        label: "Parietal lobes",
        layer: "cortex",
        color: "#c98ad4",
        position: [0, 0.45, -0.15],
        explode: [0, 0.6, -0.25],
        shape: "sphere",
        scale: [0.9, 0.5, 0.5],
        blurb: "Sensory cortex, neglect syndromes (esp. non-dominant).",
      },
      {
        id: "temporal",
        label: "Temporal lobes",
        layer: "cortex",
        color: "#a88ad4",
        position: [0, -0.05, 0.15],
        explode: [0, -0.15, 0.35],
        shape: "sphere",
        scale: [1.0, 0.45, 0.55],
        blurb: "Language (dominant), memory (hippocampus), seizures.",
      },
      {
        id: "cerebellum",
        label: "Cerebellum",
        layer: "post",
        color: "#7eb8a0",
        position: [0, -0.45, -0.45],
        explode: [0, -0.65, -0.6],
        shape: "sphere",
        scale: [0.7, 0.45, 0.4],
        blurb: "Coordination, gait. Lateralizing limb ataxia.",
      },
      {
        id: "brainstem",
        label: "Brainstem",
        layer: "post",
        color: "#d4b896",
        position: [0, -0.35, -0.15],
        explode: [0, -0.55, -0.05],
        shape: "capsule",
        scale: [0.22, 0.45, 0.22],
        blurb: "CN nuclei, respiratory drive. Crossed findings classic.",
      },
    ],
  },
};

export function isAnatomyKitId(v: unknown): v is AnatomyStudioKitId {
  return typeof v === "string" && (ANATOMY_KIT_IDS as string[]).includes(v);
}

export function isPrimitiveAnatomyKitId(v: unknown): v is AnatomyKitId {
  return typeof v === "string" && v in ANATOMY_KITS;
}
