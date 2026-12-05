const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const {
  sequelize,
  User,
  Role,
  Customer,
  AuthRefreshSession,
  EmailOtp,
} = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const emailService = require('../../services/email.service');
const { writeAuditLog } = require('../../services/auditLog.service');

const OTP_TTL_MS = 10 * 60 * 1000; // 10 phút
const MAX_OTP_ATTEMPTS = 5;

const hashOtp = (email, otp) =>
  crypto.createHash('sha256').update(`${String(email).trim().toLowerCase()}:${String(otp).trim()}`).digest('hex');

const generateToken = (userId, sessionId) =>
  jwt.sign({ id: userId, sid: sessionId }, process.env.JWT_SECRET, {
    expiresIn: '30m',
  });
const ACCESS_COOKIE = 'luxhome_access';
const REFRESH_COOKIE = 'luxhome_refresh';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const readCookie = (req, name) => {
  const cookie = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : null;
};

const cookieOptions = (path, maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path,
  maxAge,
});

const setAuthCookies = (res, accessToken, refreshToken) => {
  res.cookie(ACCESS_COOKIE, accessToken, cookieOptions('/api', 30 * 60 * 1000));
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions('/api/auth', REFRESH_TTL_MS));
};

const clearAuthCookies = (res) => {
  res.clearCookie(ACCESS_COOKIE, cookieOptions('/api'));
  res.clearCookie(REFRESH_COOKIE, cookieOptions('/api/auth'));
};

const createRefreshSession = async (userId, transaction) => {
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  const sessionData = {
    id: crypto.randomUUID(),
    user_id: userId,
    token_hash: crypto.createHash('sha256').update(refreshToken).digest('hex'),
    expires_at: new Date(Date.now() + REFRESH_TTL_MS),
  };
  const session = transaction
    ? await AuthRefreshSession.create(sessionData, { transaction })
    : await AuthRefreshSession.create(sessionData);
  return { refreshToken, sessionId: session.id };
};

// POST /api/auth/register
const register = async (req, res, next) => {
  try {
    const { full_name, email, phone, password } = req.body;

    // AUD-024: Validate input phía server
    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2 || full_name.trim().length > 100) {
      throw createError('Họ và tên phải có từ 2 đến 100 ký tự', 400);
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(String(email).trim()) || String(email).trim().length > 100) {
      throw createError('Email không hợp lệ', 400);
    }
    if (!password || typeof password !== 'string' || password.length < 8 || password.length > 72) {
      throw createError('Mật khẩu phải có từ 8 đến 72 ký tự', 400);
    }
    if (phone && !/^\+?[0-9]{9,15}$/.test(String(phone).trim())) {
      throw createError('Số điện thoại không hợp lệ', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ where: { email: cleanEmail } });
    if (existing) throw createError('Email already registered', 409);

    const customerRole = await Role.findOne({ where: { name: 'Customer' } });
    if (!customerRole) throw createError('Role not configured', 500);

    const password_hash = await bcrypt.hash(password, 12);
    const user = await User.create({
      role_id: customerRole.id,
      full_name: full_name.trim(),
      email: cleanEmail,
      phone: phone ? String(phone).trim() : '',
      password_hash,
    });

    // Auto-create customer profile
    await Customer.create({ user_id: user.id, full_name: full_name.trim(), email: cleanEmail, phone: phone || '' });

    const session = await createRefreshSession(user.id);
    setAuthCookies(res, generateToken(user.id, session.sessionId), session.refreshToken);
    return res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: {
        user: { id: user.id, full_name: user.full_name, email: user.email, role: 'Customer' },
      },
    });
  } catch (err) { next(err); }
};

// POST /api/auth/login
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== 'string' || password.length === 0 || password.length > 72) {
      throw createError('Vui lòng cung cấp email và mật khẩu', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({
      where: { email: cleanEmail },
      include: [{ model: Role, as: 'role' }],
    });

    const isMatch = user
      ? await bcrypt.compare(password, user.password_hash)
      : (await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12), false);
    if (!user || !user.is_active || !isMatch) {
      throw createError('Invalid email or password', 401);
    }

    await user.update({ last_login: new Date() });

    const session = await createRefreshSession(user.id);
    setAuthCookies(res, generateToken(user.id, session.sessionId), session.refreshToken);
    return res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          phone: user.phone,
          avatar_url: user.avatar_url,
          role: user.role.name,
          must_change_password: user.must_change_password,
        },
      },
    });
  } catch (err) { next(err); }
};

// GET /api/auth/me
const getMe = async (req, res, next) => {
  try {
    const user = req.user;
    let customerProfile = null;
    if (user.role.name === 'Customer') {
      customerProfile = await Customer.findOne({ where: { user_id: user.id } });
    }
    return res.json({
      success: true,
      data: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        avatar_url: user.avatar_url,
        role: user.role.name,
        is_active: user.is_active,
        must_change_password: user.must_change_password,
        last_login: user.last_login,
        customerProfile,
      },
    });
  } catch (err) { next(err); }
};

// POST /api/auth/change-password
const changePassword = async (req, res, next) => {
  let transaction;
  try {
    const { current_password, new_password } = req.body;
    if (typeof current_password !== 'string' || current_password.length === 0 || current_password.length > 72 ||
        typeof new_password !== 'string' || new_password.length < 8 || new_password.length > 72) {
      throw createError('Mật khẩu mới phải có từ 8 đến 72 ký tự', 400);
    }
    transaction = await sequelize.transaction();
    const user = await User.findByPk(req.user.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user || !user.is_active) throw createError('User not found or deactivated', 401);
    const isMatch = await bcrypt.compare(current_password, user.password_hash);
    if (!isMatch) throw createError('Current password is incorrect', 400);

    const password_hash = await bcrypt.hash(new_password, 12);
    const oldMustChangePassword = user.must_change_password;
    await user.update({ password_hash, must_change_password: false }, { transaction });
    await AuthRefreshSession.update(
      { revoked_at: new Date() },
      { where: { user_id: user.id, revoked_at: null }, transaction }
    );
    const session = await createRefreshSession(user.id, transaction);
    await writeAuditLog({
      actorId: user.id,
      actorRole: req.user.role?.name,
      action: 'CHANGE_PASSWORD',
      entityType: 'user',
      entityId: user.id,
      oldValue: { must_change_password: oldMustChangePassword },
      newValue: { must_change_password: false },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    setAuthCookies(res, generateToken(user.id, session.sessionId), session.refreshToken);

    return res.json({ success: true, message: 'Password changed successfully' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

// POST /api/auth/logout
const logout = async (req, res, next) => {
  try {
    const refreshToken = readCookie(req, REFRESH_COOKIE);
    if (refreshToken) {
      await AuthRefreshSession.update(
        { revoked_at: new Date() },
        {
          where: {
            token_hash: crypto.createHash('sha256').update(refreshToken).digest('hex'),
            revoked_at: null,
          },
        }
      );
    }
    clearAuthCookies(res);
    return res.json({ success: true, message: 'Đăng xuất thành công' });
  } catch (err) { next(err); }
};

const refresh = async (req, res, next) => {
  try {
    const currentToken = readCookie(req, REFRESH_COOKIE);
    if (!currentToken) throw createError('Refresh token required', 401);
    const tokenHash = crypto.createHash('sha256').update(currentToken).digest('hex');
    const session = await AuthRefreshSession.findOne({
      where: {
        token_hash: tokenHash,
        revoked_at: null,
        expires_at: { [Op.gt]: new Date() },
      },
    });
    if (!session) throw createError('Refresh token is invalid or expired', 401);

    const user = await User.findByPk(session.user_id);
    if (!user || !user.is_active) throw createError('User not found or deactivated', 401);

    const nextRefreshToken = crypto.randomBytes(48).toString('base64url');
    await session.update({
      token_hash: crypto.createHash('sha256').update(nextRefreshToken).digest('hex'),
      expires_at: new Date(Date.now() + REFRESH_TTL_MS),
    });
    setAuthCookies(res, generateToken(user.id, session.id), nextRefreshToken);
    return res.json({ success: true, message: 'Session refreshed' });
  } catch (err) { next(err); }
};

/**
 * Tìm hoặc tự tạo User (role Customer) + Customer profile theo email cho luồng khách vãng lai.
 */
const findOrCreateGuestCustomer = async ({ full_name, email, phone }, transaction = null) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(full_name || '').trim() || 'Khách hàng LuxHome';
  const cleanPhone = String(phone || '').trim();

  let user = await User.findOne({
    where: { email: cleanEmail },
    include: [{ model: Role, as: 'role' }],
    transaction,
  });

  if (!user) {
    const customerRole = await Role.findOne({ where: { name: 'Customer' }, transaction });
    if (!customerRole) throw createError('Customer role not configured', 500);

    const unusableSecret = crypto.randomBytes(24).toString('hex');
    const password_hash = await bcrypt.hash(unusableSecret, 10);
    user = await User.create(
      {
        role_id: customerRole.id,
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password_hash,
      },
      { transaction }
    );
  } else if (!user.is_active) {
    throw createError('Tài khoản gắn với email này đang bị khóa', 403);
  }

  let customer = await Customer.findOne({
    where: { [Op.or]: [{ user_id: user.id }, { email: cleanEmail }] },
    transaction,
  });

  if (!customer) {
    customer = await Customer.create(
      {
        user_id: user.id,
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        nationality: 'Vietnamese',
      },
      { transaction }
    );
  } else {
    const patch = {};
    if (!customer.user_id) patch.user_id = user.id;
    if (!customer.phone && cleanPhone) patch.phone = cleanPhone;
    if (!customer.full_name && cleanName) patch.full_name = cleanName;
    if (Object.keys(patch).length > 0) {
      await customer.update(patch, { transaction });
    }
  }

  return { user, customer };
};

// POST /api/auth/otp/request
const requestEmailOtp = async (req, res, next) => {
  try {
    const rawEmail = req.body?.email;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!rawEmail || typeof rawEmail !== 'string' || !emailRegex.test(rawEmail.trim()) || rawEmail.trim().length > 100) {
      throw createError('Email không hợp lệ', 400);
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    const existingUser = await User.findOne({
      where: { email: cleanEmail },
      include: [{ model: Role, as: 'role' }],
    });

    if (existingUser) {
      if (!existingUser.is_active) {
        throw createError('Tài khoản đang bị tạm khóa', 403);
      }
      if (existingUser.role?.name && existingUser.role.name !== 'Customer') {
        throw createError('Tài khoản nhân viên vui lòng đăng nhập bằng mật khẩu', 403);
      }
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashOtp(cleanEmail, otp);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    // Vô hiệu hóa các OTP chưa dùng trước đó của email này
    await EmailOtp.update(
      { used_at: new Date() },
      { where: { email: cleanEmail, used_at: null } }
    );

    const otpRecord = await EmailOtp.create({
      email: cleanEmail,
      otp_hash: otpHash,
      attempts: 0,
      expires_at: expiresAt,
    });

    let mailResult;
    try {
      mailResult = await emailService.sendOtpEmail({
        to: cleanEmail,
        name: existingUser?.full_name || 'Quý khách',
        otp,
        expiresMinutes: 10,
      });
    } catch (error) {
      await otpRecord.update({ used_at: new Date() });
      throw createError('Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.', 503);
    }

    if (!mailResult?.sent) {
      await otpRecord.update({ used_at: new Date() });
      throw createError('Không thể gửi mã OTP lúc này. Vui lòng thử lại sau.', 503);
    }

    return res.json({
      success: true,
      message: 'Mã OTP 6 số đã được gửi tới email của bạn (hiệu lực 10 phút).',
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/otp/verify
const verifyEmailOtp = async (req, res, next) => {
  try {
    const rawEmail = req.body?.email;
    const rawOtp = req.body?.otp;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!rawEmail || typeof rawEmail !== 'string' || !emailRegex.test(rawEmail.trim())) {
      throw createError('Email không hợp lệ', 400);
    }
    if (!rawOtp || !/^\d{6}$/.test(String(rawOtp).trim())) {
      throw createError('Mã OTP phải gồm đúng 6 chữ số', 400);
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    const cleanOtp = String(rawOtp).trim();

    const record = await EmailOtp.findOne({
      where: {
        email: cleanEmail,
        used_at: null,
      },
      order: [['id', 'DESC']],
    });

    if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
      throw createError('Mã OTP không tồn tại hoặc đã hết hạn', 401);
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      await record.update({ used_at: new Date() });
      throw createError('Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng yêu cầu mã mới.', 429);
    }

    const expectedBuf = Buffer.from(record.otp_hash, 'hex');
    const actualBuf = Buffer.from(hashOtp(cleanEmail, cleanOtp), 'hex');
    const isMatch = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      await record.update({
        attempts: nextAttempts,
        ...(nextAttempts >= MAX_OTP_ATTEMPTS ? { used_at: new Date() } : {}),
      });
      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
      throw createError(
        remaining > 0
          ? `Mã OTP không chính xác. Còn ${remaining} lần thử.`
          : 'Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng yêu cầu mã mới.',
        remaining > 0 ? 401 : 429
      );
    }

    await record.update({ used_at: new Date() });

    const existingStaffCheck = await User.findOne({
      where: { email: cleanEmail },
      include: [{ model: Role, as: 'role' }],
    });
    if (existingStaffCheck && existingStaffCheck.role?.name !== 'Customer') {
      throw createError('Tài khoản nhân viên vui lòng đăng nhập bằng mật khẩu', 403);
    }

    const { user, customer } = await findOrCreateGuestCustomer({
      email: cleanEmail,
      full_name: existingStaffCheck?.full_name || cleanEmail.split('@')[0],
      phone: existingStaffCheck?.phone || '',
    });

    await user.update({ last_login: new Date() });
    const session = await createRefreshSession(user.id);
    setAuthCookies(res, generateToken(user.id, session.sessionId), session.refreshToken);

    return res.json({
      success: true,
      message: 'Đăng nhập OTP thành công',
      data: {
        user: {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          phone: user.phone,
          avatar_url: user.avatar_url,
          role: 'Customer',
          customerId: customer?.id || null,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  register,
  login,
  getMe,
  changePassword,
  logout,
  refresh,
  requestEmailOtp,
  verifyEmailOtp,
  findOrCreateGuestCustomer,
  hashOtp,
};
