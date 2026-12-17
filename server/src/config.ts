// Alla hemligheter kommer från miljövariabler. Inget hemligt skrivs i koden eller i git.
function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Miljövariabeln ${name} saknas`);
  return v;
}
export const config = {
  appDb: () => need('DATABASE_URL_APP'),
  authDb: () => need('DATABASE_URL_AUTH'),
  // 32 byte, base64. Krypterar tvåfaktornycklar och underskrifter i databasen.
  dataKey: () => Buffer.from(need('DATA_KEY'), 'base64'),
  publicUrl: () => process.env.PUBLIC_URL ?? 'http://localhost:3000',
  mailMode: () => {
    const m = (process.env.MAIL_MODE ?? 'dev') as 'dev' | 'console' | 'scaleway' | 'smtp';
    // Att skriva ut mejl i loggen är bara tillåtet på den egna datorn, aldrig i drift.
    if (process.env.NODE_ENV === 'production' && m !== 'scaleway' && m !== 'smtp') throw new Error('MAIL_MODE måste vara smtp eller scaleway i drift');
    return m;
  },
  pilotGatePassword: () => process.env.PILOT_GATE_PASSWORD ?? '',
  // Demoläget finns bara på testservern (den med testlösenord framför), eller om DEMO_MODE=1. DEMO_MODE=0 stänger av.
  demoMode: () => process.env.DEMO_MODE === '1' || (!!process.env.PILOT_GATE_PASSWORD && process.env.DEMO_MODE !== '0'),
};
