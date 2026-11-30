import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import apiRouter from './routes/api.js';

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', apiRouter);
app.use((request, response) => {
  response.status(404).json({ message: `Route tidak ditemukan: ${request.method} ${request.path}` });
});
app.use((error, _request, response, _next) => {
  console.error('Unhandled API error:', error);
  response.status(500).json({ message: 'Terjadi kesalahan pada server.' });
});

export default app;
