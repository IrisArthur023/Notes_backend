import 'dotenv/config';
import express from 'express';
import { logger } from './middleware/logger.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import notesRouter from './routes/notes.js';

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(logger);
app.use('/notes', notesRouter);
app.use(notFound);
app.use(errorHandler);

if (process.argv[1]?.endsWith('server.js')) {
  app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}

export default app;
