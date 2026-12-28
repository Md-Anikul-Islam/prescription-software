import { useToast } from "../lib/toast";
import { PatientPicker } from "./PatientPicker";
import { QueueDialog } from "./QueueDialog";
import type { QueueActions } from "./useQueueActions";

/** Gives a serial to a known patient, or registers a new one. */
export function AddPatientDialog({ chamberId, inQueue, act, onClose }: { chamberId: string; inQueue: Set<string>; act: QueueActions; onClose: () => void }) {
  const { toast } = useToast();
  return (
    <QueueDialog title="Add to today's queue" onClose={onClose}>
      <PatientPicker
        chamberId={chamberId}
        submitText="Add to queue"
        onScan={(p) => {
          if (inQueue.has(p.id)) toast(`${p.name} is already in the queue`, "ok");
          else void act.add(p);
          onClose();
        }}
        onRegistered={async (p) => {
          await act.add(p, "new");
          onClose();
        }}
        action={(p) =>
          inQueue.has(p.id) ? (
            <small>In the queue</small>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.add(p)}>
              Add
            </button>
          )
        }
      />
    </QueueDialog>
  );
}
