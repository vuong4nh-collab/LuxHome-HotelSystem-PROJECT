const { Op } = require('sequelize');
const { AuditLog } = require('../../models');
const { createError } = require('../../middlewares/errorHandler');

const isDateOnly = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const listAuditLogs = async (req, res, next) => {
  try {
    const {
      actorId,
      action,
      entityType,
      from,
      to,
      page = '1',
      limit = '50',
    } = req.query;
    const parsedPage = Number(page);
    const parsedLimit = Number(limit);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 ||
        !Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw createError('Phân trang không hợp lệ', 400);
    }

    const where = {};
    if (actorId !== undefined) {
      if (!/^\d+$/.test(String(actorId)) || Number(actorId) < 1) {
        throw createError('actorId không hợp lệ', 400);
      }
      where.actor_id = Number(actorId);
    }
    if (action) where.action = String(action).slice(0, 100);
    if (entityType) where.entity_type = String(entityType).slice(0, 50);
    if (from && !isDateOnly(from)) throw createError('from phải có định dạng YYYY-MM-DD', 400);
    if (to && !isDateOnly(to)) throw createError('to phải có định dạng YYYY-MM-DD', 400);
    if (from && to && from > to) throw createError('from phải trước hoặc bằng to', 400);

    if (from || to) {
      where.created_at = {};
      if (from) where.created_at[Op.gte] = new Date(`${from}T00:00:00.000Z`);
      if (to) {
        const endExclusive = new Date(`${to}T00:00:00.000Z`);
        endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
        where.created_at[Op.lt] = endExclusive;
      }
    }

    const { count, rows } = await AuditLog.findAndCountAll({
      where,
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
      order: [['created_at', 'DESC'], ['id', 'DESC']],
    });
    res.json({
      success: true,
      data: rows,
      total: count,
      page: parsedPage,
      totalPages: Math.ceil(count / parsedLimit),
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { listAuditLogs };
