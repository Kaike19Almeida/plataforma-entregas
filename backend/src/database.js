const mysql = require("mysql2/promise");
const path = require("path");

// Carregar o .env explicitamente da pasta backend
require("dotenv").config({
  path: path.resolve(__dirname, "../.env"),
});

const conexao = mysql.createPool({
  host: process.env.DB_HOST || process.env.MYSQLHOST,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
  user: process.env.DB_USER || process.env.MYSQLUSER,
  password: process.env.DB_PASSWORD ?? process.env.MYSQLPASSWORD,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE,
  ...(process.env.DB_SSL === "true"
    ? { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } }
    : {}),
  waitForConnections: true,
  connectionLimit: 10,
});

module.exports = conexao;
