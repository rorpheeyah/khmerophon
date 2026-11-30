/** Khmerophon playground: the main page (index.html). */
import './style.css';
import { initThemeToggle } from './theme';
import { startApp } from './ui/app';
import { initShell } from './ui/shell';

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
initShell();
startApp();
