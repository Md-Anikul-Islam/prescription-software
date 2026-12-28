import type { CoreSectionModule } from "../types";
import { DietChartEditor } from "./Editor";
import { formatDiet } from "./format";
import { dietChartDef } from "./meta";
import { countDiet } from "./model";

export const dietChart: CoreSectionModule = {
  def: dietChartDef,
  format: formatDiet,
  count: countDiet,
  Editor: DietChartEditor,
};
