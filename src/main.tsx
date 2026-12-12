import React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {installPointerFocus} from './pointerFocus';
import {installCheckPop} from './checkPop';
import {ChatWindow, TodayWindow} from './components/Popups';
import './app.css';
import './taskPanel.css';
import './editor.css';
import './birthdays.css';
import './month.css';
import './daily.css';
import './morning.css';
import './chat.css';
import './calendarTools.css';
import './pendingReview.css';
import './schedulePickers.css';
import './shortcuts.css';
import './googleCalendar.css';
import './remote.css';

// The same bundle serves the main window and the two small windows the global shortcuts open.
const kind = location.hash.slice(1);
if (kind === 'chat' || kind === 'today') document.documentElement.classList.add('popup', `popup-${kind}`);
const root = kind === 'chat' ? <ChatWindow /> : kind === 'today' ? <TodayWindow /> : <App />;
installCheckPop();
installPointerFocus();
createRoot(document.getElementById('root')!).render(root);
