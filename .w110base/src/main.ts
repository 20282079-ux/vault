import './style.css';
import { Game } from './game';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
new Game(canvas);
