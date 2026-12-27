import type { PhysioItem } from "../../content";
import type { Suggestion } from "../shared/recentTerms";

const s = (...labels: string[]): Suggestion[] => labels.map((label) => ({ label }));

/** Shown when the catalogue has no physiotherapy list: heat and electrotherapy, then exercises. */
export const PHYSIO_COMMON: Suggestion[] = s(
  "Short wave diathermy", "Ultrasound therapy", "TENS", "IFT", "Infrared radiation", "Hot compression", "Cold compression", "Wax bath",
  "Cervical traction", "Lumbar traction", "Range of motion exercise", "Stretching exercise", "Muscle strengthening exercise",
  "Quadriceps exercise", "Hamstring stretching", "Straight leg raising", "Back extension exercise", "Core strengthening exercise",
  "Neck isometric exercise", "Pendulum exercise", "Wall climbing exercise", "Balance training", "Gait training", "Breathing exercise", "Postural correction",
);

export const PHYSIO_REGIONS = ["Neck", "Shoulder", "Elbow", "Wrist", "Hand", "Upper back", "Lower back", "Hip", "Knee", "Ankle", "Foot", "Chest", "Whole body"];
export const PHYSIO_DOSES = ["5 min", "10 min", "15 min", "20 min", "30 min", "10 reps x 1 set", "10 reps x 2 sets", "10 reps x 3 sets", "15 reps x 3 sets", "Hold 10 sec x 10 reps", "Hold 30 sec x 3 reps"];
export const PHYSIO_FREQUENCY = ["Once daily", "Twice daily", "3 times daily", "Every other day", "3 days a week", "5 days a week", "Weekly"];
export const PHYSIO_DURATIONS = ["5d", "7d", "10d", "2w", "3w", "4w", "6w", "2m", "3m"] as const;

const ex = (label: string, region: string, dose: string, frequency: string, weeks: number, note?: string): PhysioItem => ({
  label, region, ...(dose ? { dose } : {}), ...(frequency ? { frequency } : {}), duration: { value: weeks, unit: "w" }, ...(note ? { note } : {}),
});

/** Starting points in the Groups tab; the doctor edits the lines after adding. */
export const PHYSIO_SAMPLES: { id: string; name: string; items: PhysioItem[] }[] = [
  {
    id: "sample-physio-back", name: "Low back pain",
    items: [
      ex("Hot compression", "Lower back", "15 min", "Twice daily", 2),
      ex("Back extension exercise", "Lower back", "10 reps x 2 sets", "Twice daily", 4, "Stop if the pain goes down the leg"),
      ex("Core strengthening exercise", "Lower back", "10 reps x 2 sets", "Once daily", 6),
      ex("Hamstring stretching", "Lower back", "Hold 30 sec x 3 reps", "Once daily", 6),
    ],
  },
  {
    id: "sample-physio-knee", name: "Knee osteoarthritis",
    items: [
      ex("Short wave diathermy", "Knee", "15 min", "Once daily", 2),
      ex("Quadriceps exercise", "Knee", "Hold 10 sec x 10 reps", "3 times daily", 6),
      ex("Straight leg raising", "Knee", "10 reps x 3 sets", "Twice daily", 6),
      ex("Hamstring stretching", "Knee", "Hold 30 sec x 3 reps", "Once daily", 6),
    ],
  },
  {
    id: "sample-physio-shoulder", name: "Frozen shoulder",
    items: [
      ex("Hot compression", "Shoulder", "15 min", "Twice daily", 4, "Before the exercises"),
      ex("Pendulum exercise", "Shoulder", "10 reps x 3 sets", "Twice daily", 6),
      ex("Wall climbing exercise", "Shoulder", "10 reps x 2 sets", "Twice daily", 6),
      ex("Stretching exercise", "Shoulder", "Hold 30 sec x 3 reps", "Twice daily", 6),
    ],
  },
  {
    id: "sample-physio-neck", name: "Cervical spondylosis",
    items: [
      ex("Hot compression", "Neck", "15 min", "Twice daily", 2),
      ex("Neck isometric exercise", "Neck", "Hold 10 sec x 10 reps", "Twice daily", 6),
      ex("Range of motion exercise", "Neck", "10 reps x 1 set", "Twice daily", 6),
      ex("Postural correction", "Neck", "", "", 6),
    ],
  },
];
