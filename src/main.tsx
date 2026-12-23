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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
