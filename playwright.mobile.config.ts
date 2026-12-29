import { defineConfig, devices } from '@playwright/test';

const port = 4181;
const baseURL = 'http://127.0.0.1:' + port;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const chromiumOptions = executablePath ? {launchOptions:{executablePath}} : {};
const profiles = [
  {name:'Compact 320px', use:{...devices['iPhone SE'], viewport:{width:320,height:568}}},
  {name:'iPhone SE 375px', use:devices['iPhone SE (3rd gen)']},
  {name:'iPhone 14 390px', use:devices['iPhone 14']},
  {name:'iPhone Pro Max 430px', use:devices['iPhone 14 Pro Max']},
  {name:'Android Pixel 7', use:devices['Pixel 7']},
  {name:'iPhone 14 landscape', use:devices['iPhone 14 landscape']},
];
const webkitOnly = process.env.PLAYWRIGHT_MOBILE_WEBKIT === '1';
export default defineConfig({
  testDir:'./tests',
  testMatch:'mobile-guest.spec.ts',
  timeout:120000,
  expect:{timeout:10000},
  workers:2,
  reporter:'list',
  use:{baseURL, trace:'retain-on-failure'},
  webServer:{
    command:'npm run dev -- --host 127.0.0.1 --port ' + port + ' --strictPort',
    url:baseURL,
    env:{VITE_DEMO_MODE:'true',VITE_SUPABASE_URL:'',VITE_SUPABASE_ANON_KEY:''},
    reuseExistingServer:false,
    timeout:120000,
  },
  projects:profiles.filter(p=>!webkitOnly||!p.name.includes('Android')).map(p=>({
    name:p.name + (webkitOnly?' — WebKit':' — Chromium viewport'),
    use:{...p.use,browserName:webkitOnly?'webkit':'chromium',...(!webkitOnly?chromiumOptions:{})},
  })),
});
