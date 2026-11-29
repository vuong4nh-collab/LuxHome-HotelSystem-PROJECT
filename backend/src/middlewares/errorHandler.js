/**
 * Global error handler middleware
 */
const errorHandler = (err, req, res, next) => {
  console.error('Request failed:', {
    name: err.name,
    code: err.code,
    statusCode: err.statusCode,
  });

  // Sequelize validation error
  if (err.name === 'SequelizeValidationError') {
    return res.status(422).json({
      success: false,
      message: 'Validation error',
      errors: err.errors.map(e => ({ field: e.path, message: e.message })),
    });
  }

  // Sequelize unique constraint error
  if (err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_ENTRY',
      message: 'Duplicate entry',
      field: err.errors[0]?.path,
    });
  }

  // Custom app error
  if (err.isOperational) {
    return res.status(err.statusCode || 400).json({
      success: false,
      ...(err.code ? { code: err.code } : {}),
      message: err.message,
    });
  }

  // Sequelize database error (never leak raw SQL/table names to client)
  if (err.name === 'SequelizeDatabaseError' || /doesn't exist|Unknown table|SQL/i.test(err.message || '')) {
    return res.status(500).json({
      success: false,
      message: 'Hệ thống đang gặp sự cố khi xử lý dữ liệu. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.',
    });
  }

  // Generic server error
  return res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  });
};

/**
 * Create an operational error (expected business logic error)
 */
const createError = (message, statusCode = 400, code) => {
  const err = new Error(message);
  err.isOperational = true;
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
};

module.exports = { errorHandler, createError };
