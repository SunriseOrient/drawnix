import { StrictMode } from 'react';
import * as ReactDOM from 'react-dom/client';
import { CloudRoot } from '@drawnix/cloud-sync';

import App from './app/app';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <StrictMode>
    <CloudRoot App={App} />
  </StrictMode>
);
