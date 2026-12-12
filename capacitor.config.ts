import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.officebattle.game',
  appName: 'Office Battle',
  webDir: 'client/dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#161426',
  },
};

export default config;
