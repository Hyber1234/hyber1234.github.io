import { render } from 'preact';
import '../styles/board.css';
import './cms.css';
import { App } from './app';
import { setAltResolver } from '../lib/render';
import { state } from './store';

setAltResolver((u) => state.draft?.site.media[u]?.alt ?? '');
render(<App />, document.getElementById('cms-root')!);
