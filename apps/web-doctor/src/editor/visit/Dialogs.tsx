import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { PatientDrawer } from "./PatientDrawer";
import { PrintPreviewDialog } from "./PrintPreviewDialog";
import { SmsDialog } from "./SmsDialog";
import { GroupBuilder } from "../components/groups/GroupBuilder";

/** Renders the open visit dialog, if any. */
export const VisitDialogs = observer(function VisitDialogs() {
  const { visit } = useEditor();
  switch (visit.dialog) {
    case "patient":
    case "patientNew":
      return <PatientDrawer />;
    case "preview":
      return <PrintPreviewDialog />;
    case "sms":
      return <SmsDialog />;
    case "builder":
      return visit.builder ? <GroupBuilder key={visit.builder.id ?? "new"} init={visit.builder} /> : null;
    default:
      return null;
  }
});
