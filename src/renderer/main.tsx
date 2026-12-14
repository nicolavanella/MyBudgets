import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/useTheme'; // applica subito il tema salvato (evita il lampo di colore)
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
