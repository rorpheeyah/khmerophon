/**
 * Khmerophon playground: the one page (index.html) with its views, Playground, Parity check and Licences (ui/router.ts).
 * One engine worker per page: the model loads once and both views use it, so switching views is instant.
 */
import './style.css';
import './styles/loading.css';
import './styles/views.css';
import './styles/licences.css';
import { initThemeToggle } from './theme';
import { startApp } from './ui/app';
import { startRouter } from './ui/router';
import { initShell } from './ui/shell';

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
initShell();
const { engine, leavePlayground } = startApp();

let parityHost: HTMLElement | null = null;
let licencesHost: HTMLElement | null = null;
/** The Licences view (ui/licences.ts), built the first time it opens, like the parity view. */
function showLicences(): void {
  if (!licencesHost) {
    licencesHost = document.createElement('div');
    licencesHost.id = 'view-licences';
    licencesHost.className = 'page';
    document.getElementById('main')!.append(licencesHost);
  }
  const host = licencesHost;
  import('./ui/licences').then((m) => m.mountLicences(host), (e: unknown) => {
    host.textContent = `The licences view failed to load: ${e instanceof Error ? e.message : String(e)}`;
  });
}
startRouter((view) => {
  if (view !== 'playground') leavePlayground(); // a key held on the on-screen keyboard is let go, typing nothing
  if (view === 'licences') { showLicences(); return; }
  if (view !== 'parity') return;
  if (!parityHost) {
    parityHost = document.createElement('div');
    parityHost.id = 'view-parity';
    parityHost.className = 'page';
    document.getElementById('main')!.append(parityHost);
  }
  const host = parityHost;
  import('./parity').then((m) => m.mountParity(host, engine), (e: unknown) => {
    host.textContent = `The parity view failed to load: ${e instanceof Error ? e.message : String(e)}`;
  });
});
