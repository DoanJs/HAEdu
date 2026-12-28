import {scheduleWorker} from "./shared/pwa/registerWorker";
import {installMonitor} from "./shared/performance/monitor";
import {RouteMonitor} from "./shared/performance/RouteMonitor";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./features/auth/AuthProvider";
import { ConfirmProvider } from "./shared/components/ConfirmDialog";
import { OperationFeedback } from "./shared/components/OperationFeedback";
import { App } from "./app/App";
import { MaintenanceGate } from "./features/maintenance/MaintenanceGate";
import "./layouts/students.css";
import "./shared/styles/global.css";
import "./shared/styles/ctedu.css";

installMonitor();
scheduleWorker();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <MaintenanceGate>
          <ConfirmProvider>
            <RouteMonitor />
            <App />
            <OperationFeedback />
          </ConfirmProvider>
        </MaintenanceGate>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
import "./shared/styles/phase02.css";

import "./shared/styles/phase03.css";

import "./shared/styles/haan-brand.css";
