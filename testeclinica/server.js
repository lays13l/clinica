require('dotenv').config();
const app = require('./backend/app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = app;
