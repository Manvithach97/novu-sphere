//imports the Express library into your Node.js project
const express = require('express'); //It simplifies creating server routes, handling requests, and sending responses
const jwt = require('jsonwebtoken'); // importing the Mongoose library into your backend.
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

//express() is a function that returns an object (app) 
// which you use to define routes, middleware, and server behavior
const app = express();
app.use(express.json()); //middleware - tells Express to automatically parse incoming requests with JSON payloads
app.use(express.urlencoded({ limit: '100kb',
   extended: true }));

// Enable CORS
const corsOptions = {
  origin: 'http://localhost:3000',//backend is allowing 3000 only
  methods: 'GET,POST,PUT,DELETE',
  allowedHeaders: 'Content-Type, Authorization',
  credentials: true,
};
app.use(cors(corsOptions));

// Clear unnecessary token cookie
app.use((req, res, next) => { //standard Express middleware signature:
  res.clearCookie('unnecessarytoken');
  next();
});

// MongoDB connection
mongoose.connect(
  'mongodb+srv://feroznawal:8eYs35lzwjlc8IjI@cluster0.hiwcwb1.mongodb.net/',
  { useNewUrlParser: true, useUnifiedTopology: true }
)
  .then(() => console.log('✅ MongoDB connected'))
  .catch((err) => console.log('MongoDB connection error:', err));

// Models - jobs
const JobSchema = new mongoose.Schema({
  title: String,
  type: String,
  description: String,
  link: String,
  deadline: String,
});
const Job = mongoose.model('Job', JobSchema);

//used whenever you need to track a user’s status for jobs.
const StatusSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  status: { type: Map, of: String, default: {} },
});
const Status = mongoose.model('Status', StatusSchema);
 
// Certificate model
const CertificateSchema = new mongoose.Schema({
  email: String,
  jobId: mongoose.Schema.Types.ObjectId,
  filePath: String,
});
const Certificate = mongoose.model('Certificate', CertificateSchema);

// Multer configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => { //where to store uploaded files
    const dir = path.join(__dirname, 'uploads'); //path name
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    cb(null, dir); //call back function with no error and directory path
  },
  filename: (req, file, cb) => { //how to name uploaded files
    const { email, jobId } = req.body;
    const ext = path.extname(file.originalname); //.pdf, .exe
    cb(null, `${email}-${jobId}${ext}`);
  },
});
const upload = multer({ storage });

// Routes
//If your server is running on http://localhost:5000, then '/' means http://localhost:5000/.
app.get('/', (req, res) => { //verify that the backend server is running.
  res.json({ message: 'API is running successfully' });
});

app.post('/signin', async (req, res) => {
  const { email, password, role } = req.body;

  if (!email.endsWith('@gmail.com')) {
    return res.status(400).json({ message: 'Invalid email domain.' });
  }
  if (password !== '123456') {
    return res.status(400).json({ message: 'Invalid password.' });
  }

  try {
    const mockUser = {
      email,
      role,
      _id: new mongoose.Types.ObjectId(),
    };

    const token = jwt.sign(
      { userId: mockUser._id, role: mockUser.role, email: mockUser.email },
      'your_jwt_secret',
      { expiresIn: '1h' }
    );

    res.json({ message: 'Login successful', token });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error occurred.' });
  }
});

// Job CRUD 

//post API to create a new job posting
app.post('/postjob', async (req, res) => {
  const { title, type, description, link, deadline } = req.body; //stores in JSON format
  try {
    const newJob = new Job({ title, type, description, link, deadline });
    await newJob.save(); //gets saved to the database
    res.status(201).json({ message: 'Job posted successfully' }); //json res to frontend
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error posting job' }); //server error
  } 
});

//Frontend cannot directly access MongoDB safely. That’s why it calls backend APIs instead
app.get('/getjobs', async (req, res) => {
  try {
    const jobs = await Job.find();
    res.json(jobs);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error fetching jobs' });
  }
});

//async → lets you use await inside the function 
// to handle promises (like database calls) without using .then().
app.delete('/deletejob/:id', async (req, res) => {  //req -> data sent from frontend, res -> response sent back to frontend
  try {
    await Job.findByIdAndDelete(req.params.id);
    res.status(200).json({ message: 'Job deleted successfully' });
  } catch (error) {
    console.error('Error deleting job:', error);
    res.status(500).json({ message: 'Error deleting job' });
  }
});

// get Status with certificate data
app.get('/status/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const userStatus = await Status.findOne({ email });
    const statusObj = userStatus ? Object.fromEntries(userStatus.status) : {};

    // Fetch all certificates for this user
    const certificates = await Certificate.find({ email });

    // Add certificate info to each job status if available
    for (const cert of certificates) {
      const jobId = cert.jobId.toString();
      if (statusObj[jobId]) {
        // If status is a string, convert to object
        if (typeof statusObj[jobId] === 'string') {
          statusObj[jobId] = { status: statusObj[jobId] };
        }
        statusObj[jobId].certificate = cert.filePath;
      }
    }

    res.json({ status: statusObj });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching status' });
  }
});

app.post('/status/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const { status } = req.body;
    const statusMap = new Map(Object.entries(status)); //mongoDB converts JS object to Map

    const userStatus = await Status.findOneAndUpdate(
      { email },
      { status: statusMap },
      { upsert: true, new: true } //creates new doc if none exists
    );

    res.json({ message: 'Status updated', status: Object.fromEntries(userStatus.status) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error updating status' });
  }
});

// Upload certificate
app.post('/upload-certificate', upload.single('certificate'), async (req, res) => {
  try {
    const { email, jobId } = req.body;

    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const newCert = new Certificate({ //creates new certificate schema in MongoDB
      email,
      jobId,
      filePath: req.file.filename,
    });

    await newCert.save();
    res.status(201).json({ message: 'Certificate uploaded', file: req.file.filename });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error uploading certificate' });
  }
});

// Fetch single certificate
app.get('/certificate/:email/:jobId', async (req, res) => {
  try {
    const { email, jobId } = req.params;
    const cert = await Certificate.findOne({ email, jobId });

    if (!cert) {
      return res.status(404).json({ message: 'Certificate not found' });
    }

    const filePath = path.join(__dirname, 'uploads', cert.filePath); //file path of the certificate by all these 3 parameters
    res.sendFile(filePath); //actual certificate file to the frontend or the browser.
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching certificate' });
  }
});

// Fetch all certificates
app.get('/certificates/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const certificates = await Certificate.find({ email });

    res.status(200).json(certificates); // mongoDB -> frontend in JSON format
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching certificates' });
  }
});

// Generate emails
function generateStudentEmails(start, end) {
  const emails = [];
  for (let i = start; i <= end; i++) {
    const numStr = i.toString().padStart(4, '0');
    emails.push(`22wh1a${numStr}@gmail.com`);
  }
  return emails;
}

// Job stats
app.get('/job-stats', async (req, res) => {
  try {
    const jobs = await Job.find(); //get all jobs from mongoDB
    const statuses = await Status.find();
    const fullEmailList = generateStudentEmails(1201, 1265);

    const jobStats = jobs.map(job => {
      const jobId = job._id.toString();

      const appliedEmails = [];
      const qualifiedEmails = [];
      const wonEmails = [];

      statuses.forEach(userStatus => {
        const statusMap = userStatus.status instanceof Map
          ? userStatus.status
          : new Map(Object.entries(userStatus.status)); //convert JS object to Map if needed

        const jobStatus = statusMap.get(jobId);

        if (jobStatus === 'applied') appliedEmails.push(userStatus.email);
        else if (jobStatus === 'qualified') qualifiedEmails.push(userStatus.email);
        else if (jobStatus === 'won') wonEmails.push(userStatus.email);
      });

      const allMarked = new Set([...appliedEmails, ...qualifiedEmails, ...wonEmails]);
      const pending = fullEmailList.filter(email => !allMarked.has(email));

      return {
        _id: jobId,
        title: job.title,
        applied: appliedEmails.length, //count of applied emails
        qualified: qualifiedEmails.length,
        won: wonEmails.length,
        pending,
        appliedEmails, //[...]
        qualifiedEmails,
        wonEmails,
      };
    });

    res.json(jobStats); //return json response to frontend
  } catch (error) {
    console.error('Error fetching job statistics:', error);
    res.status(500).json({ message: 'Failed to get job statistics' });
  }
});

// Start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`✅ Server is running on http://localhost:${PORT}`);
});
