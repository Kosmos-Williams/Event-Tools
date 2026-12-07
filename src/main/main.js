import { app } from 'electron';
import { AppService } from './services/AppService.js';

const appService = new AppService(app);
appService.start();
