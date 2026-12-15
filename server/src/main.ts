import { startGallring } from './gallring.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fstatic from '@fastify/static';
import { buildApp } from './app.js';
import { config } from './config.js';
import { registerGate } from './gate.js';

const app = buildApp();
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

registerGate(app, config.pilotGatePassword());

app.register(fstatic, { root: dist });
app.setNotFoundHandler((req, reply) => req.url.startsWith('/api/') ? reply.code(404).send({ error: 'Finns inte.' }) : reply.sendFile('index.html'));

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: process.env.HOST ?? '127.0.0.1' }).then(() => { console.log(`Nyckeluppgifter lyssnar på ${port}`); startGallring(); });
