/**
 * Khmerophon playground: the one page (playground/index.html) with its views, Playground, Parity check, Eval data, Licences and
 * A/B engines (ui/router.ts).
 * One engine worker per page: the model loads once and both views use it, so switching views is instant.
 */
import './style.css';
import './styles/loading.css';
import './styles/views.css';
import './styles/licences.css';
import './styles/ab.css';
import { initThemeToggle } from './theme';
import { startApp } from './ui/app';
import { startRouter } from './ui/router';
import { initShell } from './ui/shell';

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
initShell();
/** The Eval data view's module, once loaded: rows it has not downloaded yet keep the page from updating on its own. */
let collectModule: typeof import('./ui/collect') | null = null;
const { engine, leavePlayground } = startApp({ unsavedWork: () => collectModule?.hasUnsavedRows() ?? false });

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
let abHost: HTMLElement | null = null;
/** The A/B engines view (ui/ab.ts): built the first time it opens; its two engines stop when it is left. */
function showAb(): void {
  if (!abHost) {
    abHost = document.createElement('div');
    abHost.id = 'view-ab';
    abHost.className = 'page';
    document.getElementById('main')!.append(abHost);
  }
  const host = abHost;
  import('./ui/ab').then((m) => m.mountAb(host), (e: unknown) => {
    host.textContent = `The A/B view failed to load: ${e instanceof Error ? e.message : String(e)}`;
  });
}
let collectHost: HTMLElement | null = null;
/** The Eval data view (ui/collect.ts): built the first time it opens and kept, with its rows (this tab's memory only). */
function showCollect(): void {
  if (!collectHost) {
    collectHost = document.createElement('div');
    collectHost.id = 'view-collect';
    collectHost.className = 'page';
    document.getElementById('main')!.append(collectHost);
  }
  const host = collectHost;
  import('./ui/collect').then((m) => { collectModule = m; m.mountCollect(host, engine); }, (e: unknown) => {
    host.textContent = `The eval data view failed to load: ${e instanceof Error ? e.message : String(e)}`;
  });
}
startRouter((view) => {
  if (view !== 'playground') leavePlayground(); // a key held on the on-screen keyboard is let go, typing nothing
  if (view !== 'ab' && abHost) void import('./ui/ab').then((m) => m.leaveAb()); // its engines stop outside it
  if (view !== 'collect' && collectHost) void import('./ui/collect').then((m) => m.leaveCollect()); // its keys too
  if (view === 'ab') { showAb(); return; }
  if (view === 'collect') { showCollect(); return; }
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
