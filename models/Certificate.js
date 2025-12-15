const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema({
    certificateId: {
        type: String,
        required: true,
        unique: true
    },
    recipientName: {
        type: String,
        required: true
    },
    recipientEmail: {
        type: String,
        default: null
    },
    template: {
        type: String,
        enum: ['sports', 'academic', 'achievement', 'participation'],
        default: 'sports'
    },
    eventName: {
        type: String,
        default: 'SportifyUnited League'
    },
    issuedDate: {
        type: Date,
        default: Date.now
    },
    issuedBy: {
        type: String,
        default: 'SportifyUnited'
    },
    emailSent: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });

module.exports = mongoose.model('Certificate', certificateSchema);
