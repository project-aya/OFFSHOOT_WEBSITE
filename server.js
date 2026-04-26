import express from 'express';
import sqlite3 from 'sqlite3';
import bodyParser from 'body-parser';
import cors from 'cors';
import bcrypt from "bcrypt";
import path from 'path';
import session from "express-session";
//import any libraries

//CREATES AN APP INSTANCE
const app = express();
//stores login
app.use(session({
  secret: "your-secret-key",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: false, //set true only if using HTTPS
    sameSite: "lax"
  }
}));
app.use(bodyParser.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());
app.use(express.static('public'));

//if a function needs to be accessed by admin and not logged in, redirect here - FOR DASHBOARD
function requireLogin(req, res, next) {
  if (!req.session?.user) {
    return res.redirect("/login.html");
  }
  next();
}

//allow login
app.get("/login.html", (req, res) => {
  res.sendFile(path.resolve("./login.html"));
});
//allow dashboard access if logged in
app.get("/admin-dashboard.html", requireLogin, (req, res) => {
  res.sendFile(path.resolve("./admin-dashboard.html"));
});

app.use((req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; connect-src 'self' http://localhost:3000;"
  );
  next();
});
//event database setup
const db = new sqlite3.Database(path.resolve("./databases/events.db"));

//connect to the admin database too
const adminDB = new sqlite3.Database(path.resolve("./databases/admin_users.db"), (err) => {
  if (err) {
    console.error("Error connecting to admin database:", err);
  } else {
    console.log("Connected to admin_users.db");
  }
});
//feedback db setiup
const feedbackDB = new sqlite3.Database(path.resolve("./databases/feedback.db"));

//pull random feedback if the status is approved - for homepage / reviews page
app.get('/api/random-feedback', (req, res) => {
  const limit = parseInt(req.query.limit) || 10; //only up to 10 rows

  const feedbackQuery = `
  SELECT name, review, date_submitted FROM feedback
  WHERE status = 'approved'
  ORDER BY RANDOM()
  LIMIT ${limit}`;

  feedbackDB.all(feedbackQuery, (err, rows) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ error: "Database error" });
    }
    res.json(rows);
  }
  );
});

// Initialise event table in db
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  fullDesc TEXT,
  startDate TEXT NOT NULL,
  endDate TEXT NOT NULL,
  venue TEXT NOT NULL,
  imageURL TEXT NOT NULL,
  bookingLink TEXT 
  )`, (err) => {
    if (err) {
      console.error('Table creation error:', err);
    } else {
      console.log('Events table ready.');
    }
  });
});

//pull events from db for calendar
app.get("/api/events", (req, res) => {
  db.all("SELECT * FROM events", (err, rows) => {
    if (err) return res.status(500).json(err);
//data format needed
    const formatted = rows.map(e => ({
      id: String(e.id),
      title: e.title,
      start: e.startDate,
      end: e.endDate,

      extendedProps: {
        venue: e.venue || "",
        fullDesc: e.fullDesc || "",
        imageURL: e.imageURL || "",
        bookingLink: e.bookingLink || "",
        category: e.category || ""
      }
    }));

    res.json(formatted);
  });
});


//POST route for creating events from dashbaord and instertting into db
app.post("/api/events", requireLogin, (req, res) => {
  const {
    title,
    venue,
    startDate,
    endDate,
    category,
    fullDesc,
    imageURL,
    bookingLink
  } = req.body;

  db.run(
    `INSERT INTO events (
    title,
    fullDesc,
    startDate,
    endDate,
    venue,
    imageURL,
    bookingLink,
    category
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      title,
      fullDesc,
      startDate,
      endDate,
      venue,
      imageURL,
      bookingLink,
      category
    ],
    function (err) {
      if (err) {
        console.error(err);
        return res.send("Error adding event");
      }

      res.send("Event added successfully");
    }
  );
});

//update the events
app.put('/api/events/:id', requireLogin, (req, res) => {
  const { id } = req.params;
  const { title, fullDesc = '', startDate, endDate, venue, imageURL, bookingLink } = req.body;
  db.run(
    `UPDATE events SET title = ?, fullDesc = ?, startDate = ?, endDate = ?, 
   venue = ?, imageURL = ?, bookingLink = ? WHERE id = ?`,
    [title, fullDesc, startDate, endDate, venue, imageURL, bookingLink, id],
    function (err) {
      if (err) {
        console.error(err);
        res.status(400).json({ message: 'Error updating event' });
      } else if (this.changes === 0) {
        res.status(404).json({ message: 'Event not found' });
      } else {
        res.json({ message: 'Event updated successfully' });
      }
    }
  );
});

//delete and event from dashboard
app.delete("/api/events/:id", requireLogin, (req, res) => {
  const id = req.params.id;

  db.run(
    "DELETE FROM events WHERE id = ?",
    [id],
    function (err) {

      if (err) {
        console.error(err);
        return res.send("Error deleting event");
      }

      res.send("Event deleted successfully");

    }
  );

});

//login method - check against credentials in db
app.post("/submit-login-endpoint", (req, res) => {
  const { username, password } = req.body;

  adminDB.get(
    `SELECT * FROM "Admin Users" WHERE username = ?`,
    [username],
    async (err, user) => {
      if (err) return res.status(500).send("Server error");
      if (!user) return res.status(401).send("Incorrect details");
      //compare from the hashed pw
      const match = await bcrypt.compare(password, user.password);
      if (!match) return res.status(401).send("Incorrect details");
//make a new session for the logged-in user
      req.session.user = {
        username,
        role: "admin"
      };
      //go to admin dash if correct details
      res.redirect("/admin-dashboard.html");
    }
  );
});

//memory keeper db initialise
const memoriesDB = new sqlite3.Database("./databases/memories.db", (err) => {
  if (err) {
    console.error("Error connecting to Memories database");
  } else {
    console.log("connected to Memories database")
  }
});
//new table if not existing (it SHOULD)
memoriesDB.serialize(() => {
  memoriesDB.run(`
    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      year TEXT NOT NULL,
      text TEXT NOT NULL
    )
  `);
});

//add memory to db
app.post("/api/memories", requireLogin, (req, res) => {
  const { year, text } = req.body;
//allow line breaks
  const cleanedText = text
    .replace(/\r\n/g, "\n")
    .trim();
//add to db as new row
  memoriesDB.run(
    `INSERT INTO memories (year, text) VALUES (?, ?)`,
    [year, cleanedText],
    function (err) {
      if (err) {
        console.error(err);
        return res.status(500).send("Error saving memory");
      }
      res.send("Memory saved successfully");
    }
  );
});

//pull the memories from db fro the memory keeper page so they can be displayed
app.get("/api/memories", (req, res) => {
  memoriesDB.all(
    `SELECT * FROM memories ORDER BY year ASC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: "DB error" });
      }
      res.json(rows);
    }
  );
});

//dashboard deleting memories - delete from db
app.delete("/api/memories/:id", requireLogin, (req, res) => {
  const { id } = req.params;
  memoriesDB.run(
    `DELETE FROM memories WHERE id = ?`,
    [id],
    function (err) {
      if (err) {
        return res.status(500).send("Error deleting memory");
      }
      //alert msg
      res.send("Memory deleted");
    }
  );
});

//users submit feedback
app.post("/api/submit-feedback", (req, res) => {
  const { name, review } = req.body;
  const dateSubmitted = new Date().toISOString();
//add to db but chnage status to pending
  feedbackDB.run(
    `INSERT INTO feedback (name, review, status, date_submitted) VALUES (?, ?, ?, ?)`,
    [name, review, "pending", dateSubmitted],
    function (err) {
      if (err) {
        console.error(err);
        return res.status(500).json({ error: "Error submitting feedback" });
      }
      //msg for user
      res.send("Your feedback has been submitted and is awaiting moderation. Thank you!");
    }
  );
});

//feedback moderation for pending users for admins
app.get("/api/pending-feedback", requireLogin, (req, res) => {
  //pull all pending status ones
  feedbackDB.all(
    `SELECT * FROM feedback WHERE status = "pending" ORDER BY date_submitted DESC`,
    [],
    (err, rows) => {
      if (err) {
        console.error(err);
        return res.status(500).json({ error: "Error fetching feedback from database" });
      }
      res.json(rows);
    }
  );
});

//if admin approves feedback
app.post("/api/approve-feedback/:id", requireLogin, (req, res) => {
  const { id } = req.params;
//change status to approved - now allowed to show when pulled in home/feedback page
  feedbackDB.run(
    `UPDATE feedback SET status = 'approved' WHERE id = ?`,
    [id],
    (err) => {
      if (err) return res.status(500).json({ error: "Error updating feedback status" });
      res.send("Feedback approved successfully");
    }
  );
});

//if admin doesn't approve feedback
app.delete("/api/delete-feedback/:id", requireLogin, (req, res) => {
  const { id } = req.params;
//delete that whole row from db
  feedbackDB.run(
    `DELETE FROM feedback WHERE id = ?`,
    [id],
    (err) => {
      if (err) return res.status(500).json({ error: "Error deleting feedback from database" });
      res.send("Deleted feedback successfully");
    }
  );
});

//pull all approved feedback
app.get("/api/approved-feedback", requireLogin, (req, res) => {
  feedbackDB.all(
    `SELECT * FROM feedback WHERE status = "approved" ORDER BY date_submitted DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: "Error fetching approved feedback" });
      }
      res.json(rows);
    }
  );
});

//logout route when user clicks logout from dahsboard
app.post("/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.redirect("/login.html");
  });
});

//starts server
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT} with SQLite events.db`);
});

