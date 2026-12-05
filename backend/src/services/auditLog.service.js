const { AuditLog } = require('../models');

const writeAuditLog = ({
  actorId,
  actorRole,
  action,
  entityType,
  entityId,
  oldValue = null,
  newValue = null,
  ip = null,
  transaction,
}) => AuditLog.create({
  actor_id: actorId ?? null,
  actor_role: actorRole ?? null,
  action,
  entity_type: entityType ?? null,
  entity_id: entityId ?? null,
  old_value: oldValue,
  new_value: newValue,
  ip,
}, { transaction });

module.exports = { writeAuditLog };
