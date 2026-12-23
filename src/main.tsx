import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { addCollection, addIcon } from '@iconify/react';
import usedIcons from 'virtual:used-icons';
import { HOTPLATE_ICON, HOTPLATE_ICON_DATA, OVEN_ICON, OVEN_ICON_DATA } from './config/kitchenIcons';
import './index.css';
import App from './App.tsx';
import { startUpdateCheck } from './utils/updateCheck';

addCollection(usedIcons);
addIcon(HOTPLATE_ICON, HOTPLATE_ICON_DATA);
addIcon(OVEN_ICON, OVEN_ICON_DATA);

startUpdateCheck();

const root = createRoot(document.getElementById('root')!);

// Inside Home Assistant the subscriptions sit on the parent page's connection, which outlives this frame. Without the
// unmount every reload leaves a dead dashboard behind that still handles each state change.
window.addEventListener('pagehide', event => {
  if (!event.persisted) root.unmount();
});

root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
