const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, User, Role, AuthRefreshSession } = require('../../models');
const { createError } = require('../../middlewares/errorHandler');
const { writeAuditLog } = require('../../services/auditLog.service');

const STAFF_ROLE_NAMES = ['Admin', 'Receptionist'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9]{9,15}$/;

const parseStaffId = (value) => {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw createError('Mã nhân viên không hợp lệ', 400);
  }
  return Number(value);
};

const getStaffRole = async (roleName, transaction) => {
  if (!STAFF_ROLE_NAMES.includes(roleName)) {
    throw createError('Vai trò chỉ được là Admin hoặc Receptionist', 400);
  }
  const role = await Role.findOne({ where: { name: roleName }, transaction });
  if (!role) throw createError('Vai trò nhân viên chưa được cấu hình', 500);
  return role;
};

const getManagedStaff = async (id, transaction, lock = false) => {
  const user = await User.findByPk(id, {
    transaction,
    ...(lock ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!user) throw createError('Không tìm thấy nhân viên', 404);
  const role = await Role.findByPk(user.role_id, { transaction });
  if (!role || !STAFF_ROLE_NAMES.includes(role.name)) throw createError('Không tìm thấy nhân viên', 404);
  return { user, role };
};

const getActiveAdminIds = async (adminRoleId, transaction) => User.findAll({
  where: { role_id: adminRoleId, is_active: true },
  attributes: ['id'],
  transaction,
  lock: transaction.LOCK.UPDATE,
});

const assertNotLastActiveAdmin = async (user, currentRole, nextRole, nextIsActive, transaction) => {
  if (currentRole.name !== 'Admin' || !user.is_active ||
      (nextRole?.name === 'Admin' && nextIsActive !== false)) return;

  const adminRole = await getStaffRole('Admin', transaction);
  const activeAdmins = await getActiveAdminIds(adminRole.id, transaction);
  if (activeAdmins.length <= 1) {
    throw createError('Không thể hạ quyền hoặc vô hiệu hóa Admin cuối cùng', 409, 'LAST_ADMIN_REQUIRED');
  }
};

const staffJson = (user, role) => ({
  id: user.id,
  full_name: user.full_name,
  email: user.email,
  phone: user.phone,
  role: role.name,
  is_active: user.is_active,
  must_change_password: user.must_change_password,
  last_login: user.last_login,
});

const validateNameAndPhone = ({ full_name, phone }, partial = false) => {
  if (!partial || full_name !== undefined) {
    if (typeof full_name !== 'string' || full_name.trim().length < 2 || full_name.trim().length > 100) {
      throw createError('Họ tên phải có từ 2 đến 100 ký tự', 400);
    }
  }
  if (phone !== undefined && phone !== '' && !PHONE_PATTERN.test(String(phone).trim())) {
    throw createError('Số điện thoại không hợp lệ', 400);
  }
};

const listStaff = async (req, res, next) => {
  try {
    const {
      role: roleName,
      status,
      page = '1',
      limit = '20',
    } = req.query;
    const parsedPage = Number(page);
    const parsedLimit = Number(limit);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 ||
        !Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw createError('Phân trang không hợp lệ', 400);
    }
    if (roleName && !STAFF_ROLE_NAMES.includes(roleName)) {
      throw createError('Vai trò chỉ được là Admin hoặc Receptionist', 400);
    }
    if (status && !['active', 'inactive'].includes(status)) {
      throw createError('Trạng thái phải là active hoặc inactive', 400);
    }

    const roles = await Role.findAll({
      where: { name: roleName ? roleName : { [Op.in]: STAFF_ROLE_NAMES } },
      attributes: ['id', 'name'],
    });
    const where = { role_id: { [Op.in]: roles.map((role) => role.id) } };
    if (status) where.is_active = status === 'active';

    const { count, rows } = await User.findAndCountAll({
      where,
      attributes: ['id', 'full_name', 'email', 'phone', 'is_active', 'must_change_password', 'last_login', 'role_id'],
      include: [{ model: Role, as: 'role', attributes: ['name'] }],
      order: [['id', 'ASC']],
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
    });

    res.json({
      success: true,
      data: rows.map((user) => staffJson(user, user.role)),
      total: count,
      page: parsedPage,
      totalPages: Math.ceil(count / parsedLimit),
    });
  } catch (err) {
    next(err);
  }
};

const createStaff = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const { full_name, email, phone = '', role: roleName } = req.body || {};
    validateNameAndPhone({ full_name, phone });
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!EMAIL_PATTERN.test(normalizedEmail) || normalizedEmail.length > 100) {
      throw createError('Email không hợp lệ', 400);
    }
    const role = await getStaffRole(roleName, transaction);
    const temporaryPassword = crypto.randomBytes(18).toString('base64url');
    const password_hash = await bcrypt.hash(temporaryPassword, 12);
    const user = await User.create({
      role_id: role.id,
      full_name: full_name.trim(),
      email: normalizedEmail,
      phone: phone ? String(phone).trim() : '',
      password_hash,
      is_active: true,
      must_change_password: true,
    }, { transaction });

    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'CREATE_STAFF',
      entityType: 'user',
      entityId: user.id,
      newValue: { full_name: user.full_name, email: user.email, phone: user.phone, role: role.name, is_active: true },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();

    res.status(201).json({
      success: true,
      data: { ...staffJson(user, role), temporary_password: temporaryPassword },
    });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const updateStaff = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const id = parseStaffId(req.params.id);
    const { user, role: currentRole } = await getManagedStaff(id, transaction, true);
    const body = req.body || {};
    const allowedFields = ['full_name', 'phone', 'role'];
    const unexpectedFields = Object.keys(body).filter((field) => !allowedFields.includes(field));
    if (unexpectedFields.length) throw createError('Request chứa trường không được phép', 400);
    if (!Object.keys(body).length) throw createError('Không có thông tin cần cập nhật', 400);

    validateNameAndPhone(body, true);
    const nextRole = body.role === undefined ? currentRole : await getStaffRole(body.role, transaction);
    await assertNotLastActiveAdmin(user, currentRole, nextRole, user.is_active, transaction);

    const oldValue = {
      full_name: user.full_name,
      phone: user.phone,
      role: currentRole.name,
    };
    const updates = {};
    if (body.full_name !== undefined) updates.full_name = body.full_name.trim();
    if (body.phone !== undefined) updates.phone = String(body.phone).trim();
    if (body.role !== undefined) updates.role_id = nextRole.id;
    await user.update(updates, { transaction });
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'UPDATE_STAFF',
      entityType: 'user',
      entityId: user.id,
      oldValue,
      newValue: { full_name: user.full_name, phone: user.phone, role: nextRole.name },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.json({ success: true, data: staffJson(user, nextRole) });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const updateStaffStatus = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const id = parseStaffId(req.params.id);
    if (Object.keys(req.body || {}).some((field) => field !== 'is_active')) {
      throw createError('Request chứa trường không được phép', 400);
    }
    const { is_active: isActive } = req.body || {};
    if (typeof isActive !== 'boolean') throw createError('is_active phải là boolean', 400);
    const { user, role } = await getManagedStaff(id, transaction, true);
    if (!isActive && Number(user.id) === Number(req.user.id)) {
      throw createError('Không thể tự vô hiệu hóa tài khoản đang đăng nhập', 409, 'SELF_DEACTIVATION_BLOCKED');
    }
    await assertNotLastActiveAdmin(user, role, role, isActive, transaction);
    if (user.is_active === isActive) {
      await transaction.commit();
      return res.json({ success: true, data: staffJson(user, role) });
    }

    await user.update({ is_active: isActive }, { transaction });
    if (!isActive) {
      await AuthRefreshSession.update(
        { revoked_at: new Date() },
        { where: { user_id: user.id, revoked_at: null }, transaction }
      );
    }
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: isActive ? 'ACTIVATE_STAFF' : 'DEACTIVATE_STAFF',
      entityType: 'user',
      entityId: user.id,
      oldValue: { is_active: !isActive },
      newValue: { is_active: isActive },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.json({ success: true, data: staffJson(user, role) });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

const resetStaffPassword = async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const id = parseStaffId(req.params.id);
    if (Object.keys(req.body || {}).length > 0) {
      throw createError('Không nhận dữ liệu mật khẩu từ client', 400);
    }
    const { user, role } = await getManagedStaff(id, transaction, true);
    const temporaryPassword = crypto.randomBytes(18).toString('base64url');
    const password_hash = await bcrypt.hash(temporaryPassword, 12);
    const oldMustChangePassword = user.must_change_password;
    await user.update({ password_hash, must_change_password: true }, { transaction });
    await AuthRefreshSession.update(
      { revoked_at: new Date() },
      { where: { user_id: user.id, revoked_at: null }, transaction }
    );
    await writeAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role?.name,
      action: 'RESET_STAFF_PASSWORD',
      entityType: 'user',
      entityId: user.id,
      oldValue: { must_change_password: oldMustChangePassword },
      newValue: { must_change_password: true },
      ip: req.ip,
      transaction,
    });
    await transaction.commit();
    res.json({
      success: true,
      data: { id: user.id, email: user.email, role: role.name, temporary_password: temporaryPassword },
    });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(err);
  }
};

module.exports = { listStaff, createStaff, updateStaff, updateStaffStatus, resetStaffPassword };
