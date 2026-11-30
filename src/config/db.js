const sql = require('mssql');

const dbConfig = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  database: process.env.DB_DATABASE,
  options: {
    encrypt: false,
    trustServerCertificate: true
  }
};

const poolPromise = new sql.ConnectionPool(dbConfig)
  .connect()
  .then((pool) => {
    console.log(`Conectado a SQL Server (${process.env.DB_DATABASE || 'SGC_DB'})`);
    return pool;
  })
  .catch((err) => {
    console.error('Error conectando a SQL Server:', err.message);
    throw err;
  });

module.exports = { sql, poolPromise };