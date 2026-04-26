//store usernames in database  - a one-time new file
import sqlite3 from "sqlite3";
import bcrypt from "bcrypt";
const adminDB = new sqlite3.Database("./admin_users.db");
const saltRounds = 10; //how many times it runs and hashes

async function createAdmins() {
  const admin1Pass = await bcrypt.hash("Offshootadmin84*", saltRounds); //change
  const admin2Pass = await bcrypt.hash("Offshootadmin14*", saltRounds);

  adminDB.serialize(() => {
    adminDB.run(`
      CREATE TABLE IF NOT EXISTS "Admin Users" (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT
      )
    `);

    adminDB.run(
      `INSERT INTO "Admin Users" (username, password) VALUES (?, ?)`,
      ["admin1", admin1Pass]
    );

    adminDB.run(
      `INSERT INTO "Admin Users" (username, password) VALUES (?, ?)`,
      ["admin2", admin2Pass]
    );
    console.log("Admin users created");
  });
}

createAdmins();