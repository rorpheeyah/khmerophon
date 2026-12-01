/**
 * Khmerophon playground: the one page (index.html) with two views, Playground and Parity check (ui/router.ts).
 * One engine worker per page: the model loads once and both views use it, so switching views is instant.
 */
import './style.css';
import './styles/loading.css';
import './styles/views.css';
import { initThemeToggle } from './theme';
import { startApp } from './ui/app';
import { startRouter } from './ui/router';
import { initShell } from './ui/shell';

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
initShell();
const { engine } = startApp();

let parityHost: HTMLElement | null = null;
startRouter((view) => {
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
