import "../../styles/theme.css";
import "../../styles/data-panel.css";
import { createRoot } from "react-dom/client";
import { DataPage } from "./DataPage.tsx";

createRoot(document.getElementById("root")!).render(<DataPage />);
