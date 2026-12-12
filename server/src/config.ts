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
  mailMode: () => (process.env.MAIL_MODE ?? 'dev') as 'dev' | 'scaleway',
  pilotGatePassword: () => process.env.PILOT_GATE_PASSWORD ?? '',
};
