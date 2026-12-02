import { defineConfig } from '@playwright/test';
import local from './playwright.local.config';
// Local harness without the webServer block: the caller starts its own
// dev server and passes its URL (JP_DEV) to specs that read it. For
// running beside a full gate run that holds ports 5173 and 4173.
export default defineConfig({ ...local, webServer: undefined, workers: 1 });
