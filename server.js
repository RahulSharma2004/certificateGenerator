const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const QRCode = require('qrcode');
const nodemailer = require('nodemailer');
const multer = require('multer');
const csv = require('csv-parser');
const fs = require('fs');
const connectDb = require('./views/utils/db');
const Certificate = require('./models/Certificate');
require('dotenv').config();

const app = express();
const port = 3000;

// Multer setup for CSV uploads
const upload = multer({ 
    dest: 'uploads/',
    fileFilter: (req, file, cb) => {
        if (file.mimetype === 'text/csv' || file.originalname.endsWith('.csv')) {
            cb(null, true);
        } else {
            cb(new Error('Only CSV files are allowed'), false);
        }
    }
});

// Email transporter setup - configured for Gmail
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'mycertificategenerator@gmail.com',
        pass: 'qqjdeacsxvzfzdrw'
    }
});

console.log('📧 Email configured with Gmail: mycertificategenerator@gmail.com');

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Helper: Generate QR Code as Data URL
async function generateQRCode(certificateId) {
    const verifyUrl = `http://localhost:${port}/verify/${certificateId}`;
    try {
        return await QRCode.toDataURL(verifyUrl, {
            width: 120,
            margin: 1,
            color: {
                dark: '#000000',
                light: '#ffffff'
            }
        });
    } catch (err) {
        console.error('QR Code generation error:', err);
        return null;
    }
}

// Home page - Certificate Generator Form
app.get('/', (req, res) => {
  res.render('index');
});

// Admin Dashboard
app.get('/admin', async (req, res) => {
    try {
        const certificates = await Certificate.find().sort({ createdAt: -1 });
        const stats = {
            total: certificates.length,
            sports: certificates.filter(c => c.template === 'sports').length,
            academic: certificates.filter(c => c.template === 'academic').length,
            achievement: certificates.filter(c => c.template === 'achievement').length,
            participation: certificates.filter(c => c.template === 'participation').length
        };
        res.render('admin', { certificates, stats });
    } catch (error) {
        console.error('Admin dashboard error:', error);
        res.status(500).send('Error loading dashboard');
    }
});

// Bulk Generation Page
app.get('/bulk', (req, res) => {
    res.render('bulk');
});

// Generate Certificate
app.post('/generate', async (req, res) => {
    try {
        const { recipientName, template, eventName, issuedBy, recipientEmail } = req.body;
        
        // Generate unique certificate ID
        const certificateId = uuidv4().split('-')[0].toUpperCase();
        
        // Generate QR Code
        const qrCode = await generateQRCode(certificateId);
        
        // Create and save certificate to database
        const newCertificate = new Certificate({
            certificateId,
            recipientName,
            template: template || 'sports',
            eventName: eventName || 'SportifyUnited League',
            issuedBy: issuedBy || 'SportifyUnited',
            recipientEmail: recipientEmail || null
        });
        
        await newCertificate.save();
        
        // Format date for display
        const issuedDate = new Date().toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
        
        // Render the appropriate template
        const templateFile = `templates/${template || 'sports'}`;
        res.render(templateFile, {
            certificateId,
            recipientName,
            eventName: eventName || 'SportifyUnited League',
            issuedBy: issuedBy || 'SportifyUnited',
            issuedDate,
            qrCode,
            recipientEmail
        });
        
    } catch (error) {
        console.error('Error generating certificate:', error);
        res.status(500).send('Error generating certificate. Please try again.');
    }
});

// Bulk Generate Certificates from CSV
app.post('/bulk/generate', upload.single('csvFile'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No CSV file uploaded' });
        }

        const { template, eventName, issuedBy } = req.body;
        const results = [];
        const errors = [];

        // Read and parse CSV
        const records = [];
        await new Promise((resolve, reject) => {
            fs.createReadStream(req.file.path)
                .pipe(csv())
                .on('data', (data) => records.push(data))
                .on('end', resolve)
                .on('error', reject);
        });

        // Generate certificates for each record
        for (const record of records) {
            try {
                const recipientName = record.name || record.Name || record.recipientName;
                const recipientEmail = record.email || record.Email || null;

                if (!recipientName) {
                    errors.push({ record, error: 'Missing name field' });
                    continue;
                }

                const certificateId = uuidv4().split('-')[0].toUpperCase();
                
                const newCertificate = new Certificate({
                    certificateId,
                    recipientName,
                    template: template || 'sports',
                    eventName: eventName || 'SportifyUnited League',
                    issuedBy: issuedBy || 'SportifyUnited',
                    recipientEmail
                });

                await newCertificate.save();
                results.push({ certificateId, recipientName, recipientEmail });
            } catch (err) {
                errors.push({ record, error: err.message });
            }
        }

        // Clean up uploaded file
        fs.unlinkSync(req.file.path);

        res.json({ 
            success: true, 
            generated: results.length,
            errors: errors.length,
            certificates: results,
            errorDetails: errors
        });

    } catch (error) {
        console.error('Bulk generation error:', error);
        res.status(500).json({ error: 'Error processing CSV file' });
    }
});

// Send Certificate via Email
app.post('/email/send', async (req, res) => {
    try {
        const { certificateId, recipientEmail, recipientName } = req.body;

        if (!recipientEmail) {
            return res.status(400).json({ error: 'Email address is required' });
        }

        const certificate = await Certificate.findOne({ certificateId });
        if (!certificate) {
            return res.status(404).json({ error: 'Certificate not found' });
        }

        // Generate verification URL
        const verifyUrl = `http://localhost:${port}/verify/${certificateId}`;

        // Email content
        const mailOptions = {
            from: process.env.EMAIL_USER || 'certificates@sportifyunited.com',
            to: recipientEmail,
            subject: `🎉 Your Certificate from ${certificate.issuedBy}`,
            html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                    <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 30px; border-radius: 10px 10px 0 0; text-align: center;">
                        <h1 style="color: white; margin: 0;">🏆 Congratulations!</h1>
                    </div>
                    <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 10px 10px;">
                        <p style="font-size: 16px; color: #334155;">Dear <strong>${recipientName || certificate.recipientName}</strong>,</p>
                        <p style="font-size: 16px; color: #334155;">Your certificate has been issued for <strong>${certificate.eventName}</strong>.</p>
                        
                        <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0;">
                            <p style="margin: 5px 0; color: #64748b;"><strong>Certificate ID:</strong> ${certificateId}</p>
                            <p style="margin: 5px 0; color: #64748b;"><strong>Type:</strong> ${certificate.template}</p>
                            <p style="margin: 5px 0; color: #64748b;"><strong>Issued By:</strong> ${certificate.issuedBy}</p>
                        </div>
                        
                        <div style="text-align: center; margin: 30px 0;">
                            <a href="${verifyUrl}" style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); color: white; padding: 14px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                                View & Download Certificate
                            </a>
                        </div>
                        
                        <p style="font-size: 14px; color: #94a3b8; text-align: center;">
                            You can verify this certificate anytime at:<br>
                            <a href="${verifyUrl}" style="color: #6366f1;">${verifyUrl}</a>
                        </p>
                    </div>
                    <p style="text-align: center; color: #94a3b8; font-size: 12px; margin-top: 20px;">
                        © 2024 SportifyUnited Certificate Generator
                    </p>
                </div>
            `
        };

        await transporter.sendMail(mailOptions);

        // Update certificate with email sent status
        certificate.emailSent = true;
        certificate.recipientEmail = recipientEmail;
        await certificate.save();

        console.log(`✉️ Email sent to: ${recipientEmail}`);
        res.json({ success: true, message: 'Email sent successfully' });

    } catch (error) {
        console.error('Email sending error:', error);
        res.status(500).json({ error: 'Failed to send email. Check email configuration.' });
    }
});

// Verify Certificate by ID (GET with query param)
app.get('/verify', async (req, res) => {
    try {
        const { id } = req.query;
        
        if (!id) {
            return res.render('verify', { certificate: null });
        }
        
        const certificate = await Certificate.findOne({ certificateId: id.toUpperCase() });
        res.render('verify', { certificate });
        
    } catch (error) {
        console.error('Error verifying certificate:', error);
        res.render('verify', { certificate: null });
    }
});

// Verify Certificate by ID (direct URL)
app.get('/verify/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const certificate = await Certificate.findOne({ certificateId: id.toUpperCase() });
        res.render('verify', { certificate });
        
    } catch (error) {
        console.error('Error verifying certificate:', error);
        res.render('verify', { certificate: null });
    }
});

// View single certificate (for email links)
app.get('/certificate/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const certificate = await Certificate.findOne({ certificateId: id.toUpperCase() });
        
        if (!certificate) {
            return res.status(404).send('Certificate not found');
        }

        const qrCode = await generateQRCode(certificate.certificateId);
        const issuedDate = new Date(certificate.issuedDate).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });

        res.render(`templates/${certificate.template}`, {
            certificateId: certificate.certificateId,
            recipientName: certificate.recipientName,
            eventName: certificate.eventName,
            issuedBy: certificate.issuedBy,
            issuedDate,
            qrCode
        });

    } catch (error) {
        console.error('Error viewing certificate:', error);
        res.status(500).send('Error loading certificate');
    }
});

// Delete Certificate (Admin)
app.delete('/api/certificates/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await Certificate.findOneAndDelete({ certificateId: id });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Error deleting certificate' });
    }
});

// API: Get all certificates
app.get('/api/certificates', async (req, res) => {
    try {
        const { search, template } = req.query;
        let query = {};
        
        if (search) {
            query.$or = [
                { recipientName: { $regex: search, $options: 'i' } },
                { certificateId: { $regex: search, $options: 'i' } }
            ];
        }
        
        if (template && template !== 'all') {
            query.template = template;
        }
        
        const certificates = await Certificate.find(query).sort({ createdAt: -1 });
        res.json(certificates);
    } catch (error) {
        res.status(500).json({ error: 'Error fetching certificates' });
    }
});

// API: Get certificate stats
app.get('/api/stats', async (req, res) => {
    try {
        const total = await Certificate.countDocuments();
        const byTemplate = await Certificate.aggregate([
            { $group: { _id: '$template', count: { $sum: 1 } } }
        ]);
        
        res.json({ total, byTemplate });
    } catch (error) {
        res.status(500).json({ error: 'Error fetching stats' });
    }
});

// Create uploads directory if it doesn't exist
if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads');
}

// Connect to database and start server
connectDb().then(() => {
    app.listen(port, () => {
        console.log(`🚀 Server is running at http://localhost:${port}`);
        console.log(`📜 Certificate Generator ready!`);
        console.log(`📊 Admin Dashboard: http://localhost:${port}/admin`);
        console.log(`📋 Bulk Generation: http://localhost:${port}/bulk`);
});
});
