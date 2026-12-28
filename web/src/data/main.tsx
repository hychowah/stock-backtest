import "../../styles/theme.css";
import "../../styles/data-panel.css";
import { createRoot } from "react-dom/client";
import { answerBack } from "../back.ts";
import { DataPage } from "./DataPage.tsx";

answerBack();
createRoot(document.getElementById("root")!).render(<DataPage />);
