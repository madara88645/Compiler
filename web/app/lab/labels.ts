export { conditionLabel } from "@/lib/lab/labels";
import { getBenchmarkModelById } from "../benchmark/modelCatalog";
export const fromLabel = (id: string) => getBenchmarkModelById(id)?.label ?? id;
