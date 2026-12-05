const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../../middlewares/auth');
const { listAuditLogs } = require('./audit.controller');

router.use(authenticate, authorize('Admin'));
router.get('/', listAuditLogs);

module.exports = router;
