import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './estilos.css';
// ⚡ Celulares sencillos (pocos núcleos o poca memoria): sin efectos 3D ni animaciones continuas
try { const n = navigator.hardwareConcurrency || 8, mem = navigator.deviceMemory || 8; if (n <= 4 || mem <= 3) document.documentElement.classList.add('ligero'); } catch { /* nada */ }

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
