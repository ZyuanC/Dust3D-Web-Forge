import { guardTab } from './app/single-tab.ts';
import './style.css';

void guardTab().then(async () => {
  const { createApp } = await import('vue');
  const App = (await import('./App.vue')).default;
  createApp(App).mount('#app');
});
