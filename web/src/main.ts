/** Khmerophon playground: the main page (index.html). */
import './style.css';
import { initThemeToggle } from './theme';
import { startApp } from './ui/app';

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
startApp();
