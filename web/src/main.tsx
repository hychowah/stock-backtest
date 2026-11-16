import "../styles/theme.css";
import "../styles/page.css";
import "../styles/contributions.css";
import "../styles/responsive.css";
import "../styles/queue.css";
import "../styles/variable-workspace.css";
import "../styles/filter-picker.css";
import "../styles/workspaces.css";
import "../styles/sector-view.css";
import { render } from "preact";
import { Shell } from "./shell/Shell.tsx";

render(<Shell />, document.body);
