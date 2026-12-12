import authoring from "./tr/authoring.json";
import common from "./tr/common.json";
import comparison from "./tr/comparison.json";
import compiler from "./tr/compiler.json";
import connections from "./tr/connections.json";
import lab from "./tr/lab.json";
import workspace from "./tr/workspace.json";

// Loaded only when Turkish is selected. English stays in the components.
const turkish = {
    ...authoring,
    ...common,
    ...comparison,
    ...compiler,
    ...connections,
    ...lab,
    ...workspace,
};

export default turkish;
