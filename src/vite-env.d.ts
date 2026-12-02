/// <reference types="vite/client" />
import type { WorkbenchAPI } from '../core/api';

declare global {
  interface Window {
    electronAPI: WorkbenchAPI;
  }
}
