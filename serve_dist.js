const path = require('node:path');
const { startStaticServer } = require('./electron/staticServer');

const port = Number(process.env.PORT || 3000);
const distDirectory = path.resolve(process.argv[2] || path.join(__dirname, 'dist'));

startStaticServer(distDirectory, port).then(
  server => console.log(`BarberEase POS: http://127.0.0.1:${server.address().port}`),
  error => {
    console.error('Gagal menjalankan server web:', error.message);
    process.exitCode = 1;
  },
);
