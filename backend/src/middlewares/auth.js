const jwt = require('jsonwebtoken');
const { User, Role, AuthRefreshSession } = require('../models');

const getAccessToken = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return authHeader.split(' ')[1];
  const accessCookie = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith('luxhome_access='));
  if (!accessCookie) return null;
  try {
    return decodeURIComponent(accessCookie.slice('luxhome_access='.length));
  } catch {
    return null;
  }
};

const isTokenSessionActive = async (decoded) => {
  if (!decoded.sid) {
    return Number.isFinite(decoded.iat) && Date.now() - decoded.iat * 1000 <= 30 * 60 * 1000;
  }
  const session = await AuthRefreshSession.findByPk(decoded.sid, {
    attributes: ['revoked_at', 'expires_at'],
  });
  return Boolean(session && !session.revoked_at && new Date(session.expires_at).getTime() > Date.now());
};

const isPasswordChangeAllowed = (req) => {
  const path = String(req.originalUrl || req.url || '').split('?')[0];
  return (req.method === 'GET' && /(?:^|\/)auth\/me$/.test(path)) ||
    (req.method === 'PUT' && /(?:^|\/)auth\/change-password$/.test(path));
};

/**
 * Middleware: Verify JWT token
 */
const authenticate = async (req, res, next) => {
  try {
    const token = getAccessToken(req);
    if (!token) {
      return res.status(401).json({ success: false, message: 'Access token required' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!await isTokenSessionActive(decoded)) {
      return res.status(401).json({ success: false, message: 'Access token expired or revoked' });
    }

    const user = await User.findByPk(decoded.id, {
      include: [{ model: Role, as: 'role' }],
      attributes: { exclude: ['password_hash'] },
    });

    if (!user || !user.is_active) {
      return res.status(401).json({ success: false, message: 'User not found or deactivated' });
    }
    if (user.must_change_password && !isPasswordChangeAllowed(req)) {
      return res.status(403).json({
        success: false,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Bạn cần đổi mật khẩu tạm trước khi tiếp tục.',
      });
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Token expired' });
    }
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }
};

/**
 * Middleware: Role-based access control
 * @param {...string} roles - Allowed roles
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }
    const userRole = req.user.role?.name;
    if (!roles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required roles: ${roles.join(', ')}`,
      });
    }
    next();
  };
};

/**
 * Middleware: Optional JWT verification (for guest checkout & public APIs)
 */
const optionalAuth = async (req, res, next) => {
  try {
    const token = getAccessToken(req);
    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (!await isTokenSessionActive(decoded)) return next();
      const user = await User.findByPk(decoded.id, {
        include: [{ model: Role, as: 'role' }],
        attributes: { exclude: ['password_hash'] },
      });
      if (user && user.is_active) {
        req.user = user;
      }
    }
  } catch (err) {
    // Silently continue without user
  }
  next();
};

const STAFF_ROLES = ['Admin', 'Receptionist'];

/**
 * Helper: Check whether the authenticated user has a staff role (Admin or Receptionist).
 */
const isStaffUser = (user) => Boolean(user && STAFF_ROLES.includes(user.role?.name));

module.exports = { authenticate, authorize, optionalAuth, STAFF_ROLES, isStaffUser };
