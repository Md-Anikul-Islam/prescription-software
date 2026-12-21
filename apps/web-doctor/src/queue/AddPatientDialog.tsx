import { PatientPicker } from "./PatientPicker";
import { QueueDialog } from "./QueueDialog";
import type { QueueActions } from "./useQueueActions";

/** Gives a serial to a known patient, or registers a new one. */
export function AddPatientDialog({ chamberId, inQueue, act, onClose }: { chamberId: string; inQueue: Set<string>; act: QueueActions; onClose: () => void }) {
  return (
    <QueueDialog title="Add to today's queue" onClose={onClose}>
      <PatientPicker
        chamberId={chamberId}
        submitText="Add to queue"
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
