// Entry point: loads every part of the browser UI (each wires up its own listeners on load), then boots.
import { showSetup, loadDeckArt } from './ui/setup.js';
import './ui/dispatch.js';
import './ui/room.js';
import './ui/render.js';
import './ui/fx.js';
import './ui/turn.js';
import './ui/cards.js';
import './ui/cardmenu.js';
import './ui/pilemenus.js';
import './ui/abilitymenu.js';
import './ui/menu.js';
import './ui/panels.js';
import './ui/sidepanel.js';
import './ui/todo.js';
import './ui/deck.js';
import './ui/layout.js';
import './ui/handhover.js';
import './ui/dock.js';
import './ui/blocking.js';
import './ui/areas.js';
import './ui/mydeck.js';
import './ui/zoom.js';
import './ui/drag.js';
import './ui/select.js';
import './ui/keys.js';
import './ui/reveal.js';
import './ui/dig.js';
import './ui/dice.js';
import './ui/activate.js';
import './ui/showcard.js';
import './ui/prep.js';

/* =================== boot =================== */
showSetup();
loadDeckArt();
